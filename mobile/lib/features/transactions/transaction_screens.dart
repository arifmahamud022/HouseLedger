import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

export 'add_deposit_screen.dart';
export 'add_expense_screen.dart';
export 'transaction_details_screen.dart';

/// Screen 10 — Unified Transaction History Screen
///
/// Displays all household transactions (Expenses, Deposits, and Uncombine Balance Transfers)
/// with search, type filter, date range filter, member filter, Combined Group filter
/// (both Active and historical Uncombined groups), status filter, and sorting.
///
/// Combined History rules enforced:
/// - Never duplicates transactions when filtering by a Combined Group.
/// - Always preserves each transaction's original Created By, Paid By, and deposit recipient.
/// - Never replaces the original creator's identity with the Combined Group name.
class TransactionHistoryScreen extends ConsumerStatefulWidget {
  const TransactionHistoryScreen({super.key});

  @override
  ConsumerState<TransactionHistoryScreen> createState() => _TransactionHistoryScreenState();
}

class _TransactionHistoryScreenState extends ConsumerState<TransactionHistoryScreen> {
  final _searchCtrl = TextEditingController();
  String? _typeFilter; // null = All, 'EXPENSE', 'DEPOSIT', 'BALANCE_TRANSFER'
  String? _statusFilter; // null = All, 'ACTIVE', 'REVERSED'
  String? _memberIdFilter;
  String? _combinedGroupIdFilter;
  String? _startDate; // yyyy-MM-dd
  String? _endDate; // yyyy-MM-dd
  String _sort = 'newest';

  static const int _pageSize = 50;

  List<TransactionModel>? _items;
  int _currentPage = 1;
  bool _hasMore = false;
  int _totalCount = 0;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  bool get _hasActiveFilters =>
      _searchCtrl.text.trim().isNotEmpty ||
      _typeFilter != null ||
      _statusFilter != null ||
      _memberIdFilter != null ||
      _combinedGroupIdFilter != null ||
      _startDate != null ||
      _endDate != null;

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadingMore = false;
      _currentPage = 1;
      _error = null;
    });
    try {
      final result = await ref.read(repositoryProvider).fetchTransactionsPage(
            page: 1,
            limit: _pageSize,
            search: _searchCtrl.text.trim(),
            type: _typeFilter,
            status: _statusFilter,
            memberId: _memberIdFilter,
            combinedGroupId: _combinedGroupIdFilter,
            startDate: _startDate,
            endDate: _endDate,
            sort: _sort,
          );
      if (mounted) {
        setState(() {
          _items = result.items;
          _currentPage = result.meta.page;
          _hasMore = result.meta.hasNextPage;
          _totalCount = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadMore() async {
    if (_loading || _loadingMore || !_hasMore) return;
    setState(() => _loadingMore = true);
    try {
      final nextPage = _currentPage + 1;
      final result = await ref.read(repositoryProvider).fetchTransactionsPage(
            page: nextPage,
            limit: _pageSize,
            search: _searchCtrl.text.trim(),
            type: _typeFilter,
            status: _statusFilter,
            memberId: _memberIdFilter,
            combinedGroupId: _combinedGroupIdFilter,
            startDate: _startDate,
            endDate: _endDate,
            sort: _sort,
          );
      if (mounted) {
        final existing = _items ?? const <TransactionModel>[];
        final seenIds = existing.map((t) => t.id).toSet();
        final merged = [
          ...existing,
          ...result.items.where((t) => !seenIds.contains(t.id)),
        ];
        setState(() {
          _items = merged;
          _currentPage = result.meta.page;
          _hasMore = result.meta.hasNextPage;
          _totalCount = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not load more transactions: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  Future<void> _pickDateRange() async {
    final now = DateTime.now();
    final initialStart =
        _startDate != null ? DateTime.tryParse(_startDate!) : DateTime(now.year, now.month, 1);
    final initialEnd = _endDate != null ? DateTime.tryParse(_endDate!) : now;

    final range = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2020, 1, 1),
      lastDate: now.add(const Duration(days: 30)),
      initialDateRange: initialStart != null && initialEnd != null && !initialStart.isAfter(initialEnd)
          ? DateTimeRange(start: initialStart, end: initialEnd)
          : null,
    );
    if (range != null && mounted) {
      setState(() {
        _startDate = DateFormat('yyyy-MM-dd').format(range.start);
        _endDate = DateFormat('yyyy-MM-dd').format(range.end);
      });
      _load();
    }
  }

  void _clearAllFilters() {
    _searchCtrl.clear();
    setState(() {
      _typeFilter = null;
      _statusFilter = null;
      _memberIdFilter = null;
      _combinedGroupIdFilter = null;
      _startDate = null;
      _endDate = null;
    });
    _load();
  }

  MemberModel? _findMemberById(List<MemberModel> members, String? id) {
    if (id == null || id.isEmpty) return null;
    for (final m in members) {
      if (m.id == id) return m;
    }
    return null;
  }

  CombinedGroupModel? _findGroupById(List<CombinedGroupModel> groups, String? id) {
    if (id == null || id.isEmpty) return null;
    for (final g in groups) {
      if (g.id == id) return g;
    }
    return null;
  }

  CombinedGroupModel? _resolveRelatedGroupForTile(
    TransactionModel tx,
    List<CombinedGroupModel> groups,
  ) {
    final explicitGroupId = (tx.combinedGroupId != null && tx.combinedGroupId!.isNotEmpty)
        ? tx.combinedGroupId
        : (tx.payerCombinedGroupId != null && tx.payerCombinedGroupId!.isNotEmpty)
            ? tx.payerCombinedGroupId
            : null;
    if (explicitGroupId != null) {
      final explicit = _findGroupById(groups, explicitGroupId);
      if (explicit != null) return explicit;
    }
    final memberCandidateId = tx.isDeposit
        ? tx.targetMemberId
        : tx.isBalanceTransfer
            ? tx.fromMemberId
            : tx.paidByMemberId;
    if (memberCandidateId.isEmpty) return null;
    for (final g in groups) {
      if (g.isActive && g.memberIds.contains(memberCandidateId)) {
        return g;
      }
    }
    return null;
  }

  String _formatDateRangeLabel() {
    if (_startDate == null || _endDate == null) return 'Date Range';
    final s = DateTime.tryParse(_startDate!);
    final e = DateTime.tryParse(_endDate!);
    if (s == null || e == null) return '$_startDate – $_endDate';
    final fmt = DateFormat('dd MMM');
    return '${fmt.format(s)} – ${fmt.format(e)}';
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final membersAsync = ref.watch(membersProvider);
    final combinedGroupsAsync = ref.watch(combinedGroupsProvider('ALL'));
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final members = membersAsync.valueOrNull ?? const <MemberModel>[];
    final combinedGroups = combinedGroupsAsync.valueOrNull ?? const <CombinedGroupModel>[];
    final selectedMember = _findMemberById(members, _memberIdFilter);
    final selectedGroup = _findGroupById(combinedGroups, _combinedGroupIdFilter);

    // Real-time refresh when Socket.IO events invalidate transactionsProvider
    ref.listen(transactionsProvider, (_, __) => _load());

    return Scaffold(
      appBar: AppBar(
        title: const Text('Transaction Ledger'),
        actions: [
          PopupMenuButton<String>(
            key: const Key('tx_history_sort_menu'),
            tooltip: 'Sort transactions',
            icon: const Icon(Icons.sort_rounded),
            initialValue: _sort,
            onSelected: (val) {
              setState(() => _sort = val);
              _load();
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'newest', child: Text('Newest First')),
              PopupMenuItem(value: 'oldest', child: Text('Oldest First')),
              PopupMenuItem(value: 'amount_desc', child: Text('Highest Amount')),
              PopupMenuItem(value: 'amount_asc', child: Text('Lowest Amount')),
            ],
          ),
        ],
      ),
      body: Column(
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            padding: Responsive.screenPadding(context, vertical: AppSpacing.xs),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  key: const Key('tx_history_search_field'),
                  controller: _searchCtrl,
                  textInputAction: TextInputAction.search,
                  onChanged: (_) => setState(() {}),
                  onSubmitted: (_) => _load(),
                  decoration: InputDecoration(
                    hintText: 'Search title, notes, Paid By, or Created By…',
                    prefixIcon: const Icon(Icons.search_rounded),
                    suffixIcon: _searchCtrl.text.isNotEmpty
                        ? IconButton(
                            tooltip: 'Clear search',
                            icon: const Icon(Icons.close_rounded),
                            onPressed: () {
                              _searchCtrl.clear();
                              _load();
                            },
                          )
                        : null,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      FilterChip(
                        key: const Key('tx_filter_type_all'),
                        label: const Text('All'),
                        selected: _typeFilter == null,
                        onSelected: (_) {
                          setState(() => _typeFilter = null);
                          _load();
                        },
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      FilterChip(
                        key: const Key('tx_filter_type_expense'),
                        label: const Text('Expenses'),
                        selected: _typeFilter == 'EXPENSE',
                        onSelected: (_) {
                          setState(() => _typeFilter = 'EXPENSE');
                          _load();
                        },
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      FilterChip(
                        key: const Key('tx_filter_type_deposit'),
                        label: const Text('Deposits'),
                        selected: _typeFilter == 'DEPOSIT',
                        onSelected: (_) {
                          setState(() => _typeFilter = 'DEPOSIT');
                          _load();
                        },
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      FilterChip(
                        key: const Key('tx_filter_type_transfer'),
                        label: const Text('Transfers'),
                        selected: _typeFilter == 'BALANCE_TRANSFER',
                        onSelected: (_) {
                          setState(() => _typeFilter = 'BALANCE_TRANSFER');
                          _load();
                        },
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      InputChip(
                        key: const Key('tx_filter_date_range'),
                        avatar: const Icon(Icons.date_range_outlined, size: 16),
                        label: Text(_formatDateRangeLabel()),
                        selected: _startDate != null && _endDate != null,
                        onPressed: _pickDateRange,
                        onDeleted: (_startDate != null && _endDate != null)
                            ? () {
                                setState(() {
                                  _startDate = null;
                                  _endDate = null;
                                });
                                _load();
                              }
                            : null,
                      ),
                      if (members.isNotEmpty) ...[
                        const SizedBox(width: AppSpacing.xs),
                        PopupMenuButton<String>(
                          key: const Key('tx_filter_member'),
                          tooltip: 'Filter by member',
                          onSelected: (val) {
                            setState(() {
                              _memberIdFilter = val == '__ALL__' ? null : val;
                              if (_memberIdFilter != null) {
                                _combinedGroupIdFilter = null;
                              }
                            });
                            _load();
                          },
                          itemBuilder: (_) => [
                            const PopupMenuItem<String>(
                              value: '__ALL__',
                              child: Text('All Members'),
                            ),
                            for (final m in members)
                              PopupMenuItem<String>(
                                value: m.id,
                                child: Text(m.displayName),
                              ),
                          ],
                          child: Chip(
                            avatar: const Icon(Icons.person_outline_rounded, size: 16),
                            label: Text(selectedMember?.displayName ?? 'All Members'),
                          ),
                        ),
                      ],
                      if (combinedGroups.isNotEmpty) ...[
                        const SizedBox(width: AppSpacing.xs),
                        PopupMenuButton<String>(
                          key: const Key('tx_filter_combined_group'),
                          tooltip: 'Filter by Combined Group',
                          onSelected: (val) {
                            setState(() {
                              _combinedGroupIdFilter = val == '__ALL__' ? null : val;
                              if (_combinedGroupIdFilter != null) {
                                _memberIdFilter = null;
                              }
                            });
                            _load();
                          },
                          itemBuilder: (_) => [
                            const PopupMenuItem<String>(
                              value: '__ALL__',
                              child: Text('All Combined Groups'),
                            ),
                            for (final g in combinedGroups)
                              PopupMenuItem<String>(
                                value: g.id,
                                child: Text(
                                  g.isActive
                                      ? '${g.name} (Active)'
                                      : '${g.name} (Uncombined · Historical)',
                                ),
                              ),
                          ],
                          child: Chip(
                            avatar: const Icon(Icons.groups_outlined, size: 16),
                            label: Text(
                              selectedGroup == null
                                  ? 'Combined Groups'
                                  : selectedGroup.isActive
                                      ? selectedGroup.name
                                      : '${selectedGroup.name} (Past)',
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(width: AppSpacing.xs),
                      PopupMenuButton<String>(
                        key: const Key('tx_filter_status'),
                        tooltip: 'Filter by status',
                        onSelected: (val) {
                          setState(() => _statusFilter = val == '__ALL__' ? null : val);
                          _load();
                        },
                        itemBuilder: (_) => const [
                          PopupMenuItem(value: '__ALL__', child: Text('All Statuses')),
                          PopupMenuItem(value: 'ACTIVE', child: Text('Active Only')),
                          PopupMenuItem(value: 'REVERSED', child: Text('Reversed Only')),
                        ],
                        child: Chip(
                          avatar: const Icon(Icons.filter_alt_outlined, size: 16),
                          label: Text(
                            _statusFilter == null
                                ? 'Status: All'
                                : _statusFilter == 'ACTIVE'
                                    ? 'Active'
                                    : 'Reversed',
                          ),
                        ),
                      ),
                      if (_hasActiveFilters) ...[
                        const SizedBox(width: AppSpacing.xs),
                        ActionChip(
                          key: const Key('tx_filter_clear_all'),
                          avatar: const Icon(Icons.restart_alt_rounded, size: 16),
                          label: const Text('Clear'),
                          onPressed: _clearAllFilters,
                        ),
                      ],
                    ],
                  ),
                ),
                if (selectedGroup != null) ...[
                  const SizedBox(height: AppSpacing.xs),
                  AppInlineBanner(
                    key: const Key('tx_combined_history_banner'),
                    tone: selectedGroup.isActive ? AppBannerTone.info : AppBannerTone.warning,
                    icon: Icons.groups_rounded,
                    title: selectedGroup.isActive
                        ? 'Combined History: ${selectedGroup.name}'
                        : 'Historical Combined Group: ${selectedGroup.name}',
                    message: selectedGroup.isActive
                        ? 'Showing unified, deduplicated records for both members. Every transaction retains its original Created By, Paid By, and deposit recipient.'
                        : 'This group was uncombined${selectedGroup.uncombinedDate.isNotEmpty ? ' on ${CurrencyFormatter.formatDisplayDate(selectedGroup.uncombinedDate)}' : ''}. Historical transactions remain preserved and deduplicated without altering original records.',
                  ),
                ],
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const LoadingStateView(message: 'Loading transactions…')
                : _error != null
                    ? ErrorStateView(message: _error!, onRetry: _load)
                    : (_items == null || _items!.isEmpty)
                        ? Center(
                            child: ResponsiveContentContainer(
                              maxWidth: Responsive.maxFormWidth,
                              padding: Responsive.screenPadding(context),
                              child: EmptyStateView(
                                icon: Icons.receipt_long_outlined,
                                title: 'No matching transactions',
                                subtitle: _hasActiveFilters
                                    ? 'Try adjusting or clearing your active filters.'
                                    : 'Recorded household deposits and expenses will appear here.',
                                actionLabel: _hasActiveFilters ? 'Clear Filters' : 'Add Expense',
                                onAction: _hasActiveFilters
                                    ? _clearAllFilters
                                    : () => context.push(AppRoutes.expenseAdd),
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: Responsive.screenPadding(context, vertical: AppSpacing.xs)
                                  .copyWith(bottom: 96),
                              children: [
                                ResponsiveContentContainer(
                                  maxWidth: Responsive.maxListWidth,
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Padding(
                                        padding: const EdgeInsets.only(bottom: AppSpacing.xs),
                                        child: SizedBox(
                                          width: double.infinity,
                                          child: Wrap(
                                            alignment: WrapAlignment.spaceBetween,
                                            crossAxisAlignment: WrapCrossAlignment.center,
                                            spacing: AppSpacing.xs,
                                            runSpacing: AppSpacing.xxs,
                                            children: [
                                              Text(
                                                '${_items!.length} ${_items!.length == 1 ? 'transaction' : 'transactions'}',
                                                style: Theme.of(context).textTheme.bodySmall,
                                              ),
                                              if (selectedGroup != null)
                                                AppTextActionButton(
                                                  label: 'Open Group Dashboard',
                                                  icon: Icons.open_in_new_rounded,
                                                  onPressed: () => context.push(
                                                    AppRoutes.combinedGroupDashboard(selectedGroup.id),
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ),
                                      ),
                                      AppSurfaceCard(
                                        child: Column(
                                          children: [
                                            for (var i = 0; i < _items!.length; i++) ...[
                                              _LedgerTransactionTile(
                                                tx: _items![i],
                                                currencySymbol: currency,
                                                relatedGroup: _resolveRelatedGroupForTile(
                                                  _items![i],
                                                  combinedGroups,
                                                ),
                                                onTap: () => context.push(
                                                  AppRoutes.transactionDetails(_items![i].id),
                                                ),
                                              ),
                                              if (i < _items!.length - 1)
                                                const Divider(indent: 16, endIndent: 16),
                                            ],
                                          ],
                                        ),
                                      ),
                                      if (_hasMore) ...[
                                        const SizedBox(height: AppSpacing.md),
                                        Center(
                                          child: OutlinedButton.icon(
                                            key: const Key('tx_history_load_more_button'),
                                            onPressed: _loadingMore ? null : _loadMore,
                                            icon: _loadingMore
                                                ? const SizedBox(
                                                    width: 16,
                                                    height: 16,
                                                    child: CircularProgressIndicator(strokeWidth: 2),
                                                  )
                                                : const Icon(Icons.expand_more_rounded),
                                            label: Text(
                                              _loadingMore
                                                  ? 'Loading more…'
                                                  : 'Load More (${_items!.length} of $_totalCount)',
                                            ),
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}

class _LedgerTransactionTile extends StatelessWidget {
  const _LedgerTransactionTile({
    required this.tx,
    required this.currencySymbol,
    required this.relatedGroup,
    required this.onTap,
  });

  final TransactionModel tx;
  final String currencySymbol;
  final CombinedGroupModel? relatedGroup;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    final IconData iconData = tx.isDeposit
        ? Icons.arrow_downward_rounded
        : tx.isBalanceTransfer
            ? Icons.swap_horiz_rounded
            : Icons.receipt_long_rounded;

    final Color iconBg = tx.isReversed
        ? semantic.surfaceSubtle
        : tx.isDeposit
            ? semantic.positiveTint
            : tx.isBalanceTransfer
                ? semantic.pendingTint
                : semantic.surfaceSubtle;

    final Color iconFg = tx.isReversed
        ? semantic.textMuted
        : tx.isDeposit
            ? semantic.positiveText
            : tx.isBalanceTransfer
                ? semantic.pendingText
                : colorScheme.onSurface;

    final String attributionLine = tx.isDeposit
        ? 'To ${tx.targetMemberName} · Created by ${tx.createdByName}'
        : tx.isBalanceTransfer
            ? '${tx.fromMemberName} → ${tx.toMemberName} · Created by ${tx.createdByName}'
            : 'Paid by ${tx.paidByName} · Created by ${tx.createdByName}';

    final String amountText = tx.isBalanceTransfer
        ? CurrencyFormatter.formatBdt(tx.amountPaisa, symbol: currencySymbol)
        : CurrencyFormatter.formatBdt(
            tx.isDeposit ? tx.amountPaisa : -tx.amountPaisa,
            symbol: currencySymbol,
            showPlus: tx.isDeposit,
          );

    final Color amountColor = tx.isReversed
        ? semantic.textMuted
        : tx.isDeposit
            ? semantic.positiveText
            : colorScheme.onSurface;

    return InkWell(
      key: Key('tx_tile_${tx.id}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: AppSpacing.sm),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: iconBg,
                borderRadius: BorderRadius.circular(AppRadius.sm),
              ),
              child: Icon(iconData, color: iconFg, size: 20),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          tx.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleSmall?.copyWith(
                            decoration: tx.isReversed ? TextDecoration.lineThrough : null,
                            color: tx.isReversed ? semantic.textMuted : colorScheme.onSurface,
                          ),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            amountText,
                            style: AppTypography.bodyAmount(color: amountColor),
                          ),
                          Text(
                            CurrencyFormatter.formatDisplayDate(tx.effectiveDate),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: semantic.textMuted,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    attributionLine,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall,
                  ),
                  if (tx.description.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      tx.description,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: semantic.textMuted,
                      ),
                    ),
                  ],
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      StatusPill(
                        label: tx.isDeposit
                            ? 'ADMIN DEPOSIT'
                            : tx.isBalanceTransfer
                                ? 'TRANSFER'
                                : 'EXPENSE',
                        backgroundColor: tx.isDeposit
                            ? semantic.positiveTint
                            : semantic.surfaceSubtle,
                        foregroundColor: tx.isDeposit
                            ? semantic.positiveText
                            : colorScheme.onSurfaceVariant,
                      ),
                      if (tx.isExpense && !tx.isReversed && tx.paidByName.isNotEmpty)
                        StatusPill(
                          label: 'Payer Credit: ${tx.paidByName}',
                          backgroundColor: semantic.positiveTint,
                          foregroundColor: semantic.positiveText,
                        ),
                      StatusPill(
                        label: tx.status,
                        backgroundColor: tx.isReversed
                            ? semantic.negativeTint
                            : semantic.positiveTint,
                        foregroundColor: tx.isReversed
                            ? semantic.negativeText
                            : semantic.positiveText,
                      ),
                      if (relatedGroup != null)
                        StatusPill(
                          label: relatedGroup!.isActive
                              ? 'Group: ${relatedGroup!.name}'
                              : 'Past Group: ${relatedGroup!.name}',
                          backgroundColor: semantic.surfaceSubtle,
                          foregroundColor: colorScheme.primary,
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
