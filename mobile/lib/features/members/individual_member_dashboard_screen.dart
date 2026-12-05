import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../dashboard/combined_group_dashboard_screen.dart';
import '../dashboard/dashboard_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Individual Member Dashboard (visible to all authorized household members).
///
/// Strictly renders backend-calculated financial data from `GET /dashboards/members/:memberId`.
/// When the member belongs to an active Combined Group, the authoritative Combined Group
/// balance is presented prominently so no standalone balance figure contradicts the group total.
class IndividualMemberDashboardScreen extends ConsumerStatefulWidget {
  const IndividualMemberDashboardScreen({
    super.key,
    required this.memberId,
  });

  final String memberId;

  @override
  ConsumerState<IndividualMemberDashboardScreen> createState() =>
      _IndividualMemberDashboardScreenState();
}

class _IndividualMemberDashboardScreenState
    extends ConsumerState<IndividualMemberDashboardScreen> {
  String _selectedMonth = CurrencyFormatter.currentYearMonth();

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final isAdmin = auth.isAdmin;
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final args = (memberId: widget.memberId, yearMonth: _selectedMonth);
    final dashboardAsync = ref.watch(memberDashboardProvider(args));
    final resolvedCombinedGroupId = dashboardAsync.valueOrNull?.effectiveCombinedGroupId;
    if (resolvedCombinedGroupId != null && resolvedCombinedGroupId.isNotEmpty) {
      return CombinedGroupDashboardScreen(groupId: resolvedCombinedGroupId);
    }

    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Member Dashboard'),
        actions: [
          if (isAdmin)
            AppTextActionButton(
              key: const Key('member_dashboard_add_deposit_button'),
              label: '+ Deposit',
              onPressed: () => context.push(
                '${AppRoutes.depositAdd}?memberId=${widget.memberId}',
              ),
            ),
          IconButton(
            key: const Key('member_dashboard_details_button'),
            tooltip: 'Member Details',
            onPressed: () => context.push(AppRoutes.memberDetails(widget.memberId)),
            icon: const Icon(Icons.info_outline_rounded),
          ),
        ],
      ),
      body: dashboardAsync.when(
        loading: () => const ResponsiveContentContainer(
          maxWidth: Responsive.maxListWidth,
          child: DashboardSkeletonView(),
        ),
        error: (err, _) => ErrorStateView(
          title: 'Unable to load member dashboard',
          message: err.toString(),
          onRetry: () => ref.invalidate(memberDashboardProvider(args)),
        ),
        data: (data) {
          final member = data.memberSummary;
          final activeGroup = data.activeCombinedGroup;
          final stmt = data.monthlyStatement;
          final activity = data.relevantActivity;

          return RefreshIndicator(
            onRefresh: () => ref.refresh(memberDashboardProvider(args).future),
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: Responsive.screenPadding(context),
              child: ResponsiveContentContainer(
                maxWidth: Responsive.maxListWidth,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _MemberIdentityAndBalanceCard(
                      member: member,
                      activeCombinedGroup: activeGroup,
                      currencySymbol: currency,
                      onOpenCombinedGroup: activeGroup == null
                          ? null
                          : () => context.push(
                                AppRoutes.combinedGroupDashboard(activeGroup.id),
                              ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    _ActivitySummaryStrip(
                      activity: activity,
                      currencySymbol: currency,
                    ),
                    if (stmt != null) ...[
                      const SizedBox(height: AppSpacing.lg),
                      AppSurfaceCard(
                        key: const Key('member_monthly_summary_card'),
                        padding: const EdgeInsets.all(AppSpacing.md),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    'Monthly Summary',
                                    style: theme.textTheme.titleMedium,
                                  ),
                                ),
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    IconButton(
                                      tooltip: 'Previous month',
                                      icon: const Icon(Icons.chevron_left_rounded),
                                      onPressed: () => setState(
                                        () => _selectedMonth =
                                            CurrencyFormatter.shiftYearMonth(_selectedMonth, -1),
                                      ),
                                    ),
                                    Text(
                                      CurrencyFormatter.formatYearMonth(_selectedMonth),
                                      style: theme.textTheme.titleSmall,
                                    ),
                                    IconButton(
                                      tooltip: 'Next month',
                                      icon: const Icon(Icons.chevron_right_rounded),
                                      onPressed: _selectedMonth.compareTo(
                                                CurrencyFormatter.currentYearMonth(),
                                              ) <
                                              0
                                          ? () => setState(
                                                () => _selectedMonth =
                                                    CurrencyFormatter.shiftYearMonth(
                                                  _selectedMonth,
                                                  1,
                                                ),
                                              )
                                          : null,
                                    ),
                                  ],
                                ),
                              ],
                            ),
                            if (activeGroup != null) ...[
                              const SizedBox(height: AppSpacing.xs),
                              Text(
                                'Individual monthly deposits, payer credits, and expense shares attributed to ${member.displayName}.',
                                style: theme.textTheme.bodySmall,
                              ),
                            ],
                            const SizedBox(height: AppSpacing.sm),
                            Row(
                              children: [
                                Expanded(
                                  child: AppMetricTile(
                                    label: 'Month Deposits',
                                    amountPaisa: stmt.monthlyDepositsPaisa,
                                    currencySymbol: currency,
                                    amountColor: semantic.positiveText,
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.sm),
                                Expanded(
                                  child: AppMetricTile(
                                    label: 'Month Payer Credit',
                                    amountPaisa: stmt.monthlyExpensePayerCreditPaisa,
                                    currencySymbol: currency,
                                    amountColor: semantic.positiveText,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            Row(
                              children: [
                                Expanded(
                                  child: AppMetricTile(
                                    label: 'Month Expense Share',
                                    amountPaisa: stmt.monthlyExpenseSharePaisa,
                                    currencySymbol: currency,
                                  ),
                                ),
                              ],
                            ),
                            if (activeGroup == null) ...[
                              const SizedBox(height: AppSpacing.sm),
                              Row(
                                children: [
                                  Expanded(
                                    child: AppMetricTile(
                                      label: 'Opening Carry-Forward',
                                      amountPaisa: stmt.openingBalancePaisa,
                                      currencySymbol: currency,
                                      amountColor: stmt.openingBalancePaisa < 0
                                          ? semantic.negativeText
                                          : colorScheme.onSurface,
                                    ),
                                  ),
                                  const SizedBox(width: AppSpacing.sm),
                                  Expanded(
                                    child: AppMetricTile(
                                      label: 'Closing Balance',
                                      amountPaisa: stmt.closingBalancePaisa,
                                      currencySymbol: currency,
                                      amountColor: stmt.closingBalancePaisa < 0
                                          ? semantic.negativeText
                                          : semantic.positiveText,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.lg),
                    const AppSectionHeader(
                      title: 'Transaction History',
                      subtitle: 'Preserves original Created By and Paid By attribution',
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    if (data.transactions.isEmpty)
                      const EmptyStateView(
                        icon: Icons.receipt_long_outlined,
                        title: 'No activity yet',
                        subtitle:
                            'Deposits and shared expenses from the member joining date onward appear here.',
                      )
                    else
                      AppSurfaceCard(
                        child: Column(
                          children: [
                            for (var i = 0; i < data.transactions.length; i++) ...[
                              DashboardTransactionTile(
                                tx: data.transactions[i],
                                currencySymbol: currency,
                                overrideSignedAmountPaisa:
                                    data.transactions[i].memberSignedImpactPaisa,
                                onTap: () => context.push(
                                  AppRoutes.transactionDetails(data.transactions[i].id),
                                ),
                              ),
                              if (i < data.transactions.length - 1)
                                const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                            ],
                          ],
                        ),
                      ),
                    const SizedBox(height: AppSpacing.xl),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _MemberIdentityAndBalanceCard extends StatelessWidget {
  const _MemberIdentityAndBalanceCard({
    required this.member,
    required this.activeCombinedGroup,
    required this.currencySymbol,
    this.onOpenCombinedGroup,
  });

  final MemberModel member;
  final CombinedGroupModel? activeCombinedGroup;
  final String currencySymbol;
  final VoidCallback? onOpenCombinedGroup;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;
    final group = activeCombinedGroup;

    return AppSurfaceCard(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              MemberAvatar(
                name: member.displayName,
                colorIndex: member.avatarColorIndex,
                size: 52,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(member.displayName, style: theme.textTheme.titleLarge),
                    const SizedBox(height: 3),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        StatusPill(
                          label: member.isActive ? 'Active' : 'Inactive',
                          backgroundColor: member.isActive
                              ? semantic.positiveTint
                              : semantic.surfaceSubtle,
                          foregroundColor: member.isActive
                              ? semantic.positiveText
                              : colorScheme.onSurfaceVariant,
                        ),
                        StatusPill(
                          label: member.role,
                          backgroundColor: semantic.surfaceSubtle,
                          foregroundColor: colorScheme.onSurface,
                        ),
                        if (group != null)
                          StatusPill(
                            label: 'Combined Group',
                            backgroundColor: semantic.positiveTint,
                            foregroundColor: semantic.positiveText,
                          ),
                        if (member.mustChangePassword)
                          StatusPill(
                            label: 'Password Reset Pending',
                            backgroundColor: semantic.pendingTint,
                            foregroundColor: semantic.pendingText,
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            member.deactivatedDate.isNotEmpty
                ? 'Joined ${CurrencyFormatter.formatDisplayDate(member.joiningDate)} · Deactivated ${CurrencyFormatter.formatDisplayDate(member.deactivatedDate)}'
                : 'Joined ${CurrencyFormatter.formatDisplayDate(member.joiningDate)}',
            style: theme.textTheme.bodySmall,
          ),
          const SizedBox(height: AppSpacing.md),
          const Divider(),
          const SizedBox(height: AppSpacing.sm),
          if (group != null) ...[
            // Authoritative Combined Group balance banner — avoids contradicting the group balance
            // with an independent standalone balance headline.
            AppSurfaceCard(
              key: Key('member_combined_group_card_${group.id}'),
              backgroundColor: semantic.surfaceSubtle,
              padding: const EdgeInsets.all(AppSpacing.md),
              onTap: onOpenCombinedGroup,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      CombinedGroupAvatar(
                        members: group.members,
                        fallbackName: group.name,
                        size: 38,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              group.name,
                              style: theme.textTheme.titleSmall,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            Text(
                              'Authoritative Combined Group Balance · ${group.memberCount} individual shares',
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  BalanceAmountText(
                    amountPaisa: group.currentBalancePaisa,
                    currencySymbol: currencySymbol,
                    style: AppTypography.displayAmount(),
                  ),
                  if (group.currentBalancePaisa < 0) ...[
                    const SizedBox(height: AppSpacing.xs),
                    StatusPill(
                      label: 'Deficit balance · All features remain unlocked',
                      backgroundColor: semantic.negativeTint,
                      foregroundColor: semantic.negativeText,
                    ),
                  ],
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Admin Deposits ${CurrencyFormatter.formatBdt(group.totalDepositsPaisa, symbol: currencySymbol)} · '
                    'Payer Credits ${CurrencyFormatter.formatBdt(group.totalExpensePayerCreditPaisa, symbol: currencySymbol)} · '
                    'Shares ${CurrencyFormatter.formatBdt(group.totalExpenseSharePaisa, symbol: currencySymbol)}',
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              'Member Contribution & Share Attribution',
              style: theme.textTheme.labelLarge,
            ),
            const SizedBox(height: AppSpacing.xs),
            Row(
              children: [
                Expanded(
                  child: AppMetricTile(
                    label: 'Admin Deposits',
                    amountPaisa: member.totalDepositsPaisa,
                    currencySymbol: currencySymbol,
                    amountColor: semantic.positiveText,
                    caption: 'Pooled in group',
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: AppMetricTile(
                    label: 'Payer Credits',
                    amountPaisa: member.totalExpensePayerCreditPaisa,
                    currencySymbol: currencySymbol,
                    amountColor: semantic.positiveText,
                    caption: 'Paid expenses',
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            AppMetricTile(
              label: 'Member Expense Share',
              amountPaisa: member.totalExpenseSharePaisa,
              currencySymbol: currencySymbol,
              caption: '1 individual share',
            ),
          ] else ...[
            Text('Current Balance', style: theme.textTheme.bodySmall),
            const SizedBox(height: 4),
            BalanceAmountText(
              amountPaisa: member.currentBalancePaisa,
              currencySymbol: currencySymbol,
              style: AppTypography.displayAmount(),
            ),
            if (member.currentBalancePaisa < 0) ...[
              const SizedBox(height: AppSpacing.xs),
              StatusPill(
                label: 'Deficit balance · All features remain unlocked',
                backgroundColor: semantic.negativeTint,
                foregroundColor: semantic.negativeText,
              ),
            ],
            const SizedBox(height: AppSpacing.md),
            Row(
              children: [
                Expanded(
                  child: AppMetricTile(
                    label: 'Admin Deposits',
                    amountPaisa: member.totalDepositsPaisa,
                    currencySymbol: currencySymbol,
                    amountColor: semantic.positiveText,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: AppMetricTile(
                    label: 'Expense Payer Credits',
                    amountPaisa: member.totalExpensePayerCreditPaisa,
                    currencySymbol: currencySymbol,
                    amountColor: semantic.positiveText,
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            AppMetricTile(
              label: 'Total Expense Share',
              amountPaisa: member.totalExpenseSharePaisa,
              currencySymbol: currencySymbol,
            ),
          ],
        ],
      ),
    );
  }
}

class _ActivitySummaryStrip extends StatelessWidget {
  const _ActivitySummaryStrip({
    required this.activity,
    required this.currencySymbol,
  });

  final MemberActivitySummary activity;
  final String currencySymbol;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return AppSurfaceCard(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Row(
        children: [
          Expanded(
            child: _ActivityStat(
              label: 'Deposits',
              value: '${activity.depositCount}',
              valueColor: semantic.positiveText,
            ),
          ),
          Expanded(
            child: _ActivityStat(
              label: 'Shared Expenses',
              value: '${activity.expenseShareCount}',
              valueColor: theme.colorScheme.onSurface,
            ),
          ),
          Expanded(
            child: _ActivityStat(
              label: 'Paid By Count',
              value: '${activity.paidByCount}',
              valueColor: theme.colorScheme.onSurface,
            ),
          ),
          Expanded(
            child: _ActivityStat(
              label: 'Payer Credit',
              value: CurrencyFormatter.formatBdt(
                activity.totalExpensePayerCreditPaisa,
                symbol: currencySymbol,
              ),
              valueColor: semantic.positiveText,
            ),
          ),
        ],
      ),
    );
  }
}

class _ActivityStat extends StatelessWidget {
  const _ActivityStat({
    required this.label,
    required this.value,
    required this.valueColor,
  });

  final String label;
  final String value;
  final Color valueColor;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: theme.textTheme.labelSmall,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: AppTypography.bodyAmount(color: valueColor),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
      ],
    );
  }
}
