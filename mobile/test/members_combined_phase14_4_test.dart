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
import 'package:houseledger_mobile/features/auth/auth_repository.dart';
import 'package:houseledger_mobile/features/members/member_screens.dart';
import 'package:houseledger_mobile/features/shared/models/ledger_models.dart';
import 'package:houseledger_mobile/features/shared/providers/app_providers.dart';
import 'package:houseledger_mobile/features/shared/repositories/houseledger_repository.dart';

class _InMemoryTokenStorage extends TokenStorage {
  String? _access = 'test-access';
  String? _refresh = 'test-refresh';

  @override
  Future<void> saveTokens({required String accessToken, required String refreshToken}) async {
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

  @override
  Stream<RealtimeEvent> get events => _eventCtrl.stream;

  @override
  Stream<SocketConnectionStatus> get connectionStatus => _statusCtrl.stream;

  @override
  SocketConnectionStatus get currentStatus => SocketConnectionStatus.connected;

  @override
  void connect({required String accessToken, void Function()? onReconnectFallback}) {}

  void emitEvent(String type) {
    _eventCtrl.add(
      RealtimeEvent(
        eventId: 'evt-$type-${DateTime.now().microsecondsSinceEpoch}',
        type: type,
        householdId: 'hh-1',
        data: const {},
      ),
    );
  }

  @override
  void disconnect() {}

  @override
  void dispose() {
    _eventCtrl.close();
    _statusCtrl.close();
  }
}

class _FakeAuthRepo extends AuthRepository {
  _FakeAuthRepo(this.profile) : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  final AuthUserProfile profile;

  @override
  Future<AuthUserProfile> fetchMe() async => profile;
}

class _FakeMembersRepository extends HouseLedgerRepository {
  _FakeMembersRepository({
    required this.members,
    required this.groups,
    this.memberDashboards = const {},
    this.uncombinePreview,
  }) : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  List<MemberModel> members;
  List<CombinedGroupModel> groups;
  Map<String, IndividualMemberDashboardData> memberDashboards;
  UncombinePreviewModel? uncombinePreview;

  List<String>? lastCreatedGroupMemberIds;
  String? lastCreatedGroupName;
  String? lastUncombinedGroupId;
  ({String memberId, bool isActive})? lastStatusToggle;
  int combinedGroupsFetchCount = 0;

  @override
  Future<List<MemberModel>> fetchMembers() async => members;

  @override
  Future<MemberModel> fetchMemberDetails(String memberId) async =>
      members.firstWhere((m) => m.id == memberId);

  @override
  Future<IndividualMemberDashboardData> fetchMemberDashboard(
    String memberId, {
    String? yearMonth,
  }) async {
    return memberDashboards[memberId]!;
  }

  @override
  Future<MemberModel> setMemberStatus({
    required String memberId,
    required bool isActive,
    String? effectiveDate,
  }) async {
    lastStatusToggle = (memberId: memberId, isActive: isActive);
    return members.firstWhere((m) => m.id == memberId);
  }

  @override
  Future<List<CombinedGroupModel>> fetchCombinedGroups({String status = 'ACTIVE'}) async {
    combinedGroupsFetchCount += 1;
    if (status == 'ACTIVE') {
      return groups.where((g) => g.isActive).toList();
    }
    return groups;
  }

  @override
  Future<CombinedGroupDashboardData> fetchCombinedGroupDashboard(
    String groupId, {
    String? yearMonth,
  }) async {
    final g = groups.firstWhere((e) => e.id == groupId);
    return CombinedGroupDashboardData(
      selectedMonth: yearMonth ?? '2026-04',
      combinedGroup: g,
      transactions: const [],
    );
  }

  @override
  Future<CombinedGroupModel> createCombinedGroup({
    required List<String> memberIds,
    String? name,
  }) async {
    lastCreatedGroupMemberIds = memberIds;
    lastCreatedGroupName = name;
    final matched = members.where((m) => memberIds.contains(m.id)).toList();
    return CombinedGroupModel(
      id: 'cg-new',
      name: name ?? '${matched[0].displayName} & ${matched[1].displayName}',
      status: 'ACTIVE',
      memberIds: memberIds,
      memberCount: 2,
      combinedDate: '2026-04-01',
      combinedByName: 'Farhan Admin',
      totalDepositsPaisa: 1000000,
      totalExpenseSharePaisa: 200000,
      currentBalancePaisa: 800000,
      members: matched,
    );
  }

  @override
  Future<UncombinePreviewModel> fetchUncombinePreview(String groupId) async {
    return uncombinePreview!;
  }

  @override
  Future<CombinedGroupModel> uncombineCombinedGroup(String groupId) async {
    lastUncombinedGroupId = groupId;
    return groups.firstWhere((g) => g.id == groupId);
  }
}

const _household = HouseholdInfo(
  id: 'hh-1',
  name: 'Greenview Flat 4B',
  currencyCode: 'BDT',
  currencySymbol: '৳',
);

const _adminUser = AuthUserProfile(
  id: 'u-admin',
  fullName: 'Farhan Admin',
  email: 'admin@household.com',
  phone: '',
  avatarColorIndex: 0,
  household: _household,
  membershipId: 'm-1',
  role: 'ADMIN',
  joiningDate: '2026-01-01',
);

const _memberUser = AuthUserProfile(
  id: 'u-member',
  fullName: 'Nadia Rahman',
  email: 'nadia@household.com',
  phone: '',
  avatarColorIndex: 1,
  household: _household,
  membershipId: 'm-3',
  role: 'MEMBER',
  joiningDate: '2026-01-01',
);

const _memberA = MemberModel(
  id: 'm-1',
  userId: 'u-admin',
  displayName: 'Farhan Admin',
  email: 'admin@household.com',
  phone: '',
  role: 'ADMIN',
  isActive: true,
  joiningDate: '2026-01-01',
  deactivatedDate: '',
  avatarColorIndex: 0,
  totalDepositsPaisa: 700000,
  totalExpenseSharePaisa: 200000,
  currentBalancePaisa: 500000,
  activeCombinedGroupId: 'cg-1',
);

const _memberB = MemberModel(
  id: 'm-2',
  userId: 'u-2',
  displayName: 'Tariq Islam',
  email: 'tariq@household.com',
  phone: '',
  role: 'MEMBER',
  isActive: true,
  joiningDate: '2026-01-01',
  deactivatedDate: '',
  avatarColorIndex: 2,
  totalDepositsPaisa: 500000,
  totalExpenseSharePaisa: 200000,
  currentBalancePaisa: 300000,
  activeCombinedGroupId: 'cg-1',
);

const _memberC = MemberModel(
  id: 'm-3',
  userId: 'u-member',
  displayName: 'Nadia Rahman',
  email: 'nadia@household.com',
  phone: '',
  role: 'MEMBER',
  isActive: true,
  joiningDate: '2026-01-01',
  deactivatedDate: '',
  avatarColorIndex: 1,
  totalDepositsPaisa: 600000,
  totalExpenseSharePaisa: 250000,
  currentBalancePaisa: 350000,
);

const _memberD = MemberModel(
  id: 'm-4',
  userId: 'u-4',
  displayName: 'Rafiq Hasan',
  email: 'rafiq@household.com',
  phone: '',
  role: 'MEMBER',
  isActive: true,
  joiningDate: '2026-02-01',
  deactivatedDate: '',
  avatarColorIndex: 3,
  totalDepositsPaisa: 400000,
  totalExpenseSharePaisa: 150000,
  currentBalancePaisa: 250000,
);

final _activeGroup = CombinedGroupModel(
  id: 'cg-1',
  name: 'Farhan & Tariq',
  status: 'ACTIVE',
  memberIds: const ['m-1', 'm-2'],
  memberCount: 2,
  combinedDate: '2026-03-01',
  combinedByName: 'Farhan Admin',
  totalDepositsPaisa: 1200000,
  totalExpenseSharePaisa: 400000,
  currentBalancePaisa: 800000,
  members: [_memberA, _memberB],
);

Future<void> _pumpScoped({
  required WidgetTester tester,
  required Widget child,
  required AuthUserProfile profile,
  required _FakeMembersRepository repo,
  _TestSocketService? socket,
  ThemeMode themeMode = ThemeMode.light,
  List<GoRoute> extraRoutes = const [],
}) async {
  final storage = _InMemoryTokenStorage();
  final router = GoRouter(
    initialLocation: '/test',
    routes: [
      GoRoute(path: '/test', builder: (_, __) => child),
      ...extraRoutes,
    ],
  );

  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        tokenStorageProvider.overrideWithValue(storage),
        authRepositoryProvider.overrideWithValue(_FakeAuthRepo(profile)),
        repositoryProvider.overrideWithValue(repo),
        socketServiceProvider.overrideWithValue(socket ?? _TestSocketService()),
      ],
      child: MaterialApp.router(
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        themeMode: themeMode,
        routerConfig: router,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  group('Phase 14.4 — Model Parsing', () {
    test('parses IndividualMemberDashboardData with activeCombinedGroup and memberImpact', () {
      final data = IndividualMemberDashboardData.fromJson({
        'memberName': 'Farhan Admin',
        'selectedMonth': '2026-04',
        'memberSummary': {
          'memberId': 'm-1',
          'userId': 'u-admin',
          'displayName': 'Farhan Admin',
          'role': 'ADMIN',
          'isActive': true,
          'joiningDate': '2026-01-01',
          'activeCombinedGroupId': 'cg-1',
          'totalDepositsPaisa': 700000,
          'totalExpenseSharePaisa': 200000,
          'currentBalancePaisa': 500000,
        },
        'activeCombinedGroup': {
          'id': 'cg-1',
          'name': 'Farhan & Tariq',
          'status': 'ACTIVE',
          'memberIds': ['m-1', 'm-2'],
          'memberCount': 2,
          'combinedDate': '2026-03-01',
          'totalDepositsPaisa': 1200000,
          'totalExpenseSharePaisa': 400000,
          'currentBalancePaisa': 800000,
          'members': <Map<String, dynamic>>[],
        },
        'relevantActivity': {
          'depositCount': 3,
          'expenseShareCount': 8,
          'paidByCount': 4,
          'totalPaidOutOfPocketPaisa': 450000,
        },
        'transactions': [
          {
            'id': 'tx-1',
            'type': 'EXPENSE',
            'status': 'ACTIVE',
            'title': 'Weekly Groceries',
            'amountPaisa': 120000,
            'effectiveDate': '2026-04-02',
            'paidByName': 'Farhan Admin',
            'createdByName': 'Nadia Rahman',
            'memberImpact': {
              'sharePaisa': 30000,
              'signedImpactPaisa': -30000,
            },
          },
        ],
      });

      expect(data.isInActiveCombinedGroup, isTrue);
      expect(data.activeCombinedGroup!.currentBalancePaisa, 800000);
      expect(data.relevantActivity.depositCount, 3);
      expect(data.transactions.single.memberSignedImpactPaisa, -30000);
    });

    test('parses UncombinePreviewModel for positive, zero, and negative 50/50 splits', () {
      final positive = UncombinePreviewModel.fromJson({
        'groupId': 'cg-1',
        'groupName': 'Farhan & Tariq',
        'combinedBalancePaisa': 1000000,
        'beforeBalances': [
          {'memberId': 'm-1', 'displayName': 'Farhan Admin', 'balancePaisa': 700000},
          {'memberId': 'm-2', 'displayName': 'Tariq Islam', 'balancePaisa': 300000},
        ],
        'afterBalances': [
          {'memberId': 'm-1', 'displayName': 'Farhan Admin', 'balancePaisa': 500000},
          {'memberId': 'm-2', 'displayName': 'Tariq Islam', 'balancePaisa': 500000},
        ],
        'transferAmountPaisa': 200000,
      });
      expect(positive.afterBalances[0].balancePaisa, 500000);
      expect(positive.afterBalances[1].balancePaisa, 500000);

      final negative = UncombinePreviewModel.fromJson({
        'groupId': 'cg-2',
        'groupName': 'Nadia & Rafiq',
        'combinedBalancePaisa': -50000,
        'afterBalances': [
          {'memberId': 'm-3', 'displayName': 'Nadia Rahman', 'balancePaisa': -25000},
          {'memberId': 'm-4', 'displayName': 'Rafiq Hasan', 'balancePaisa': -25000},
        ],
        'transferAmountPaisa': 0,
      });
      expect(negative.combinedBalancePaisa, -50000);
      expect(negative.afterBalances[0].balancePaisa, -25000);
    });
  });

  group('Phase 14.4 — Individual Member Dashboard', () {
    testWidgets('renders ONLY CombinedGroupDashboardScreen for actively combined members with zero separate personal dashboard',
        (tester) async {
      final repo = _FakeMembersRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
        memberDashboards: {
          'm-1': IndividualMemberDashboardData(
            memberName: 'Farhan Admin',
            memberSummary: _memberA,
            activeCombinedGroup: _activeGroup,
            combinedDashboardOnly: true,
            redirectToCombinedGroupId: _activeGroup.id,
            selectedMonth: '2026-04',
            transactions: const [],
          ),
        },
      );

      await _pumpScoped(
        tester: tester,
        child: const IndividualMemberDashboardScreen(memberId: 'm-1'),
        profile: _memberUser,
        repo: repo,
      );

      expect(find.text('Combined Group Overview'), findsOneWidget);
      expect(find.text('Combined Current Balance'), findsOneWidget);
      expect(find.text('Farhan & Tariq'), findsOneWidget);
      expect(find.text('৳8,000'), findsOneWidget);
      expect(find.text('Combined Members'), findsOneWidget);
      // Must NOT display separate personal dashboard or standalone personal balance
      expect(find.text('Member Contribution & Share Attribution'), findsNothing);
      expect(find.text('Tap a member to inspect their individual dashboard'), findsNothing);
      expect(find.text('৳5,000'), findsNothing);
    });

    testWidgets('shows ungrouped member Current Balance, Deposits, and Expense Share',
        (tester) async {
      final repo = _FakeMembersRepository(
        members: [_memberC],
        groups: const [],
        memberDashboards: {
          'm-3': IndividualMemberDashboardData(
            memberName: 'Nadia Rahman',
            memberSummary: _memberC,
            selectedMonth: '2026-04',
            monthlyStatement: const MonthlyMemberStatementModel(
              memberId: 'm-3',
              displayName: 'Nadia Rahman',
              openingBalancePaisa: 100000,
              monthlyDepositsPaisa: 300000,
              monthlyExpenseSharePaisa: 50000,
              closingBalancePaisa: 350000,
            ),
            transactions: const [],
          ),
        },
      );

      await _pumpScoped(
        tester: tester,
        child: const IndividualMemberDashboardScreen(memberId: 'm-3'),
        profile: _memberUser,
        repo: repo,
      );

      expect(find.text('Nadia Rahman'), findsOneWidget);
      expect(find.text('Current Balance'), findsOneWidget);
      expect(find.text('৳3,500'), findsWidgets);
    });
  });

  group('Phase 14.4 — Combined Members Admin Panel', () {
    testWidgets('blocks non-Admin users cleanly', (tester) async {
      final repo = _FakeMembersRepository(members: [_memberC, _memberD], groups: const []);
      await _pumpScoped(
        tester: tester,
        child: const CombinedMembersAdminScreen(),
        profile: _memberUser,
        repo: repo,
      );

      expect(find.text('Admin permission required'), findsOneWidget);
    });

    testWidgets('Admin selects exactly two eligible members, confirms, and creates Combined Group',
        (tester) async {
      final repo = _FakeMembersRepository(
        members: [_memberA, _memberB, _memberC, _memberD],
        groups: [_activeGroup],
      );

      await _pumpScoped(
        tester: tester,
        child: const CombinedMembersAdminScreen(),
        profile: _adminUser,
        repo: repo,
      );

      // Only ungrouped active members (m-3, m-4) appear as selectable
      expect(find.byKey(const Key('eligible_member_option_m-1')), findsNothing);
      expect(find.byKey(const Key('eligible_member_option_m-3')), findsOneWidget);
      expect(find.byKey(const Key('eligible_member_option_m-4')), findsOneWidget);

      await tester.tap(find.byKey(const Key('eligible_member_option_m-3')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('eligible_member_option_m-4')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('combine_review_card')), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('combined_group_name_field')),
        'Nadia & Rafiq Shared',
      );
      await tester.ensureVisible(find.byKey(const Key('combine_members_submit_button')));
      await tester.tap(find.byKey(const Key('combine_members_submit_button')));
      await tester.pumpAndSettle();

      expect(find.text('Combine Household Members?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('confirm_combine_dialog_button')));
      await tester.pumpAndSettle();

      expect(repo.lastCreatedGroupMemberIds, ['m-3', 'm-4']);
      expect(repo.lastCreatedGroupName, 'Nadia & Rafiq Shared');
    });

    testWidgets('Admin previews 50/50 split and confirms Uncombine', (tester) async {
      final repo = _FakeMembersRepository(
        members: [_memberA, _memberB, _memberC, _memberD],
        groups: [_activeGroup],
        uncombinePreview: const UncombinePreviewModel(
          groupId: 'cg-1',
          groupName: 'Farhan & Tariq',
          combinedBalancePaisa: 1000000,
          beforeBalances: [
            UncombineBalanceEntry(memberId: 'm-1', displayName: 'Farhan Admin', balancePaisa: 700000),
            UncombineBalanceEntry(memberId: 'm-2', displayName: 'Tariq Islam', balancePaisa: 300000),
          ],
          afterBalances: [
            UncombineBalanceEntry(memberId: 'm-1', displayName: 'Farhan Admin', balancePaisa: 500000),
            UncombineBalanceEntry(memberId: 'm-2', displayName: 'Tariq Islam', balancePaisa: 500000),
          ],
          transferAmountPaisa: 200000,
        ),
      );

      await _pumpScoped(
        tester: tester,
        child: const CombinedMembersAdminScreen(),
        profile: _adminUser,
        repo: repo,
      );

      await tester.ensureVisible(find.byKey(const Key('uncombine_group_button_cg-1')));
      await tester.tap(find.byKey(const Key('uncombine_group_button_cg-1')));
      await tester.pumpAndSettle();

      expect(find.text('Uncombine "Farhan & Tariq"?'), findsOneWidget);
      expect(find.text('৳10,000'), findsOneWidget);
      expect(find.text('৳5,000'), findsNWidgets(2));

      await tester.tap(find.byKey(const Key('confirm_uncombine_dialog_button')));
      await tester.pumpAndSettle();

      expect(repo.lastUncombinedGroupId, 'cg-1');
    });

    testWidgets('Socket.IO combined_group:created event refreshes combinedGroupsProvider',
        (tester) async {
      final socket = _TestSocketService();
      final repo = _FakeMembersRepository(
        members: [_memberA, _memberB, _memberC, _memberD],
        groups: [_activeGroup],
      );

      await _pumpScoped(
        tester: tester,
        child: const CombinedMembersAdminScreen(),
        profile: _adminUser,
        repo: repo,
        socket: socket,
      );

      final initialFetches = repo.combinedGroupsFetchCount;
      socket.emitEvent('combined_group:created');
      await tester.pumpAndSettle();
      expect(repo.combinedGroupsFetchCount, greaterThan(initialFetches));
    });
  });

  group('Phase 14.4 — Member Management & Responsive Dark Theme', () {
    testWidgets('AllMembersScreen shows Admin Combined & Add Member controls on tablet dark theme',
        (tester) async {
      tester.view.physicalSize = const Size(1024, 768);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final repo = _FakeMembersRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
      );

      await _pumpScoped(
        tester: tester,
        child: const AllMembersScreen(),
        profile: _adminUser,
        repo: repo,
        themeMode: ThemeMode.dark,
      );

      expect(find.byKey(const Key('all_members_add_member_fab')), findsOneWidget);
      expect(find.byKey(const Key('all_members_combined_shortcut_card')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('MemberDetailsScreen requires confirmation before deactivating member',
        (tester) async {
      final repo = _FakeMembersRepository(members: [_memberC], groups: const []);
      await _pumpScoped(
        tester: tester,
        child: const MemberDetailsScreen(memberId: 'm-3'),
        profile: _adminUser,
        repo: repo,
      );

      await tester.ensureVisible(find.byKey(const Key('member_details_toggle_status_button')));
      await tester.tap(find.byKey(const Key('member_details_toggle_status_button')));
      await tester.pumpAndSettle();

      expect(find.text('Deactivate Nadia Rahman?'), findsOneWidget);
      await tester.tap(find.byKey(const Key('confirm_member_status_dialog_button')));
      await tester.pumpAndSettle();

      expect(repo.lastStatusToggle, (memberId: 'm-3', isActive: false));
    });

    testWidgets('MemberDetailsScreen renders Expense Payer Credits row alongside deposits and share',
        (tester) async {
      const payerMember = MemberModel(
        id: 'm-3',
        userId: 'u-member',
        displayName: 'Nadia Rahman',
        email: 'nadia@household.com',
        phone: '',
        role: 'MEMBER',
        isActive: true,
        joiningDate: '2026-01-01',
        deactivatedDate: '',
        avatarColorIndex: 1,
        totalDepositsPaisa: 0,
        totalExpensePayerCreditPaisa: 400000,
        totalExpenseSharePaisa: 100000,
        currentBalancePaisa: 300000,
      );
      final repo = _FakeMembersRepository(members: const [payerMember], groups: const []);
      await _pumpScoped(
        tester: tester,
        child: const MemberDetailsScreen(memberId: 'm-3'),
        profile: _adminUser,
        repo: repo,
      );

      expect(find.text('Expense Payer Credits'), findsOneWidget);
      expect(find.text('৳4,000'), findsOneWidget);
      expect(find.text('৳3,000'), findsOneWidget);
      expect(find.text('৳1,000'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('AllMembersScreen routes combined members directly to Combined Dashboard and MemberDetailsScreen hides personal financials while combined',
        (tester) async {
      final repo = _FakeMembersRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
      );

      var openedRoute = '';
      await _pumpScoped(
        tester: tester,
        child: const AllMembersScreen(),
        profile: _adminUser,
        repo: repo,
        extraRoutes: [
          GoRoute(
            path: AppRoutes.combinedGroupDashboardPattern,
            builder: (_, state) {
              openedRoute = state.uri.toString();
              return const Scaffold(body: Text('Combined Target'));
            },
          ),
        ],
      );

      await tester.tap(find.byKey(const Key('all_members_tile_m-1')));
      await tester.pumpAndSettle();
      expect(openedRoute, AppRoutes.combinedGroupDashboard('cg-1'));

      // MemberDetailsScreen for combined member hides personal financial totals & personal history
      await _pumpScoped(
        tester: tester,
        child: const MemberDetailsScreen(memberId: 'm-1'),
        profile: _adminUser,
        repo: repo,
      );
      expect(find.text('Active Combined Group Member'), findsOneWidget);
      expect(find.text('Current Balance'), findsNothing);
      expect(find.text('Total Deposits'), findsNothing);
      expect(find.text('Expense Payer Credits'), findsNothing);
      expect(find.text('Expense Share'), findsNothing);
      expect(find.byKey(const Key('member_details_transactions_card')), findsNothing);
    });
  });
}
