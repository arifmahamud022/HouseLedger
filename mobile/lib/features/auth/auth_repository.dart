import '../../core/network/api_client.dart';
import '../shared/models/ledger_models.dart';

/// Typed login response returned by `/auth/login`.
class AuthLoginResult {
  const AuthLoginResult({
    required this.mustChangePassword,
    required this.user,
    this.passwordChangeToken,
    this.accessToken,
    this.refreshToken,
  });

  final bool mustChangePassword;
  final String? passwordChangeToken;
  final String? accessToken;
  final String? refreshToken;
  final AuthUserProfile user;
}

/// Typed password update response returned by `/auth/change-password`.
class PasswordChangeResult {
  const PasswordChangeResult({
    required this.accessToken,
    required this.refreshToken,
    this.user,
  });

  final String accessToken;
  final String refreshToken;
  final AuthUserProfile? user;
}

/// Standardized outcome object for controller-driven auth actions.
class AuthActionResult {
  const AuthActionResult({
    required this.success,
    this.errorMessage,
    this.fieldErrors = const {},
  });

  const AuthActionResult.ok()
      : success = true,
        errorMessage = null,
        fieldErrors = const {};

  const AuthActionResult.failure(
    String message, {
    this.fieldErrors = const {},
  })  : success = false,
        errorMessage = message;

  final bool success;
  final String? errorMessage;
  final Map<String, String> fieldErrors;
}

/// Dedicated Authentication Repository encapsulating all auth & password API calls.
///
/// Permanent auth rules:
/// - Only Email/Username and Password login is supported.
/// - No public registration, Google OAuth, social login, or forgot-password endpoints.
class AuthRepository {
  AuthRepository(this._api);

  final ApiClient _api;

  Future<AuthLoginResult> login({
    required String email,
    required String password,
    String deviceInfo = 'flutter-mobile',
  }) =>
      _api.post(
        ApiEndpoints.login,
        data: {
          'email': email.trim().toLowerCase(),
          'password': password,
          'deviceInfo': deviceInfo,
        },
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          return AuthLoginResult(
            mustChangePassword: map['mustChangePassword'] == true,
            passwordChangeToken: map['passwordChangeToken']?.toString(),
            accessToken: map['accessToken']?.toString(),
            refreshToken: map['refreshToken']?.toString(),
            user: AuthUserProfile.fromJson(
              Map<String, dynamic>.from(map['user'] as Map<dynamic, dynamic>),
            ),
          );
        },
      );

  Future<AuthUserProfile> fetchMe() => _api.get(
        ApiEndpoints.me,
        parser: (data) => AuthUserProfile.fromJson(
          Map<String, dynamic>.from(data as Map<dynamic, dynamic>),
        ),
      );

  Future<void> logout(String? refreshToken) => _api.post(
        ApiEndpoints.logout,
        data: refreshToken != null && refreshToken.isNotEmpty
            ? {'refreshToken': refreshToken}
            : const <String, dynamic>{},
        parser: (_) {},
      );

  Future<PasswordChangeResult> changePassword({
    required String currentPassword,
    required String newPassword,
    required String confirmPassword,
    String deviceInfo = 'flutter-mobile',
  }) =>
      _api.put(
        ApiEndpoints.changePassword,
        data: {
          'currentPassword': currentPassword,
          'newPassword': newPassword,
          'confirmPassword': confirmPassword,
          'deviceInfo': deviceInfo,
        },
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          return PasswordChangeResult(
            accessToken: map['accessToken'].toString(),
            refreshToken: map['refreshToken'].toString(),
            user: map['user'] is Map<dynamic, dynamic>
                ? AuthUserProfile.fromJson(
                    Map<String, dynamic>.from(map['user'] as Map<dynamic, dynamic>),
                  )
                : null,
          );
        },
      );

  /// Admin-only member temporary password reset.
  /// Never exposes or returns the member's previous password and enforces
  /// mandatory password change on the member's next login.
  Future<void> resetMemberPassword({
    required String memberId,
    required String temporaryPassword,
  }) =>
      _api.post(
        ApiEndpoints.memberResetPassword(memberId),
        data: {'temporaryPassword': temporaryPassword},
        parser: (_) {},
      );
}
