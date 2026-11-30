import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Screen 16 — Monthly Financial Summary Screen (Carry-Forward Balances & Trends)
class MonthlyFinancialSummaryScreen extends ConsumerStatefulWidget {
  const MonthlyFinancialSummaryScreen({super.key});

  @override
  ConsumerState<MonthlyFinancialSummaryScreen> createState() =>
      _MonthlyFinancialSummaryScreenState();
}

class _MonthlyFinancialSummaryScreenState extends ConsumerState<MonthlyFinancialSummaryScreen> {
  String _yearMonth = CurrencyFormatter.currentYearMonth();
  ({
    MonthlyReportModel report,
    List<({String label, int expensesPaisa, int depositsPaisa})> trends,
  })? _data;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ref.read(repositoryProvider).fetchMonthlySummary(yearMonth: _yearMonth);
      if (mounted) setState(() => _data = res);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _shiftMonth(int delta) {
    setState(() => _yearMonth = CurrencyFormatter.shiftYearMonth(_yearMonth, delta));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final currency = ref.watch(authControllerProvider).user?.household?.currencySymbol ?? '৳';
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    // Refresh monthly statement whenever real-time Socket.IO updates invalidate dashboardProvider
    ref.listen(dashboardProvider, (_, __) => _load());

    return Scaffold(
      appBar: AppBar(title: const Text('Monthly Financial Summary')),
      body: Column(
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            padding: Responsive.screenPadding(context, vertical: AppSpacing.xs),
            child: AppSurfaceCard(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  IconButton(
                    tooltip: 'Previous month',
                    onPressed: () => _shiftMonth(-1),
                    icon: const Icon(Icons.chevron_left_rounded),
                  ),
                  Column(
                    children: [
                      Text(
                        CurrencyFormatter.formatYearMonth(_yearMonth),
                        style: theme.textTheme.titleMedium,
                      ),
                      Text(
                        'Continuous carry-forward ledger',
                        style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
                      ),
                    ],
                  ),
                  IconButton(
                    tooltip: 'Next month',
                    onPressed: _yearMonth.compareTo(CurrencyFormatter.currentYearMonth()) < 0
                        ? () => _shiftMonth(1)
                        : null,
                    icon: const Icon(Icons.chevron_right_rounded),
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: _loading
                ? const LoadingStateView(message: 'Computing monthly statement…')
                : _error != null
                    ? ErrorStateView(message: _error!, onRetry: _load)
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: _buildReport(context, _data!, currency),
                      ),
          ),
        ],
      ),
    );
  }

  Widget _buildReport(
    BuildContext context,
    ({
      MonthlyReportModel report,
      List<({String label, int expensesPaisa, int depositsPaisa})> trends,
    }) data,
    String currency,
  ) {
    final report = data.report;
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: Responsive.screenPadding(context, vertical: AppSpacing.xs).copyWith(bottom: 48),
      children: [
        ResponsiveContentContainer(
          maxWidth: Responsive.maxListWidth,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AppSurfaceCard(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Household Carry-Forward', style: theme.textTheme.titleMedium),
                        StatusPill(
                          label: '${report.depositCount} Dep · ${report.expenseCount} Exp',
                          backgroundColor: semantic.surfaceSubtle,
                          foregroundColor: colorScheme.onSurfaceVariant,
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    _StatementLine(
                      label: 'Opening Balance (Carried Forward)',
                      amountPaisa: report.openingBalancePaisa,
                      currency: currency,
                    ),
                    _StatementLine(
                      label: 'Admin Deposits in Month',
                      amountPaisa: report.monthlyDepositsPaisa,
                      currency: currency,
                      showPlus: true,
                      forceColor: semantic.positiveText,
                    ),
                    _StatementLine(
                      label: 'Expense Payer Credits in Month',
                      amountPaisa: report.monthlyExpensePayerCreditsPaisa,
                      currency: currency,
                      showPlus: true,
                      forceColor: semantic.positiveText,
                    ),
                    _StatementLine(
                      label: 'Expense Shares in Month',
                      amountPaisa: -report.monthlyExpensesPaisa,
                      currency: currency,
                      forceColor: colorScheme.onSurface,
                    ),
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
                      child: Divider(),
                    ),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Closing Balance', style: theme.textTheme.titleSmall),
                        BalanceAmountText(
                          amountPaisa: report.closingBalancePaisa,
                          currencySymbol: currency,
                          style: AppTypography.titleAmount(),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              const AppSectionHeader(title: '6-Month Expense Trend'),
              const SizedBox(height: AppSpacing.xs),
              AppSurfaceCard(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: MonthlyTrendBarChart(points: data.trends, currencySymbol: currency),
              ),
              const SizedBox(height: AppSpacing.lg),
              const AppSectionHeader(title: 'Per-Member Carry-Forward Statement'),
              const SizedBox(height: AppSpacing.xs),
              if (report.memberStatements.isEmpty)
                const EmptyStateView(
                  title: 'No member activity',
                  subtitle: 'No household members had recorded balances for this period.',
                )
              else
                AppSurfaceCard(
                  child: Column(
                    children: [
                      for (var i = 0; i < report.memberStatements.length; i++) ...[
                        _MemberStatementTile(
                          item: report.memberStatements[i],
                          colorIndex: i,
                          currency: currency,
                          onTap: () => context.push(
                            AppRoutes.memberDashboard(report.memberStatements[i].memberId),
                          ),
                        ),
                        if (i < report.memberStatements.length - 1)
                          const Divider(indent: 16, endIndent: 16),
                      ],
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _StatementLine extends StatelessWidget {
  const _StatementLine({
    required this.label,
    required this.amountPaisa,
    required this.currency,
    this.showPlus = false,
    this.forceColor,
  });

  final String label;
  final int amountPaisa;
  final String currency;
  final bool showPlus;
  final Color? forceColor;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final colorScheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Flexible(child: Text(label, style: Theme.of(context).textTheme.bodySmall)),
          Text(
            CurrencyFormatter.formatBdt(amountPaisa, symbol: currency, showPlus: showPlus),
            style: AppTypography.bodyAmount(
              color: forceColor ??
                  (amountPaisa < 0 ? semantic.negativeText : colorScheme.onSurface),
            ),
          ),
        ],
      ),
    );
  }
}

class _MemberStatementTile extends StatelessWidget {
  const _MemberStatementTile({
    required this.item,
    required this.colorIndex,
    required this.currency,
    required this.onTap,
  });

  final MonthlyMemberStatementModel item;
  final int colorIndex;
  final String currency;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    return ListTile(
      onTap: onTap,
      leading: MemberAvatar(name: item.displayName, colorIndex: colorIndex),
      title: Text(item.displayName, style: theme.textTheme.titleSmall),
      subtitle: Text(
        'Open ${CurrencyFormatter.formatBdt(item.openingBalancePaisa, symbol: currency)} · '
        'Dep +${CurrencyFormatter.formatBdt(item.monthlyDepositsPaisa, symbol: currency)}'
        '${item.monthlyExpensePayerCreditPaisa > 0 ? ' · Paid +${CurrencyFormatter.formatBdt(item.monthlyExpensePayerCreditPaisa, symbol: currency)}' : ''} · '
        'Share -${CurrencyFormatter.formatBdt(item.monthlyExpenseSharePaisa, symbol: currency)}',
        style: theme.textTheme.bodySmall,
      ),
      trailing: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          BalanceAmountText(amountPaisa: item.closingBalancePaisa, currencySymbol: currency),
          Text(
            'Closing',
            style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
          ),
        ],
      ),
    );
  }
}
