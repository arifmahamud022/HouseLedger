import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/providers/app_providers.dart';
import 'dashboard_widgets.dart';

/// Combined Group Details & Financial Overview Screen (accessible to all household members).
///
/// Displays backend-calculated Combined Balance, Combined Deposits, Combined Expense Shares,
/// individual member attribution (each member keeps 1 share = 2 shares total in expense splits),
/// monthly carry-forward summary, and unified deduplicated transaction history.
class CombinedGroupDashboardScreen extends ConsumerStatefulWidget {
  const CombinedGroupDashboardScreen({
    super.key,
    required this.groupId,
  });

  final String groupId;

  @override
  ConsumerState<CombinedGroupDashboardScreen> createState() =>
      _CombinedGroupDashboardScreenState();
}

class _CombinedGroupDashboardScreenState
    extends ConsumerState<CombinedGroupDashboardScreen> {
  String _selectedMonth = CurrencyFormatter.currentYearMonth();

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final args = (groupId: widget.groupId, yearMonth: _selectedMonth);
    final groupAsync = ref.watch(combinedGroupDashboardProvider(args));
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    final isGroupActive = groupAsync.valueOrNull?.combinedGroup.isActive ?? false;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Combined Group Overview'),
        actions: [
          if (auth.isAdmin && isGroupActive)
            AppTextActionButton(
              key: const Key('combined_group_add_deposit_button'),
              label: '+ Deposit',
              onPressed: () => context.push(
                '${AppRoutes.depositAdd}?groupId=${widget.groupId}',
              ),
            ),
        ],
      ),
      body: groupAsync.when(
        loading: () => const ResponsiveContentContainer(
          maxWidth: Responsive.maxDashboardWidth,
          child: DashboardSkeletonView(),
        ),
        error: (err, _) => ErrorStateView(
          title: 'Unable to load combined group',
          message: err.toString(),
          onRetry: () => ref.invalidate(combinedGroupDashboardProvider(args)),
        ),
        data: (data) {
          final group = data.combinedGroup;
          final stmt = data.monthlyStatement;

          return RefreshIndicator(
            onRefresh: () => ref.refresh(combinedGroupDashboardProvider(args).future),
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: Responsive.screenPadding(context),
              child: ResponsiveContentContainer(
                maxWidth: Responsive.maxListWidth,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AppSurfaceCard(
                      padding: const EdgeInsets.all(AppSpacing.lg),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              CombinedGroupAvatar(
                                members: group.members,
                                fallbackName: group.name,
                                size: 48,
                              ),
                              const SizedBox(width: AppSpacing.sm),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(group.name, style: theme.textTheme.titleLarge),
                                    const SizedBox(height: 2),
                                    Text(
                                      group.combinedDate.isNotEmpty
                                          ? 'Combined ${CurrencyFormatter.formatDisplayDate(group.combinedDate)}'
                                          : 'Financial Combined Group',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                  ],
                                ),
                              ),
                              StatusPill(
                                label: group.isActive ? 'ACTIVE' : 'UNCOMBINED',
                                backgroundColor: group.isActive
                                    ? semantic.positiveTint
                                    : semantic.surfaceSubtle,
                                foregroundColor: group.isActive
                                    ? semantic.positiveText
                                    : theme.colorScheme.onSurfaceVariant,
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.md),
                          const Divider(),
                          const SizedBox(height: AppSpacing.sm),
                          Text('Combined Current Balance', style: theme.textTheme.bodySmall),
                          const SizedBox(height: 4),
                          BalanceAmountText(
                            amountPaisa: group.currentBalancePaisa,
                            currencySymbol: currency,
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
                          const SizedBox(height: AppSpacing.md),
                          Row(
                            children: [
                              Expanded(
                                child: AppMetricTile(
                                  label: 'Admin Deposits',
                                  amountPaisa: group.totalDepositsPaisa,
                                  currencySymbol: currency,
                                  amountColor: semantic.positiveText,
                                ),
                              ),
                              const SizedBox(width: AppSpacing.sm),
                              Expanded(
                                child: AppMetricTile(
                                  label: 'Expense Payer Credits',
                                  amountPaisa: group.totalExpensePayerCreditPaisa,
                                  currencySymbol: currency,
                                  amountColor: semantic.positiveText,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppMetricTile(
                            label: 'Combined Expense Shares (2 Individual Shares)',
                            amountPaisa: group.totalExpenseSharePaisa,
                            currencySymbol: currency,
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppInlineBanner(
                            tone: group.isActive ? AppBannerTone.info : AppBannerTone.warning,
                            icon: group.isActive
                                ? Icons.pie_chart_outline_rounded
                                : Icons.history_rounded,
                            message: group.isActive
                                ? 'Represents ${group.memberCount} individual members in household expense splitting. When either member pays an expense, the full payer credit applies once to this Combined Group while both individual shares are deducted.'
                                : 'This Combined Group was uncombined${group.uncombinedDate.isNotEmpty ? ' on ${CurrencyFormatter.formatDisplayDate(group.uncombinedDate)}' : ''}${group.uncombinedByName.isNotEmpty ? ' by ${group.uncombinedByName}' : ''}. Complete historical transactions are preserved below without altering original records.',
                          ),
                          if (auth.isAdmin && group.isActive) ...[
                            const SizedBox(height: AppSpacing.sm),
                            AppSecondaryButton(
                              key: const Key('combined_group_manage_button'),
                              label: 'Manage or Uncombine Group',
                              icon: Icons.call_split_rounded,
                              onPressed: () => context.push(AppRoutes.combinedMembersAdmin),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    AppSectionHeader(
                      title: group.isActive ? 'Combined Members' : 'Members in Group',
                      subtitle: group.isActive
                          ? 'Shared single Combined Dashboard · Each member counts as 1 individual expense share'
                          : 'Uncombined · Tap a member to inspect their restored personal dashboard',
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    AppSurfaceCard(
                      key: const Key('combined_group_members_card'),
                      child: Column(
                        children: [
                          for (var i = 0; i < group.members.length; i++) ...[
                            if (group.isActive)
                              ListTile(
                                key: Key('combined_member_identity_${group.members[i].id}'),
                                leading: MemberAvatar(
                                  name: group.members[i].displayName,
                                  colorIndex: group.members[i].avatarColorIndex,
                                ),
                                title: Text(
                                  group.members[i].displayName,
                                  style: theme.textTheme.titleSmall,
                                ),
                                subtitle: Text(
                                  'Included in ${group.name} · 1 equal expense share',
                                  style: theme.textTheme.bodySmall,
                                ),
                                trailing: StatusPill(
                                  label: 'Combined',
                                  backgroundColor: semantic.positiveTint,
                                  foregroundColor: semantic.positiveText,
                                ),
                              )
                            else
                              ListTile(
                                key: Key('uncombined_member_tile_${group.members[i].id}'),
                                onTap: () => context.push(
                                  AppRoutes.memberDashboard(group.members[i].id),
                                ),
                                leading: MemberAvatar(
                                  name: group.members[i].displayName,
                                  colorIndex: group.members[i].avatarColorIndex,
                                ),
                                title: Text(
                                  group.members[i].displayName,
                                  style: theme.textTheme.titleSmall,
                                ),
                                subtitle: Text(
                                  'Restored personal dashboard · Tap to view',
                                  style: theme.textTheme.bodySmall,
                                ),
                                trailing: BalanceAmountText(
                                  amountPaisa: group.members[i].currentBalancePaisa,
                                  currencySymbol: currency,
                                ),
                              ),
                            if (i < group.members.length - 1)
                              const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                          ],
                        ],
                      ),
                    ),
                    if (stmt != null) ...[
                      const SizedBox(height: AppSpacing.lg),
                      AppSurfaceCard(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(
                              width: double.infinity,
                              child: Wrap(
                                alignment: WrapAlignment.spaceBetween,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                spacing: AppSpacing.xs,
                                runSpacing: AppSpacing.xxs,
                                children: [
                                  Text('Monthly Carry-Forward', style: theme.textTheme.titleMedium),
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
                                        onPressed: _selectedMonth
                                                    .compareTo(CurrencyFormatter.currentYearMonth()) <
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
                            ),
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
                            const SizedBox(height: AppSpacing.sm),
                            Row(
                              children: [
                                Expanded(
                                  child: AppMetricTile(
                                    label: 'Opening',
                                    amountPaisa: stmt.openingBalancePaisa,
                                    currencySymbol: currency,
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.sm),
                                Expanded(
                                  child: AppMetricTile(
                                    label: 'Closing',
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
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.lg),
                    const AppSectionHeader(
                      title: 'Unified Transaction History',
                      subtitle: 'Preserves original Created By and Paid By attribution',
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    if (data.transactions.isEmpty)
                      const EmptyStateView(
                        icon: Icons.receipt_long_outlined,
                        title: 'No transactions for this group',
                        subtitle: 'Deposits and shared expenses for either member will appear here.',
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
                                    data.transactions[i].groupSignedImpactPaisa,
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
