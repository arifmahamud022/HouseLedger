import 'package:flutter/foundation.dart';

/// Supported deployment environments for the HouseLedger Flutter client.
enum AppEnvironment {
  development,
  staging,
  production;

  static AppEnvironment fromName(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'prod':
      case 'production':
        return AppEnvironment.production;
      case 'stage':
      case 'staging':
        return AppEnvironment.staging;
      case 'dev':
      case 'development':
      default:
        return AppEnvironment.development;
    }
  }
}

/// Environment-specific runtime configuration injected via `--dart-define`.
///
/// Examples:
/// - Local Android emulator / iOS simulator (development):
///   `flutter run --dart-define=APP_ENV=development`
/// - Production (default — Vercel + MongoDB Atlas HTTPS backend):
///   `flutter run --dart-define=APP_ENV=production --dart-define=API_BASE_URL=https://house-ledger-weld.vercel.app/api/v1 --dart-define=SOCKET_URL=https://house-ledger-weld.vercel.app`
///
/// SECURITY: Never hardcode backend secrets, JWT keys, or database URIs in Flutter.
class AppConfig {
  const AppConfig._();

  static const String _envRaw = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'production',
  );

  static const String _apiBaseUrlOverride = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  static const String _socketUrlOverride = String.fromEnvironment(
    'SOCKET_URL',
    defaultValue: '',
  );

  static AppEnvironment get environment => AppEnvironment.fromName(_envRaw);

  static bool get isDevelopment => environment == AppEnvironment.development;
  static bool get isStaging => environment == AppEnvironment.staging;
  static bool get isProduction => environment == AppEnvironment.production;
  static bool get enableNetworkLogging => !isProduction;

  /// Resolves the local development loopback host per platform:
  /// Android emulator uses `10.0.2.2`, whereas iOS Simulator & desktop use `127.0.0.1`.
  @visibleForTesting
  static String developmentLoopbackHostFor(
    TargetPlatform platform, {
    bool isWeb = false,
  }) {
    if (!isWeb && platform == TargetPlatform.android) {
      return '10.0.2.2';
    }
    return '127.0.0.1';
  }

  static String get _developmentLoopbackHost =>
      developmentLoopbackHostFor(defaultTargetPlatform, isWeb: kIsWeb);

  static String get apiBaseUrl {
    if (_apiBaseUrlOverride.isNotEmpty) {
      return _trimTrailingSlash(_apiBaseUrlOverride);
    }
    switch (environment) {
      case AppEnvironment.development:
        return 'http://$_developmentLoopbackHost:5000/api/v1';
      case AppEnvironment.staging:
        return 'https://house-ledger-weld.vercel.app/api/v1';
      case AppEnvironment.production:
        return 'https://house-ledger-weld.vercel.app/api/v1';
    }
  }

  static String get socketUrl {
    if (_socketUrlOverride.isNotEmpty) {
      return _trimTrailingSlash(_socketUrlOverride);
    }
    switch (environment) {
      case AppEnvironment.development:
        return 'http://$_developmentLoopbackHost:5000';
      case AppEnvironment.staging:
        return 'https://house-ledger-weld.vercel.app';
      case AppEnvironment.production:
        return 'https://house-ledger-weld.vercel.app';
    }
  }

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 20);
  static const Duration sendTimeout = Duration(seconds: 15);

  /// Verifies that production release builds strictly use HTTPS for API and Socket.IO endpoints.
  static bool get isSecureProductionTransport {
    if (!isProduction) return true;
    return apiBaseUrl.startsWith('https://') && socketUrl.startsWith('https://');
  }

  /// Throws a [StateError] at startup if a production build is misconfigured with cleartext HTTP.
  static void assertValidConfiguration() {
    if (isProduction && !isSecureProductionTransport) {
      throw StateError(
        'Production builds require HTTPS for API_BASE_URL and SOCKET_URL.',
      );
    }
  }

  static String _trimTrailingSlash(String url) {
    return url.endsWith('/') ? url.substring(0, url.length - 1) : url;
  }
}
