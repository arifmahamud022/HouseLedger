import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/storage/token_storage.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/core/utils/currency_formatter.dart';
import 'package:houseledger_mobile/features/approvals/approval_screens.dart';
import 'package:houseledger_mobile/features/auth/auth_repository.dart';
import 'package:houseledger_mobile/features/shared/models/ledger_models.dart';
import 'package:houseledger_mobile/features/shared/providers/app_providers.dart';
import 'package:houseledger_mobile/features/shared/repositories/houseledger_repository.dart';
import 'package:houseledger_mobile/features/transactions/transaction_screens.dart';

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

  void emitEvent(String type, [Map<String, dynamic> data = const {}]) {
    _eventCtrl.add(
      RealtimeEvent(
        eventId: 'evt-${DateTime.now().microsecondsSinceEpoch}',
        type: type,
        householdId: 'hh-1',
        data: data,
      ),
    );
  }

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

  final AuthUserProfile profile;

  @override
  Future<AuthUserProfile> fetchMe() async => profile;
}

class _FakeLedgerRepository extends HouseLedgerRepository {
  _FakeLedgerRepository({
    required this.members,
    required this.combinedGroups,
    required this.transactions,
    required this.approvals,
    this.editCompleter,
  }) : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  final List<MemberModel> members;
  final List<CombinedGroupModel> combinedGroups;
  List<TransactionModel> transactions;
  List<ApprovalRequestModel> approvals;

  Completer<void>? editCompleter;

  int fetchTransactionsCalls = 0;
  Map<String, dynamic>? lastFetchTransactionsQuery;
  int fetchApprovalDetailsCalls = 0;

  int submitEditCalls = 0;
  Map<String, dynamic>? lastEditPayload;
  int submitDeleteCalls = 0;
  Map<String, dynamic>? lastDeletePayload;
  int approveCalls = 0;
  int rejectCalls = 0;
  String? lastDecisionNote;

  @override
  Future<List<MemberModel>> fetchMembers() async => members;

  @override
  Future<List<CombinedGroupModel>> fetchCombinedGroups({String status = 'ACTIVE'}) async {
    if (status == 'ALL') return combinedGroups;
    return combinedGroups.where((g) => g.status == status).toList(growable: false);
  }

  @override
  Future<List<TransactionModel>> fetchTransactions({
    String? search,
    String? type,
    String? status,
    String? memberId,
    String? combinedGroupId,
    String? yearMonth,
    String? startDate,
    String? endDate,
    String sort = 'newest',
  }) async {
    fetchTransactionsCalls += 1;
    lastFetchTransactionsQuery = {
      'search': search,
      'type': type,
      'status': status,
      'memberId': memberId,
      'combinedGroupId': combinedGroupId,
      'startDate': startDate,
      'endDate': endDate,
      'sort': sort,
    };

    return transactions.where((tx) {
      if (type != null && type.isNotEmpty && tx.type != type) return false;
      if (status != null && status.isNotEmpty && tx.status != status) return false;
      if (memberId != null && memberId.isNotEmpty) {
        final involved = tx.targetMemberId == memberId ||
            tx.paidByMemberId == memberId ||
            tx.fromMemberId == memberId ||
            tx.toMemberId == memberId ||
            tx.shares.any((s) => s.memberId == memberId);
        if (!involved) return false;
      }
      if (combinedGroupId != null && combinedGroupId.isNotEmpty) {
        CombinedGroupModel? targetGroup;
        for (final g in combinedGroups) {
          if (g.id == combinedGroupId) {
            targetGroup = g;
            break;
          }
        }
        if (targetGroup == null) return false;
        final matchesExplicit = tx.combinedGroupId == combinedGroupId;
        final matchesMember = targetGroup.memberIds.contains(tx.targetMemberId) ||
            targetGroup.memberIds.contains(tx.paidByMemberId) ||
            targetGroup.memberIds.contains(tx.fromMemberId) ||
            targetGroup.memberIds.contains(tx.toMemberId);
        if (!matchesExplicit && !matchesMember) return false;
      }
      if (search != null && search.isNotEmpty) {
        final q = search.toLowerCase();
        final match = tx.title.toLowerCase().contains(q) ||
            tx.description.toLowerCase().contains(q) ||
            tx.createdByName.toLowerCase().contains(q) ||
            tx.paidByName.toLowerCase().contains(q) ||
            tx.targetMemberName.toLowerCase().contains(q);
        if (!match) return false;
      }
      return true;
    }).toList(growable: false);
  }

  @override
  Future<PaginatedResult<TransactionModel>> fetchTransactionsPage({
    int page = 1,
    int limit = 50,
    String? search,
    String? type,
    String? status,
    String? memberId,
    String? combinedGroupId,
    String? yearMonth,
    String? startDate,
    String? endDate,
    String sort = 'newest',
  }) async {
    final all = await fetchTransactions(
      search: search,
      type: type,
      status: status,
      memberId: memberId,
      combinedGroupId: combinedGroupId,
      yearMonth: yearMonth,
      startDate: startDate,
      endDate: endDate,
      sort: sort,
    );
    final start = (page - 1) * limit;
    final slice = start >= all.length
        ? const <TransactionModel>[]
        : all.sublist(start, (start + limit).clamp(0, all.length));
    final totalPages = all.isEmpty ? 1 : (all.length / limit).ceil();
    return PaginatedResult<TransactionModel>(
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
  Future<({TransactionModel transaction, List<ApprovalRequestModel> requests})>
      fetchTransactionDetails(String transactionId) async {
    final tx = transactions.firstWhere((t) => t.id == transactionId);
    final reqs = approvals.where((r) => r.transactionId == transactionId).toList(growable: false);
    return (transaction: tx, requests: reqs);
  }

  @override
  Future<List<ApprovalRequestModel>> fetchApprovalRequests({String? status}) async {
    if (status == null || status.isEmpty) return approvals;
    return approvals.where((r) => r.status == status).toList(growable: false);
  }

  @override
  Future<PaginatedResult<ApprovalRequestModel>> fetchApprovalRequestsPage({
    int page = 1,
    int limit = 50,
    String? status,
  }) async {
    final all = await fetchApprovalRequests(status: status);
    final start = (page - 1) * limit;
    final slice = start >= all.length
        ? const <ApprovalRequestModel>[]
        : all.sublist(start, (start + limit).clamp(0, all.length));
    final totalPages = all.isEmpty ? 1 : (all.length / limit).ceil();
    return PaginatedResult<ApprovalRequestModel>(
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
  Future<ApprovalRequestModel> fetchApprovalRequestDetails(String requestId) async {
    fetchApprovalDetailsCalls += 1;
    return approvals.firstWhere((r) => r.id == requestId);
  }

  @override
  Future<void> submitEditRequest({
    required String transactionId,
    required String reason,
    required Map<String, dynamic> proposedChanges,
    String? idempotencyKey,
  }) async {
    submitEditCalls += 1;
    lastEditPayload = {
      'transactionId': transactionId,
      'reason': reason,
      'proposedChanges': proposedChanges,
    };
    if (editCompleter != null) {
      await editCompleter!.future;
    }
  }

  @override
  Future<void> submitDeleteRequest({
    required String transactionId,
    required String reason,
    String? idempotencyKey,
  }) async {
    submitDeleteCalls += 1;
    lastDeletePayload = {
      'transactionId': transactionId,
      'reason': reason,
    };
  }

  @override
  Future<void> approveRequest(
    String requestId, {
    String decisionNote = '',
    String? idempotencyKey,
  }) async {
    approveCalls += 1;
    lastDecisionNote = decisionNote;
    approvals = approvals.map((r) {
      if (r.id != requestId) return r;
      return ApprovalRequestModel(
        id: r.id,
        transactionId: r.transactionId,
        requestType: r.requestType,
        status: 'APPROVED',
        reason: r.reason,
        requesterUserId: r.requesterUserId,
        requesterName: r.requesterName,
        originalCreatorUserId: r.originalCreatorUserId,
        originalCreatorName: r.originalCreatorName,
        originalSnapshot: r.originalSnapshot,
        proposedChanges: r.proposedChanges,
        reviewerName: 'Nadia Reviewer',
        decisionNote: decisionNote,
        canViewerDecide: false,
        ineligibilityReason: 'Already processed',
        createdAt: r.createdAt,
        decidedAt: '2026-11-28T10:15:00.000Z',
      );
    }).toList(growable: false);
  }

  @override
  Future<void> rejectRequest(
    String requestId, {
    String decisionNote = '',
    String? idempotencyKey,
  }) async {
    rejectCalls += 1;
    lastDecisionNote = decisionNote;
    approvals = approvals.map((r) {
      if (r.id != requestId) return r;
      return ApprovalRequestModel(
        id: r.id,
        transactionId: r.transactionId,
        requestType: r.requestType,
        status: 'REJECTED',
        reason: r.reason,
        requesterUserId: r.requesterUserId,
        requesterName: r.requesterName,
        originalCreatorUserId: r.originalCreatorUserId,
        originalCreatorName: r.originalCreatorName,
        originalSnapshot: r.originalSnapshot,
        proposedChanges: r.proposedChanges,
        reviewerName: 'Nadia Reviewer',
        decisionNote: decisionNote,
        canViewerDecide: false,
        ineligibilityReason: 'Already processed',
        createdAt: r.createdAt,
        decidedAt: '2026-11-28T10:20:00.000Z',
      );
    }).toList(growable: false);
  }
}

// --- Test Fixtures ---

const _household = HouseholdInfo(
  id: 'hh-1',
  name: 'Gulshan Flat 4B',
  currencyCode: 'BDT',
  currencySymbol: '৳',
);

const _userFarhan = AuthUserProfile(
  id: 'u-farhan',
  fullName: 'Farhan Admin',
  email: 'farhan@houseledger.app',
  phone: '01711111111',
  avatarColorIndex: 0,
  household: _household,
  membershipId: 'm-1',
  role: 'ADMIN',
);

const _userTariq = AuthUserProfile(
  id: 'u-tariq',
  fullName: 'Tariq Islam',
  email: 'tariq@houseledger.app',
  phone: '01722222222',
  avatarColorIndex: 1,
  household: _household,
  membershipId: 'm-2',
  role: 'MEMBER',
);

const _userNadia = AuthUserProfile(
  id: 'u-nadia',
  fullName: 'Nadia Reviewer',
  email: 'nadia@houseledger.app',
  phone: '01733333333',
  avatarColorIndex: 2,
  household: _household,
  membershipId: 'm-3',
  role: 'MEMBER',
);

final _sampleMembers = <MemberModel>[
  const MemberModel(
    id: 'm-1',
    userId: 'u-farhan',
    displayName: 'Farhan Admin',
    email: 'farhan@houseledger.app',
    phone: '01711111111',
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
  const MemberModel(
    id: 'm-2',
    userId: 'u-tariq',
    displayName: 'Tariq Islam',
    email: 'tariq@houseledger.app',
    phone: '01722222222',
    role: 'MEMBER',
    isActive: true,
    joiningDate: '2026-01-01',
    deactivatedDate: '',
    avatarColorIndex: 1,
    totalDepositsPaisa: 500000,
    totalExpenseSharePaisa: 300000,
    currentBalancePaisa: 200000,
    activeCombinedGroupId: 'grp-active',
  ),
  const MemberModel(
    id: 'm-3',
    userId: 'u-nadia',
    displayName: 'Nadia Reviewer',
    email: 'nadia@houseledger.app',
    phone: '01733333333',
    role: 'MEMBER',
    isActive: true,
    joiningDate: '2026-01-01',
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
    id: 'grp-past',
    name: 'Nadia & Rafiq',
    status: 'UNCOMBINED',
    memberIds: const ['m-3', 'm-4'],
    memberCount: 2,
    combinedDate: '2026-01-05',
    combinedByName: 'Farhan Admin',
    uncombinedDate: '2026-02-15',
    uncombinedByName: 'Farhan Admin',
    totalDepositsPaisa: 400000,
    totalExpenseSharePaisa: 200000,
    currentBalancePaisa: 200000,
    members: [_sampleMembers[2]],
  ),
];

final _txExpenseActive = TransactionModel(
  id: 'tx-exp-1',
  type: 'EXPENSE',
  status: 'ACTIVE',
  title: 'Weekly Groceries',
  description: 'Rice, lentils, and vegetables',
  amountPaisa: 90000,
  effectiveDate: '2026-03-10',
  targetMemberId: '',
  targetMemberName: '',
  paidByMemberId: 'm-2',
  paidByName: 'Tariq Islam',
  createdByUserId: 'u-farhan',
  createdByName: 'Farhan Admin',
  shares: const [
    ExpenseShareModel(memberId: 'm-1', memberName: 'Farhan Admin', sharePaisa: 30000),
    ExpenseShareModel(memberId: 'm-2', memberName: 'Tariq Islam', sharePaisa: 30000),
    ExpenseShareModel(memberId: 'm-3', memberName: 'Nadia Reviewer', sharePaisa: 30000),
  ],
  revisionCount: 0,
  createdAt: '2026-03-10T09:30:00.000Z',
);

const _txDepositActive = TransactionModel(
  id: 'tx-dep-1',
  type: 'DEPOSIT',
  status: 'ACTIVE',
  title: 'March Advance',
  description: 'Cash deposit into household fund',
  amountPaisa: 500000,
  effectiveDate: '2026-03-01',
  targetMemberId: 'm-1',
  targetMemberName: 'Farhan Admin',
  paidByMemberId: '',
  paidByName: '',
  createdByUserId: 'u-farhan',
  createdByName: 'Farhan Admin',
  shares: [],
  revisionCount: 0,
  createdAt: '2026-03-01T08:00:00.000Z',
);

const _txBalanceTransfer = TransactionModel(
  id: 'tx-xfer-1',
  type: 'BALANCE_TRANSFER',
  status: 'ACTIVE',
  title: 'Uncombine 50/50 Settlement',
  description: 'Automatic equal split on group uncombine',
  amountPaisa: 100000,
  effectiveDate: '2026-02-15',
  targetMemberId: '',
  targetMemberName: '',
  paidByMemberId: '',
  paidByName: '',
  fromMemberId: 'm-3',
  fromMemberName: 'Nadia Reviewer',
  toMemberId: 'm-4',
  toMemberName: 'Rafiq Ahmed',
  combinedGroupId: 'grp-past',
  createdByUserId: 'u-farhan',
  createdByName: 'Farhan Admin',
  shares: [],
  revisionCount: 0,
  createdAt: '2026-02-15T12:00:00.000Z',
);

const _txReversedExpense = TransactionModel(
  id: 'tx-rev-1',
  type: 'EXPENSE',
  status: 'REVERSED',
  title: 'Duplicate Water Bill',
  description: 'Entered twice in error',
  amountPaisa: 40000,
  effectiveDate: '2026-03-05',
  targetMemberId: '',
  targetMemberName: '',
  paidByMemberId: 'm-3',
  paidByName: 'Nadia Reviewer',
  createdByUserId: 'u-nadia',
  createdByName: 'Nadia Reviewer',
  shares: [],
  revisionCount: 1,
  createdAt: '2026-03-05T11:00:00.000Z',
  reversedAt: '2026-03-06T14:00:00.000Z',
);

final _pendingEditRequest = ApprovalRequestModel(
  id: 'req-edit-1',
  transactionId: 'tx-exp-1',
  requestType: 'EDIT',
  status: 'PENDING',
  reason: 'Receipt total was ৳950 instead of ৳900',
  requesterUserId: 'u-tariq',
  requesterName: 'Tariq Islam',
  originalCreatorUserId: 'u-farhan',
  originalCreatorName: 'Farhan Admin',
  originalSnapshot: const {
    'title': 'Weekly Groceries',
    'amountPaisa': 90000,
    'effectiveDate': '2026-03-10',
    'paidByName': 'Tariq Islam',
    'description': 'Rice, lentils, and vegetables',
  },
  proposedChanges: const {
    'amountPaisa': 95000,
  },
  reviewerName: '',
  decisionNote: '',
  canViewerDecide: true,
  ineligibilityReason: null,
  createdAt: '2026-03-11T09:00:00.000Z',
);

final _resolvedDeleteRequest = ApprovalRequestModel(
  id: 'req-del-1',
  transactionId: 'tx-rev-1',
  requestType: 'DELETE',
  status: 'APPROVED',
  reason: 'Duplicate entry for March water bill',
  requesterUserId: 'u-tariq',
  requesterName: 'Tariq Islam',
  originalCreatorUserId: 'u-nadia',
  originalCreatorName: 'Nadia Reviewer',
  originalSnapshot: const {
    'title': 'Duplicate Water Bill',
    'amountPaisa': 40000,
    'effectiveDate': '2026-03-05',
    'paidByName': 'Nadia Reviewer',
  },
  proposedChanges: null,
  reviewerName: 'Farhan Admin',
  decisionNote: 'Verified duplicate receipt',
  canViewerDecide: false,
  ineligibilityReason: 'Already processed',
  createdAt: '2026-03-06T10:00:00.000Z',
  decidedAt: '2026-03-06T14:00:00.000Z',
);

Future<ProviderContainer> _pumpTestApp(
  WidgetTester tester, {
  required Widget home,
  required AuthUserProfile currentUser,
  required _FakeLedgerRepository repo,
  _TestSocketService? socket,
  ThemeMode themeMode = ThemeMode.light,
  Size viewportSize = const Size(390, 844),
}) async {
  tester.view.physicalSize = viewportSize;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(() {
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });

  final testSocket = socket ?? _TestSocketService();
  final storage = _InMemoryTokenStorage();
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(path: '/', builder: (_, __) => home),
      GoRoute(
        path: '/transactions/:id',
        builder: (_, state) => TransactionDetailsScreen(
          transactionId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/transactions/:id/edit-request',
        builder: (_, state) => EditTransactionRequestScreen(
          transactionId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/transactions/:id/delete-request',
        builder: (_, state) => DeleteTransactionRequestScreen(
          transactionId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/approvals/:id',
        builder: (_, state) => RequestDetailsScreen(
          requestId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/combined-groups/:groupId/dashboard',
        builder: (_, state) => Scaffold(
          body: Text('Combined Group Route: ${state.pathParameters['groupId']}'),
        ),
      ),
      GoRoute(
        path: '/expenses/add',
        builder: (_, __) => const Scaffold(body: Text('Add Expense Route')),
      ),
    ],
  );

  final container = ProviderContainer(
    overrides: [
      tokenStorageProvider.overrideWithValue(storage),
      socketServiceProvider.overrideWithValue(testSocket),
      authRepositoryProvider.overrideWithValue(_FakeAuthRepo(currentUser)),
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
  group('Phase 14.6 — Model Parsing & Audit Date Formatting', () {
    test('parses TransactionModel audit timestamps and BALANCE_TRANSFER fields', () {
      final tx = TransactionModel.fromJson(const {
        'id': 'tx-99',
        'type': 'BALANCE_TRANSFER',
        'status': 'ACTIVE',
        'title': 'Uncombine Settlement',
        'description': '50/50 split',
        'amountPaisa': 25000,
        'effectiveDate': '2026-03-15',
        'fromMemberId': 'm-1',
        'fromMemberName': 'Farhan Admin',
        'toMemberId': 'm-2',
        'toMemberName': 'Tariq Islam',
        'combinedGroupId': 'grp-past',
        'createdByUserId': 'u-farhan',
        'createdByName': 'Farhan Admin',
        'createdAt': '2026-03-15T10:30:00.000Z',
        'reversedAt': '',
      });
      expect(tx.isBalanceTransfer, isTrue);
      expect(tx.combinedGroupId, 'grp-past');
      expect(tx.createdAt, '2026-03-15T10:30:00.000Z');
      expect(tx.fromMemberName, 'Farhan Admin');
      expect(tx.toMemberName, 'Tariq Islam');
    });

    test('parses ApprovalRequestModel timestamps and decision status helpers', () {
      final req = ApprovalRequestModel.fromJson(const {
        'id': 'req-55',
        'transactionId': 'tx-1',
        'requestType': 'DELETE',
        'status': 'REJECTED',
        'reason': 'Not a duplicate',
        'requesterUserId': 'u-1',
        'requesterName': 'Tariq Islam',
        'originalCreatorUserId': 'u-2',
        'originalCreatorName': 'Farhan Admin',
        'originalSnapshot': {'title': 'Groceries', 'amountPaisa': 50000},
        'reviewerName': 'Nadia Reviewer',
        'decisionNote': 'Verified on bill',
        'viewerEligibility': {'eligible': false, 'reason': 'Already processed'},
        'createdAt': '2026-03-10T09:00:00.000Z',
        'decidedAt': '2026-03-10T11:30:00.000Z',
      });
      expect(req.isRejected, isTrue);
      expect(req.isApproved, isFalse);
      expect(req.isPending, isFalse);
      expect(req.createdAt, '2026-03-10T09:00:00.000Z');
      expect(req.decidedAt, '2026-03-10T11:30:00.000Z');
      expect(CurrencyFormatter.formatDisplayDateTime(req.decidedAt), isNotEmpty);
      expect(CurrencyFormatter.formatDisplayDateTime(''), isEmpty);
    });
  });

  group('Phase 14.6 — Unified Transaction History & Combined History', () {
    testWidgets(
      'displays all transaction details, preserves Created By identity, and filters by Type & Combined Group (Active + Historical)',
      (tester) async {
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [
            _txExpenseActive,
            _txDepositActive,
            _txBalanceTransfer,
            _txReversedExpense,
          ],
          approvals: [_pendingEditRequest, _resolvedDeleteRequest],
        );

        await _pumpTestApp(
          tester,
          home: const TransactionHistoryScreen(),
          currentUser: _userNadia,
          repo: repo,
        );

        // Verify Expense, Deposit, Balance Transfer, and Reversed items appear with original creator identity
        expect(find.text('Weekly Groceries'), findsOneWidget);
        expect(find.text('Paid by Tariq Islam · Created by Farhan Admin'), findsOneWidget);
        expect(find.text('Rice, lentils, and vegetables'), findsOneWidget);
        expect(find.text('March Advance'), findsOneWidget);
        expect(find.text('To Farhan Admin · Created by Farhan Admin'), findsOneWidget);
        expect(find.text('Group: Farhan & Tariq'), findsWidgets);
        expect(find.text('Uncombine 50/50 Settlement'), findsOneWidget);
        expect(find.text('Past Group: Nadia & Rafiq'), findsOneWidget);
        expect(find.text('REVERSED'), findsOneWidget);

        // Filter by Deposits only
        await tester.ensureVisible(find.byKey(const Key('tx_filter_type_deposit')));
        await tester.tap(find.byKey(const Key('tx_filter_type_deposit')));
        await tester.pumpAndSettle();
        expect(repo.lastFetchTransactionsQuery?['type'], 'DEPOSIT');
        expect(find.text('March Advance'), findsOneWidget);
        expect(find.text('Weekly Groceries'), findsNothing);

        // Reset to All
        await tester.ensureVisible(find.byKey(const Key('tx_filter_type_all')));
        await tester.tap(find.byKey(const Key('tx_filter_type_all')));
        await tester.pumpAndSettle();

        // Filter by Historical Uncombined Combined Group
        await tester.ensureVisible(find.byKey(const Key('tx_filter_combined_group')));
        await tester.tap(find.byKey(const Key('tx_filter_combined_group')));
        await tester.pumpAndSettle();
        expect(find.text('Farhan & Tariq (Active)'), findsOneWidget);
        expect(find.text('Nadia & Rafiq (Uncombined · Historical)'), findsOneWidget);

        await tester.tap(find.text('Nadia & Rafiq (Uncombined · Historical)'));
        await tester.pumpAndSettle();
        expect(repo.lastFetchTransactionsQuery?['combinedGroupId'], 'grp-past');
        expect(find.byKey(const Key('tx_combined_history_banner')), findsOneWidget);
        expect(find.textContaining('Historical Combined Group: Nadia & Rafiq'), findsOneWidget);
        expect(find.text('Uncombine 50/50 Settlement'), findsOneWidget);

        // Clear all filters
        await tester.ensureVisible(find.byKey(const Key('tx_filter_clear_all')));
        await tester.tap(find.byKey(const Key('tx_filter_clear_all')));
        await tester.pumpAndSettle();
        expect(repo.lastFetchTransactionsQuery?['combinedGroupId'], isNull);
        expect(find.byKey(const Key('tx_combined_history_banner')), findsNothing);
      },
    );
  });

  group('Phase 14.6 — Transaction Details Screen', () {
    testWidgets(
      'displays locked shares, related Combined Group, and Edit/Delete actions for active expense without pending request',
      (tester) async {
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txExpenseActive],
          approvals: const [],
        );

        await _pumpTestApp(
          tester,
          home: const TransactionDetailsScreen(transactionId: 'tx-exp-1'),
          currentUser: _userNadia,
          repo: repo,
        );

        expect(find.text('Weekly Groceries'), findsOneWidget);
        expect(find.text('Expense Payer Credit'), findsOneWidget);
        expect(find.text('Expense Payer Credit & Equal Shares'), findsOneWidget);
        expect(find.byKey(const Key('tx_details_combined_group_card')), findsOneWidget);
        expect(find.byKey(const Key('tx_details_request_edit_button')), findsOneWidget);
        expect(find.byKey(const Key('tx_details_request_delete_button')), findsOneWidget);
      },
    );

    testWidgets(
      'hides Edit/Delete buttons for BALANCE_TRANSFER and REVERSED transactions',
      (tester) async {
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txBalanceTransfer, _txReversedExpense],
          approvals: const [],
        );

        await _pumpTestApp(
          tester,
          home: const TransactionDetailsScreen(transactionId: 'tx-xfer-1'),
          currentUser: _userFarhan,
          repo: repo,
        );

        expect(find.byKey(const Key('tx_details_balance_transfer_banner')), findsOneWidget);
        expect(find.byKey(const Key('tx_details_request_edit_button')), findsNothing);
        expect(find.byKey(const Key('tx_details_request_delete_button')), findsNothing);

        await _pumpTestApp(
          tester,
          home: const TransactionDetailsScreen(transactionId: 'tx-rev-1'),
          currentUser: _userFarhan,
          repo: repo,
        );

        expect(find.byKey(const Key('tx_details_reversed_banner')), findsOneWidget);
        expect(find.byKey(const Key('tx_details_request_edit_button')), findsNothing);
        expect(find.byKey(const Key('tx_details_request_delete_button')), findsNothing);
      },
    );
  });

  group('Phase 14.6 — Edit & Delete Request Workflows', () {
    testWidgets(
      'EditTransactionRequestScreen requires change + mandatory reason, omits targetMemberId on deposit edits, and prevents double submit',
      (tester) async {
        final completer = Completer<void>();
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txDepositActive],
          approvals: const [],
          editCompleter: completer,
        );

        await _pumpTestApp(
          tester,
          home: const EditTransactionRequestScreen(transactionId: 'tx-dep-1'),
          currentUser: _userTariq,
          repo: repo,
        );

        // Deposit edits must NOT render Paid By dropdown
        expect(find.byKey(const Key('edit_request_paid_by_dropdown')), findsNothing);

        // Submitting without modifying any field shows validation error
        await tester.ensureVisible(find.byKey(const Key('edit_request_reason_field')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('edit_request_reason_field')),
          'Updating deposit amount per bank slip',
        );
        await tester.ensureVisible(find.byKey(const Key('edit_request_submit_button')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit_request_submit_button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('edit_request_error_banner')), findsOneWidget);
        expect(repo.submitEditCalls, 0);

        // Modify amount and tap submit twice while pending -> only 1 call
        await tester.ensureVisible(find.byKey(const Key('edit_request_amount_field')));
        await tester.pumpAndSettle();
        await tester.enterText(find.byKey(const Key('edit_request_amount_field')), '5500');
        await tester.ensureVisible(find.byKey(const Key('edit_request_submit_button')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('edit_request_submit_button')));
        await tester.pump();
        await tester.tap(
          find.byKey(const Key('edit_request_submit_button')),
          warnIfMissed: false,
        );
        await tester.pump();

        expect(repo.submitEditCalls, 1);
        final proposed = repo.lastEditPayload?['proposedChanges'] as Map<String, dynamic>;
        expect(proposed['amountPaisa'], 550000);
        expect(proposed.containsKey('targetMemberId'), isFalse);

        completer.complete();
        await tester.pumpAndSettle();
      },
    );

    testWidgets(
      'DeleteTransactionRequestScreen enforces No Silent Deletion and mandatory reason',
      (tester) async {
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txExpenseActive],
          approvals: const [],
        );

        await _pumpTestApp(
          tester,
          home: const DeleteTransactionRequestScreen(transactionId: 'tx-exp-1'),
          currentUser: _userTariq,
          repo: repo,
        );

        expect(find.text('No Silent Deletion'), findsOneWidget);

        // Empty reason blocked by validator
        await tester.ensureVisible(find.byKey(const Key('delete_request_submit_button')));
        await tester.tap(find.byKey(const Key('delete_request_submit_button')));
        await tester.pumpAndSettle();
        expect(repo.submitDeleteCalls, 0);

        // Valid reason submits delete/reversal request
        await tester.enterText(
          find.byKey(const Key('delete_request_reason_field')),
          'Entered twice by mistake',
        );
        await tester.ensureVisible(find.byKey(const Key('delete_request_submit_button')));
        await tester.tap(find.byKey(const Key('delete_request_submit_button')));
        await tester.pumpAndSettle();

        expect(repo.submitDeleteCalls, 1);
        expect(repo.lastDeletePayload?['transactionId'], 'tx-exp-1');
        expect(repo.lastDeletePayload?['reason'], 'Entered twice by mistake');
      },
    );
  });

  group('Phase 14.6 — Peer Governance, Approval Decisions & Real-Time Updates', () {
    testWidgets(
      'blocks requester AND original creator from approving or rejecting their own request/transaction',
      (tester) async {
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txExpenseActive],
          approvals: [_pendingEditRequest],
        );

        // 1. Requester (Tariq) cannot approve/reject
        await _pumpTestApp(
          tester,
          home: const RequestDetailsScreen(requestId: 'req-edit-1'),
          currentUser: _userTariq,
          repo: repo,
        );
        expect(find.byKey(const Key('approval_ineligible_banner')), findsOneWidget);
        expect(find.textContaining('You submitted this request'), findsOneWidget);
        expect(find.byKey(const Key('approval_approve_button')), findsNothing);
        expect(find.byKey(const Key('approval_reject_button')), findsNothing);

        // 2. Original Creator (Farhan) cannot approve/reject
        await _pumpTestApp(
          tester,
          home: const RequestDetailsScreen(requestId: 'req-edit-1'),
          currentUser: _userFarhan,
          repo: repo,
        );
        expect(find.byKey(const Key('approval_ineligible_banner')), findsOneWidget);
        expect(find.textContaining('original creator'), findsOneWidget);
        expect(find.byKey(const Key('approval_approve_button')), findsNothing);
        expect(find.byKey(const Key('approval_reject_button')), findsNothing);
      },
    );

    testWidgets(
      'allows eligible peer to approve via confirmation dialog, transitions to Decision Audit, and reacts to Socket.IO',
      (tester) async {
        final socket = _TestSocketService();
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txExpenseActive],
          approvals: [_pendingEditRequest],
        );

        await _pumpTestApp(
          tester,
          home: const RequestDetailsScreen(requestId: 'req-edit-1'),
          currentUser: _userNadia,
          repo: repo,
          socket: socket,
        );

        // Eligible peer (Nadia) sees decision panel
        expect(find.byKey(const Key('approval_decision_panel')), findsOneWidget);
        expect(find.byKey(const Key('approval_approve_button')), findsOneWidget);
        expect(find.byKey(const Key('approval_reject_button')), findsOneWidget);

        await tester.ensureVisible(find.byKey(const Key('approval_decision_note_field')));
        await tester.enterText(
          find.byKey(const Key('approval_decision_note_field')),
          'Checked paper receipt',
        );

        await tester.ensureVisible(find.byKey(const Key('approval_approve_button')));
        await tester.tap(find.byKey(const Key('approval_approve_button')));
        await tester.pumpAndSettle();

        // Confirmation dialog appears before committing approval
        expect(find.byKey(const Key('approval_decision_confirm_dialog')), findsOneWidget);
        await tester.tap(find.byKey(const Key('approval_decision_confirm_button')));
        await tester.pumpAndSettle();

        expect(repo.approveCalls, 1);
        expect(repo.lastDecisionNote, 'Checked paper receipt');

        // Once processed, buttons disappear and Decision Audit card is shown
        expect(find.byKey(const Key('approval_decision_panel')), findsNothing);
        expect(find.byKey(const Key('approval_decision_audit_card')), findsOneWidget);
        expect(find.text('Nadia Reviewer'), findsOneWidget);
        expect(find.text('Checked paper receipt'), findsOneWidget);

        // Socket.IO event triggers automatic reload via provider invalidation
        final beforeSocketCalls = repo.fetchApprovalDetailsCalls;
        socket.emitEvent('approval:approved', {'requestId': 'req-edit-1'});
        await tester.pumpAndSettle();
        expect(repo.fetchApprovalDetailsCalls, greaterThan(beforeSocketCalls));
      },
    );

    testWidgets(
      'PendingApprovalRequestsScreen displays Pending and History tabs accurately',
      (tester) async {
        final repo = _FakeLedgerRepository(
          members: _sampleMembers,
          combinedGroups: _sampleGroups,
          transactions: [_txExpenseActive, _txReversedExpense],
          approvals: [_pendingEditRequest, _resolvedDeleteRequest],
        );

        await _pumpTestApp(
          tester,
          home: const PendingApprovalRequestsScreen(),
          currentUser: _userNadia,
          repo: repo,
        );

        expect(find.text('Pending (1)'), findsOneWidget);
        expect(find.text('History (1)'), findsOneWidget);
        expect(find.text('Weekly Groceries'), findsOneWidget);
        expect(find.text('You Can Review'), findsOneWidget);
        expect(find.text('Duplicate Water Bill'), findsNothing);

        await tester.tap(find.text('History (1)'));
        await tester.pumpAndSettle();
        expect(find.text('Duplicate Water Bill'), findsOneWidget);
        expect(find.textContaining('Reviewed by Farhan Admin'), findsOneWidget);
      },
    );
  });

  group('Phase 14.6 — Responsive & Dark Theme Rendering', () {
    testWidgets('renders TransactionHistoryScreen and RequestDetailsScreen on Tablet Dark Mode with zero overflow', (tester) async {
      final repo = _FakeLedgerRepository(
        members: _sampleMembers,
        combinedGroups: _sampleGroups,
        transactions: [_txExpenseActive, _txDepositActive, _txBalanceTransfer],
        approvals: [_pendingEditRequest, _resolvedDeleteRequest],
      );

      await _pumpTestApp(
        tester,
        home: const TransactionHistoryScreen(),
        currentUser: _userNadia,
        repo: repo,
        themeMode: ThemeMode.dark,
        viewportSize: const Size(1024, 768),
      );
      expect(tester.takeException(), isNull);
      expect(find.text('Transaction Ledger'), findsOneWidget);

      await _pumpTestApp(
        tester,
        home: const RequestDetailsScreen(requestId: 'req-del-1'),
        currentUser: _userNadia,
        repo: repo,
        themeMode: ThemeMode.dark,
        viewportSize: const Size(1024, 768),
      );
      expect(tester.takeException(), isNull);
      expect(find.byKey(const Key('approval_decision_audit_card')), findsOneWidget);
    });
  });
}
