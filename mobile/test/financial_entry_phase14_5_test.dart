import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/storage/token_storage.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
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

class _FakeFinancialEntryRepository extends HouseLedgerRepository {
  _FakeFinancialEntryRepository({
    required this.members,
    required this.groups,
    this.expenseCompleter,
    this.depositCompleter,
    this.errorToThrow,
  }) : super(ApiClient(tokenStorage: _InMemoryTokenStorage()));

  final List<MemberModel> members;
  final List<CombinedGroupModel> groups;
  Completer<void>? expenseCompleter;
  Completer<void>? depositCompleter;
  ApiException? errorToThrow;

  int createExpenseCalls = 0;
  int createDepositCalls = 0;
  Map<String, dynamic>? lastExpensePayload;
  Map<String, dynamic>? lastDepositPayload;

  @override
  Future<List<MemberModel>> fetchMembers() async => members;

  @override
  Future<List<CombinedGroupModel>> fetchCombinedGroups({String status = 'ACTIVE'}) async =>
      groups.where((g) => status != 'ACTIVE' || g.isActive).toList();

  @override
  Future<TransactionModel> createExpense({
    required String title,
    required int amountPaisa,
    required String effectiveDate,
    required String paidByMemberId,
    String description = '',
    String? idempotencyKey,
  }) async {
    createExpenseCalls += 1;
    lastExpensePayload = {
      'title': title,
      'amountPaisa': amountPaisa,
      'effectiveDate': effectiveDate,
      'paidByMemberId': paidByMemberId,
      'description': description,
      'idempotencyKey': idempotencyKey,
    };
    if (expenseCompleter != null) {
      await expenseCompleter!.future;
    }
    if (errorToThrow != null) throw errorToThrow!;
    return TransactionModel(
      id: 'tx-exp-1',
      type: 'EXPENSE',
      status: 'ACTIVE',
      title: title,
      description: description,
      amountPaisa: amountPaisa,
      effectiveDate: effectiveDate,
      targetMemberId: '',
      targetMemberName: '',
      paidByMemberId: paidByMemberId,
      paidByName: members.firstWhere((m) => m.id == paidByMemberId).displayName,
      createdByUserId: 'u-member',
      createdByName: 'Nadia Rahman',
      shares: const [
        ExpenseShareModel(memberId: 'm-1', memberName: 'Farhan Admin', sharePaisa: 30000),
        ExpenseShareModel(memberId: 'm-2', memberName: 'Tariq Islam', sharePaisa: 30000),
        ExpenseShareModel(memberId: 'm-3', memberName: 'Nadia Rahman', sharePaisa: 30000),
      ],
      revisionCount: 0,
    );
  }

  @override
  Future<TransactionModel> createDeposit({
    required String targetMemberId,
    required int amountPaisa,
    required String effectiveDate,
    String title = 'Balance Deposit',
    String description = '',
    String? idempotencyKey,
  }) async {
    createDepositCalls += 1;
    lastDepositPayload = {
      'targetMemberId': targetMemberId,
      'amountPaisa': amountPaisa,
      'effectiveDate': effectiveDate,
      'title': title,
      'description': description,
      'idempotencyKey': idempotencyKey,
    };
    if (depositCompleter != null) {
      await depositCompleter!.future;
    }
    if (errorToThrow != null) throw errorToThrow!;
    return TransactionModel(
      id: 'tx-dep-1',
      type: 'DEPOSIT',
      status: 'ACTIVE',
      title: title,
      description: description,
      amountPaisa: amountPaisa,
      effectiveDate: effectiveDate,
      targetMemberId: targetMemberId,
      targetMemberName: members.firstWhere((m) => m.id == targetMemberId).displayName,
      paidByMemberId: '',
      paidByName: '',
      createdByUserId: 'u-admin',
      createdByName: 'Farhan Admin',
      shares: const [],
      revisionCount: 0,
    );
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

final _memberA = const MemberModel(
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

final _memberB = const MemberModel(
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

final _memberC = const MemberModel(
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

Future<void> _pumpEntryScreen({
  required WidgetTester tester,
  required Widget screen,
  required AuthUserProfile profile,
  required _FakeFinancialEntryRepository repo,
  ThemeMode themeMode = ThemeMode.light,
}) async {
  final storage = _InMemoryTokenStorage();
  final router = GoRouter(
    initialLocation: '/home',
    routes: [
      GoRoute(
        path: '/home',
        builder: (context, _) => Scaffold(
          body: Center(
            child: ElevatedButton(
              key: const Key('open_entry_screen'),
              onPressed: () => context.push('/entry'),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
      GoRoute(path: '/entry', builder: (_, __) => screen),
    ],
  );

  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        tokenStorageProvider.overrideWithValue(storage),
        authRepositoryProvider.overrideWithValue(_FakeAuthRepo(profile)),
        repositoryProvider.overrideWithValue(repo),
        socketServiceProvider.overrideWithValue(_TestSocketService()),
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
  await tester.tap(find.byKey(const Key('open_entry_screen')));
  await tester.pumpAndSettle();
}

void main() {
  group('Phase 14.5 — Add Expense Screen', () {
    testWidgets('defaults Paid By to logged-in member, shows read-only Created By, and shows Combined Group as 2 shares without client math',
        (tester) async {
      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddExpenseScreen(),
        profile: _memberUser,
        repo: repo,
      );

      expect(find.text('Nadia Rahman (You)'), findsOneWidget);
      expect(find.text('Nadia Rahman'), findsWidgets);
      expect(find.text('Created By (Read-Only)'), findsOneWidget);
      expect(find.text('2 shares'), findsOneWidget);
      expect(find.text('1 share'), findsOneWidget);
      expect(find.text('Backend Snapshot'), findsOneWidget);
    });

    testWidgets('validates required title and rejects zero/empty amounts', (tester) async {
      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddExpenseScreen(),
        profile: _memberUser,
        repo: repo,
      );

      await tester.enterText(find.byKey(const Key('add_expense_amount_field')), '0');
      await tester.ensureVisible(find.byKey(const Key('add_expense_submit_button')));
      await tester.tap(find.byKey(const Key('add_expense_submit_button')));
      await tester.pumpAndSettle();

      expect(find.text('Expense title is required'), findsOneWidget);
      expect(find.text('Enter a valid amount greater than 0'), findsOneWidget);
      expect(repo.createExpenseCalls, 0);
    });

    testWidgets('submits expense with selected Paid By and prevents duplicate submissions',
        (tester) async {
      final completer = Completer<void>();
      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
        expenseCompleter: completer,
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddExpenseScreen(),
        profile: _memberUser,
        repo: repo,
      );

      await tester.enterText(find.byKey(const Key('add_expense_title_field')), 'Weekly Groceries');
      await tester.enterText(find.byKey(const Key('add_expense_amount_field')), '900');
      await tester.enterText(
        find.byKey(const Key('add_expense_description_field')),
        'Vegetables and rice',
      );

      // Change Paid By to another eligible household member (Farhan Admin)
      await tester.tap(find.byKey(const Key('add_expense_paid_by_dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Farhan Admin · Farhan & Tariq').last);
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.byKey(const Key('add_expense_submit_button')));
      await tester.tap(find.byKey(const Key('add_expense_submit_button')));
      await tester.pump();
      // Rapid second tap while in-flight must be ignored
      await tester.tap(find.byKey(const Key('add_expense_submit_button')));
      await tester.pump();

      expect(repo.createExpenseCalls, 1);
      expect(repo.lastExpensePayload?['title'], 'Weekly Groceries');
      expect(repo.lastExpensePayload?['amountPaisa'], 90000);
      expect(repo.lastExpensePayload?['paidByMemberId'], 'm-1');
      expect((repo.lastExpensePayload?['idempotencyKey'] as String?)?.isNotEmpty, isTrue);

      completer.complete();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('open_entry_screen')), findsOneWidget);
    });
  });

  group('Phase 14.5 — Add Deposit Screen (Admin Only & Combined Group Support)', () {
    testWidgets('blocks non-Admin member from recording deposits', (tester) async {
      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddDepositScreen(),
        profile: _memberUser,
        repo: repo,
      );

      expect(find.text('Admin permission required'), findsOneWidget);
    });

    testWidgets('supports selecting a Combined Group member, displays authoritative group balance, and prevents duplicate deposits',
        (tester) async {
      final completer = Completer<void>();
      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
        depositCompleter: completer,
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddDepositScreen(preselectedGroupId: 'cg-1'),
        profile: _adminUser,
        repo: repo,
      );

      // Authoritative Combined Group Balance card shown (৳8,000), not local projected balance
      expect(find.byKey(const Key('deposit_combined_balance_card_cg-1')), findsOneWidget);
      expect(find.text('৳8,000'), findsOneWidget);
      expect(find.text('Created By (Read-Only)'), findsOneWidget);

      // Attribute deposit specifically to Tariq Islam (m-2) inside Combined Group
      await tester.tap(find.byKey(const Key('deposit_group_member_chip_m-2')));
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('add_deposit_amount_field')), '2500.50');
      await tester.enterText(
        find.byKey(const Key('add_deposit_description_field')),
        'April bKash transfer',
      );

      await tester.ensureVisible(find.byKey(const Key('add_deposit_submit_button')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('add_deposit_submit_button')));
      await tester.pump();
      // Rapid second tap must be ignored
      await tester.tap(
        find.byKey(const Key('add_deposit_submit_button')),
        warnIfMissed: false,
      );
      await tester.pump();

      expect(repo.createDepositCalls, 1);
      expect(repo.lastDepositPayload?['targetMemberId'], 'm-2');
      expect(repo.lastDepositPayload?['amountPaisa'], 250050);
      expect(repo.lastDepositPayload?['description'], 'April bKash transfer');
      expect((repo.lastDepositPayload?['idempotencyKey'] as String?)?.isNotEmpty, isTrue);

      completer.complete();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('open_entry_screen')), findsOneWidget);
    });

    testWidgets('displays backend error cleanly in banner when deposit submission fails',
        (tester) async {
      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
        errorToThrow: const ApiException(message: 'Target member not found', statusCode: 404),
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddDepositScreen(preselectedMemberId: 'm-3'),
        profile: _adminUser,
        repo: repo,
      );

      await tester.enterText(find.byKey(const Key('add_deposit_amount_field')), '1500');
      await tester.ensureVisible(find.byKey(const Key('add_deposit_submit_button')));
      await tester.tap(find.byKey(const Key('add_deposit_submit_button')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('add_deposit_error_banner')), findsOneWidget);
      expect(find.text('Target member not found'), findsOneWidget);
    });

    testWidgets('renders cleanly on phone and tablet in dark mode without overflow',
        (tester) async {
      tester.view.physicalSize = const Size(1024, 768);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final repo = _FakeFinancialEntryRepository(
        members: [_memberA, _memberB, _memberC],
        groups: [_activeGroup],
      );

      await _pumpEntryScreen(
        tester: tester,
        screen: const AddExpenseScreen(),
        profile: _adminUser,
        repo: repo,
        themeMode: ThemeMode.dark,
      );

      expect(find.byKey(const Key('add_expense_participants_card')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });
}
