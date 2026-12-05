import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:houseledger_mobile/core/navigation/app_router.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/storage/token_storage.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/features/auth/auth_repository.dart';
import 'package:houseledger_mobile/features/dashboard/combined_group_dashboard_screen.dart';
import 'package:houseledger_mobile/features/members/member_screens.dart';
import 'package:houseledger_mobile/features/reports/monthly_summary_screen.dart';
import 'package:houseledger_mobile/features/settings/profile_settings_notifications_screens.dart';
import 'package:houseledger_mobile/features/shared/models/ledger_models.dart';
import 'package:houseledger_mobile/features/shared/providers/app_providers.dart';
import 'package:houseledger_mobile/features/shared/repositories/houseledger_repository.dart';

class _InMemoryTokenStorage extends TokenStorage {
  String? _access = 'access-token';
  String? _refresh = 'refresh-token';
  String? _pwdChangeToken;

  @override
  Future<void> saveTokens({required String accessToken, required String refreshToken}) async {
    _access = accessToken;
    _refresh = refreshToken;
    _pwdChangeToken = null;
  }

  @override
  Future<void> savePasswordChangeToken(String token) async {
    _pwdChangeToken = token;
    _access = null;
    _refresh = null;
  }

  @override
  Future<String?> getAccessToken() async => _access;

  @override
  Future<String?> getRefreshToken() async => _refresh;

  @override
  Future<String?> getPasswordChangeToken() async => _pwdChangeToken;

  @override
  Future<void> clearPasswordChangeToken() async => _pwdChangeToken = null;

  @override
  Future<void> clearTokens() async {
    _access = null;
    _refresh = null;
    _pwdChangeToken = null;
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

  AuthUserProfile profile;
  int logoutCalls = 0;

  @override
  Future<AuthUserProfile> fetchMe() async => profile;

  @override
  Future<void> logout(String? refreshToken) async {
    logoutCalls += 1;
  }
}

class _FakePhase147Repository extends HouseLedgerRepository {
  _FakePhase147Repository({
    required this.household,
    required this.members,
    required this.groups,
    required this.memberTransactions,
    required this.notifications,
    required this.auditLogs,
    this.authRepo,
  }) : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  HouseholdInfo household;
  final List<MemberModel> members;
  final List<CombinedGroupModel> groups;
  final List<TransactionModel> memberTransactions;
  List<NotificationModel> notifications;
  final List<AuditLogModel> auditLogs;
  final _FakeAuthRepo? authRepo;

  int updateProfileCalls = 0;
  Map<String, dynamic>? lastProfilePayload;
  int updateSettingsCalls = 0;
  int regenerateInviteCalls = 0;
  int markReadCalls = 0;
  int markAllReadCalls = 0;

  @override
  Future<HouseholdDashboardData> fetchHouseholdDashboard({String? yearMonth}) async {
    return HouseholdDashboardData(
      household: household,
      totalBalancePaisa: 1200000,
      totalDepositsPaisa: 2100000,
      totalExpensesPaisa: 900000,
      activeMembersCount: members.where((m) => m.isActive).length,
      totalMembersCount: members.length,
      members: members,
      combinedGroups: groups.where((g) => g.isActive).toList(),
      recentTransactions: memberTransactions,
      monthlyTrends: const [
        (label: 'Feb', expensesPaisa: 400000, depositsPaisa: 900000),
        (label: 'Mar', expensesPaisa: 500000, depositsPaisa: 1200000),
      ],
      pendingRequestsCount: 2,
      unreadNotificationsCount: notifications.where((n) => !n.isRead).length,
    );
  }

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
    final m = members.firstWhere((e) => e.id == memberId);
    return IndividualMemberDashboardData(
      memberName: m.displayName,
      memberSummary: m,
      selectedMonth: yearMonth ?? '2026-03',
      transactions: memberTransactions,
    );
  }

  @override
  Future<List<CombinedGroupModel>> fetchCombinedGroups({String status = 'ACTIVE'}) async {
    if (status == 'ALL') return groups;
    return groups.where((g) => g.status == status).toList(growable: false);
  }

  @override
  Future<CombinedGroupDashboardData> fetchCombinedGroupDashboard(
    String groupId, {
    String? yearMonth,
  }) async {
    final g = groups.firstWhere((e) => e.id == groupId);
    return CombinedGroupDashboardData(
      selectedMonth: yearMonth ?? '2026-03',
      combinedGroup: g,
      monthlyStatement: CombinedGroupMonthlyStatementModel(
        yearMonth: yearMonth ?? '2026-03',
        openingBalancePaisa: 500000,
        monthlyDepositsPaisa: 600000,
        monthlyExpenseSharePaisa: 200000,
        closingBalancePaisa: g.currentBalancePaisa,
      ),
      transactions: memberTransactions,
    );
  }

  @override
  Future<void> updateProfile({
    required String fullName,
    required String phone,
    required int avatarColorIndex,
  }) async {
    updateProfileCalls += 1;
    lastProfilePayload = {
      'fullName': fullName,
      'phone': phone,
      'avatarColorIndex': avatarColorIndex,
    };
    if (authRepo != null) {
      final prev = authRepo!.profile;
      authRepo!.profile = AuthUserProfile(
        id: prev.id,
        fullName: fullName,
        email: prev.email,
        phone: phone,
        avatarColorIndex: avatarColorIndex,
        household: prev.household,
        membershipId: prev.membershipId,
        role: prev.role,
        joiningDate: prev.joiningDate,
        isActive: prev.isActive,
        currentBalancePaisa: prev.currentBalancePaisa,
      );
    }
  }

  @override
  Future<HouseholdInfo> fetchHouseholdSettings() async => household;

  @override
  Future<DatabaseStatusModel> fetchDatabaseStatus() async => DatabaseStatusModel(
        isLive: true,
        statusLabel: 'Database is Live',
        engine: 'MongoDB',
        state: 'connected',
        latencyMs: 24,
        membersCount: members.length,
        transactionsCount: memberTransactions.length,
        approvalRequestsCount: 2,
        auditLogsCount: auditLogs.length,
        checkedAt: '2026-03-20T10:00:00.000Z',
      );

  @override
  Future<HouseholdInfo> updateHouseholdSettings({
    required String name,
    String address = '',
    String notes = '',
  }) async {
    updateSettingsCalls += 1;
    household = HouseholdInfo(
      id: household.id,
      name: name,
      currencyCode: household.currencyCode,
      currencySymbol: household.currencySymbol,
      inviteCode: household.inviteCode,
      address: address,
      notes: notes,
    );
    return household;
  }

  @override
  Future<String> regenerateInviteCode() async {
    regenerateInviteCalls += 1;
    household = HouseholdInfo(
      id: household.id,
      name: household.name,
      currencyCode: household.currencyCode,
      currencySymbol: household.currencySymbol,
      inviteCode: 'HL-NEW99',
      address: household.address,
      notes: household.notes,
    );
    return 'HL-NEW99';
  }

  @override
  Future<({List<NotificationModel> items, int unreadCount})> fetchNotifications() async {
    return (
      items: notifications,
      unreadCount: notifications.where((n) => !n.isRead).length,
    );
  }

  @override
  Future<({List<NotificationModel> items, int unreadCount, PaginationMeta meta})>
      fetchNotificationsPage({
    int page = 1,
    int limit = 50,
  }) async {
    final res = await fetchNotifications();
    final start = (page - 1) * limit;
    final slice = start >= res.items.length
        ? const <NotificationModel>[]
        : res.items.sublist(start, (start + limit).clamp(0, res.items.length));
    final totalPages = res.items.isEmpty ? 1 : (res.items.length / limit).ceil();
    return (
      items: slice,
      unreadCount: res.unreadCount,
      meta: PaginationMeta(
        page: page,
        limit: limit,
        total: res.items.length,
        totalPages: totalPages,
      ),
    );
  }

  @override
  Future<void> markNotificationRead(String notificationId) async {
    markReadCalls += 1;
    notifications = notifications
        .map(
          (n) => n.id == notificationId
              ? NotificationModel(
                  id: n.id,
                  type: n.type,
                  title: n.title,
                  message: n.message,
                  referenceType: n.referenceType,
                  referenceId: n.referenceId,
                  isRead: true,
                  createdAt: n.createdAt,
                  actorName: n.actorName,
                )
              : n,
        )
        .toList(growable: false);
  }

  @override
  Future<void> markAllNotificationsRead() async {
    markAllReadCalls += 1;
    notifications = notifications
        .map(
          (n) => NotificationModel(
            id: n.id,
            type: n.type,
            title: n.title,
            message: n.message,
            referenceType: n.referenceType,
            referenceId: n.referenceId,
            isRead: true,
            createdAt: n.createdAt,
            actorName: n.actorName,
          ),
        )
        .toList(growable: false);
  }

  @override
  Future<List<AuditLogModel>> fetchAuditLogs({int limit = 50}) async => auditLogs;

  @override
  Future<PaginatedResult<AuditLogModel>> fetchAuditLogsPage({
    int page = 1,
    int limit = 50,
  }) async {
    final all = await fetchAuditLogs(limit: limit);
    final start = (page - 1) * limit;
    final slice = start >= all.length
        ? const <AuditLogModel>[]
        : all.sublist(start, (start + limit).clamp(0, all.length));
    final totalPages = all.isEmpty ? 1 : (all.length / limit).ceil();
    return PaginatedResult<AuditLogModel>(
      items: slice,
      meta: PaginationMeta(
        page: page,
        limit: limit,
        total: all.length,
        totalPages: totalPages,
      ),
    );
  }

  @override
  Future<({
    MonthlyReportModel report,
    List<({String label, int expensesPaisa, int depositsPaisa})> trends,
  })> fetchMonthlySummary({String? yearMonth}) async {
    return (
      report: MonthlyReportModel(
        yearMonth: yearMonth ?? '2026-03',
        openingBalancePaisa: 700000,
        monthlyDepositsPaisa: 1000000,
        monthlyExpensesPaisa: 500000,
        closingBalancePaisa: 1200000,
        depositCount: 2,
        expenseCount: 4,
        memberStatements: const [
          MonthlyMemberStatementModel(
            memberId: 'm-1',
            displayName: 'Farhan Admin',
            openingBalancePaisa: 400000,
            monthlyDepositsPaisa: 600000,
            monthlyExpenseSharePaisa: 250000,
            closingBalancePaisa: 750000,
          ),
        ],
      ),
      trends: const [
        (label: 'Feb', expensesPaisa: 420000, depositsPaisa: 800000),
        (label: 'Mar', expensesPaisa: 500000, depositsPaisa: 1000000),
      ],
    );
  }
}

const _household = HouseholdInfo(
  id: 'hh-1',
  name: 'Banani Flat 7A',
  currencyCode: 'BDT',
  currencySymbol: '৳',
  inviteCode: 'HL-12345',
  address: 'Road 11, Banani, Dhaka',
  notes: 'Shared utilities split equally on 1st of month',
);

const _adminProfile = AuthUserProfile(
  id: 'u-admin',
  fullName: 'Farhan Admin',
  email: 'farhan@houseledger.app',
  phone: '01711000111',
  avatarColorIndex: 0,
  household: _household,
  membershipId: 'm-1',
  role: 'ADMIN',
  joiningDate: '2026-01-01',
  currentBalancePaisa: 700000,
);

const _memberProfile = AuthUserProfile(
  id: 'u-member',
  fullName: 'Nadia Rahman',
  email: 'nadia@houseledger.app',
  phone: '01722000222',
  avatarColorIndex: 2,
  household: _household,
  membershipId: 'm-3',
  role: 'MEMBER',
  joiningDate: '2026-01-10',
  currentBalancePaisa: 300000,
);

const _sampleMembers = <MemberModel>[
  MemberModel(
    id: 'm-1',
    userId: 'u-admin',
    displayName: 'Farhan Admin',
    email: 'farhan@houseledger.app',
    phone: '01711000111',
    role: 'ADMIN',
    isActive: true,
    joiningDate: '2026-01-01',
    deactivatedDate: '',
    avatarColorIndex: 0,
    totalDepositsPaisa: 1000000,
    totalExpenseSharePaisa: 300000,
    currentBalancePaisa: 700000,
    activeCombinedGroupId: 'grp-active',
  ),
  MemberModel(
    id: 'm-2',
    userId: 'u-tariq',
    displayName: 'Tariq Islam',
    email: 'tariq@houseledger.app',
    phone: '01733000333',
    role: 'MEMBER',
    isActive: true,
    joiningDate: '2026-01-05',
    deactivatedDate: '',
    avatarColorIndex: 1,
    totalDepositsPaisa: 500000,
    totalExpenseSharePaisa: 300000,
    currentBalancePaisa: 200000,
    activeCombinedGroupId: 'grp-active',
  ),
  MemberModel(
    id: 'm-3',
    userId: 'u-member',
    displayName: 'Nadia Rahman',
    email: 'nadia@houseledger.app',
    phone: '01722000222',
    role: 'MEMBER',
    isActive: true,
    joiningDate: '2026-01-10',
    deactivatedDate: '',
    avatarColorIndex: 2,
    totalDepositsPaisa: 600000,
    totalExpenseSharePaisa: 300000,
    currentBalancePaisa: 300000,
  ),
];

final _sampleGroups = <CombinedGroupModel>[
  CombinedGroupModel(
    id: 'grp-active',
    name: 'Farhan & Tariq',
    status: 'ACTIVE',
    memberIds: const ['m-1', 'm-2'],
    memberCount: 2,
    combinedDate: '2026-02-01',
    combinedByName: 'Farhan Admin',
    totalDepositsPaisa: 1500000,
    totalExpenseSharePaisa: 600000,
    currentBalancePaisa: 900000,
    members: [_sampleMembers[0], _sampleMembers[1]],
  ),
  CombinedGroupModel(
    id: 'grp-uncombined',
    name: 'Past Combined Group',
    status: 'UNCOMBINED',
    memberIds: const ['m-2', 'm-3'],
    memberCount: 2,
    combinedDate: '2026-01-10',
    combinedByName: 'Farhan Admin',
    uncombinedDate: '2026-02-20',
    uncombinedByName: 'Farhan Admin',
    totalDepositsPaisa: 800000,
    totalExpenseSharePaisa: 400000,
    currentBalancePaisa: 400000,
    members: [_sampleMembers[1], _sampleMembers[2]],
  ),
];

const _sampleTransactions = <TransactionModel>[
  TransactionModel(
    id: 'tx-1',
    type: 'EXPENSE',
    status: 'ACTIVE',
    title: 'Internet & Fiber Bill',
    description: 'Monthly broadband',
    amountPaisa: 150000,
    effectiveDate: '2026-03-08',
    targetMemberId: '',
    targetMemberName: '',
    paidByMemberId: 'm-3',
    paidByName: 'Nadia Rahman',
    createdByUserId: 'u-member',
    createdByName: 'Nadia Rahman',
    shares: [
      ExpenseShareModel(memberId: 'm-1', memberName: 'Farhan Admin', sharePaisa: 50000),
      ExpenseShareModel(memberId: 'm-2', memberName: 'Tariq Islam', sharePaisa: 50000),
      ExpenseShareModel(memberId: 'm-3', memberName: 'Nadia Rahman', sharePaisa: 50000),
    ],
    revisionCount: 0,
    memberSignedImpactPaisa: -50000,
    groupSignedImpactPaisa: -100000,
  ),
];

const _sampleNotifications = <NotificationModel>[
  NotificationModel(
    id: 'n-1',
    type: 'MEMBERS_COMBINED',
    title: 'Members Combined',
    message: 'Farhan Admin and Tariq Islam were combined into Farhan & Tariq.',
    referenceType: 'COMBINED_GROUP',
    referenceId: 'grp-active',
    isRead: false,
    createdAt: '2026-03-10T09:00:00.000Z',
    actorName: 'Farhan Admin',
  ),
  NotificationModel(
    id: 'n-2',
    type: 'REQUEST_SUBMITTED',
    title: 'Edit Request Submitted',
    message: 'Tariq Islam requested an edit on Internet & Fiber Bill.',
    referenceType: 'APPROVAL_REQUEST',
    referenceId: 'req-1',
    isRead: false,
    createdAt: '2026-03-11T10:30:00.000Z',
    actorName: 'Tariq Islam',
  ),
  NotificationModel(
    id: 'n-3',
    type: 'EXPENSE_CREATED',
    title: 'Expense Added',
    message: 'Nadia Rahman added Internet & Fiber Bill (৳1,500).',
    referenceType: 'TRANSACTION',
    referenceId: 'tx-1',
    isRead: true,
    createdAt: '2026-03-08T12:00:00.000Z',
    actorName: 'Nadia Rahman',
  ),
];

const _sampleAuditLogs = <AuditLogModel>[
  AuditLogModel(
    id: 'log-1',
    action: 'MEMBERS_COMBINED',
    actorName: 'Farhan Admin',
    targetType: 'COMBINED_GROUP',
    targetId: 'grp-active',
    summary: 'Combined Farhan Admin & Tariq Islam into Farhan & Tariq',
    createdAt: '2026-03-10T09:00:00.000Z',
  ),
  AuditLogModel(
    id: 'log-2',
    action: 'HOUSEHOLD_UPDATED',
    actorName: 'Farhan Admin',
    targetType: 'HOUSEHOLD',
    targetId: 'hh-1',
    summary: 'Updated household settings for Banani Flat 7A',
    createdAt: '2026-03-09T14:00:00.000Z',
  ),
];

Future<ProviderContainer> _pumpIsolatedScreen(
  WidgetTester tester, {
  required Widget home,
  required AuthUserProfile currentUser,
  required _FakePhase147Repository repo,
  _FakeAuthRepo? authRepo,
  ThemeMode themeMode = ThemeMode.light,
  Size viewport = const Size(390, 844),
  List<String>? pushedRoutes,
}) async {
  tester.view.physicalSize = viewport;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(() {
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });

  final fakeAuthRepo = authRepo ?? _FakeAuthRepo(currentUser);
  final storage = _InMemoryTokenStorage();
  final socket = _TestSocketService();

  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(path: '/', builder: (_, __) => home),
      GoRoute(
        path: '/combined-groups/:groupId/dashboard',
        builder: (_, s) {
          pushedRoutes?.add('/combined-groups/${s.pathParameters['groupId']}/dashboard');
          return Scaffold(
            appBar: AppBar(title: const Text('Combined Group')),
            body: Text('Group:${s.pathParameters['groupId']}'),
          );
        },
      ),
      GoRoute(
        path: '/approvals/:requestId',
        builder: (_, s) {
          pushedRoutes?.add('/approvals/${s.pathParameters['requestId']}');
          return Scaffold(
            appBar: AppBar(title: const Text('Approval')),
            body: Text('Approval:${s.pathParameters['requestId']}'),
          );
        },
      ),
      GoRoute(
        path: '/transactions/:id',
        builder: (_, s) {
          pushedRoutes?.add('/transactions/${s.pathParameters['id']}');
          return Scaffold(
            appBar: AppBar(title: const Text('Transaction')),
            body: Text('Tx:${s.pathParameters['id']}'),
          );
        },
      ),
      GoRoute(
        path: '/members/:id/dashboard',
        builder: (_, s) {
          pushedRoutes?.add('/members/${s.pathParameters['id']}/dashboard');
          return Scaffold(
            appBar: AppBar(title: const Text('Member')),
            body: Text('MemberDash:${s.pathParameters['id']}'),
          );
        },
      ),
      GoRoute(
        path: '/admin/combined-groups',
        builder: (_, __) {
          pushedRoutes?.add('/admin/combined-groups');
          return Scaffold(
            appBar: AppBar(title: const Text('Combined Admin')),
            body: const Text('Combined Admin Route'),
          );
        },
      ),
      GoRoute(
        path: '/profile/change-password',
        builder: (_, __) {
          pushedRoutes?.add('/profile/change-password');
          return Scaffold(
            appBar: AppBar(title: const Text('Change Password')),
            body: const Text('Change Password Route'),
          );
        },
      ),
    ],
  );

  final container = ProviderContainer(
    overrides: [
      tokenStorageProvider.overrideWithValue(storage),
      socketServiceProvider.overrideWithValue(socket),
      authRepositoryProvider.overrideWithValue(fakeAuthRepo),
      repositoryProvider.overrideWithValue(repo),
    ],
  );
  addTearDown(container.dispose);

  await tester.pumpWidget(
    UncontrolledProviderScope(
      key: UniqueKey(),
      container: container,
      child: MaterialApp.router(
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        themeMode: themeMode,
        routerConfig: router,
      ),
    ),
  );
  await tester.pumpAndSettle();
  return container;
}

void main() {
  group('Phase 14.7 — Profile Screen', () {
    testWidgets('views profile, updates name & phone, toggles theme, and opens logout dialog',
        (tester) async {
      final authRepo = _FakeAuthRepo(_memberProfile);
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
        authRepo: authRepo,
      );

      final container = await _pumpIsolatedScreen(
        tester,
        home: const ProfileScreen(),
        currentUser: _memberProfile,
        repo: repo,
        authRepo: authRepo,
      );

      expect(find.text('Nadia Rahman'), findsWidgets);
      expect(find.text('nadia@houseledger.app'), findsOneWidget);
      expect(find.text('MEMBER'), findsOneWidget);

      await tester.ensureVisible(find.byKey(const Key('profile_name_field')));
      await tester.enterText(find.byKey(const Key('profile_name_field')), 'Nadia R. Khan');
      await tester.ensureVisible(find.byKey(const Key('profile_phone_field')));
      await tester.enterText(find.byKey(const Key('profile_phone_field')), '01799888777');
      await tester.ensureVisible(find.byKey(const Key('profile_save_button')));
      await tester.tap(find.byKey(const Key('profile_save_button')));
      await tester.pumpAndSettle();

      expect(repo.updateProfileCalls, 1);
      expect(repo.lastProfilePayload?['fullName'], 'Nadia R. Khan');
      expect(repo.lastProfilePayload?['phone'], '01799888777');

      // Switch to Dark theme mode
      await tester.ensureVisible(find.byKey(const Key('profile_theme_mode_selector')));
      await tester.tap(find.text('Dark'));
      await tester.pumpAndSettle();
      expect(container.read(themeModeProvider), ThemeMode.dark);

      // Logout confirmation dialog opens on Sign Out tap
      await tester.ensureVisible(find.byKey(const Key('profile_sign_out_button')));
      await tester.tap(find.byKey(const Key('profile_sign_out_button')));
      await tester.pumpAndSettle();
      expect(find.text('Sign Out of HouseLedger?'), findsOneWidget);
    });
  });

  group('Phase 14.7 — Member Details & Combined Group Details', () {
    testWidgets('MemberDetailsScreen renders member info, balance, deposits, expense shares & transaction history',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      await _pumpIsolatedScreen(
        tester,
        home: const MemberDetailsScreen(memberId: 'm-3'),
        currentUser: _memberProfile,
        repo: repo,
      );

      expect(find.text('Nadia Rahman'), findsWidgets);
      expect(find.text('Current Balance'), findsOneWidget);
      expect(find.text('Total Deposits'), findsOneWidget);
      expect(find.text('Expense Share'), findsOneWidget);
      expect(find.text('Transaction History'), findsOneWidget);
      expect(find.byKey(const Key('member_details_transactions_card')), findsOneWidget);
      expect(find.text('Internet & Fiber Bill'), findsOneWidget);
    });

    testWidgets('CombinedGroupDashboardScreen hides Deposit button for UNCOMBINED group & shows historical notice',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      // Active group for Admin -> shows + Deposit and Manage or Uncombine Group
      await _pumpIsolatedScreen(
        tester,
        home: const CombinedGroupDashboardScreen(groupId: 'grp-active'),
        currentUser: _adminProfile,
        repo: repo,
      );
      expect(find.byKey(const Key('combined_group_add_deposit_button')), findsOneWidget);
      expect(find.byKey(const Key('combined_group_manage_button')), findsOneWidget);
      expect(find.text('ACTIVE'), findsOneWidget);
      expect(find.text('Combined Members'), findsOneWidget);
      expect(find.byKey(const Key('combined_member_identity_m-1')), findsOneWidget);
      expect(find.text('Tap a member to inspect their individual dashboard'), findsNothing);

      // Uncombined group for Admin -> hides + Deposit, shows historical banner, and restores individual dashboard links
      await _pumpIsolatedScreen(
        tester,
        home: const CombinedGroupDashboardScreen(groupId: 'grp-uncombined'),
        currentUser: _adminProfile,
        repo: repo,
      );
      expect(find.byKey(const Key('combined_group_add_deposit_button')), findsNothing);
      expect(find.byKey(const Key('combined_group_manage_button')), findsNothing);
      expect(find.text('UNCOMBINED'), findsOneWidget);
      expect(find.byKey(const Key('uncombined_member_tile_m-2')), findsOneWidget);
      expect(find.textContaining('historical transactions are preserved'), findsOneWidget);
    });

    testWidgets('MoreMenuScreen and ProfileScreen route combined user to Combined Dashboard and show Combined Group balance',
        (tester) async {
      final pushedRoutes = <String>[];
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      // _adminProfile is m-1, which belongs to grp-active (Farhan & Tariq, balance ৳9,000)
      await _pumpIsolatedScreen(
        tester,
        home: const MoreMenuScreen(),
        currentUser: _adminProfile,
        repo: repo,
        pushedRoutes: pushedRoutes,
      );
      expect(find.text('My Combined Dashboard'), findsOneWidget);
      expect(find.text('My Personal Dashboard'), findsNothing);

      await tester.tap(find.byKey(const Key('more_menu_personal_dashboard_tile')));
      await tester.pumpAndSettle();
      expect(pushedRoutes, contains('/combined-groups/grp-active/dashboard'));

      await _pumpIsolatedScreen(
        tester,
        home: const ProfileScreen(),
        currentUser: _adminProfile,
        repo: repo,
        pushedRoutes: pushedRoutes,
      );
      expect(find.text('Open My Combined Dashboard'), findsOneWidget);
      expect(find.text('Open My Personal Dashboard'), findsNothing);
      expect(find.textContaining('Combined Group Balance'), findsOneWidget);
    });
  });

  group('Phase 14.7 — Admin Panel, Household Settings & Role-Based Navigation', () {
    testWidgets('AdminPanelScreen displays all 5 Admin controls for Admin and blocks non-Admin',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      // Admin sees all 5 hubs
      await _pumpIsolatedScreen(
        tester,
        home: const AdminPanelScreen(),
        currentUser: _adminProfile,
        repo: repo,
      );
      expect(find.byKey(const Key('admin_panel_members_tile')), findsOneWidget);
      expect(find.byKey(const Key('admin_panel_combined_members_tile')), findsOneWidget);
      expect(find.byKey(const Key('admin_panel_deposit_tile')), findsOneWidget);
      expect(find.byKey(const Key('admin_panel_password_reset_tile')), findsOneWidget);
      expect(find.byKey(const Key('admin_panel_household_settings_tile')), findsOneWidget);

      // Member sees unauthorized guard
      await _pumpIsolatedScreen(
        tester,
        home: const AdminPanelScreen(),
        currentUser: _memberProfile,
        repo: repo,
      );
      expect(find.byKey(const Key('admin_panel_unauthorized_view')), findsOneWidget);
      expect(find.byKey(const Key('admin_panel_deposit_tile')), findsNothing);
    });

    testWidgets('HouseholdSettingsScreen requires confirmation dialog before regenerating invite code',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      await _pumpIsolatedScreen(
        tester,
        home: const HouseholdSettingsScreen(),
        currentUser: _adminProfile,
        repo: repo,
      );

      expect(find.text('Database is Live'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.byKey(const Key('household_regenerate_code_button')),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      expect(find.text('HL-12345'), findsOneWidget);
      await tester.tap(find.byKey(const Key('household_regenerate_code_button')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('household_regenerate_code_dialog')), findsOneWidget);
      await tester.tap(find.byKey(const Key('household_regenerate_code_confirm')));
      await tester.pumpAndSettle();

      expect(repo.regenerateInviteCalls, 1);
      expect(find.text('HL-NEW99'), findsOneWidget);
    });

    testWidgets('MoreMenuScreen hides Admin Controls for Member and shows Admin Panel for Admin',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      await _pumpIsolatedScreen(
        tester,
        home: const MoreMenuScreen(),
        currentUser: _memberProfile,
        repo: repo,
      );
      expect(find.byKey(const Key('more_menu_admin_panel_tile')), findsNothing);
      expect(find.byKey(const Key('more_menu_add_deposit_tile')), findsNothing);

      await _pumpIsolatedScreen(
        tester,
        home: const MoreMenuScreen(),
        currentUser: _adminProfile,
        repo: repo,
      );
      expect(find.byKey(const Key('more_menu_admin_panel_tile')), findsOneWidget);
      expect(find.byKey(const Key('more_menu_add_deposit_tile')), findsOneWidget);
    });

    testWidgets('GoRouter blocks non-Admin from /admin, locks passwordChangeRequired, and handles expired sessions',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );
      final authRepo = _FakeAuthRepo(_memberProfile);
      final storage = _InMemoryTokenStorage();
      final socket = _TestSocketService();

      final container = ProviderContainer(
        overrides: [
          tokenStorageProvider.overrideWithValue(storage),
          socketServiceProvider.overrideWithValue(socket),
          authRepositoryProvider.overrideWithValue(authRepo),
          repositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          key: UniqueKey(),
          container: container,
          child: Consumer(
            builder: (context, ref, _) => MaterialApp.router(
              theme: AppTheme.lightTheme,
              darkTheme: AppTheme.darkTheme,
              routerConfig: ref.watch(appRouterProvider),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final router = container.read(appRouterProvider);

      // Non-Admin attempting to open /admin is redirected back to /dashboard
      router.go(AppRoutes.adminPanel);
      await tester.pumpAndSettle();
      expect(router.routerDelegate.currentConfiguration.uri.path, AppRoutes.dashboard);

      // Mandatory password change locks user to /mandatory-change-password
      container.read(authControllerProvider.notifier).state = const AuthState(
        status: AuthStatus.passwordChangeRequired,
        user: _memberProfile,
      );
      await tester.pumpAndSettle();
      expect(
        router.routerDelegate.currentConfiguration.uri.path,
        AppRoutes.mandatoryChangePassword,
      );

      // Expired session redirects to /login with clear error message
      await container.read(authControllerProvider.notifier).forceLogoutLocal(
            errorMessage: 'Your session expired. Please sign in again.',
          );
      await tester.pumpAndSettle();
      expect(router.routerDelegate.currentConfiguration.uri.path, AppRoutes.login);
      expect(find.text('Your session expired. Please sign in again.'), findsOneWidget);
    });
  });

  group('Phase 14.7 — Notifications, Activity Log & Responsive Dark Mode', () {
    testWidgets('NotificationsScreen filters by category, deep-links Combined Group alert, marks all read, and shows Activity Log',
        (tester) async {
      final pushedRoutes = <String>[];
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      await _pumpIsolatedScreen(
        tester,
        home: const NotificationsScreen(),
        currentUser: _adminProfile,
        repo: repo,
        pushedRoutes: pushedRoutes,
      );

      expect(find.text('Members Combined'), findsOneWidget);
      expect(find.text('Edit Request Submitted'), findsOneWidget);

      // Filter by Combined Groups
      await tester.ensureVisible(find.byKey(const Key('notif_filter_combined')));
      await tester.tap(find.byKey(const Key('notif_filter_combined')));
      await tester.pumpAndSettle();
      expect(find.text('Members Combined'), findsOneWidget);
      expect(find.text('Edit Request Submitted'), findsNothing);

      // Tapping Combined Group notification marks read and deep-links to Combined Group dashboard
      await tester.tap(find.byKey(const Key('notification_tile_n-1')));
      await tester.pumpAndSettle();
      expect(repo.markReadCalls, 1);
      expect(pushedRoutes, contains('/combined-groups/grp-active/dashboard'));

      // Return and switch to Activity Log tab
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('notifications_mark_all_read_button')));
      await tester.pumpAndSettle();
      expect(repo.markAllReadCalls, 1);

      await tester.tap(find.text('Activity Log'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('audit_log_tile_log-1')), findsOneWidget);
      expect(find.textContaining('Combined Farhan Admin & Tariq Islam'), findsOneWidget);
    });

    testWidgets('MonthlyFinancialSummaryScreen & AdminPanelScreen render cleanly in Tablet Dark Mode',
        (tester) async {
      final repo = _FakePhase147Repository(
        household: _household,
        members: _sampleMembers,
        groups: _sampleGroups,
        memberTransactions: _sampleTransactions,
        notifications: _sampleNotifications,
        auditLogs: _sampleAuditLogs,
      );

      await _pumpIsolatedScreen(
        tester,
        home: const MonthlyFinancialSummaryScreen(),
        currentUser: _adminProfile,
        repo: repo,
        themeMode: ThemeMode.dark,
        viewport: const Size(1024, 768),
      );
      expect(tester.takeException(), isNull);
      expect(find.text('Household Carry-Forward'), findsOneWidget);

      await _pumpIsolatedScreen(
        tester,
        home: const AdminPanelScreen(),
        currentUser: _adminProfile,
        repo: repo,
        themeMode: ThemeMode.dark,
        viewport: const Size(1024, 768),
      );
      expect(tester.takeException(), isNull);
      expect(find.text('Admin Panel'), findsOneWidget);
    });
  });
}
