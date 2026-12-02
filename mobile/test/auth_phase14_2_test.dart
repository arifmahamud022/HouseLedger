import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:houseledger_mobile/core/navigation/app_router.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/storage/token_storage.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/features/auth/admin_password_management_screen.dart';
import 'package:houseledger_mobile/features/auth/auth_repository.dart';
import 'package:houseledger_mobile/features/auth/login_screen.dart';
import 'package:houseledger_mobile/features/auth/logout_confirmation_dialog.dart';
import 'package:houseledger_mobile/features/auth/mandatory_change_password_screen.dart';
import 'package:houseledger_mobile/features/auth/member_change_password_screen.dart';
import 'package:houseledger_mobile/features/auth/password_policy.dart';
import 'package:houseledger_mobile/features/shared/models/ledger_models.dart';
import 'package:houseledger_mobile/features/shared/providers/app_providers.dart';

class _InMemoryTokenStorage extends TokenStorage {
  _InMemoryTokenStorage();

  String? _access;
  String? _refresh;
  String? _passwordChange;

  @override
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    _access = accessToken;
    _refresh = refreshToken;
    _passwordChange = null;
  }

  @override
  Future<void> savePasswordChangeToken(String token) async {
    _access = null;
    _refresh = null;
    _passwordChange = token;
  }

  @override
  Future<String?> getAccessToken() async => _access;

  @override
  Future<String?> getRefreshToken() async => _refresh;

  @override
  Future<String?> getPasswordChangeToken() async => _passwordChange;

  @override
  Future<void> clearPasswordChangeToken() async {
    _passwordChange = null;
  }

  @override
  Future<void> clearTokens() async {
    _access = null;
    _refresh = null;
    _passwordChange = null;
  }
}

class _FakeSocketService extends SocketService {
  final List<String> connectedTokens = <String>[];
  int disconnectCount = 0;

  @override
  void connect({required String accessToken, void Function()? onReconnectFallback}) {
    connectedTokens.add(accessToken);
  }

  @override
  void disconnect() {
    disconnectCount += 1;
  }

  @override
  void dispose() {
    disconnect();
  }
}

class _FakeAuthRepository extends AuthRepository {
  _FakeAuthRepository() : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  Future<AuthLoginResult> Function(String email, String password)? onLogin;
  Future<AuthUserProfile> Function()? onFetchMe;
  Future<void> Function(String? refreshToken)? onLogout;
  Future<PasswordChangeResult> Function(
    String currentPassword,
    String newPassword,
    String confirmPassword,
  )? onChangePassword;
  Future<void> Function(String memberId, String temporaryPassword)? onResetMemberPassword;

  String? lastLogoutRefreshToken;
  ({String memberId, String temporaryPassword})? lastAdminReset;

  @override
  Future<AuthLoginResult> login({
    required String email,
    required String password,
    String deviceInfo = 'flutter-mobile',
  }) async {
    if (onLogin != null) return onLogin!(email, password);
    throw const ApiException(message: 'Invalid email or password', statusCode: 401);
  }

  @override
  Future<AuthUserProfile> fetchMe() async {
    if (onFetchMe != null) return onFetchMe!();
    return _sampleMemberUser;
  }

  @override
  Future<void> logout(String? refreshToken) async {
    lastLogoutRefreshToken = refreshToken;
    if (onLogout != null) return onLogout!(refreshToken);
  }

  @override
  Future<PasswordChangeResult> changePassword({
    required String currentPassword,
    required String newPassword,
    required String confirmPassword,
    String deviceInfo = 'flutter-mobile',
  }) async {
    if (onChangePassword != null) {
      return onChangePassword!(currentPassword, newPassword, confirmPassword);
    }
    return const PasswordChangeResult(
      accessToken: 'rotated-access-token',
      refreshToken: 'rotated-refresh-token',
      user: _sampleMemberUser,
    );
  }

  @override
  Future<void> resetMemberPassword({
    required String memberId,
    required String temporaryPassword,
  }) async {
    lastAdminReset = (memberId: memberId, temporaryPassword: temporaryPassword);
    if (onResetMemberPassword != null) {
      return onResetMemberPassword!(memberId, temporaryPassword);
    }
  }
}

const _sampleHousehold = HouseholdInfo(
  id: 'hh-1',
  name: 'Greenview Flat 4B',
  currencyCode: 'BDT',
  currencySymbol: '৳',
);

const _sampleAdminUser = AuthUserProfile(
  id: 'user-admin',
  fullName: 'Farhan Admin',
  email: 'admin@household.com',
  phone: '+8801700000001',
  avatarColorIndex: 0,
  mustChangePassword: false,
  household: _sampleHousehold,
  membershipId: 'mem-admin',
  role: 'ADMIN',
  joiningDate: '2026-01-01',
);

const _sampleMemberUser = AuthUserProfile(
  id: 'user-member',
  fullName: 'Nadia Rahman',
  email: 'nadia@household.com',
  phone: '+8801700000002',
  avatarColorIndex: 1,
  mustChangePassword: false,
  household: _sampleHousehold,
  membershipId: 'mem-nadia',
  role: 'MEMBER',
  joiningDate: '2026-01-15',
);

const _sampleMembersList = <MemberModel>[
  MemberModel(
    id: 'mem-admin',
    userId: 'user-admin',
    displayName: 'Farhan Admin',
    email: 'admin@household.com',
    phone: '+8801700000001',
    role: 'ADMIN',
    isActive: true,
    joiningDate: '2026-01-01',
    deactivatedDate: '',
    avatarColorIndex: 0,
    totalDepositsPaisa: 1000000,
    totalExpenseSharePaisa: 400000,
    currentBalancePaisa: 600000,
  ),
  MemberModel(
    id: 'mem-nadia',
    userId: 'user-member',
    displayName: 'Nadia Rahman',
    email: 'nadia@household.com',
    phone: '+8801700000002',
    role: 'MEMBER',
    isActive: true,
    joiningDate: '2026-01-15',
    deactivatedDate: '',
    avatarColorIndex: 1,
    totalDepositsPaisa: 500000,
    totalExpenseSharePaisa: 400000,
    currentBalancePaisa: 100000,
  ),
];

void main() {
  group('PasswordPolicy Unit Validation', () {
    test('validates email identifier and login password rules', () {
      expect(PasswordPolicy.validateLoginIdentifier(''), isNotNull);
      expect(PasswordPolicy.validateLoginIdentifier('not-an-email'), isNotNull);
      expect(PasswordPolicy.validateLoginIdentifier('nadia@household.com'), isNull);

      expect(PasswordPolicy.validateLoginPassword(''), isNotNull);
      expect(PasswordPolicy.validateLoginPassword('Secret123'), isNull);
    });

    test('enforces uppercase, lowercase, digit, length, difference, and confirmation', () {
      expect(PasswordPolicy.validateNewPassword('short1A'), isNotNull);
      expect(PasswordPolicy.validateNewPassword('alllowercase1'), isNotNull);
      expect(PasswordPolicy.validateNewPassword('ALLUPPERCASE1'), isNotNull);
      expect(PasswordPolicy.validateNewPassword('NoNumbersHere'), isNotNull);
      expect(
        PasswordPolicy.validateNewPassword('SamePass1', currentPassword: 'SamePass1'),
        'New password must differ from current password',
      );
      expect(
        PasswordPolicy.validateNewPassword('NewStrong1', currentPassword: 'OldStrong1'),
        isNull,
      );
      expect(
        PasswordPolicy.validateConfirmPassword('Mismatch1', 'NewStrong1'),
        'Passwords do not match',
      );
      expect(
        PasswordPolicy.validateConfirmPassword('NewStrong1', 'NewStrong1'),
        isNull,
      );
    });
  });

  group('Phase 14.2 — Login Screen & Normal/Invalid Auth Flows', () {
    testWidgets('supports Email/Password only and has zero Google/OAuth/Signup controls',
        (tester) async {
      final storage = _InMemoryTokenStorage();
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            tokenStorageProvider.overrideWithValue(storage),
            socketServiceProvider.overrideWithValue(socket),
            authRepositoryProvider.overrideWithValue(authRepo),
          ],
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const LoginScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Sign in to your household'), findsOneWidget);
      expect(find.byKey(const Key('login_email_field')), findsOneWidget);
      expect(find.byKey(const Key('login_password_field')), findsOneWidget);
      expect(find.byKey(const Key('login_submit_button')), findsOneWidget);

      // Permanent auth guardrails: no Google/Social/SignUp/Forgot Password UI
      expect(find.textContaining('Google'), findsNothing);
      expect(find.textContaining('Sign Up'), findsNothing);
      expect(find.textContaining('Register'), findsNothing);
      expect(find.textContaining('Forgot Password'), findsNothing);
    });

    testWidgets('normal login stores secure tokens and transitions to authenticated',
        (tester) async {
      final storage = _InMemoryTokenStorage();
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository()
        ..onLogin = (email, password) async => const AuthLoginResult(
              mustChangePassword: false,
              accessToken: 'jwt-access-123',
              refreshToken: 'jwt-refresh-456',
              user: _sampleMemberUser,
            );

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
        ],
      );
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const LoginScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('login_email_field')), 'nadia@household.com');
      await tester.enterText(find.byKey(const Key('login_password_field')), 'StrongPass1');
      await tester.tap(find.byKey(const Key('login_submit_button')));
      await tester.pumpAndSettle();

      final authState = container.read(authControllerProvider);
      expect(authState.status, AuthStatus.authenticated);
      expect(authState.user?.email, 'nadia@household.com');
      expect(await storage.getAccessToken(), 'jwt-access-123');
      expect(await storage.getRefreshToken(), 'jwt-refresh-456');
      expect(socket.connectedTokens, contains('jwt-access-123'));
    });

    testWidgets('invalid credentials show error banner and persist zero tokens', (tester) async {
      final storage = _InMemoryTokenStorage();
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository()
        ..onLogin = (email, password) async {
          throw const ApiException(
            message: 'Invalid email or password.',
            statusCode: 401,
            code: 'AUTHENTICATION_ERROR',
          );
        };

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
        ],
      );
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const LoginScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('login_email_field')), 'nadia@household.com');
      await tester.enterText(find.byKey(const Key('login_password_field')), 'WrongPass1');
      await tester.tap(find.byKey(const Key('login_submit_button')));
      await tester.pumpAndSettle();

      expect(find.text('Invalid email or password.'), findsOneWidget);
      expect(container.read(authControllerProvider).status, AuthStatus.unauthenticated);
      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getRefreshToken(), isNull);
    });
  });

  group('Phase 14.2 — Mandatory Password Change Flow & Route Protection', () {
    testWidgets(
      'mustChangePassword locks user on MandatoryChangePasswordScreen until updated',
      (tester) async {
        final storage = _InMemoryTokenStorage();
        final socket = _FakeSocketService();
        final authRepo = _FakeAuthRepository();
        authRepo.onLogin = (email, password) async => const AuthLoginResult(
              mustChangePassword: true,
              passwordChangeToken: 'restricted-pwd-token',
              user: AuthUserProfile(
                id: 'user-member',
                fullName: 'Nadia Rahman',
                email: 'nadia@household.com',
                phone: '',
                avatarColorIndex: 1,
                mustChangePassword: true,
                household: _sampleHousehold,
                membershipId: 'mem-nadia',
                role: 'MEMBER',
              ),
            );
        authRepo.onChangePassword = (current, next, confirm) async => const PasswordChangeResult(
              accessToken: 'fresh-access-token',
              refreshToken: 'fresh-refresh-token',
              user: _sampleMemberUser,
            );

        final container = ProviderContainer(
          overrides: [
            tokenStorageProvider.overrideWithValue(storage),
            socketServiceProvider.overrideWithValue(socket),
            authRepositoryProvider.overrideWithValue(authRepo),
          ],
        );
        addTearDown(container.dispose);

        await container.read(authControllerProvider.notifier).restoreSession();
        final ok = await container.read(authControllerProvider.notifier).login(
              email: 'nadia@household.com',
              password: 'TempPassword1',
            );
        expect(ok, isTrue);
        expect(
          container.read(authControllerProvider).status,
          AuthStatus.passwordChangeRequired,
        );
        expect(await storage.getPasswordChangeToken(), 'restricted-pwd-token');
        expect(await storage.getAccessToken(), isNull);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const MandatoryChangePasswordScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // PopScope blocks back navigation
        final popScope = tester.widget<PopScope<dynamic>>(
          find
              .descendant(
                of: find.byType(MandatoryChangePasswordScreen),
                matching: find.byWidgetPredicate((w) => w is PopScope),
              )
              .first,
        );
        expect(popScope.canPop, isFalse);

        await tester.enterText(
          find.byKey(const Key('mandatory_current_password_field')),
          'TempPassword1',
        );
        await tester.enterText(
          find.byKey(const Key('mandatory_new_password_field')),
          'PersonalSecret9',
        );
        await tester.enterText(
          find.byKey(const Key('mandatory_confirm_password_field')),
          'PersonalSecret9',
        );

        await tester.ensureVisible(find.byKey(const Key('mandatory_submit_button')));
        await tester.tap(find.byKey(const Key('mandatory_submit_button')));
        await tester.pumpAndSettle();

        expect(container.read(authControllerProvider).status, AuthStatus.authenticated);
        expect(await storage.getPasswordChangeToken(), isNull);
        expect(await storage.getAccessToken(), 'fresh-access-token');
        expect(await storage.getRefreshToken(), 'fresh-refresh-token');
      },
    );
  });

  group('Phase 14.2 — Member Self-Service Password Change', () {
    testWidgets('rotates tokens securely and handles invalid current password cleanly',
        (tester) async {
      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'old-access', refreshToken: 'old-refresh');
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository();
      authRepo.onFetchMe = () async => _sampleMemberUser;
      authRepo.onChangePassword = (current, next, confirm) async {
        if (current != 'CurrentPass1') {
          throw const ApiException(
            message: 'Current password is incorrect',
            statusCode: 400,
            code: 'VALIDATION_ERROR',
          );
        }
        return const PasswordChangeResult(
          accessToken: 'rotated-access-99',
          refreshToken: 'rotated-refresh-99',
          user: _sampleMemberUser,
        );
      };

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      expect(container.read(authControllerProvider).status, AuthStatus.authenticated);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const MemberChangePasswordScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Wrong current password -> shows error without signing user out
      await tester.enterText(find.byKey(const Key('own_current_password_field')), 'WrongPass1');
      await tester.enterText(find.byKey(const Key('own_new_password_field')), 'NewSecurePass2');
      await tester.enterText(find.byKey(const Key('own_confirm_password_field')), 'NewSecurePass2');
      await tester.ensureVisible(find.byKey(const Key('own_change_password_submit_button')));
      await tester.tap(find.byKey(const Key('own_change_password_submit_button')));
      await tester.pumpAndSettle();

      expect(find.text('Current password is incorrect'), findsOneWidget);
      expect(container.read(authControllerProvider).status, AuthStatus.authenticated);

      // Correct current password -> rotates tokens cleanly
      await tester.enterText(find.byKey(const Key('own_current_password_field')), 'CurrentPass1');
      await tester.ensureVisible(find.byKey(const Key('own_change_password_submit_button')));
      await tester.tap(find.byKey(const Key('own_change_password_submit_button')));
      await tester.pumpAndSettle();

      expect(await storage.getAccessToken(), 'rotated-access-99');
      expect(await storage.getRefreshToken(), 'rotated-refresh-99');
      expect(socket.connectedTokens.last, 'rotated-access-99');
    });
  });

  group('Phase 14.2 — Admin Password Change & Member Password Reset', () {
    testWidgets('Admin resets member password with confirmation and never sees existing password',
        (tester) async {
      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'admin-access', refreshToken: 'admin-refresh');
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository()..onFetchMe = () async => _sampleAdminUser;

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
          membersProvider.overrideWith((ref) async => _sampleMembersList),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      expect(container.read(authControllerProvider).isAdmin, isTrue);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const AdminPasswordManagementScreen(initialTabIndex: 1),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Zero-Visibility Password Reset'), findsOneWidget);
      expect(find.textContaining('Existing member passwords are never visible'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('admin_reset_temp_password_field')),
        'TempReset2026',
      );
      await tester.enterText(
        find.byKey(const Key('admin_reset_confirm_password_field')),
        'TempReset2026',
      );
      await tester.ensureVisible(find.byKey(const Key('admin_reset_submit_button')));
      await tester.tap(find.byKey(const Key('admin_reset_submit_button')));
      await tester.pumpAndSettle();

      // Confirm reset dialog
      expect(find.text('Reset Password for Nadia Rahman?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('confirm_admin_reset_button')));
      await tester.pumpAndSettle();

      expect(authRepo.lastAdminReset, isNotNull);
      expect(authRepo.lastAdminReset!.memberId, 'mem-nadia');
      expect(authRepo.lastAdminReset!.temporaryPassword, 'TempReset2026');
      expect(find.textContaining('Mandatory password change is now enforced'), findsOneWidget);
    });

    testWidgets('Non-Admin member is blocked from AdminPasswordManagementScreen', (tester) async {
      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'member-access', refreshToken: 'member-refresh');
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository()..onFetchMe = () async => _sampleMemberUser;

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const AdminPasswordManagementScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Admin access required'), findsOneWidget);
    });
  });

  group('Phase 14.2 — Logout Confirmation Dialog', () {
    testWidgets('Cancel preserves session; Confirm revokes session and clears secure tokens',
        (tester) async {
      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'live-access', refreshToken: 'live-refresh');
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository()..onFetchMe = () async => _sampleMemberUser;

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      expect(container.read(authControllerProvider).status, AuthStatus.authenticated);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: Scaffold(
              body: Builder(
                builder: (context) => Center(
                  child: ElevatedButton(
                    onPressed: () => showLogoutConfirmationDialog(context),
                    child: const Text('Open Logout'),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Open dialog and press Cancel
      await tester.tap(find.text('Open Logout'));
      await tester.pumpAndSettle();
      expect(find.text('Sign Out of HouseLedger?'), findsOneWidget);

      await tester.tap(find.byKey(const Key('logout_cancel_button')));
      await tester.pumpAndSettle();
      expect(container.read(authControllerProvider).status, AuthStatus.authenticated);
      expect(await storage.getAccessToken(), 'live-access');

      // Re-open dialog and press Confirm Sign Out
      await tester.tap(find.text('Open Logout'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('logout_confirm_button')));
      await tester.pumpAndSettle();

      expect(authRepo.lastLogoutRefreshToken, 'live-refresh');
      expect(container.read(authControllerProvider).status, AuthStatus.unauthenticated);
      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getRefreshToken(), isNull);
      expect(socket.disconnectCount, greaterThan(0));
    });
  });

  group('Phase 14.2 — Route Protection Verification', () {
    test('AppRoutes exposes Admin password management route with clean query builder', () {
      expect(AppRoutes.adminPasswordManagement, '/admin/password-management');
      expect(
        AppRoutes.adminPasswordManagementUri(tab: 1, memberId: 'mem-nadia'),
        '/admin/password-management?tab=1&memberId=mem-nadia',
      );
    });

    testWidgets('GoRouter redirects unauthenticated and mandatory-password-change states securely',
        (tester) async {
      final storage = _InMemoryTokenStorage();
      final socket = _FakeSocketService();
      final authRepo = _FakeAuthRepository()
        ..onLogin = (email, password) async => const AuthLoginResult(
              mustChangePassword: true,
              passwordChangeToken: 'restricted-route-token',
              user: AuthUserProfile(
                id: 'user-member',
                fullName: 'Nadia Rahman',
                email: 'nadia@household.com',
                phone: '',
                avatarColorIndex: 1,
                mustChangePassword: true,
                household: _sampleHousehold,
                membershipId: 'mem-nadia',
                role: 'MEMBER',
              ),
            );

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      final router = container.read(appRouterProvider);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp.router(
            theme: AppTheme.lightTheme,
            routerConfig: router,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Unauthenticated user attempting dashboard lands on LoginScreen
      expect(find.byType(LoginScreen), findsOneWidget);

      // Login with mustChangePassword=true redirects to MandatoryChangePasswordScreen
      await container.read(authControllerProvider.notifier).login(
            email: 'nadia@household.com',
            password: 'TempPassword1',
          );
      await tester.pumpAndSettle();
      expect(find.byType(MandatoryChangePasswordScreen), findsOneWidget);

      // Attempting to navigate directly to dashboard remains blocked on MandatoryChangePasswordScreen
      router.go(AppRoutes.dashboard);
      await tester.pumpAndSettle();
      expect(find.byType(MandatoryChangePasswordScreen), findsOneWidget);
    });
  });
}
