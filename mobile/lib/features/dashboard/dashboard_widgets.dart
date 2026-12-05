import 'package:flutter/material.dart';
import '../../core/realtime/socket_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';

/// Subtle real-time Socket.IO status pill in the Dashboard header.
class DashboardSyncStatusBadge extends StatelessWidget {
  const DashboardSyncStatusBadge({super.key, required this.status});

  final SocketConnectionStatus status;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final colorScheme = Theme.of(context).colorScheme;

    final (Color dotColor, String label) = switch (status) {
      SocketConnectionStatus.connected => (semantic.positiveText, 'Live sync'),
      SocketConnectionStatus.polling => (semantic.positiveText, 'Auto-sync'),
      SocketConnectionStatus.connecting ||
      SocketConnectionStatus.reconnecting =>
        (semantic.pendingText, 'Reconnecting…'),
      SocketConnectionStatus.disconnected => (semantic.textMuted, 'Real-time ledger'),
    };

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 7,
          height: 7,
          decoration: BoxDecoration(color: dotColor, shape: BoxShape.circle),
        ),
        const SizedBox(width: 6),
        Text(
          label,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colorScheme.onSurfaceVariant,
              ),
        ),
      ],
    );
  }
}

/// Primary actions (Add Expense, Admin-only Add Deposit) + clean navigation shortcuts.
class DashboardQuickActionsBar extends StatelessWidget {
  const DashboardQuickActionsBar({
    super.key,
    required this.isAdmin,
    required this.onAddExpense,
    required this.onAddDeposit,
    required this.onOpenTransactions,
    required this.onOpenMembers,
    required this.onOpenMonthlySummary,
    required this.onOpenProfile,
  });

  final bool isAdmin;
  final VoidCallback onAddExpense;
  final VoidCallback onAddDeposit;
  final VoidCallback onOpenTransactions;
  final VoidCallback onOpenMembers;
  final VoidCallback onOpenMonthlySummary;
  final VoidCallback onOpenProfile;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: AppPrimaryButton(
                key: const Key('dashboard_add_expense_button'),
                label: 'Add Expense',
                icon: Icons.add_rounded,
                onPressed: onAddExpense,
              ),
            ),
            if (isAdmin) ...[
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: AppSecondaryButton(
                  key: const Key('dashboard_add_deposit_button'),
                  label: 'Add Deposit',
                  icon: Icons.account_balance_wallet_outlined,
                  onPressed: onAddDeposit,
                ),
              ),
            ],
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        Row(
          children: [
            Expanded(
              child: _QuickNavChip(
                key: const Key('dashboard_nav_transactions'),
                icon: Icons.receipt_long_outlined,
                label: 'Ledger',
                onTap: onOpenTransactions,
              ),
            ),
            const SizedBox(width: AppSpacing.xs),
            Expanded(
              child: _QuickNavChip(
                key: const Key('dashboard_nav_members'),
                icon: Icons.groups_outlined,
                label: 'Members',
                onTap: onOpenMembers,
              ),
            ),
            const SizedBox(width: AppSpacing.xs),
            Expanded(
              child: _QuickNavChip(
                key: const Key('dashboard_nav_monthly'),
                icon: Icons.calendar_month_outlined,
                label: 'Monthly',
                onTap: onOpenMonthlySummary,
              ),
            ),
            const SizedBox(width: AppSpacing.xs),
            Expanded(
              child: _QuickNavChip(
                key: const Key('dashboard_nav_profile'),
                icon: Icons.person_outline_rounded,
                label: 'Profile',
                onTap: onOpenProfile,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _QuickNavChip extends StatelessWidget {
  const _QuickNavChip({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    return Material(
      color: colorScheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.md),
        side: BorderSide(color: semantic.borderHairline),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: AppSpacing.minTouchTarget),
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.xs,
            vertical: AppSpacing.xs,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 18, color: colorScheme.primary),
              const SizedBox(height: 3),
              Text(
                label,
                style: theme.textTheme.labelSmall?.copyWith(
                  color: colorScheme.onSurface,
                  fontWeight: FontWeight.w600,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Prominent "Your Current Balance" card on the Main Dashboard.
/// Displays the logged-in user's server-computed balance, or their Combined Group balance
/// when combined—never exposing a conflicting separate personal balance.
class YourCurrentBalanceCard extends StatelessWidget {
  const YourCurrentBalanceCard({
    super.key,
    required this.item,
    required this.currencySymbol,
    required this.onTap,
  });

  final DisplayBalanceItem item;
  final String currencySymbol;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;
    final isNegative = item.currentBalancePaisa < 0;

    return AppSurfaceCard(
      key: const Key('dashboard_your_current_balance_card'),
      padding: const EdgeInsets.all(AppSpacing.md),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              item.isCombinedGroup
                  ? CombinedGroupAvatar(
                      members: item.members,
                      fallbackName: item.name,
                      size: 40,
                    )
                  : MemberAvatar(
                      name: item.name,
                      colorIndex: item.avatarColorIndex,
                      size: 40,
                    ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          'Your Current Balance',
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: colorScheme.onSurfaceVariant,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        if (item.isCombinedGroup) ...[
                          const SizedBox(width: 6),
                          StatusPill(
                            label: 'Combined',
                            backgroundColor: semantic.positiveTint,
                            foregroundColor: semantic.positiveText,
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      item.isCombinedGroup
                          ? '${item.name} · Combined Group (${item.memberCount} shares)'
                          : item.name,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: colorScheme.onSurfaceVariant,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  BalanceAmountText(
                    key: const Key('dashboard_your_current_balance_amount'),
                    amountPaisa: item.currentBalancePaisa,
                    currencySymbol: currencySymbol,
                    style: AppTypography.titleAmount(),
                  ),
                  if (isNegative) ...[
                    const SizedBox(height: 2),
                    StatusPill(
                      label: 'Deficit',
                      backgroundColor: semantic.negativeTint,
                      foregroundColor: semantic.negativeText,
                    ),
                  ],
                ],
              ),
              const SizedBox(width: 2),
              Icon(
                Icons.chevron_right_rounded,
                size: 20,
                color: colorScheme.onSurfaceVariant,
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const Divider(),
          const SizedBox(height: AppSpacing.xs),
          Wrap(
            spacing: AppSpacing.md,
            runSpacing: AppSpacing.xxs,
            children: [
              Text(
                'Deposits ${CurrencyFormatter.formatBdt(item.totalDepositsPaisa, symbol: currencySymbol)}',
                style: theme.textTheme.bodySmall,
              ),
              if (item.totalExpensePayerCreditPaisa > 0)
                Text(
                  'Payer Credit +${CurrencyFormatter.formatBdt(item.totalExpensePayerCreditPaisa, symbol: currencySymbol)}',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: semantic.positiveText,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              Text(
                'Shares -${CurrencyFormatter.formatBdt(item.totalExpenseSharePaisa, symbol: currencySymbol)}',
                style: theme.textTheme.bodySmall,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Pending peer-approval alert card shown only when pending requests exist.
class PendingApprovalsBanner extends StatelessWidget {
  const PendingApprovalsBanner({
    super.key,
    required this.pendingCount,
    required this.onTap,
  });

  final int pendingCount;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final theme = Theme.of(context);

    return AppSurfaceCard(
      key: const Key('dashboard_pending_approvals_banner'),
      backgroundColor: semantic.pendingTint,
      padding: const EdgeInsets.all(AppSpacing.sm),
      onTap: onTap,
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: semantic.pendingText.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(AppRadius.sm),
            ),
            child: Icon(Icons.fact_check_outlined, color: semantic.pendingText, size: 20),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$pendingCount Pending Approval ${pendingCount == 1 ? 'Request' : 'Requests'}',
                  style: theme.textTheme.titleSmall?.copyWith(color: semantic.pendingText),
                ),
                const SizedBox(height: 2),
                Text(
                  'Review transaction edit or delete requests awaiting peer decision.',
                  style: theme.textTheme.bodySmall,
                ),
              ],
            ),
          ),
          Icon(Icons.chevron_right_rounded, color: semantic.pendingText),
        ],
      ),
    );
  }
}

/// Current Month Carry-Forward Summary card rendered directly from backend `currentMonthReport`.
class CurrentMonthSummaryCard extends StatelessWidget {
  const CurrentMonthSummaryCard({
    super.key,
    required this.report,
    required this.currencySymbol,
    required this.onOpenMonthlySummary,
  });

  final MonthlyReportModel report;
  final String currencySymbol;
  final VoidCallback onOpenMonthlySummary;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    return AppSurfaceCard(
      key: const Key('dashboard_current_month_summary_card'),
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      CurrencyFormatter.formatYearMonth(report.yearMonth),
                      style: theme.textTheme.titleMedium,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${report.depositCount} ${report.depositCount == 1 ? 'deposit' : 'deposits'} · '
                      '${report.expenseCount} ${report.expenseCount == 1 ? 'expense' : 'expenses'}',
                      style: theme.textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              AppTextActionButton(
                label: 'Details',
                onPressed: onOpenMonthlySummary,
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          const Divider(),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: _SummaryFigure(
                  label: 'Opening Carry-Forward',
                  value: CurrencyFormatter.formatBdt(
                    report.openingBalancePaisa,
                    symbol: currencySymbol,
                  ),
                  valueColor: report.openingBalancePaisa < 0
                      ? semantic.negativeText
                      : colorScheme.onSurface,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: _SummaryFigure(
                  label: 'Closing Balance',
                  value: CurrencyFormatter.formatBdt(
                    report.closingBalancePaisa,
                    symbol: currencySymbol,
                  ),
                  valueColor: report.closingBalancePaisa < 0
                      ? semantic.negativeText
                      : semantic.positiveText,
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: _SummaryFigure(
                  label: 'Month Deposits',
                  value: CurrencyFormatter.formatBdt(
                    report.monthlyDepositsPaisa,
                    symbol: currencySymbol,
                    showPlus: report.monthlyDepositsPaisa > 0,
                  ),
                  valueColor: semantic.positiveText,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: _SummaryFigure(
                  label: 'Month Expenses',
                  value: CurrencyFormatter.formatBdt(
                    report.monthlyExpensesPaisa,
                    symbol: currencySymbol,
                  ),
                  valueColor: colorScheme.onSurface,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SummaryFigure extends StatelessWidget {
  const _SummaryFigure({
    required this.label,
    required this.value,
    required this.valueColor,
  });

  final String label;
  final String value;
  final Color valueColor;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: BoxDecoration(
        color: semantic.surfaceSubtle,
        borderRadius: BorderRadius.circular(AppRadius.md),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: theme.textTheme.labelSmall,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 4),
          Text(
            value,
            style: AppTypography.bodyAmount(color: valueColor),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}

/// Overlapping dual-member avatar badge for Combined Groups.
class CombinedGroupAvatar extends StatelessWidget {
  const CombinedGroupAvatar({
    super.key,
    required this.members,
    this.fallbackName = 'Combined Group',
    this.size = 40,
  });

  final List<MemberModel> members;
  final String fallbackName;
  final double size;

  @override
  Widget build(BuildContext context) {
    final surface = Theme.of(context).colorScheme.surface;
    if (members.length < 2) {
      return MemberAvatar(name: fallbackName, colorIndex: 0, size: size);
    }

    final smallSize = size * 0.68;
    return SizedBox(
      width: size + 6,
      height: size,
      child: Stack(
        alignment: Alignment.centerLeft,
        children: [
          Positioned(
            left: 0,
            top: (size - smallSize) / 2,
            child: MemberAvatar(
              name: members[0].displayName,
              colorIndex: members[0].avatarColorIndex,
              size: smallSize,
            ),
          ),
          Positioned(
            right: 0,
            top: (size - smallSize) / 2,
            child: Container(
              padding: const EdgeInsets.all(1.5),
              decoration: BoxDecoration(color: surface, shape: BoxShape.circle),
              child: MemberAvatar(
                name: members[1].displayName,
                colorIndex: members[1].avatarColorIndex,
                size: smallSize,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Unified balance row supporting both Combined Groups and Individual Members.
/// Strictly renders backend-provided deposits, expense shares, and current balance.
class DisplayBalanceTile extends StatelessWidget {
  const DisplayBalanceTile({
    super.key,
    required this.item,
    required this.currencySymbol,
    required this.onTap,
  });

  final DisplayBalanceItem item;
  final String currencySymbol;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    final depositsText = CurrencyFormatter.formatBdt(
      item.totalDepositsPaisa,
      symbol: currencySymbol,
    );
    final payerCreditText = CurrencyFormatter.formatBdt(
      item.totalExpensePayerCreditPaisa,
      symbol: currencySymbol,
    );
    final shareText = CurrencyFormatter.formatBdt(
      item.totalExpenseSharePaisa,
      symbol: currencySymbol,
    );
    final breakdownLine = item.totalExpensePayerCreditPaisa > 0
        ? 'Deposits $depositsText · Paid $payerCreditText · Shares $shareText'
        : 'Deposits $depositsText · Shares $shareText';

    return InkWell(
      key: Key(item.isCombinedGroup ? 'combined_group_tile_${item.id}' : 'member_tile_${item.id}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm,
        ),
        child: Row(
          children: [
            if (item.isCombinedGroup)
              CombinedGroupAvatar(members: item.members, fallbackName: item.name)
            else
              MemberAvatar(name: item.name, colorIndex: item.avatarColorIndex),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          item.name,
                          style: theme.textTheme.titleSmall,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (item.isCombinedGroup) ...[
                        const SizedBox(width: 6),
                        StatusPill(
                          label: 'Combined · ${item.memberCount} shares',
                          backgroundColor: semantic.positiveTint,
                          foregroundColor: semantic.positiveText,
                        ),
                      ] else if (item.isAdmin) ...[
                        const SizedBox(width: 6),
                        StatusPill(
                          label: 'ADMIN',
                          backgroundColor: semantic.positiveTint,
                          foregroundColor: semantic.positiveText,
                        ),
                      ] else if (!item.isActive) ...[
                        const SizedBox(width: 6),
                        StatusPill(
                          label: 'Inactive',
                          backgroundColor: semantic.surfaceSubtle,
                          foregroundColor: colorScheme.onSurfaceVariant,
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    breakdownLine,
                    style: theme.textTheme.bodySmall,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  if (item.isCombinedGroup && item.members.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      item.members.map((m) => m.displayName).join(' & '),
                      style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(width: AppSpacing.xs),
            Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                BalanceAmountText(
                  amountPaisa: item.currentBalancePaisa,
                  currencySymbol: currencySymbol,
                ),
                if (item.currentBalancePaisa < 0)
                  Text(
                    'Deficit',
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: semantic.negativeText,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
              ],
            ),
            const SizedBox(width: 4),
            Icon(Icons.chevron_right_rounded, size: 18, color: semantic.textMuted),
          ],
        ),
      ),
    );
  }
}

/// Theme-aware Recent Transaction row supporting Deposit, Expense, and Balance Transfer entries.
class DashboardTransactionTile extends StatelessWidget {
  const DashboardTransactionTile({
    super.key,
    required this.tx,
    required this.currencySymbol,
    required this.onTap,
    this.overrideSignedAmountPaisa,
  });

  final TransactionModel tx;
  final String currencySymbol;
  final VoidCallback onTap;
  final int? overrideSignedAmountPaisa;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    final isDeposit = tx.isDeposit;
    final isTransfer = tx.isBalanceTransfer;
    final isReversed = tx.isReversed;

    final Color iconBg = isDeposit
        ? semantic.positiveTint
        : isTransfer
            ? semantic.pendingTint
            : semantic.surfaceSubtle;
    final Color iconColor = isReversed
        ? semantic.textMuted
        : isDeposit
            ? semantic.positiveText
            : isTransfer
                ? semantic.pendingText
                : colorScheme.onSurface;
    final IconData iconData = isDeposit
        ? Icons.arrow_downward_rounded
        : isTransfer
            ? Icons.swap_horiz_rounded
            : Icons.receipt_long_outlined;

    final String subtitle;
    if (isDeposit) {
      subtitle = 'Admin Deposit · To ${tx.targetMemberName} · By ${tx.createdByName}';
    } else if (isTransfer) {
      subtitle = '${tx.fromMemberName} → ${tx.toMemberName} · Created by ${tx.createdByName}';
    } else {
      final int? payerCredit = overrideSignedAmountPaisa != null
          ? (tx.groupPayerCreditPaisa ?? tx.memberPayerCreditPaisa)
          : null;
      final int? shareDeducted = overrideSignedAmountPaisa != null
          ? (tx.groupCombinedSharePaisa ?? tx.memberSharePaisa)
          : null;
      if (payerCredit != null && payerCredit > 0) {
        final creditFmt = CurrencyFormatter.formatBdt(
          payerCredit,
          symbol: currencySymbol,
          showPlus: true,
        );
        final shareFmt = shareDeducted != null && shareDeducted > 0
            ? ' · Share ${CurrencyFormatter.formatBdt(-shareDeducted, symbol: currencySymbol)}'
            : '';
        subtitle = 'Payer Credit $creditFmt$shareFmt · Paid by ${tx.paidByName}';
      } else if (shareDeducted != null && shareDeducted > 0) {
        subtitle = 'Expense Share · Paid by ${tx.paidByName} · By ${tx.createdByName}';
      } else {
        subtitle = 'Paid by ${tx.paidByName} · Created by ${tx.createdByName}';
      }
    }

    final int signedAmount = overrideSignedAmountPaisa ??
        (isDeposit
            ? tx.amountPaisa
            : isTransfer
                ? tx.amountPaisa
                : -tx.amountPaisa);

    final Color amountColor = isReversed
        ? semantic.textMuted
        : signedAmount > 0 && !isTransfer
            ? semantic.positiveText
            : colorScheme.onSurface;

    return ListTile(
      key: Key('dashboard_tx_tile_${tx.id}'),
      onTap: onTap,
      leading: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: iconBg,
          borderRadius: BorderRadius.circular(AppRadius.sm),
        ),
        child: Icon(iconData, color: iconColor, size: 20),
      ),
      title: Text(
        tx.title,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: theme.textTheme.titleSmall?.copyWith(
          decoration: isReversed ? TextDecoration.lineThrough : null,
          color: isReversed ? semantic.textMuted : colorScheme.onSurface,
        ),
      ),
      subtitle: Text(
        subtitle,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: theme.textTheme.bodySmall,
      ),
      trailing: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Text(
            CurrencyFormatter.formatBdt(
              signedAmount,
              symbol: currencySymbol,
              showPlus: signedAmount > 0 && !isTransfer,
            ),
            style: AppTypography.bodyAmount(color: amountColor),
          ),
          Text(
            CurrencyFormatter.formatDisplayDate(tx.effectiveDate),
            style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
          ),
        ],
      ),
    );
  }
}
