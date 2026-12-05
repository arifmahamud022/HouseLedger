import 'dart:async';
import 'dart:collection';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../config/app_config.dart';

enum SocketConnectionStatus {
  disconnected,
  connecting,
  connected,
  reconnecting,
  polling,
}

class RealtimeEvent {
  const RealtimeEvent({
    required this.eventId,
    required this.type,
    required this.householdId,
    required this.data,
  });

  final String eventId;
  final String type;
  final String householdId;
  final Map<String, dynamic> data;
}

/// Manages the JWT-authenticated Socket.IO lifecycle with reconnection fallback,
/// serverless auto-sync polling fallback (for Vercel deployments), canonical
/// Phase 13.9 & 13.11 event subscriptions, `session:sync` / `session:resync`
/// resynchronization, auth error surfacing, and bounded LRU event-ID deduplication.
class SocketService {
  io.Socket? _socket;
  Timer? _pollingTimer;
  int _consecutiveConnectErrors = 0;
  final _controller = StreamController<RealtimeEvent>.broadcast();
  final _statusController = StreamController<SocketConnectionStatus>.broadcast();
  final _authErrorController = StreamController<String>.broadcast();
  final _seenEventIds = Queue<String>();
  final _seenSet = <String>{};
  static const int _maxSeenCache = 200;
  static const Duration _pollingInterval = Duration(seconds: 20);

  SocketConnectionStatus _status = SocketConnectionStatus.disconnected;
  void Function()? _lastReconnectFallback;
  String? _lastAccessToken;
  String? _lastEventAt;
  bool _isPausedForBackground = false;
  bool _wasPollingBeforePause = false;

  Stream<RealtimeEvent> get events => _controller.stream;
  Stream<SocketConnectionStatus> get connectionStatus => _statusController.stream;
  Stream<String> get authErrors => _authErrorController.stream;
  SocketConnectionStatus get currentStatus => _status;
  bool get isConnected =>
      _status == SocketConnectionStatus.connected ||
      _status == SocketConnectionStatus.polling;

  static bool isServerlessHost(String url) {
    final host = Uri.tryParse(url)?.host.toLowerCase() ?? '';
    return host.endsWith('.vercel.app');
  }

  /// Canonical backend event names from `/backend/src/socket/socketEvents.js`.
  static const List<String> subscribedEvents = [
    'expense:created',
    'expense:updated',
    'expense:corrected',
    'deposit:created',
    'transaction:updated',
    'approval:created',
    'approval:approved',
    'approval:rejected',
    'member:updated',
    'combined_group:created',
    'combined_group:uncombined',
    'notification:created',
    'dashboard:refresh',
    'household:updated',
    'session:sync',
    'session:revoked',
  ];

  static const Set<String> _authErrorCodes = {
    'AUTHENTICATION_REQUIRED',
    'AUTHENTICATION_FAILED',
    'SESSION_INVALID',
    'PASSWORD_CHANGE_REQUIRED',
    'HOUSEHOLD_MEMBERSHIP_REQUIRED',
    'HOUSEHOLD_ACCESS_DENIED',
    'ACCOUNT_DEACTIVATED',
  };

  void _setStatus(SocketConnectionStatus next) {
    if (_status == next) return;
    _status = next;
    if (!_statusController.isClosed) {
      _statusController.add(next);
    }
  }

  void _startPollingFallback() {
    _pollingTimer?.cancel();
    _pollingTimer = Timer.periodic(_pollingInterval, (_) {
      _lastReconnectFallback?.call();
    });
    _setStatus(SocketConnectionStatus.polling);
  }

  void _stopPollingFallback() {
    _pollingTimer?.cancel();
    _pollingTimer = null;
  }

  void connect({required String accessToken, void Function()? onReconnectFallback}) {
    disconnect();
    _lastAccessToken = accessToken;
    _lastReconnectFallback = onReconnectFallback;
    _consecutiveConnectErrors = 0;
    _isPausedForBackground = false;
    _wasPollingBeforePause = false;

    // Vercel Serverless does not host persistent WebSockets; use clean periodic REST auto-sync
    // instead of spinning in an infinite reconnect error loop.
    if (isServerlessHost(AppConfig.socketUrl)) {
      _startPollingFallback();
      return;
    }

    _setStatus(SocketConnectionStatus.connecting);

    final socket = io.io(
      AppConfig.socketUrl,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .setAuth({
            'token': accessToken,
            if (_lastEventAt != null) 'lastSeenAt': _lastEventAt,
          })
          .enableReconnection()
          .setReconnectionDelay(2000)
          .setReconnectionDelayMax(15000)
          .disableAutoConnect()
          .build(),
    );

    socket.onConnect((dynamic _) {
      _consecutiveConnectErrors = 0;
      _stopPollingFallback();
      _setStatus(SocketConnectionStatus.connected);
    });

    socket.onDisconnect((dynamic _) {
      _setStatus(SocketConnectionStatus.disconnected);
    });

    socket.onReconnectAttempt((dynamic _) {
      if (_status != SocketConnectionStatus.polling) {
        _setStatus(SocketConnectionStatus.reconnecting);
      }
    });

    socket.onReconnect((dynamic _) {
      _consecutiveConnectErrors = 0;
      _stopPollingFallback();
      _setStatus(SocketConnectionStatus.connected);
      socket.emitWithAck(
        'session:resync',
        _lastEventAt != null ? {'lastSeenAt': _lastEventAt} : const <String, dynamic>{},
        ack: (dynamic response) {
          if (response is Map<dynamic, dynamic> && response['ok'] == false) {
            final errCode = response['error']?.toString() ?? 'SESSION_INVALID';
            if (!_authErrorController.isClosed) {
              _authErrorController.add(errCode);
            }
          }
        },
      );
      _lastReconnectFallback?.call();
    });

    socket.onConnectError((dynamic err) {
      final rawCode = err?.toString() ?? '';
      for (final code in _authErrorCodes) {
        if (rawCode.contains(code)) {
          if (!_authErrorController.isClosed) {
            _authErrorController.add(code);
          }
          _setStatus(SocketConnectionStatus.reconnecting);
          return;
        }
      }
      _consecutiveConnectErrors += 1;
      if (_consecutiveConnectErrors >= 3) {
        _startPollingFallback();
      } else {
        _setStatus(SocketConnectionStatus.reconnecting);
      }
    });

    for (final eventName in subscribedEvents) {
      socket.on(eventName, (dynamic raw) {
        handleIncomingEvent(eventName, raw);
      });
    }

    socket.connect();
    _socket = socket;
  }

  /// Reconnects the Socket.IO client using a freshly rotated JWT access token
  /// while preserving the existing reconnect fallback and deduplication cache.
  void updateAccessToken(String newAccessToken) {
    connect(
      accessToken: newAccessToken,
      onReconnectFallback: _lastReconnectFallback,
    );
  }

  /// Parses, deduplicates, and dispatches a canonical backend Socket.IO event envelope.
  /// Returns `true` if the event was emitted downstream, or `false` if malformed/duplicated.
  bool handleIncomingEvent(String eventName, dynamic raw) {
    if (raw is! Map<dynamic, dynamic>) return false;
    final map = Map<String, dynamic>.from(raw);
    final eventId = map['eventId']?.toString() ?? '';
    if (eventId.isNotEmpty && _isDuplicate(eventId)) {
      return false;
    }
    final emittedAt = map['emittedAt']?.toString();
    if (emittedAt != null && emittedAt.isNotEmpty) {
      _lastEventAt = emittedAt;
    }

    final resolvedType = map['type']?.toString() ?? eventName;
    final dataMap = map['data'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(map['data'] as Map<dynamic, dynamic>)
        : const <String, dynamic>{};

    if (resolvedType == 'session:sync') {
      if (dataMap['reason']?.toString() == 'RECONNECTED') {
        _lastReconnectFallback?.call();
      }
      return true;
    }

    if (!_controller.isClosed) {
      _controller.add(
        RealtimeEvent(
          eventId: eventId,
          type: resolvedType,
          householdId: map['householdId']?.toString() ?? '',
          data: dataMap,
        ),
      );
      return true;
    }
    return false;
  }

  bool _isDuplicate(String eventId) {
    if (_seenSet.contains(eventId)) return true;
    _seenSet.add(eventId);
    _seenEventIds.addLast(eventId);
    while (_seenEventIds.length > _maxSeenCache) {
      final oldest = _seenEventIds.removeFirst();
      _seenSet.remove(oldest);
    }
    return false;
  }

  /// Suspends periodic polling timers cleanly when iOS or Android backgrounds the app.
  void pauseForBackground() {
    if (_isPausedForBackground) return;
    _isPausedForBackground = true;
    _wasPollingBeforePause = _status == SocketConnectionStatus.polling;
    if (_wasPollingBeforePause) {
      _stopPollingFallback();
    }
  }

  /// Restores polling or Socket.IO connectivity and triggers an immediate resync
  /// when the app returns to the foreground on iOS or Android.
  void resumeFromForeground() {
    if (!_isPausedForBackground) return;
    _isPausedForBackground = false;

    if (_wasPollingBeforePause || isServerlessHost(AppConfig.socketUrl)) {
      _wasPollingBeforePause = false;
      _startPollingFallback();
      _lastReconnectFallback?.call();
      return;
    }

    if (_socket != null && !_socket!.connected) {
      _socket!.connect();
    } else if (_socket == null && _lastAccessToken != null && _lastAccessToken!.isNotEmpty) {
      connect(
        accessToken: _lastAccessToken!,
        onReconnectFallback: _lastReconnectFallback,
      );
    }
    _lastReconnectFallback?.call();
  }

  void disconnect() {
    _isPausedForBackground = false;
    _wasPollingBeforePause = false;
    _stopPollingFallback();
    _socket?.dispose();
    _socket = null;
    _setStatus(SocketConnectionStatus.disconnected);
  }

  void dispose() {
    disconnect();
    _controller.close();
    _statusController.close();
    _authErrorController.close();
  }
}
