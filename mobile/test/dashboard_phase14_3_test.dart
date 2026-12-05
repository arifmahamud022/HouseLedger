import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:houseledger_mobile/core/navigation/app_routes.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/storage/token_storage.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/core/widgets/fintech_widgets.dart';
import 'package:houseledger_mobile/features/auth/auth_repository.dart';
import 'package:houseledger_mobile/features/dashboard/combined_group_dashboard_screen.dart';
import 'package:houseledger_mobile/features/dashboard/main_dashboard_screen.dart';
import 'package:houseledger_mobile/features/shared/models/ledger_models.dart';
import 'package:houseledger_mobile/features/shared/providers/app_providers.dart';
import 'package:houseledger_mobile/features/shared/repositories/houseledger_repository.dart';

class _InMemoryTokenStorage extends TokenStorage {
  String? _access;
  String? _refresh;

  @override
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  }) async {
    _access = accessToken;
    _refresh = refreshToken;
  }

  @override
  Future<String?> getAccessToken() async => _access;

  @override
  Future<String?> getRefreshToken() async => _refresh;

  @override
  Future<String?> getPasswordChangeToken() async => null;

  @override
  Future<void> clearPasswordChangeToken() async {}

  @override
  Future<void> clearTokens() async {
    _access = null;
    _refresh = null;
  }
}

class _TestSocketService extends SocketService {
  final _eventCtrl = StreamController<RealtimeEvent>.broadcast();
  final _statusCtrl = StreamController<SocketConnectionStatus>.broadcast();
  SocketConnectionStatus _current = SocketConnectionStatus.connected;

  @override
  Stream<RealtimeEvent> get events => _eventCtrl.stream;

  @override
  Stream<SocketConnectionStatus> get connectionStatus => _statusCtrl.stream;

  @override
  SocketConnectionStatus get currentStatus => _current;

  @override
  void connect({required String accessToken, void Function()? onReconnectFallback}) {
    _current = SocketConnectionStatus.connected;
    _statusCtrl.add(_current);
  }

  void emitEvent(String type, {String eventId = ''}) {
    _eventCtrl.add(
      RealtimeEvent(
        eventId: eventId.isNotEmpty ? eventId : 'evt-$type-${DateTime.now().microsecondsSinceEpoch}',
        type: type,
        householdId: 'hh-1',
        data: const {},
      ),
    );
  }

  @override
  void disconnect() {
    _current = SocketConnectionStatus.disconnected;
  }

  @override
  void dispose() {
    _eventCtrl.close();
    _statusCtrl.close();
  }
}

class _FakeAuthRepository extends AuthRepository {
  _FakeAuthRepository(this.profile)
      : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  final AuthUserProfile profile;

  @override
  Future<AuthUserProfile> fetchMe() async => profile;
}

class _FakeLedgerRepository extends HouseLedgerRepository {
  _FakeLedgerRepository({
    required this.onFetchDashboard,
  }) : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  Future<HouseholdDashboardData> Function() onFetchDashboard;
  int dashboardFetchCount = 0;

  @override
  Future<HouseholdDashboardData> fetchHouseholdDashboard({String? yearMonth}) async {
    dashboardFetchCount += 1;
    return onFetchDashboard();
  }

  @override
  Future<CombinedGroupDashboardData> fetchCombinedGroupDashboard(
    String groupId, {
    String? yearMonth,
  }) async {
    return _sampleCombinedGroupDashboard();
  }
}

const _sampleHousehold = HouseholdInfo(
  id: 'hh-1',
  name: 'Greenview Flat 4B',
  currencyCode: 'BDT',
  currencySymbol: '৳',
);

const _adminProfile = AuthUserProfile(
  id: 'u-admin',
  fullName: 'Farhan Admin',
  email: 'admin@household.com',
  phone: '',
  avatarColorIndex: 0,
  household: _sampleHousehold,
  membershipId: 'm-1',
  role: 'ADMIN',
  joiningDate: '2026-01-01',
);

const _memberProfile = AuthUserProfile(
  id: 'u-member',
  fullName: 'Nadia Rahman',
  email: 'nadia@household.com',
  phone: '',
  avatarColorIndex: 1,
  household: _sampleHousehold,
  membershipId: 'm-3',
  role: 'MEMBER',
  joiningDate: '2026-01-15',
);

Map<String, dynamic> _sampleDashboardBackendJson({
  int totalBalancePaisa = 900000,
  bool includeCombinedGroup = true,
  bool includeTransactions = true,
}) {
  return {
    'household': {
      'id': 'hh-1',
      'name': 'Greenview Flat 4B',
      'currencyCode': 'BDT',
      'currencySymbol': '৳',
    },
    'generatedAt': '2026-11-28T09:00:00.000Z',
    'selectedMonth': '2026-11',
    'financialSummary': {
      'totalHouseholdBalancePaisa': totalBalancePaisa,
      'totalDepositsPaisa': 1800000,
      'totalExpensesPaisa': 900000,
      'activeMembersCount': 3,
      'totalMembersCount': 3,
      'memberSummaries': [
        {
          'memberId': 'm-1',
          'userId': 'u-admin',
          'displayName': 'Farhan Admin',
          'role': 'ADMIN',
          'isActive': true,
          'joiningDate': '2026-01-01',
          'avatarColorIndex': 0,
          'activeCombinedGroupId': includeCombinedGroup ? 'cg-1' : null,
          'totalDepositsPaisa': 700000,
          'totalExpenseSharePaisa': 300000,
          'currentBalancePaisa': 400000,
        },
        {
          'memberId': 'm-2',
          'userId': 'u-2',
          'displayName': 'Tariq Hasan',
          'role': 'MEMBER',
          'isActive': true,
          'joiningDate': '2026-01-01',
          'avatarColorIndex': 2,
          'activeCombinedGroupId': includeCombinedGroup ? 'cg-1' : null,
          'totalDepositsPaisa': 500000,
          'totalExpenseSharePaisa': 300000,
          'currentBalancePaisa': 200000,
        },
        {
          'memberId': 'm-3',
          'userId': 'u-member',
          'displayName': 'Nadia Rahman',
          'role': 'MEMBER',
          'isActive': true,
          'joiningDate': '2026-01-15',
          'avatarColorIndex': 1,
          'activeCombinedGroupId': null,
          'totalDepositsPaisa': 600000,
          'totalExpenseSharePaisa': 300000,
          'currentBalancePaisa': 300000,
        },
      ],
    },
    'combinedGroups': includeCombinedGroup
        ? [
            {
              'id': 'cg-1',
              'householdId': 'hh-1',
              'name': 'Farhan & Tariq',
              'status': 'ACTIVE',
              'memberIds': ['m-1', 'm-2'],
              'memberCount': 2,
              'combinedDate': '2026-11-01',
              'combinedByName': 'Farhan Admin',
              'totalDepositsPaisa': 1200000,
              'totalExpenseSharePaisa': 600000,
              'currentBalancePaisa': 600000,
              'members': [
                {
                  'memberId': 'm-1',
                  'displayName': 'Farhan Admin',
                  'avatarColorIndex': 0,
                  'totalDepositsPaisa': 700000,
                  'totalExpenseSharePaisa': 300000,
                  'currentBalancePaisa': 400000,
                },
                {
                  'memberId': 'm-2',
                  'displayName': 'Tariq Hasan',
                  'avatarColorIndex': 2,
                  'totalDepositsPaisa': 500000,
                  'totalExpenseSharePaisa': 300000,
                  'currentBalancePaisa': 200000,
                },
              ],
            },
          ]
        : <Map<String, dynamic>>[],
    'displayBalances': includeCombinedGroup
        ? [
            {
              'entityType': 'COMBINED_GROUP',
              'id': 'cg-1',
              'name': 'Farhan & Tariq',
              'memberCount': 2,
              'memberIds': ['m-1', 'm-2'],
              'members': [
                {
                  'memberId': 'm-1',
                  'displayName': 'Farhan Admin',
                  'avatarColorIndex': 0,
                  'totalDepositsPaisa': 700000,
                  'totalExpenseSharePaisa': 300000,
                  'currentBalancePaisa': 400000,
                },
                {
                  'memberId': 'm-2',
                  'displayName': 'Tariq Hasan',
                  'avatarColorIndex': 2,
                  'totalDepositsPaisa': 500000,
                  'totalExpenseSharePaisa': 300000,
                  'currentBalancePaisa': 200000,
                },
              ],
              'totalDepositsPaisa': 1200000,
              'totalExpenseSharePaisa': 600000,
              'currentBalancePaisa': 600000,
            },
            {
              'entityType': 'MEMBER',
              'id': 'm-3',
              'name': 'Nadia Rahman',
              'memberCount': 1,
              'memberIds': ['m-3'],
              'isActive': true,
              'role': 'MEMBER',
              'avatarColorIndex': 1,
              'totalDepositsPaisa': 600000,
              'totalExpenseSharePaisa': 300000,
              'currentBalancePaisa': 300000,
            },
          ]
        : [
            {
              'entityType': 'MEMBER',
              'id': 'm-1',
              'name': 'Farhan Admin',
              'memberCount': 1,
              'memberIds': ['m-1'],
              'isActive': true,
              'role': 'ADMIN',
              'avatarColorIndex': 0,
              'totalDepositsPaisa': 700000,
              'totalExpenseSharePaisa': 300000,
              'currentBalancePaisa': 400000,
            },
            {
              'entityType': 'MEMBER',
              'id': 'm-2',
              'name': 'Tariq Hasan',
              'memberCount': 1,
              'memberIds': ['m-2'],
              'isActive': true,
              'role': 'MEMBER',
              'avatarColorIndex': 2,
              'totalDepositsPaisa': 500000,
              'totalExpenseSharePaisa': 300000,
              'currentBalancePaisa': 200000,
            },
            {
              'entityType': 'MEMBER',
              'id': 'm-3',
              'name': 'Nadia Rahman',
              'memberCount': 1,
              'memberIds': ['m-3'],
              'isActive': true,
              'role': 'MEMBER',
              'avatarColorIndex': 1,
              'totalDepositsPaisa': 600000,
              'totalExpenseSharePaisa': 300000,
              'currentBalancePaisa': 300000,
            },
          ],
    'reconciliation': {
      'isBalanced': true,
      'totalMemberBalanceSumPaisa': totalBalancePaisa,
      'netDepositsMinusExpensesPaisa': totalBalancePaisa,
    },
    'currentMonthReport': {
      'yearMonth': '2026-11',
      'openingBalancePaisa': 450000,
      'monthlyDepositsPaisa': 750000,
      'monthlyExpensesPaisa': 300000,
      'closingBalancePaisa': totalBalancePaisa,
      'depositCount': 2,
      'expenseCount': 3,
      'memberStatements': <Map<String, dynamic>>[],
    },
    'monthlyTrends': [
      {'shortLabel': 'Sep', 'totalExpensesPaisa': 280000, 'totalDepositsPaisa': 500000},
      {'shortLabel': 'Oct', 'totalExpensesPaisa': 320000, 'totalDepositsPaisa': 550000},
      {'shortLabel': 'Nov', 'totalExpensesPaisa': 300000, 'totalDepositsPaisa': 750000},
    ],
    'pendingRequestsCount': 1,
    'unreadNotificationsCount': 2,
    'recentTransactions': includeTransactions
        ? [
            {
              'id': 'tx-exp-1',
              'type': 'EXPENSE',
              'status': 'ACTIVE',
              'title': 'Weekly Groceries',
              'description': 'Fresh produce and pantry',
              'amountPaisa': 300000,
              'effectiveDate': '2026-11-26',
              'paidByMemberId': 'm-2',
              'paidByName': 'Tariq Hasan',
              'createdByUserId': 'u-member',
              'createdByName': 'Nadia Rahman',
              'shares': <Map<String, dynamic>>[],
              'revisionCount': 0,
            },
            {
              'id': 'tx-dep-1',
              'type': 'DEPOSIT',
              'status': 'ACTIVE',
              'title': 'November Contribution',
              'description': '',
              'amountPaisa': 500000,
              'effectiveDate': '2026-11-20',
              'targetMemberId': 'm-1',
              'targetMemberName': 'Farhan Admin',
              'createdByUserId': 'u-admin',
              'createdByName': 'Farhan Admin',
              'shares': <Map<String, dynamic>>[],
              'revisionCount': 0,
            },
          ]
        : <Map<String, dynamic>>[],
  };
}

CombinedGroupDashboardData _sampleCombinedGroupDashboard() {
  return CombinedGroupDashboardData.fromJson({
    'selectedMonth': '2026-11',
    'combinedGroup': {
      'id': 'cg-1',
      'householdId': 'hh-1',
      'name': 'Farhan & Tariq',
      'status': 'ACTIVE',
      'memberIds': ['m-1', 'm-2'],
      'memberCount': 2,
      'combinedDate': '2026-11-01',
      'combinedByName': 'Farhan Admin',
      'totalDepositsPaisa': 1200000,
      'totalExpenseSharePaisa': 600000,
      'currentBalancePaisa': 600000,
      'members': [
        {
          'memberId': 'm-1',
          'displayName': 'Farhan Admin',
          'avatarColorIndex': 0,
          'totalDepositsPaisa': 700000,
          'totalExpenseSharePaisa': 300000,
          'currentBalancePaisa': 400000,
        },
        {
          'memberId': 'm-2',
          'displayName': 'Tariq Hasan',
          'avatarColorIndex': 2,
          'totalDepositsPaisa': 500000,
          'totalExpenseSharePaisa': 300000,
          'currentBalancePaisa': 200000,
        },
      ],
    },
    'monthlyStatement': {
      'yearMonth': '2026-11',
      'openingBalancePaisa': 300000,
      'monthlyDepositsPaisa': 500000,
      'monthlyExpenseSharePaisa': 200000,
      'closingBalancePaisa': 600000,
      'memberStatements': <Map<String, dynamic>>[],
    },
    'transactions': [
      {
        'id': 'tx-exp-1',
        'type': 'EXPENSE',
        'status': 'ACTIVE',
        'title': 'Weekly Groceries',
        'description': '',
        'amountPaisa': 300000,
        'effectiveDate': '2026-11-26',
        'paidByMemberId': 'm-2',
        'paidByName': 'Tariq Hasan',
        'createdByUserId': 'u-member',
        'createdByName': 'Nadia Rahman',
        'shares': <Map<String, dynamic>>[],
        'revisionCount': 0,
        'groupImpact': {'signedImpactPaisa': -200000},
      },
    ],
  });
}

void main() {
  group('Phase 14.3 — Backend Dashboard Model Parsing', () {
    test('parses backend displayBalances, combinedGroups, and currentMonthReport verbatim', () {
      final parsed = HouseholdDashboardData.fromJson(_sampleDashboardBackendJson());
      expect(parsed.totalBalancePaisa, 900000);
      expect(parsed.totalDepositsPaisa, 1800000);
      expect(parsed.totalExpensesPaisa, 900000);
      expect(parsed.activeMembersCount, 3);
      expect(parsed.combinedGroups.length, 1);
      expect(parsed.displayBalances.length, 2);
      expect(parsed.displayBalances.first.isCombinedGroup, isTrue);
      expect(parsed.displayBalances.first.memberCount, 2);
      expect(parsed.displayBalances.first.currentBalancePaisa, 600000);
      expect(parsed.displayBalances.last.isCombinedGroup, isFalse);
      expect(parsed.currentMonthReport?.openingBalancePaisa, 450000);
      expect(parsed.currentMonthReport?.closingBalancePaisa, 900000);
      expect(parsed.isBalanced, isTrue);
    });

    test('parses Expense Payer Credit fields and TransactionFinancialBreakdownModel verbatim from backend JSON', () {
      final tx = TransactionModel.fromJson(<String, dynamic>{
        'id': 'tx-exp-credit-1',
        'type': 'EXPENSE',
        'status': 'ACTIVE',
        'title': 'Grocery',
        'amountPaisa': 400000,
        'payerCreditPaisa': 400000,
        'payerCombinedGroupId': 'cg-ab',
        'effectiveDate': '2026-04-07',
        'paidByMemberId': 'm-a',
        'paidByName': 'Member A',
        'createdByUserId': 'u-c',
        'createdByName': 'Member C',
        'groupImpact': <String, dynamic>{
          'entryCategory': 'EXPENSE_PAYER_CREDIT_AND_SHARE',
          'payerCreditPaisa': 400000,
          'combinedSharePaisa': 200000,
          'signedImpactPaisa': 200000,
        },
        'financialBreakdown': <String, dynamic>{
          'entryCategory': 'EXPENSE_WITH_PAYER_CREDIT',
          'expenseAmountPaisa': 400000,
          'payerCreditPaisa': 400000,
          'paidByMemberId': 'm-a',
          'paidByName': 'Member A',
          'payerCombinedGroupId': 'cg-ab',
          'payerCombinedGroupName': 'Combined Group A+B',
          'totalExpenseSharesPaisa': 400000,
          'netHouseholdImpactPaisa': 0,
          'memberImpacts': <Map<String, dynamic>>[
            <String, dynamic>{
              'memberId': 'm-a',
              'memberName': 'Member A',
              'isPayer': true,
              'payerCreditPaisa': 400000,
              'sharePaisa': 100000,
              'netImpactPaisa': 300000,
            },
            <String, dynamic>{
              'memberId': 'm-c',
              'memberName': 'Member C',
              'isPayer': false,
              'payerCreditPaisa': 0,
              'sharePaisa': 100000,
              'netImpactPaisa': -100000,
            },
          ],
        },
      });

      expect(tx.payerCreditPaisa, 400000);
      expect(tx.payerCombinedGroupId, 'cg-ab');
      expect(tx.groupEntryCategory, 'EXPENSE_PAYER_CREDIT_AND_SHARE');
      expect(tx.groupPayerCreditPaisa, 400000);
      expect(tx.groupCombinedSharePaisa, 200000);
      expect(tx.groupSignedImpactPaisa, 200000);
      expect(tx.financialBreakdown?.payerCombinedGroupName, 'Combined Group A+B');
      expect(tx.financialBreakdown?.netHouseholdImpactPaisa, 0);
      expect(tx.financialBreakdown?.memberImpacts.length, 2);
      expect(tx.financialBreakdown?.memberImpacts.first.netImpactPaisa, 300000);
      expect(tx.financialBreakdown?.memberImpacts.last.netImpactPaisa, -100000);
    });
  });

  group('Phase 14.3 — MainDashboardScreen States, Combined Groups & Navigation', () {
    testWidgets('renders skeleton loading state, error retry state, and empty transactions state',
        (tester) async {
      final completer = Completer<HouseholdDashboardData>();
      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'tok', refreshToken: 'ref');
      final socket = _TestSocketService();
      final repo = _FakeLedgerRepository(onFetchDashboard: () => completer.future);

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_adminProfile)),
          repositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);
      await container.read(authControllerProvider.notifier).restoreSession();

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const MainDashboardScreen(),
          ),
        ),
      );
      await tester.pump();

      // Loading skeleton displayed while fetching
      expect(find.byType(DashboardSkeletonView), findsOneWidget);

      // Complete with error -> ErrorStateView + Retry button
      completer.completeError(const ApiException(message: 'Network timeout'));
      await tester.pumpAndSettle();
      expect(find.text('Unable to load dashboard'), findsOneWidget);
      expect(find.text('Retry'), findsOneWidget);

      // Retry succeeds with empty transactions
      repo.onFetchDashboard = () async => HouseholdDashboardData.fromJson(
            _sampleDashboardBackendJson(includeTransactions: false),
          );
      await tester.tap(find.text('Retry'));
      await tester.pumpAndSettle();
      expect(find.text('No transactions yet'), findsOneWidget);
    });

    testWidgets(
      'displays Combined Group as 1 balance entry with 2 shares, individual members normally, and navigates on tap',
      (tester) async {
        final navigatedRoutes = <String>[];
        final storage = _InMemoryTokenStorage();
        await storage.saveTokens(accessToken: 'tok', refreshToken: 'ref');
        final socket = _TestSocketService();
        final repo = _FakeLedgerRepository(
          onFetchDashboard: () async =>
              HouseholdDashboardData.fromJson(_sampleDashboardBackendJson()),
        );

        final container = ProviderContainer(
          overrides: [
            tokenStorageProvider.overrideWithValue(storage),
            socketServiceProvider.overrideWithValue(socket),
            authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_adminProfile)),
            repositoryProvider.overrideWithValue(repo),
          ],
        );
        addTearDown(container.dispose);
        await container.read(authControllerProvider.notifier).restoreSession();

        final router = GoRouter(
          initialLocation: AppRoutes.dashboard,
          routes: [
            GoRoute(
              path: AppRoutes.dashboard,
              builder: (_, __) => const MainDashboardScreen(),
            ),
            GoRoute(
              path: AppRoutes.combinedGroupDashboardPattern,
              builder: (_, state) {
                navigatedRoutes.add(state.uri.toString());
                return CombinedGroupDashboardScreen(
                  groupId: state.pathParameters['groupId']!,
                );
              },
            ),
            GoRoute(
              path: AppRoutes.memberDashboardPattern,
              builder: (_, state) {
                navigatedRoutes.add(state.uri.toString());
                return const Scaffold(body: Text('Member Detail Destination'));
              },
            ),
            GoRoute(
              path: AppRoutes.transactionDetailsPattern,
              builder: (_, state) {
                navigatedRoutes.add(state.uri.toString());
                return const Scaffold(body: Text('Transaction Detail Destination'));
              },
            ),
            GoRoute(
              path: AppRoutes.expenseAdd,
              builder: (_, state) {
                navigatedRoutes.add(state.uri.toString());
                return const Scaffold(body: Text('Add Expense Destination'));
              },
            ),
            GoRoute(
              path: AppRoutes.depositAdd,
              builder: (_, state) {
                navigatedRoutes.add(state.uri.toString());
                return const Scaffold(body: Text('Add Deposit Destination'));
              },
            ),
          ],
        );
        addTearDown(router.dispose);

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

        // Core Hero & Summary metrics from backend
        expect(find.text('Total Household Balance'), findsOneWidget);
        expect(find.text('৳9,000'), findsWidgets);
        expect(find.text('৳18,000'), findsOneWidget);
        expect(find.text('3 Active'), findsOneWidget);
        expect(find.text('Current Month Summary'), findsOneWidget);
        expect(find.text('Monthly Expense Overview'), findsOneWidget);

        // Admin sees both Add Expense and Add Deposit
        expect(find.byKey(const Key('dashboard_add_expense_button')), findsOneWidget);
        expect(find.byKey(const Key('dashboard_add_deposit_button')), findsOneWidget);

        // Combined Group display rules
        expect(find.byKey(const Key('combined_group_tile_cg-1')), findsOneWidget);
        expect(find.text('Farhan & Tariq'), findsOneWidget);
        expect(find.text('Combined · 2 shares'), findsOneWidget);
        expect(find.text('Deposits ৳12,000 · Shares ৳6,000'), findsOneWidget);

        // Individual non-combined member shown normally
        expect(find.byKey(const Key('member_tile_m-3')), findsOneWidget);
        expect(find.text('Nadia Rahman'), findsOneWidget);

        // Tap Combined Group -> opens CombinedGroupDashboardScreen
        await tester.ensureVisible(find.byKey(const Key('combined_group_tile_cg-1')));
        await tester.tap(find.byKey(const Key('combined_group_tile_cg-1')));
        await tester.pumpAndSettle();

        expect(navigatedRoutes, contains('/combined-groups/cg-1/dashboard'));
        expect(find.text('Combined Group Overview'), findsOneWidget);
        expect(find.text('Combined Current Balance'), findsOneWidget);
        expect(find.textContaining('2 individual members'), findsOneWidget);
      },
    );

    testWidgets('regular Member does not see Admin-only Add Deposit button', (tester) async {
      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'tok', refreshToken: 'ref');
      final socket = _TestSocketService();
      final repo = _FakeLedgerRepository(
        onFetchDashboard: () async =>
            HouseholdDashboardData.fromJson(_sampleDashboardBackendJson()),
      );

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_memberProfile)),
          repositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);
      await container.read(authControllerProvider.notifier).restoreSession();

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.darkTheme,
            home: const MainDashboardScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('dashboard_add_expense_button')), findsOneWidget);
      expect(find.byKey(const Key('dashboard_add_deposit_button')), findsNothing);
    });
  });

  group('Phase 14.3 — Real-Time Socket.IO Dashboard Refresh & Responsive Layout', () {
    testWidgets(
      'refreshes dashboard automatically after expense, deposit, approval, combine, and uncombine events',
      (tester) async {
        final storage = _InMemoryTokenStorage();
        await storage.saveTokens(accessToken: 'tok', refreshToken: 'ref');
        final socket = _TestSocketService();
        var currentBalance = 900000;
        var hasCombinedGroup = true;

        final repo = _FakeLedgerRepository(
          onFetchDashboard: () async => HouseholdDashboardData.fromJson(
            _sampleDashboardBackendJson(
              totalBalancePaisa: currentBalance,
              includeCombinedGroup: hasCombinedGroup,
            ),
          ),
        );

        final container = ProviderContainer(
          overrides: [
            tokenStorageProvider.overrideWithValue(storage),
            socketServiceProvider.overrideWithValue(socket),
            authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_adminProfile)),
            repositoryProvider.overrideWithValue(repo),
          ],
        );
        addTearDown(container.dispose);
        await container.read(authControllerProvider.notifier).restoreSession();

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const MainDashboardScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(repo.dashboardFetchCount, 1);
        expect(find.byKey(const Key('combined_group_tile_cg-1')), findsOneWidget);

        // Emit deposit:created -> balance updates from backend
        currentBalance = 1200000;
        socket.emitEvent('deposit:created');
        await tester.pumpAndSettle();
        expect(find.text('৳12,000'), findsWidgets);

        // Emit expense:created & approval:approved -> backend re-fetched
        currentBalance = 1050000;
        socket.emitEvent('expense:created');
        await tester.pumpAndSettle();
        expect(find.text('৳10,500'), findsWidgets);

        socket.emitEvent('approval:approved');
        await tester.pumpAndSettle();

        // Emit combined_group:uncombined -> individual members replace combined group
        hasCombinedGroup = false;
        socket.emitEvent('combined_group:uncombined');
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('combined_group_tile_cg-1')), findsNothing);
        expect(find.byKey(const Key('member_tile_m-1')), findsOneWidget);
        expect(find.byKey(const Key('member_tile_m-2')), findsOneWidget);

        // Emit combined_group:created -> combined group reappears
        hasCombinedGroup = true;
        socket.emitEvent('combined_group:created');
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('combined_group_tile_cg-1')), findsOneWidget);
      },
    );

    testWidgets('renders cleanly across expanded tablet viewport (1024x768) with zero overflow',
        (tester) async {
      tester.view.physicalSize = const Size(1024, 768);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final storage = _InMemoryTokenStorage();
      await storage.saveTokens(accessToken: 'tok', refreshToken: 'ref');
      final socket = _TestSocketService();
      final repo = _FakeLedgerRepository(
        onFetchDashboard: () async =>
            HouseholdDashboardData.fromJson(_sampleDashboardBackendJson()),
      );

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_adminProfile)),
          repositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);
      await container.read(authControllerProvider.notifier).restoreSession();

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const MainDashboardScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Total Household Balance'), findsOneWidget);
      expect(find.text('Current Month Summary'), findsOneWidget);
      expect(find.text('Member Balances'), findsOneWidget);
      expect(find.text('Recent Transactions'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    test('parses dashboard and notifications safely when optional notification fields are missing, null, or negative', () {
      final payload = _sampleDashboardBackendJson();
      payload['unreadNotificationsCount'] = null;
      payload['pendingRequestsCount'] = -2;

      final dashboardWithNull = HouseholdDashboardData.fromJson(payload);
      expect(dashboardWithNull.unreadNotificationsCount, 0);
      expect(dashboardWithNull.pendingRequestsCount, 0);
      expect(dashboardWithNull.household.name, 'Greenview Flat 4B');

      payload.remove('unreadNotificationsCount');
      final dashboardWithoutField = HouseholdDashboardData.fromJson(payload);
      expect(dashboardWithoutField.unreadNotificationsCount, 0);

      final notification = NotificationModel.fromJson({
        '_id': '67d1234567890abcdef12345',
        'title': 'Grocery Added',
        'message': 'Expense recorded',
        'readByUserIds': null,
      });
      expect(notification.id, '67d1234567890abcdef12345');
      expect(notification.isRead, isFalse);
      expect(notification.title, 'Grocery Added');
    });

    testWidgets(
      'displays Your Current Balance card showing Combined Group balance when combined and negative balance clearly when in deficit',
      (tester) async {
        final storage = _InMemoryTokenStorage();
        await storage.saveTokens(accessToken: 'tok', refreshToken: 'ref');
        final socket = _TestSocketService();

        // 1. Combined Admin (m-1 in cg-1 Farhan & Tariq) sees Combined Group balance (৳6,000)
        final combinedPayload = _sampleDashboardBackendJson();
        combinedPayload['viewerBalance'] = {
          'entityType': 'COMBINED_GROUP',
          'id': 'cg-1',
          'name': 'Farhan & Tariq',
          'isCombined': true,
          'memberCount': 2,
          'memberIds': ['m-1', 'm-2'],
          'totalDepositsPaisa': 1200000,
          'totalExpensePayerCreditPaisa': 0,
          'totalExpenseSharePaisa': 600000,
          'currentBalancePaisa': 600000,
        };
        final combinedRepo = _FakeLedgerRepository(
          onFetchDashboard: () async => HouseholdDashboardData.fromJson(combinedPayload),
        );
        final combinedContainer = ProviderContainer(
          overrides: [
            tokenStorageProvider.overrideWithValue(storage),
            socketServiceProvider.overrideWithValue(socket),
            authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_adminProfile)),
            repositoryProvider.overrideWithValue(combinedRepo),
          ],
        );
        addTearDown(combinedContainer.dispose);
        await combinedContainer.read(authControllerProvider.notifier).restoreSession();

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: combinedContainer,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const MainDashboardScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('dashboard_your_current_balance_card')), findsOneWidget);
        expect(find.text('Your Current Balance'), findsOneWidget);
        expect(find.text('Farhan & Tariq · Combined Group (2 shares)'), findsOneWidget);

        // 2. Ungrouped Member with negative balance (-৳500) sees Deficit badge & accurate negative amount
        final deficitPayload = _sampleDashboardBackendJson();
        deficitPayload['viewerBalance'] = {
          'entityType': 'MEMBER',
          'id': 'm-3',
          'name': 'Nadia Rahman',
          'isCombined': false,
          'memberCount': 1,
          'memberIds': ['m-3'],
          'totalDepositsPaisa': 50000,
          'totalExpensePayerCreditPaisa': 0,
          'totalExpenseSharePaisa': 100000,
          'currentBalancePaisa': -50000,
        };
        final deficitRepo = _FakeLedgerRepository(
          onFetchDashboard: () async => HouseholdDashboardData.fromJson(deficitPayload),
        );
        final deficitContainer = ProviderContainer(
          overrides: [
            tokenStorageProvider.overrideWithValue(storage),
            socketServiceProvider.overrideWithValue(socket),
            authRepositoryProvider.overrideWithValue(_FakeAuthRepository(_memberProfile)),
            repositoryProvider.overrideWithValue(deficitRepo),
          ],
        );
        addTearDown(deficitContainer.dispose);
        await deficitContainer.read(authControllerProvider.notifier).restoreSession();

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: deficitContainer,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const MainDashboardScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('dashboard_your_current_balance_card')), findsOneWidget);
        expect(find.text('Your Current Balance'), findsOneWidget);
        expect(find.text('-৳500'), findsOneWidget);
        expect(find.text('Deficit'), findsOneWidget);
      },
    );
  });
}
