import 'dart:async';
import 'package:dio/dio.dart';
import 'package:uuid/uuid.dart';
import '../config/app_config.dart';
import '../storage/token_storage.dart';
import 'api_endpoints.dart';

export 'api_endpoints.dart';

class ApiException implements Exception {
  const ApiException({
    required this.message,
    this.statusCode,
    this.code,
    this.fieldErrors = const {},
  });

  final String message;
  final int? statusCode;
  final String? code;
  final Map<String, String> fieldErrors;

  @override
  String toString() => message;
}

class PaginationMeta {
  const PaginationMeta({
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
  });

  final int page;
  final int limit;
  final int total;
  final int totalPages;

  bool get hasNextPage => page < totalPages;
  bool get hasPreviousPage => page > 1;

  factory PaginationMeta.fromJson(Map<String, dynamic>? json, {int fallbackCount = 0}) {
    if (json == null) {
      return PaginationMeta(
        page: 1,
        limit: fallbackCount > 0 ? fallbackCount : 20,
        total: fallbackCount,
        totalPages: fallbackCount > 0 ? 1 : 0,
      );
    }
    final page = (json['page'] as num?)?.toInt() ?? 1;
    final limit = (json['limit'] as num?)?.toInt() ?? 20;
    final total =
        (json['total'] as num?)?.toInt() ?? (json['totalItems'] as num?)?.toInt() ?? fallbackCount;
    final totalPages = (json['totalPages'] as num?)?.toInt() ??
        (limit > 0 ? ((total + limit - 1) ~/ limit) : 1);
    return PaginationMeta(
      page: page,
      limit: limit,
      total: total,
      totalPages: totalPages,
    );
  }
}

class PaginatedResult<T> {
  const PaginatedResult({
    required this.items,
    required this.meta,
  });

  final List<T> items;
  final PaginationMeta meta;
}

class ApiClient {
  ApiClient({
    required TokenStorage tokenStorage,
    VoidCallback? onSessionExpired,
    void Function(String newAccessToken)? onTokenRefreshed,
    void Function(String code, String message)? onSessionRevoked,
    Dio? dio,
    Dio? refreshDio,
  })  : _tokenStorage = tokenStorage,
        _onSessionExpired = onSessionExpired,
        _onTokenRefreshed = onTokenRefreshed,
        _onSessionRevoked = onSessionRevoked,
        _refreshDioOverride = refreshDio,
        _dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: AppConfig.apiBaseUrl,
                connectTimeout: AppConfig.connectTimeout,
                receiveTimeout: AppConfig.receiveTimeout,
                sendTimeout: AppConfig.sendTimeout,
                headers: const {
                  'Content-Type': 'application/json',
                  'Accept': 'application/json',
                },
              ),
            ) {
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: _onRequest,
        onError: _onError,
      ),
    );
  }

  static const Uuid _uuid = Uuid();

  final TokenStorage _tokenStorage;
  final void Function()? _onSessionExpired;
  final void Function(String newAccessToken)? _onTokenRefreshed;
  final void Function(String code, String message)? _onSessionRevoked;
  final Dio? _refreshDioOverride;
  final Dio _dio;
  Completer<bool>? _refreshCompleter;

  Dio get raw => _dio;

  Future<void> _onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    options.headers.putIfAbsent('X-Request-Id', () => _uuid.v4());

    if (options.path.contains(ApiEndpoints.changePassword)) {
      final restrictedToken = await _tokenStorage.getPasswordChangeToken();
      if (restrictedToken != null && restrictedToken.isNotEmpty) {
        options.headers['Authorization'] = 'Bearer $restrictedToken';
        options.extra['_restrictedPasswordChange'] = true;
        handler.next(options);
        return;
      }
    }

    final token = await _tokenStorage.getAccessToken();
    if (token != null && token.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $token';
    }
    handler.next(options);
  }

  void _notifySessionRevoked(String code, String message) {
    if (_onSessionRevoked != null) {
      _onSessionRevoked!(code, message);
    } else {
      _onSessionExpired?.call();
    }
  }

  Future<void> _onError(DioException err, ErrorInterceptorHandler handler) async {
    final status = err.response?.statusCode;
    final path = err.requestOptions.path;
    final alreadyRetried = err.requestOptions.extra['_retried'] == true;
    final isRestrictedFlow = err.requestOptions.extra['_restrictedPasswordChange'] == true;
    final errObj = (err.response?.data is Map<String, dynamic>)
        ? (err.response!.data as Map<String, dynamic>)['error'] as Map<String, dynamic>?
        : null;
    final errCode = errObj?['code']?.toString();
    final errMessage = errObj?['message']?.toString();

    if (status == 403 &&
        !path.contains(ApiEndpoints.login) &&
        (errCode == 'PASSWORD_CHANGE_REQUIRED' || errCode == 'ACCOUNT_DEACTIVATED')) {
      await _tokenStorage.clearTokens();
      _notifySessionRevoked(
        errCode!,
        errMessage ??
            (errCode == 'ACCOUNT_DEACTIVATED'
                ? 'Your account has been deactivated. Please contact your household admin.'
                : 'A password change is required. Please sign in again.'),
      );
      return handler.next(err);
    }

    if (status == 401 &&
        !alreadyRetried &&
        !isRestrictedFlow &&
        !path.contains(ApiEndpoints.login) &&
        !path.contains(ApiEndpoints.refresh)) {
      final refreshed = await _refreshTokens();
      if (refreshed) {
        final newToken = await _tokenStorage.getAccessToken();
        final retryOpts = err.requestOptions;
        retryOpts.extra['_retried'] = true;
        retryOpts.headers['Authorization'] = 'Bearer $newToken';
        try {
          final response = await _dio.fetch<dynamic>(retryOpts);
          return handler.resolve(response);
        } catch (retryErr) {
          return handler.next(retryErr is DioException ? retryErr : err);
        }
      } else {
        await _tokenStorage.clearTokens();
        _notifySessionRevoked(
          'SESSION_EXPIRED',
          'Your session expired. Please sign in again.',
        );
      }
    }

    handler.next(err);
  }

  Future<bool> _refreshTokens() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    _refreshCompleter = Completer<bool>();
    try {
      final refreshToken = await _tokenStorage.getRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) {
        _refreshCompleter!.complete(false);
        return false;
      }

      final refreshDio = _refreshDioOverride ??
          Dio(
            BaseOptions(
              baseUrl: _dio.options.baseUrl.isNotEmpty
                  ? _dio.options.baseUrl
                  : AppConfig.apiBaseUrl,
              connectTimeout: AppConfig.connectTimeout,
              receiveTimeout: AppConfig.receiveTimeout,
              sendTimeout: AppConfig.sendTimeout,
              headers: const {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
            ),
          );
      final res = await refreshDio.post<Map<String, dynamic>>(
        ApiEndpoints.refresh,
        data: {
          'refreshToken': refreshToken,
          'deviceInfo': 'flutter-mobile',
        },
        options: Options(headers: {'X-Request-Id': _uuid.v4()}),
      );
      final data = res.data?['data'] as Map<String, dynamic>?;
      final newAccess = data?['accessToken'] as String?;
      final newRefresh = data?['refreshToken'] as String?;

      if (newAccess != null &&
          newAccess.isNotEmpty &&
          newRefresh != null &&
          newRefresh.isNotEmpty) {
        await _tokenStorage.saveTokens(accessToken: newAccess, refreshToken: newRefresh);
        _onTokenRefreshed?.call(newAccess);
        _refreshCompleter!.complete(true);
        return true;
      }

      _refreshCompleter!.complete(false);
      return false;
    } catch (_) {
      _refreshCompleter!.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }

  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    required T Function(dynamic data) parser,
  }) async {
    try {
      final response = await _dio.get<Map<String, dynamic>>(path, queryParameters: queryParameters);
      return parser(response.data?['data']);
    } on DioException catch (e) {
      throw _mapException(e);
    }
  }

  Map<String, dynamic>? _unwrapPaginationMeta(dynamic candidate) {
    if (candidate is! Map<dynamic, dynamic>) return null;
    final map = Map<String, dynamic>.from(candidate);
    if (map['pagination'] is Map<dynamic, dynamic>) {
      return Map<String, dynamic>.from(map['pagination'] as Map<dynamic, dynamic>);
    }
    return map;
  }

  Future<PaginatedResult<T>> getPaginated<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    required T Function(Map<String, dynamic> json) itemParser,
    String? listKey,
  }) async {
    try {
      final response = await _dio.get<Map<String, dynamic>>(path, queryParameters: queryParameters);
      final body = response.data ?? const <String, dynamic>{};
      final rawData = body['data'];

      final List<dynamic> rawList;
      Map<String, dynamic>? rawMeta;

      if (rawData is List<dynamic>) {
        rawList = rawData;
        rawMeta = _unwrapPaginationMeta(body['meta'] ?? body['pagination']);
      } else if (rawData is Map<String, dynamic>) {
        final dynamic nestedList = listKey != null ? rawData[listKey] : rawData['items'];
        rawList = nestedList is List<dynamic> ? nestedList : const [];
        rawMeta = _unwrapPaginationMeta(rawData['meta'] ?? rawData['pagination'] ?? body['meta']);
      } else {
        rawList = const [];
      }

      final items = rawList
          .whereType<Map<String, dynamic>>()
          .map(itemParser)
          .toList(growable: false);
      final meta = PaginationMeta.fromJson(rawMeta, fallbackCount: items.length);
      return PaginatedResult<T>(items: items, meta: meta);
    } on DioException catch (e) {
      throw _mapException(e);
    }
  }

  Future<T> post<T>(
    String path, {
    Object? data,
    String? idempotencyKey,
    required T Function(dynamic data) parser,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        path,
        data: data,
        options: idempotencyKey != null
            ? Options(headers: {'Idempotency-Key': idempotencyKey})
            : null,
      );
      return parser(response.data?['data']);
    } on DioException catch (e) {
      throw _mapException(e);
    }
  }

  Future<T> patch<T>(
    String path, {
    Object? data,
    required T Function(dynamic data) parser,
  }) async {
    try {
      final response = await _dio.patch<Map<String, dynamic>>(path, data: data);
      return parser(response.data?['data']);
    } on DioException catch (e) {
      throw _mapException(e);
    }
  }

  Future<T> put<T>(
    String path, {
    Object? data,
    required T Function(dynamic data) parser,
  }) async {
    try {
      final response = await _dio.put<Map<String, dynamic>>(path, data: data);
      return parser(response.data?['data']);
    } on DioException catch (e) {
      throw _mapException(e);
    }
  }

  Future<T> delete<T>(
    String path, {
    Object? data,
    required T Function(dynamic data) parser,
  }) async {
    try {
      final response = await _dio.delete<Map<String, dynamic>>(path, data: data);
      return parser(response.data?['data']);
    } on DioException catch (e) {
      throw _mapException(e);
    }
  }

  ApiException _mapException(DioException e) {
    final statusCode = e.response?.statusCode;
    final data = e.response?.data;
    if (data is Map<String, dynamic> && data['error'] is Map<String, dynamic>) {
      final err = data['error'] as Map<String, dynamic>;
      final details = err['details'] as List<dynamic>? ?? const [];
      final fieldErrors = <String, String>{};
      for (final item in details) {
        if (item is Map<String, dynamic> && item['field'] != null && item['message'] != null) {
          final rawField = item['field'].toString();
          final msg = item['message'].toString();
          fieldErrors[rawField] = msg;
          // Also index stripped field key (e.g., "body.currentPassword" -> "currentPassword")
          for (final prefix in const ['body.', 'query.', 'params.']) {
            if (rawField.startsWith(prefix)) {
              fieldErrors[rawField.substring(prefix.length)] = msg;
              break;
            }
          }
        }
      }
      return ApiException(
        message: err['message']?.toString() ?? 'Request failed',
        statusCode: statusCode,
        code: err['code']?.toString(),
        fieldErrors: fieldErrors,
      );
    }

    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.sendTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.connectionError) {
      return const ApiException(
        message: 'Unable to reach server. Please check your internet connection.',
        code: 'NETWORK_ERROR',
      );
    }

    if (e.type == DioExceptionType.cancel) {
      return const ApiException(
        message: 'Request was cancelled.',
        code: 'REQUEST_CANCELLED',
      );
    }

    if (statusCode != null) {
      if (statusCode == 401) {
        return const ApiException(
          message: 'Your session has expired. Please sign in again.',
          statusCode: 401,
          code: 'UNAUTHORIZED',
        );
      }
      if (statusCode == 403) {
        return const ApiException(
          message: 'You do not have permission to perform this action.',
          statusCode: 403,
          code: 'FORBIDDEN',
        );
      }
      if (statusCode == 404) {
        return const ApiException(
          message: 'The requested record could not be found.',
          statusCode: 404,
          code: 'NOT_FOUND',
        );
      }
      if (statusCode == 429) {
        return const ApiException(
          message: 'Too many requests. Please wait a moment and try again.',
          statusCode: 429,
          code: 'RATE_LIMITED',
        );
      }
      if (statusCode >= 500) {
        return ApiException(
          message: 'The server encountered an unexpected error. Please try again shortly.',
          statusCode: statusCode,
          code: 'SERVER_ERROR',
        );
      }
    }

    return ApiException(
      message: 'Unexpected network error. Please try again.',
      statusCode: statusCode,
      code: 'UNKNOWN_ERROR',
    );
  }
}

typedef VoidCallback = void Function();
