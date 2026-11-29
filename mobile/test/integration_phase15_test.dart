import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/storage/token_storage.dart';
import 'package:houseledger_mobile/features/auth/auth_repository.dart';
import 'package:houseledger_mobile/features/shared/models/ledger_models.dart';
import 'package:houseledger_mobile/features/shared/repositories/houseledger_repository.dart';

class _InMemoryTokenStorage extends TokenStorage {
  _InMemoryTokenStorage({
    String? accessToken,
    String? refreshToken,
    String? passwordChangeToken,
  })  : _access = accessToken,
        _refresh = refreshToken,
        _passwordChange = passwordChangeToken;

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

typedef _StubHandler = ({int statusCode, Map<String, dynamic> body}) Function(
  RequestOptions options,
);

class _StubHttpClientAdapter implements HttpClientAdapter {
  _StubHttpClientAdapter(this.handler);

  final _StubHandler handler;
  final List<RequestOptions> capturedRequests = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    capturedRequests.add(options);
    final res = handler(options);
    return ResponseBody.fromString(
      jsonEncode(res.body),
      res.statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

Dio _buildStubDio(_StubHttpClientAdapter adapter) {
  final dio = Dio(
    BaseOptions(
      baseUrl: 'http://127.0.0.1:5000/api/v1',
      headers: const <String, dynamic>{
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
    ),
  );
  dio.httpClientAdapter = adapter;
  return dio;
}

void main() {
  group('Phase 15 — ApiClient Auth, Refresh Rotation, Pagination & Error Mapping', () {
    test('attaches X-Request-Id, silently refreshes on 401, triggers onTokenRefreshed, and retries once', () async {
      final storage = _InMemoryTokenStorage(
        accessToken: 'expired-access-jwt',
        refreshToken: 'valid-refresh-jwt-1',
      );
      final refreshedTokens = <String>[];

      final mainAdapter = _StubHttpClientAdapter((options) {
        final authHeader = options.headers['Authorization']?.toString() ?? '';
        if (options.path == ApiEndpoints.me) {
          if (authHeader == 'Bearer expired-access-jwt') {
            return (
              statusCode: 401,
              body: <String, dynamic>{
                'success': false,
                'error': <String, dynamic>{
                  'code': 'AUTHENTICATION_ERROR',
                  'message': 'Access token expired',
                },
              },
            );
          }
          if (authHeader == 'Bearer fresh-access-jwt-2') {
            return (
              statusCode: 200,
              body: <String, dynamic>{
                'success': true,
                'data': <String, dynamic>{
                  'id': 'u-admin',
                  'fullName': 'Admin Rafi',
                  'email': 'admin@houseledger.app',
                  'phone': '+8801700000001',
                  'avatarColorIndex': 0,
                  'mustChangePassword': false,
                  'household': <String, dynamic>{
                    'id': 'hh-1',
                    'name': 'HouseLedger Villa',
                    'currencyCode': 'BDT',
                    'currencySymbol': '৳',
                    'inviteCode': 'HL-PHASE15',
                  },
                  'membership': <String, dynamic>{
                    'id': 'm-admin',
                    'role': 'ADMIN',
                    'isActive': true,
                    'joiningDate': '2026-01-01',
                    'currentBalancePaisa': 35000,
                    'activeCombinedGroupId': 'cg-1',
                  },
                },
              },
            );
          }
        }
        return (statusCode: 404, body: <String, dynamic>{'success': false});
      });

      final refreshAdapter = _StubHttpClientAdapter((options) {
        expect(options.path, ApiEndpoints.refresh);
        final payload = Map<String, dynamic>.from(options.data as Map<dynamic, dynamic>);
        expect(payload['refreshToken'], 'valid-refresh-jwt-1');
        expect(payload['deviceInfo'], 'flutter-mobile');
        return (
          statusCode: 200,
          body: <String, dynamic>{
            'success': true,
            'data': <String, dynamic>{
              'mustChangePassword': false,
              'accessToken': 'fresh-access-jwt-2',
              'refreshToken': 'fresh-refresh-jwt-2',
            },
          },
        );
      });

      final apiClient = ApiClient(
        tokenStorage: storage,
        onTokenRefreshed: refreshedTokens.add,
        dio: _buildStubDio(mainAdapter),
        refreshDio: _buildStubDio(refreshAdapter),
      );

      final authRepo = AuthRepository(apiClient);
      final profile = await authRepo.fetchMe();

      expect(profile.id, 'u-admin');
      expect(profile.isAdmin, isTrue);
      expect(profile.activeCombinedGroupId, 'cg-1');
      expect(refreshedTokens, <String>['fresh-access-jwt-2']);
      expect(await storage.getAccessToken(), 'fresh-access-jwt-2');
      expect(await storage.getRefreshToken(), 'fresh-refresh-jwt-2');
      expect(mainAdapter.capturedRequests.length, 2);
      expect(mainAdapter.capturedRequests.first.headers['X-Request-Id'], isNotEmpty);
    });

    test('handles 403 ACCOUNT_DEACTIVATED by clearing tokens and notifying onSessionRevoked', () async {
      final storage = _InMemoryTokenStorage(
        accessToken: 'active-jwt',
        refreshToken: 'active-refresh',
      );
      String? revokedCode;
      String? revokedMessage;

      final adapter = _StubHttpClientAdapter((options) {
        return (
          statusCode: 403,
          body: <String, dynamic>{
            'success': false,
            'error': <String, dynamic>{
              'code': 'ACCOUNT_DEACTIVATED',
              'message': 'Your household membership has been deactivated.',
            },
          },
        );
      });

      final apiClient = ApiClient(
        tokenStorage: storage,
        onSessionRevoked: (code, msg) {
          revokedCode = code;
          revokedMessage = msg;
        },
        dio: _buildStubDio(adapter),
      );

      await expectLater(
        () => AuthRepository(apiClient).fetchMe(),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'statusCode', 403)
              .having((e) => e.code, 'code', 'ACCOUNT_DEACTIVATED'),
        ),
      );

      expect(revokedCode, 'ACCOUNT_DEACTIVATED');
      expect(revokedMessage, contains('deactivated'));
      expect(await storage.getAccessToken(), isNull);
      expect(await storage.getRefreshToken(), isNull);
    });

    test('uses restricted passwordChangeToken for PUT /auth/change-password and maps Zod body.* fieldErrors', () async {
      final storage = _InMemoryTokenStorage(passwordChangeToken: 'restricted-pwd-jwt');
      final adapter = _StubHttpClientAdapter((options) {
        expect(options.headers['Authorization'], 'Bearer restricted-pwd-jwt');
        final data = Map<String, dynamic>.from(options.data as Map<dynamic, dynamic>);
        expect(data['deviceInfo'], 'flutter-mobile');
        return (
          statusCode: 400,
          body: <String, dynamic>{
            'success': false,
            'error': <String, dynamic>{
              'code': 'VALIDATION_ERROR',
              'message': 'Current password is incorrect',
              'details': <Map<String, dynamic>>[
                <String, dynamic>{
                  'field': 'body.currentPassword',
                  'message': 'Current password is incorrect',
                },
              ],
            },
          },
        );
      });

      final apiClient = ApiClient(
        tokenStorage: storage,
        dio: _buildStubDio(adapter),
      );

      try {
        await AuthRepository(apiClient).changePassword(
          currentPassword: 'WrongPassword#1',
          newPassword: 'NewPassword#2026',
          confirmPassword: 'NewPassword#2026',
        );
        fail('Expected ApiException');
      } on ApiException catch (err) {
        expect(err.statusCode, 400);
        expect(err.fieldErrors['body.currentPassword'], 'Current password is incorrect');
        expect(err.fieldErrors['currentPassword'], 'Current password is incorrect');
      }
    });

    test('getPaginated unwraps backend nested meta.pagination envelope accurately', () async {
      final storage = _InMemoryTokenStorage(accessToken: 'valid-jwt');
      final adapter = _StubHttpClientAdapter((options) {
        return (
          statusCode: 200,
          body: <String, dynamic>{
            'success': true,
            'data': <Map<String, dynamic>>[
              <String, dynamic>{
                '_id': 'tx-1',
                'type': 'EXPENSE',
                'status': 'ACTIVE',
                'title': 'Weekly Bazaar',
                'description': 'Groceries',
                'amountPaisa': 90000,
                'effectiveDate': '2026-01-15',
                'paidByMemberId': 'm-b',
                'paidByName': 'Bilal Hasan',
                'createdByUserId': 'u-a',
                'createdByName': 'Ayesha Rahman',
                'shares': <Map<String, dynamic>>[
                  <String, dynamic>{'memberId': 'm-admin', 'memberName': 'Admin Rafi', 'sharePaisa': 30000},
                  <String, dynamic>{'memberId': 'm-a', 'memberName': 'Ayesha Rahman', 'sharePaisa': 30000},
                  <String, dynamic>{'memberId': 'm-b', 'memberName': 'Bilal Hasan', 'sharePaisa': 30000},
                ],
                'revisionCount': 0,
              },
            ],
            'meta': <String, dynamic>{
              'pagination': <String, dynamic>{
                'page': 2,
                'limit': 20,
                'total': 45,
                'totalPages': 3,
              },
            },
          },
        );
      });

      final apiClient = ApiClient(
        tokenStorage: storage,
        dio: _buildStubDio(adapter),
      );

      final result = await apiClient.getPaginated<TransactionModel>(
        ApiEndpoints.transactions,
        itemParser: TransactionModel.fromJson,
      );

      expect(result.items.length, 1);
      expect(result.items.first.id, 'tx-1');
      expect(result.items.first.createdByName, 'Ayesha Rahman');
      expect(result.items.first.paidByName, 'Bilal Hasan');
      expect(result.meta.page, 2);
      expect(result.meta.limit, 20);
      expect(result.meta.total, 45);
      expect(result.meta.totalPages, 3);
      expect(result.meta.hasNextPage, isTrue);
      expect(result.meta.hasPreviousPage, isTrue);
    });

    test('HouseLedgerRepository sends Idempotency-Key on approval & financial mutations and parses viewerEligibility', () async {
      final storage = _InMemoryTokenStorage(accessToken: 'valid-jwt');
      final adapter = _StubHttpClientAdapter((options) {
        if (options.path == ApiEndpoints.transactionById('tx-1')) {
          return (
            statusCode: 200,
            body: <String, dynamic>{
              'success': true,
              'data': <String, dynamic>{
                'transaction': <String, dynamic>{
                  '_id': 'tx-1',
                  'type': 'EXPENSE',
                  'status': 'ACTIVE',
                  'title': 'Weekly Bazaar',
                  'amountPaisa': 90000,
                  'effectiveDate': '2026-01-15',
                  'paidByMemberId': 'm-b',
                  'paidByName': 'Bilal Hasan',
                  'createdByUserId': 'u-a',
                  'createdByName': 'Ayesha Rahman',
                  'shares': const <Map<String, dynamic>>[],
                  'revisionCount': 0,
                },
                'approvalRequests': <Map<String, dynamic>>[
                  <String, dynamic>{
                    '_id': 'req-1',
                    'transactionId': 'tx-1',
                    'requestType': 'EDIT',
                    'status': 'PENDING',
                    'reason': 'Corrected receipt amount',
                    'requesterUserId': 'u-a',
                    'requesterName': 'Ayesha Rahman',
                    'originalCreatorUserId': 'u-a',
                    'originalCreatorName': 'Ayesha Rahman',
                    'originalSnapshot': <String, dynamic>{'amountPaisa': 90000},
                    'proposedChanges': <String, dynamic>{'amountPaisa': 120000},
                    'viewerEligibility': <String, dynamic>{
                      'eligible': true,
                      'reason': null,
                    },
                  },
                ],
              },
            },
          );
        }
        return (
          statusCode: 200,
          body: <String, dynamic>{'success': true, 'data': <String, dynamic>{}},
        );
      });

      final repo = HouseLedgerRepository(
        ApiClient(tokenStorage: storage, dio: _buildStubDio(adapter)),
      );

      final details = await repo.fetchTransactionDetails('tx-1');
      expect(details.requests.length, 1);
      expect(details.requests.first.canViewerDecide, isTrue);

      await repo.approveRequest('req-1', decisionNote: 'Verified');
      final approveReq = adapter.capturedRequests.last;
      expect(approveReq.headers['Idempotency-Key'], isNotEmpty);
    });
  });

  group('Phase 15 — SocketService Event Handling, Deduplication & Reconnect Resync', () {
    test('subscribes to all 16 canonical backend events, deduplicates by eventId, and handles session:sync RECONNECTED', () async {
      expect(SocketService.subscribedEvents, contains('session:sync'));
      expect(SocketService.subscribedEvents, contains('combined_group:created'));
      expect(SocketService.subscribedEvents, contains('combined_group:uncombined'));
      expect(SocketService.subscribedEvents, contains('expense:corrected'));
      expect(SocketService.subscribedEvents.length, 16);

      final socket = SocketService();
      final received = <RealtimeEvent>[];
      final sub = socket.events.listen(received.add);

      // 1. Standard event emits once; duplicate eventId is dropped
      final firstAccepted = socket.handleIncomingEvent('expense:created', <String, dynamic>{
        'eventId': 'evt-1001',
        'type': 'expense:created',
        'householdId': 'hh-1',
        'emittedAt': '2026-01-15T10:00:00.000Z',
        'data': <String, dynamic>{'transactionId': 'tx-1'},
      });
      final duplicateAccepted = socket.handleIncomingEvent('expense:created', <String, dynamic>{
        'eventId': 'evt-1001',
        'type': 'expense:created',
        'householdId': 'hh-1',
        'emittedAt': '2026-01-15T10:00:00.000Z',
        'data': <String, dynamic>{'transactionId': 'tx-1'},
      });

      // 2. session:sync does not spam downstream event stream
      final syncAccepted = socket.handleIncomingEvent('session:sync', <String, dynamic>{
        'eventId': 'evt-sync-1',
        'type': 'session:sync',
        'householdId': 'hh-1',
        'emittedAt': '2026-01-15T10:05:00.000Z',
        'data': <String, dynamic>{'reason': 'CONNECTED', 'refreshRequired': true},
      });

      await Future<void>.delayed(Duration.zero);

      expect(firstAccepted, isTrue);
      expect(duplicateAccepted, isFalse);
      expect(syncAccepted, isTrue);
      expect(received.length, 1);
      expect(received.first.type, 'expense:created');
      expect(received.first.eventId, 'evt-1001');

      await sub.cancel();
      socket.dispose();
    });
  });

  group('Phase 15 — Backend-to-Flutter Ledger Model Contract Verification', () {
    test('parses HouseholdDashboardData with Combined Groups, DisplayBalances, and MonthlyNetTransfers', () {
      final dashboard = HouseholdDashboardData.fromJson(<String, dynamic>{
        'household': <String, dynamic>{
          'id': 'hh-1',
          'name': 'HouseLedger Villa',
          'currencyCode': 'BDT',
          'currencySymbol': '৳',
        },
        'selectedMonth': '2026-01',
        'financialSummary': <String, dynamic>{
          'totalDepositsPaisa': 150000,
          'totalExpensesPaisa': 120000,
          'totalHouseholdBalancePaisa': 30000,
          'activeMembersCount': 4,
          'totalMembersCount': 4,
          'memberSummaries': <Map<String, dynamic>>[
            <String, dynamic>{
              'memberId': 'm-a',
              'displayName': 'Ayesha Rahman',
              'role': 'MEMBER',
              'isActive': true,
              'joiningDate': '2026-01-01',
              'totalDepositsPaisa': 150000,
              'totalExpenseSharePaisa': 40000,
              'netSettlementTransferPaisa': -75000,
              'currentBalancePaisa': 35000,
            },
          ],
        },
        'displayBalances': <Map<String, dynamic>>[
          <String, dynamic>{
            'entityType': 'COMBINED_GROUP',
            'id': 'cg-1',
            'name': 'Ayesha & Bilal',
            'memberCount': 2,
            'memberIds': <String>['m-a', 'm-b'],
            'totalDepositsPaisa': 150000,
            'totalExpenseSharePaisa': 80000,
            'currentBalancePaisa': 70000,
          },
        ],
        'currentMonthReport': <String, dynamic>{
          'yearMonth': '2026-01',
          'openingBalancePaisa': 0,
          'monthlyDepositsPaisa': 150000,
          'monthlyExpensesPaisa': 120000,
          'closingBalancePaisa': 30000,
          'depositCount': 1,
          'expenseCount': 1,
          'memberStatements': <Map<String, dynamic>>[
            <String, dynamic>{
              'memberId': 'm-a',
              'displayName': 'Ayesha Rahman',
              'openingBalancePaisa': 0,
              'monthlyDepositsPaisa': 150000,
              'monthlyExpenseSharePaisa': 40000,
              'monthlyNetTransfersPaisa': -75000,
              'closingBalancePaisa': 35000,
            },
          ],
        },
        'reconciliation': <String, dynamic>{'isBalanced': true},
        'recentTransactions': const <Map<String, dynamic>>[],
        'monthlyTrends': const <Map<String, dynamic>>[],
        'pendingRequestsCount': 0,
        'unreadNotificationsCount': 2,
      });

      expect(dashboard.totalBalancePaisa, 30000);
      expect(dashboard.activeMembersCount, 4);
      expect(dashboard.isBalanced, isTrue);
      expect(dashboard.displayBalances.first.isCombinedGroup, isTrue);
      expect(dashboard.displayBalances.first.memberCount, 2);
      expect(dashboard.displayBalances.first.currentBalancePaisa, 70000);
      expect(dashboard.currentMonthReport?.memberStatements.first.monthlyNetTransfersPaisa, -75000);
    });
  });
}
