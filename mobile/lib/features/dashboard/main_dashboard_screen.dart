import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/realtime/socket_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';
import 'dashboard_widgets.dart';

/// Phase 14.3 — Main Household Dashboard (Admin & Member Real-Time Overview).
///
/// All financial figures (balances, deposits, expenses, combined group totals, monthly summaries)
/// are strictly read from backend-calculated API payloads—never computed locally.
class MainDashboardScreen extends ConsumerWidget {
  const MainDashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final dashboardAsync = ref.watch(dashboardProvider);
    final socketStatus = ref.watch(socketConnectionStatusProvider).valueOrNull ??
        SocketConnectionStatus.disconnected;
    final isAdmin = auth.isAdmin;
    final unreadCount = dashboardAsync.valueOrNull?.unreadNotificationsCount ?? 0;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              dashboardAsync.valueOrNull?.household.name ??
                  auth.user?.household?.name ??
                  'HouseLedger',
              style: Theme.of(context).textTheme.titleLarge,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            DashboardSyncStatusBadge(status: socketStatus),
          ],
        ),
        actions: [
          IconButton(
            key: const Key('dashboard_notifications_button'),
            tooltip: 'Notifications',
            onPressed: () => context.push(AppRoutes.notifications),
            icon: Badge(
              isLabelVisible: unreadCount > 0,
              label: Text('$unreadCount'),
              child: const Icon(Icons.notifications_outlined),
            ),
          ),
          IconButton(
            key: const Key('dashboard_profile_button'),
            tooltip: 'Profile',
            onPressed: () => context.push(AppRoutes.profile),
            icon: MemberAvatar(
              name: auth.user?.fullName ?? 'Member',
              colorIndex: auth.user?.avatarColorIndex ?? 0,
              size: 32,
            ),
          ),
          const SizedBox(width: 6),
        ],
      ),
      body: dashboardAsync.when(
        loading: () => const ResponsiveContentContainer(
          maxWidth: Responsive.maxDashboardWidth,
          child: DashboardSkeletonView(),
        ),
        error: (err, _) => ResponsiveContentContainer(
          maxWidth: Responsive.maxFormWidth,
          alignment: Alignment.center,
          child: ErrorStateView(
            title: 'Unable to load dashboard',
            message: err.toString(),
            onRetry: () => ref.invalidate(dashboardProvider),
          ),
        ),
        data: (data) => _DashboardBody(
          data: data,
          isAdmin: isAdmin,
          viewerMembershipId: auth.user?.membershipId,
          onRefresh: () => ref.refresh(dashboardProvider.future),
        ),
      ),
    );
  }
}

class _DashboardBody extends StatelessWidget {
  const _DashboardBody({
    required this.data,
    required this.isAdmin,
    required this.viewerMembershipId,
    required this.onRefresh,
  });

  final HouseholdDashboardData data;
  final bool isAdmin;
  final String? viewerMembershipId;
  final Future<HouseholdDashboardData> Function() onRefresh;

  @override
  Widget build(BuildContext context) {
    final currency = data.household.currencySymbol;
    final displayBalances = data.resolvedDisplayBalances;
    final viewerBalance = data.resolveViewerBalance(viewerMembershipId);

    return RefreshIndicator(
      onRefresh: onRefresh,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(
          Responsive.horizontalPadding(context),
          AppSpacing.xs,
          Responsive.horizontalPadding(context),
          96,
        ),
        child: ResponsiveContentContainer(
          maxWidth: Responsive.maxDashboardWidth,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              HeroBalanceCard(
                totalBalancePaisa: data.totalBalancePaisa,
                totalDepositsPaisa: data.totalDepositsPaisa,
                totalExpensesPaisa: data.totalExpensesPaisa,
                activeMembersCount: data.activeMembersCount,
                currencySymbol: currency,
              ),
              if (viewerBalance != null) ...[
                const SizedBox(height: AppSpacing.md),
                YourCurrentBalanceCard(
                  item: viewerBalance,
                  currencySymbol: currency,
                  onTap: () {
                    if (viewerBalance.isCombinedGroup) {
                      context.push(AppRoutes.combinedGroupDashboard(viewerBalance.id));
                    } else {
                      context.push(AppRoutes.memberDashboard(viewerBalance.id));
                    }
                  },
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              DashboardQuickActionsBar(
                isAdmin: isAdmin,
                onAddExpense: () => context.push(AppRoutes.expenseAdd),
                onAddDeposit: () => context.push(AppRoutes.depositAdd),
                onOpenTransactions: () => context.go(AppRoutes.transactions),
                onOpenMembers: () => context.push(AppRoutes.members),
                onOpenMonthlySummary: () => context.push(AppRoutes.monthlySummary),
                onOpenProfile: () => context.push(AppRoutes.profile),
              ),
              if (data.pendingRequestsCount > 0) ...[
                const SizedBox(height: AppSpacing.md),
                PendingApprovalsBanner(
                  pendingCount: data.pendingRequestsCount,
                  onTap: () => context.go(AppRoutes.approvals),
                ),
              ],
              const SizedBox(height: AppSpacing.lg),
              ResponsiveLayoutBuilder(
                compact: (ctx) => Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _buildBalancesSection(ctx, displayBalances, currency),
                    const SizedBox(height: AppSpacing.lg),
                    if (data.currentMonthReport != null) ...[
                      _buildCurrentMonthSection(ctx, data.currentMonthReport!, currency),
                      const SizedBox(height: AppSpacing.lg),
                    ],
                    _buildMonthlyExpenseOverviewSection(ctx, currency),
                    const SizedBox(height: AppSpacing.lg),
                    _buildRecentTransactionsSection(ctx, currency),
                  ],
                ),
                expanded: (ctx) => Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (data.currentMonthReport != null) ...[
                          Expanded(
                            child: _buildCurrentMonthSection(
                              ctx,
                              data.currentMonthReport!,
                              currency,
                            ),
                          ),
                          const SizedBox(width: AppSpacing.md),
                        ],
                        Expanded(
                          child: _buildMonthlyExpenseOverviewSection(ctx, currency),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: _buildBalancesSection(ctx, displayBalances, currency),
                        ),
                        const SizedBox(width: AppSpacing.md),
                        Expanded(
                          child: _buildRecentTransactionsSection(ctx, currency),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildCurrentMonthSection(
    BuildContext context,
    MonthlyReportModel report,
    String currency,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const AppSectionHeader(
          title: 'Current Month Summary',
          subtitle: 'Balances carry forward continuously across months',
        ),
        const SizedBox(height: AppSpacing.xs),
        CurrentMonthSummaryCard(
          report: report,
          currencySymbol: currency,
          onOpenMonthlySummary: () => context.push(AppRoutes.monthlySummary),
        ),
      ],
    );
  }

  Widget _buildMonthlyExpenseOverviewSection(BuildContext context, String currency) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppSectionHeader(
          title: 'Monthly Expense Overview',
          subtitle: 'Recent monthly household spending trend',
          actionLabel: 'Full Summary',
          onAction: () => context.push(AppRoutes.monthlySummary),
        ),
        const SizedBox(height: AppSpacing.xs),
        AppSurfaceCard(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: MonthlyTrendBarChart(
            points: data.monthlyTrends,
            currencySymbol: currency,
          ),
        ),
      ],
    );
  }

  Widget _buildBalancesSection(
    BuildContext context,
    List<DisplayBalanceItem> displayBalances,
    String currency,
  ) {
    final hasCombinedGroups = displayBalances.any((item) => item.isCombinedGroup);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppSectionHeader(
          title: 'Member Balances',
          subtitle: hasCombinedGroups
              ? 'Combined groups display pooled balances while counting as 2 individual shares'
              : 'All household members (${data.members.length})',
          actionLabel: 'All (${data.members.length})',
          onAction: () => context.push(AppRoutes.members),
        ),
        const SizedBox(height: AppSpacing.xs),
        if (displayBalances.isEmpty)
          const EmptyStateView(
            icon: Icons.groups_outlined,
            title: 'No household members yet',
            subtitle: 'Member and combined group balances will appear here once active.',
          )
        else
          AppSurfaceCard(
            child: Column(
              children: [
                for (var i = 0; i < displayBalances.length; i++) ...[
                  DisplayBalanceTile(
                    item: displayBalances[i],
                    currencySymbol: currency,
                    onTap: () {
                      final entry = displayBalances[i];
                      if (entry.isCombinedGroup) {
                        context.push(AppRoutes.combinedGroupDashboard(entry.id));
                      } else {
                        context.push(AppRoutes.memberDashboard(entry.id));
                      }
                    },
                  ),
                  if (i < displayBalances.length - 1)
                    const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                ],
              ],
            ),
          ),
      ],
    );
  }

  Widget _buildRecentTransactionsSection(BuildContext context, String currency) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppSectionHeader(
          title: 'Recent Transactions',
          subtitle: 'Latest deposits, shared expenses & settlements',
          actionLabel: 'See All',
          onAction: () => context.go(AppRoutes.transactions),
        ),
        const SizedBox(height: AppSpacing.xs),
        if (data.recentTransactions.isEmpty)
          EmptyStateView(
            icon: Icons.receipt_long_outlined,
            title: 'No transactions yet',
            subtitle: 'Record your first shared household expense or member deposit.',
            actionLabel: 'Add Expense',
            onAction: () => context.push(AppRoutes.expenseAdd),
          )
        else
          AppSurfaceCard(
            child: Column(
              children: [
                for (var i = 0; i < data.recentTransactions.length; i++) ...[
                  DashboardTransactionTile(
                    tx: data.recentTransactions[i],
                    currencySymbol: currency,
                    onTap: () => context.push(
                      AppRoutes.transactionDetails(data.recentTransactions[i].id),
                    ),
                  ),
                  if (i < data.recentTransactions.length - 1)
                    const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                ],
              ],
            ),
          ),
      ],
    );
  }
}
