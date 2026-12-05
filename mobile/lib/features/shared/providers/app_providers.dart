import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';
import '../../../core/realtime/socket_service.dart';
import '../../../core/storage/token_storage.dart';
import '../../auth/auth_repository.dart';
import '../models/ledger_models.dart';
import '../repositories/houseledger_repository.dart';

final tokenStorageProvider = Provider<TokenStorage>((ref) => TokenStorage());

final socketServiceProvider = Provider<SocketService>((ref) {
  final service = SocketService();
  ref.onDispose(service.dispose);
  return service;
});

final apiClientProvider = Provider<ApiClient>((ref) {
  final storage = ref.watch(tokenStorageProvider);
  return ApiClient(
    tokenStorage: storage,
    onTokenRefreshed: (newAccessToken) =>
        ref.read(authControllerProvider.notifier).onAccessTokenRefreshed(newAccessToken),
    onSessionRevoked: (code, message) =>
        ref.read(authControllerProvider.notifier).forceLogoutLocal(errorMessage: message),
    onSessionExpired: () => ref.read(authControllerProvider.notifier).forceLogoutLocal(
          errorMessage: 'Your session expired. Please sign in again.',
        ),
  );
});

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(ref.watch(apiClientProvider));
});

final repositoryProvider = Provider<HouseLedgerRepository>((ref) {
  return HouseLedgerRepository(ref.watch(apiClientProvider));
});

enum AuthStatus { unknown, unauthenticated, passwordChangeRequired, authenticated }

class AuthState {
  const AuthState({
    required this.status,
    this.user,
    this.isBusy = false,
    this.errorMessage,
  });

  final AuthStatus status;
  final AuthUserProfile? user;
  final bool isBusy;
  final String? errorMessage;

  bool get isAuthenticated => status == AuthStatus.authenticated;
  bool get isAdmin => user?.isAdmin == true;

  AuthState copyWith({
    AuthStatus? status,
    AuthUserProfile? user,
    bool? isBusy,
    String? errorMessage,
    bool clearError = false,
  }) =>
      AuthState(
        status: status ?? this.status,
        user: user ?? this.user,
        isBusy: isBusy ?? this.isBusy,
        errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      );
}

class AuthController extends StateNotifier<AuthState> {
  AuthController(
    this._ref, {
    bool autoRestore = true,
  }) : super(const AuthState(status: AuthStatus.unknown)) {
    if (autoRestore) {
      restoreSession();
    }
  }

  final Ref _ref;
  StreamSubscription<RealtimeEvent>? _socketSub;
  StreamSubscription<String>? _socketAuthErrSub;

  AuthRepository get _authRepo => _ref.read(authRepositoryProvider);
  TokenStorage get _storage => _ref.read(tokenStorageProvider);

  /// Clears transient authentication banner errors when user edits inputs.
  void clearError() {
    if (state.errorMessage != null) {
      state = state.copyWith(clearError: true);
    }
  }

  /// Restores an existing authenticated session on app startup.
  /// Any stale restricted password-change token is purged on cold launch so
  /// restricted flows must be freshly re-authenticated.
  Future<void> restoreSession() async {
    await _storage.clearPasswordChangeToken();

    final accessToken = await _storage.getAccessToken();
    final refreshToken = await _storage.getRefreshToken();
    if ((accessToken == null || accessToken.isEmpty) &&
        (refreshToken == null || refreshToken.isEmpty)) {
      state = const AuthState(status: AuthStatus.unauthenticated);
      return;
    }

    try {
      final profile = await _authRepo.fetchMe();
      if (profile.mustChangePassword || !profile.isActive) {
        await _storage.clearTokens();
        state = const AuthState(status: AuthStatus.unauthenticated);
        return;
      }
      final activeToken = await _storage.getAccessToken() ?? accessToken;
      state = AuthState(status: AuthStatus.authenticated, user: profile);
      if (activeToken != null && activeToken.isNotEmpty) {
        _connectRealtime(activeToken);
      }
    } catch (_) {
      await _storage.clearTokens();
      state = const AuthState(status: AuthStatus.unauthenticated);
    }
  }

  /// Authenticates with Email/Username and Password only.
  /// Detects mandatory password change state returned by the backend and locks
  /// navigation to the Mandatory Password Change screen until updated.
  Future<bool> login({required String email, required String password}) async {
    state = state.copyWith(isBusy: true, clearError: true);
    try {
      final result = await _authRepo.login(
        email: email.trim().toLowerCase(),
        password: password,
      );

      if (result.mustChangePassword) {
        final restrictedToken = result.passwordChangeToken;
        if (restrictedToken == null || restrictedToken.isEmpty) {
          state = state.copyWith(
            isBusy: false,
            errorMessage: 'Unable to initialize password update session. Please try again.',
          );
          return false;
        }
        await _storage.savePasswordChangeToken(restrictedToken);
        state = AuthState(
          status: AuthStatus.passwordChangeRequired,
          user: result.user,
        );
        return true;
      }

      final accessToken = result.accessToken;
      final refreshToken = result.refreshToken;
      if (accessToken == null ||
          accessToken.isEmpty ||
          refreshToken == null ||
          refreshToken.isEmpty) {
        state = state.copyWith(
          isBusy: false,
          errorMessage: 'Authentication tokens were not returned by the server.',
        );
        return false;
      }

      await _storage.saveTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );
      state = AuthState(status: AuthStatus.authenticated, user: result.user);
      _connectRealtime(accessToken);
      _invalidateLedgerProviders();
      return true;
    } on ApiException catch (e) {
      state = state.copyWith(isBusy: false, errorMessage: e.message);
      return false;
    } catch (_) {
      state = state.copyWith(
        isBusy: false,
        errorMessage: 'Unable to sign in. Please check your connection and try again.',
      );
      return false;
    }
  }

  /// Completes mandatory first-login / post-reset password change using the restricted token,
  /// invalidates the restricted state, stores normal tokens, and promotes the user to Authenticated.
  Future<AuthActionResult> completeMandatoryPasswordChange({
    required String currentPassword,
    required String newPassword,
    required String confirmPassword,
  }) async {
    state = state.copyWith(isBusy: true, clearError: true);
    try {
      final result = await _authRepo.changePassword(
        currentPassword: currentPassword,
        newPassword: newPassword,
        confirmPassword: confirmPassword,
      );
      await _storage.saveTokens(
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      );
      final profile = result.user ?? await _authRepo.fetchMe();
      state = AuthState(status: AuthStatus.authenticated, user: profile);
      _connectRealtime(result.accessToken);
      _invalidateLedgerProviders();
      return const AuthActionResult.ok();
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        await forceLogoutLocal(
          errorMessage: 'Your temporary password session expired. Please sign in again.',
        );
      } else {
        state = state.copyWith(isBusy: false, errorMessage: e.message);
      }
      return AuthActionResult.failure(e.message, fieldErrors: e.fieldErrors);
    } catch (_) {
      const fallback = 'Unable to update password. Please try again.';
      state = state.copyWith(isBusy: false, errorMessage: fallback);
      return const AuthActionResult.failure(fallback);
    }
  }

  /// Self-service password change for an already authenticated Member or Admin.
  /// Verifies current password on the backend, rotates access & refresh tokens securely,
  /// and reconnects real-time Socket.IO with the newly issued access token.
  Future<AuthActionResult> changeOwnPassword({
    required String currentPassword,
    required String newPassword,
    required String confirmPassword,
  }) async {
    if (state.status != AuthStatus.authenticated) {
      return const AuthActionResult.failure('You must be signed in to change your password.');
    }

    state = state.copyWith(isBusy: true, clearError: true);
    try {
      final result = await _authRepo.changePassword(
        currentPassword: currentPassword,
        newPassword: newPassword,
        confirmPassword: confirmPassword,
      );
      await _storage.saveTokens(
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      );
      final profile = result.user ?? await _authRepo.fetchMe();
      state = AuthState(status: AuthStatus.authenticated, user: profile);
      _connectRealtime(result.accessToken);
      return const AuthActionResult.ok();
    } on ApiException catch (e) {
      if (e.statusCode == 401 && e.code != 'INVALID_PASSWORD') {
        await forceLogoutLocal(
          errorMessage: 'Your session expired. Please sign in again.',
        );
      } else {
        state = state.copyWith(isBusy: false, clearError: true);
      }
      return AuthActionResult.failure(e.message, fieldErrors: e.fieldErrors);
    } catch (_) {
      state = state.copyWith(isBusy: false, clearError: true);
      return const AuthActionResult.failure('Unable to update password. Please try again.');
    }
  }

  /// Admin-only action to assign a temporary password to a household member.
  /// Never views or retrieves existing member passwords; forces mandatory change on next login.
  Future<AuthActionResult> adminResetMemberPassword({
    required String memberId,
    required String temporaryPassword,
  }) async {
    if (state.status != AuthStatus.authenticated || state.user?.isAdmin != true) {
      return const AuthActionResult.failure(
        'Only household Admins can reset a member password.',
      );
    }

    try {
      await _authRepo.resetMemberPassword(
        memberId: memberId,
        temporaryPassword: temporaryPassword,
      );
      _ref.invalidate(membersProvider);
      _ref.invalidate(memberDetailsProvider);
      _ref.invalidate(memberDashboardProvider);
      return const AuthActionResult.ok();
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        await forceLogoutLocal(
          errorMessage: 'Your session expired. Please sign in again.',
        );
      }
      return AuthActionResult.failure(e.message, fieldErrors: e.fieldErrors);
    } catch (_) {
      return const AuthActionResult.failure(
        'Unable to reset member password. Please check your connection and try again.',
      );
    }
  }

  Future<void> refreshProfile() async {
    try {
      final profile = await _authRepo.fetchMe();
      state = state.copyWith(user: profile);
    } catch (_) {}
  }

  /// Signs out cleanly on the server (best-effort), disconnects real-time socket,
  /// wipes secure storage tokens, resets cached ledger state, and returns to Login.
  Future<void> logout() async {
    state = state.copyWith(isBusy: true, clearError: true);
    final refreshToken = await _storage.getRefreshToken();
    if (!mounted) return;
    if (state.status == AuthStatus.authenticated) {
      try {
        await _authRepo.logout(refreshToken);
      } catch (_) {}
    }
    if (!mounted) return;
    await forceLogoutLocal();
  }

  /// Synchronizes the real-time Socket.IO connection whenever Dio silently rotates JWTs.
  void onAccessTokenRefreshed(String newAccessToken) {
    if (state.status == AuthStatus.authenticated && newAccessToken.isNotEmpty) {
      _ref.read(socketServiceProvider).updateAccessToken(newAccessToken);
    }
  }

  /// Pauses background sync timers and triggers a clean resync when returning to foreground
  /// on Android so multi-device household updates appear immediately.
  void onAppLifecycleChanged({required bool isResumed}) {
    if (!mounted || state.status != AuthStatus.authenticated) return;
    final socket = _ref.read(socketServiceProvider);
    if (isResumed) {
      socket.resumeFromForeground();
      _invalidateLedgerProviders();
    } else {
      socket.pauseForBackground();
    }
  }

  Future<void> forceLogoutLocal({String? errorMessage}) async {
    final socketSub = _socketSub;
    _socketSub = null;
    if (socketSub != null) {
      unawaited(socketSub.cancel());
    }
    final authErrSub = _socketAuthErrSub;
    _socketAuthErrSub = null;
    if (authErrSub != null) {
      unawaited(authErrSub.cancel());
    }
    if (!mounted) return;
    _ref.read(socketServiceProvider).disconnect();
    await _storage.clearTokens();
    if (!mounted) return;
    _invalidateLedgerProviders();
    state = AuthState(
      status: AuthStatus.unauthenticated,
      errorMessage: errorMessage,
    );
  }

  void _connectRealtime(String accessToken) {
    final socket = _ref.read(socketServiceProvider);
    socket.connect(
      accessToken: accessToken,
      onReconnectFallback: _invalidateLedgerProviders,
    );
    _socketSub?.cancel();
    _socketSub = socket.events.listen((event) {
      if (event.type == 'session:revoked') {
        forceLogoutLocal(
          errorMessage: 'Your session was revoked. Please sign in again.',
        );
        return;
      }
      // Socket.IO notifies us strictly after DB commit; REST APIs remain the single source of truth.
      _invalidateLedgerProviders();
    });

    _socketAuthErrSub?.cancel();
    _socketAuthErrSub = socket.authErrors.listen((code) {
      if (code == 'ACCOUNT_DEACTIVATED' ||
          code == 'PASSWORD_CHANGE_REQUIRED' ||
          code == 'SESSION_INVALID' ||
          code == 'HOUSEHOLD_ACCESS_DENIED') {
        forceLogoutLocal(
          errorMessage: code == 'ACCOUNT_DEACTIVATED'
              ? 'Your account has been deactivated. Please contact your household admin.'
              : 'Your session was invalidated. Please sign in again.',
        );
      } else if (code == 'AUTHENTICATION_FAILED') {
        // Trigger a REST check so ApiClient transparently refreshes an expired JWT
        // and reconnects Socket.IO via onAccessTokenRefreshed.
        refreshProfile();
      }
    });
  }

  void _invalidateLedgerProviders() {
    _ref.invalidate(dashboardProvider);
    _ref.invalidate(membersProvider);
    _ref.invalidate(memberDetailsProvider);
    _ref.invalidate(memberDashboardProvider);
    _ref.invalidate(combinedGroupsProvider);
    _ref.invalidate(combinedGroupDashboardProvider);
    _ref.invalidate(transactionsProvider);
    _ref.invalidate(transactionDetailsProvider);
    _ref.invalidate(approvalsProvider);
    _ref.invalidate(approvalDetailsProvider);
    _ref.invalidate(notificationsProvider);
    _ref.invalidate(auditLogsProvider);
  }

  @override
  void dispose() {
    _socketSub?.cancel();
    _socketAuthErrSub?.cancel();
    super.dispose();
  }
}

final authControllerProvider = StateNotifierProvider<AuthController, AuthState>((ref) {
  return AuthController(ref);
});

final socketConnectionStatusProvider = StreamProvider.autoDispose<SocketConnectionStatus>((ref) {
  final socket = ref.watch(socketServiceProvider);
  return (() async* {
    yield socket.currentStatus;
    yield* socket.connectionStatus;
  })();
});

final dashboardProvider = FutureProvider.autoDispose<HouseholdDashboardData>((ref) async {
  return ref.watch(repositoryProvider).fetchHouseholdDashboard();
});

final combinedGroupDashboardProvider = FutureProvider.autoDispose
    .family<CombinedGroupDashboardData, ({String groupId, String? yearMonth})>((ref, args) async {
  return ref.watch(repositoryProvider).fetchCombinedGroupDashboard(
        args.groupId,
        yearMonth: args.yearMonth,
      );
});

final membersProvider = FutureProvider.autoDispose<List<MemberModel>>((ref) async {
  return ref.watch(repositoryProvider).fetchMembers();
});

final memberDetailsProvider =
    FutureProvider.autoDispose.family<MemberModel, String>((ref, memberId) async {
  return ref.watch(repositoryProvider).fetchMemberDetails(memberId);
});

final memberDashboardProvider = FutureProvider.autoDispose
    .family<IndividualMemberDashboardData, ({String memberId, String? yearMonth})>(
        (ref, args) async {
  return ref.watch(repositoryProvider).fetchMemberDashboard(
        args.memberId,
        yearMonth: args.yearMonth,
      );
});

final combinedGroupsProvider =
    FutureProvider.autoDispose.family<List<CombinedGroupModel>, String>((ref, status) async {
  return ref.watch(repositoryProvider).fetchCombinedGroups(status: status);
});

final transactionsProvider = FutureProvider.autoDispose<List<TransactionModel>>((ref) async {
  return ref.watch(repositoryProvider).fetchTransactions();
});

final transactionDetailsProvider = FutureProvider.autoDispose
    .family<({TransactionModel transaction, List<ApprovalRequestModel> requests}), String>(
        (ref, transactionId) async {
  return ref.watch(repositoryProvider).fetchTransactionDetails(transactionId);
});

final approvalsProvider = FutureProvider.autoDispose<List<ApprovalRequestModel>>((ref) async {
  return ref.watch(repositoryProvider).fetchApprovalRequests();
});

final approvalDetailsProvider =
    FutureProvider.autoDispose.family<ApprovalRequestModel, String>((ref, requestId) async {
  return ref.watch(repositoryProvider).fetchApprovalRequestDetails(requestId);
});

final notificationsProvider =
    FutureProvider.autoDispose<({List<NotificationModel> items, int unreadCount})>((ref) async {
  return ref.watch(repositoryProvider).fetchNotifications();
});

final auditLogsProvider = FutureProvider.autoDispose<List<AuditLogModel>>((ref) async {
  return ref.watch(repositoryProvider).fetchAuditLogs();
});
