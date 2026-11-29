import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class TokenStorage {
  TokenStorage({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
              iOptions: IOSOptions(
                accessibility: KeychainAccessibility.first_unlock_this_device,
              ),
            );

  final FlutterSecureStorage _storage;

  static const _keyAccessToken = 'hl_access_token';
  static const _keyRefreshToken = 'hl_refresh_token';
  static const _keyPasswordChangeToken = 'hl_password_change_token';

  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    await Future.wait([
      _storage.write(key: _keyAccessToken, value: accessToken),
      _storage.write(key: _keyRefreshToken, value: refreshToken),
      _storage.delete(key: _keyPasswordChangeToken),
    ]);
  }

  Future<void> savePasswordChangeToken(String token) async {
    await Future.wait([
      _storage.delete(key: _keyAccessToken),
      _storage.delete(key: _keyRefreshToken),
      _storage.write(key: _keyPasswordChangeToken, value: token),
    ]);
  }

  Future<String?> getAccessToken() => _storage.read(key: _keyAccessToken);

  Future<String?> getRefreshToken() => _storage.read(key: _keyRefreshToken);

  Future<String?> getPasswordChangeToken() => _storage.read(key: _keyPasswordChangeToken);

  Future<bool> hasSessionTokens() async {
    final results = await Future.wait([
      getAccessToken(),
      getRefreshToken(),
    ]);
    final access = results[0];
    final refresh = results[1];
    return access != null && access.isNotEmpty && refresh != null && refresh.isNotEmpty;
  }

  Future<bool> hasPasswordChangeToken() async {
    final token = await getPasswordChangeToken();
    return token != null && token.isNotEmpty;
  }

  Future<void> clearPasswordChangeToken() => _storage.delete(key: _keyPasswordChangeToken);

  Future<void> clearTokens() async {
    await Future.wait([
      _storage.delete(key: _keyAccessToken),
      _storage.delete(key: _keyRefreshToken),
      _storage.delete(key: _keyPasswordChangeToken),
    ]);
  }
}
