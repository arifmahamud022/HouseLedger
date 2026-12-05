import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../utils/responsive.dart';
import '../widgets/fintech_widgets.dart';
import '../../features/approvals/approval_screens.dart';
import '../../features/auth/admin_password_management_screen.dart';
import '../../features/auth/login_screen.dart';
import '../../features/auth/mandatory_change_password_screen.dart';
import '../../features/auth/member_change_password_screen.dart';
import '../../features/dashboard/combined_group_dashboard_screen.dart';
import '../../features/dashboard/main_dashboard_screen.dart';
import '../../features/members/member_screens.dart';
import '../../features/reports/monthly_summary_screen.dart';
import '../../features/settings/profile_settings_notifications_screens.dart';
import '../../features/shared/providers/app_providers.dart';
import '../../features/transactions/transaction_screens.dart';
import 'app_routes.dart';

export 'app_routes.dart';

class _AuthRouterRefreshNotifier extends ChangeNotifier {
  void triggerRefresh() => notifyListeners();
}

bool _isAdminOnlyLocation(String location) {
  return location == AppRoutes.adminPanel ||
      location.startsWith('/admin/') ||
      location == AppRoutes.memberAdd ||
      location == AppRoutes.depositAdd ||
      location == AppRoutes.householdSettings ||
      location.endsWith('/edit');
}

final appRouterProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = _AuthRouterRefreshNotifier();

  ref.listen<AuthState>(authControllerProvider, (previous, next) {
    final statusChanged = previous?.status != next.status;
    final roleChanged = previous?.isAdmin != next.isAdmin;
    if (statusChanged || roleChanged) {
      refreshNotifier.triggerRefresh();
    }
  });

  final router = GoRouter(
    initialLocation: AppRoutes.dashboard,
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final auth = ref.read(authControllerProvider);
      final location = state.matchedLocation;
      final isLoggingIn = location == AppRoutes.login;
      final isMandatoryChange = location == AppRoutes.mandatoryChangePassword;

      if (auth.status == AuthStatus.unknown) {
        return null;
      }
      if (auth.status == AuthStatus.unauthenticated) {
        return isLoggingIn ? null : AppRoutes.login;
      }
      if (auth.status == AuthStatus.passwordChangeRequired) {
        return isMandatoryChange ? null : AppRoutes.mandatoryChangePassword;
      }
      if (auth.status == AuthStatus.authenticated) {
        if (isLoggingIn || isMandatoryChange) {
          return AppRoutes.dashboard;
        }
        if (_isAdminOnlyLocation(location) && !auth.isAdmin) {
          return AppRoutes.dashboard;
        }
      }
      return null;
    },
    errorBuilder: (context, state) => Scaffold(
      appBar: AppBar(title: const Text('Page Not Found')),
      body: ErrorStateView(
        title: 'Route unavailable',
        message: 'We could not open "${state.uri}". Return to your household dashboard.',
        onRetry: () => context.go(AppRoutes.dashboard),
      ),
    ),
    routes: [
      GoRoute(
        path: AppRoutes.login,
        builder: (_, __) => const LoginScreen(),
      ),
      GoRoute(
        path: AppRoutes.mandatoryChangePassword,
        builder: (_, __) => const MandatoryChangePasswordScreen(),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) => _HouseLedgerShell(
          navigationShell: navigationShell,
        ),
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.dashboard,
                builder: (_, __) => const MainDashboardScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.transactions,
                builder: (_, __) => const TransactionHistoryScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.approvals,
                builder: (_, __) => const PendingApprovalRequestsScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.more,
                builder: (_, __) => const MoreMenuScreen(),
              ),
            ],
          ),
        ],
      ),
      GoRoute(
        path: AppRoutes.members,
        builder: (_, __) => const AllMembersScreen(),
      ),
      GoRoute(
        path: AppRoutes.memberAdd,
        builder: (_, __) => const AddEditMemberScreen(),
      ),
      GoRoute(
        path: AppRoutes.memberDashboardPattern,
        builder: (_, state) => IndividualMemberDashboardScreen(
          memberId: state.pathParameters['memberId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.memberDetailsPattern,
        builder: (_, state) => MemberDetailsScreen(
          memberId: state.pathParameters['memberId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.memberEditPattern,
        builder: (_, state) => AddEditMemberScreen(
          memberId: state.pathParameters['memberId'],
        ),
      ),
      GoRoute(
        path: AppRoutes.combinedMembersAdmin,
        builder: (_, __) => const CombinedMembersAdminScreen(),
      ),
      GoRoute(
        path: AppRoutes.combinedGroupDashboardPattern,
        builder: (_, state) => CombinedGroupDashboardScreen(
          groupId: state.pathParameters['groupId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.depositAdd,
        builder: (_, state) => AddDepositScreen(
          preselectedMemberId: state.uri.queryParameters['memberId'],
          preselectedGroupId: state.uri.queryParameters['groupId'],
        ),
      ),
      GoRoute(
        path: AppRoutes.expenseAdd,
        builder: (_, __) => const AddExpenseScreen(),
      ),
      GoRoute(
        path: AppRoutes.transactionDetailsPattern,
        builder: (_, state) => TransactionDetailsScreen(
          transactionId: state.pathParameters['transactionId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.transactionEditRequestPattern,
        builder: (_, state) => EditTransactionRequestScreen(
          transactionId: state.pathParameters['transactionId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.transactionDeleteRequestPattern,
        builder: (_, state) => DeleteTransactionRequestScreen(
          transactionId: state.pathParameters['transactionId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.approvalDetailsPattern,
        builder: (_, state) => RequestDetailsScreen(
          requestId: state.pathParameters['requestId']!,
        ),
      ),
      GoRoute(
        path: AppRoutes.monthlySummary,
        builder: (_, __) => const MonthlyFinancialSummaryScreen(),
      ),
      GoRoute(
        path: AppRoutes.profile,
        builder: (_, __) => const ProfileScreen(),
      ),
      GoRoute(
        path: AppRoutes.changePassword,
        builder: (_, __) => const MemberChangePasswordScreen(),
      ),
      GoRoute(
        path: AppRoutes.adminPanel,
        builder: (_, __) => const AdminPanelScreen(),
      ),
      GoRoute(
        path: AppRoutes.adminPasswordManagement,
        builder: (_, state) {
          final tab = int.tryParse(state.uri.queryParameters['tab'] ?? '0') ?? 0;
          final memberId = state.uri.queryParameters['memberId'];
          return AdminPasswordManagementScreen(
            initialTabIndex: tab,
            preselectedMemberId: memberId,
          );
        },
      ),
      GoRoute(
        path: AppRoutes.householdSettings,
        builder: (_, __) => const HouseholdSettingsScreen(),
      ),
      GoRoute(
        path: AppRoutes.notifications,
        builder: (_, __) => const NotificationsScreen(),
      ),
    ],
  );

  ref.onDispose(() {
    router.dispose();
    refreshNotifier.dispose();
  });

  return router;
});

class _HouseLedgerShell extends ConsumerWidget {
  const _HouseLedgerShell({required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  void _onDestinationSelected(int index) {
    navigationShell.goBranch(
      index,
      initialLocation: index == navigationShell.currentIndex,
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final pendingCount = ref.watch(dashboardProvider).valueOrNull?.pendingRequestsCount ?? 0;
    final showExpenseFab =
        navigationShell.currentIndex == 0 || navigationShell.currentIndex == 1;
    final colorScheme = Theme.of(context).colorScheme;
    final useRail = context.useNavigationRail;

    final expenseFab = showExpenseFab
        ? FloatingActionButton.extended(
            backgroundColor: colorScheme.primary,
            foregroundColor: colorScheme.onPrimary,
            onPressed: () => context.push(AppRoutes.expenseAdd),
            icon: const Icon(Icons.add_rounded),
            label: const Text('Expense'),
          )
        : null;

    if (useRail) {
      return Scaffold(
        floatingActionButton: expenseFab,
        body: SafeArea(
          child: Row(
            children: [
              NavigationRail(
                selectedIndex: navigationShell.currentIndex,
                onDestinationSelected: _onDestinationSelected,
                labelType: NavigationRailLabelType.all,
                destinations: [
                  const NavigationRailDestination(
                    icon: Icon(Icons.home_outlined),
                    selectedIcon: Icon(Icons.home_rounded),
                    label: Text('Home'),
                  ),
                  const NavigationRailDestination(
                    icon: Icon(Icons.receipt_long_outlined),
                    selectedIcon: Icon(Icons.receipt_long_rounded),
                    label: Text('Ledger'),
                  ),
                  NavigationRailDestination(
                    icon: Badge(
                      isLabelVisible: pendingCount > 0,
                      label: Text('$pendingCount'),
                      child: const Icon(Icons.fact_check_outlined),
                    ),
                    selectedIcon: Badge(
                      isLabelVisible: pendingCount > 0,
                      label: Text('$pendingCount'),
                      child: const Icon(Icons.fact_check_rounded),
                    ),
                    label: const Text('Approvals'),
                  ),
                  const NavigationRailDestination(
                    icon: Icon(Icons.grid_view_outlined),
                    selectedIcon: Icon(Icons.grid_view_rounded),
                    label: Text('More'),
                  ),
                ],
              ),
              const VerticalDivider(width: 1, thickness: 1),
              Expanded(child: navigationShell),
            ],
          ),
        ),
      );
    }

    return Scaffold(
      body: navigationShell,
      floatingActionButton: expenseFab,
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: _onDestinationSelected,
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded),
            label: 'Home',
          ),
          const NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            selectedIcon: Icon(Icons.receipt_long_rounded),
            label: 'Ledger',
          ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: pendingCount > 0,
              label: Text('$pendingCount'),
              child: const Icon(Icons.fact_check_outlined),
            ),
            selectedIcon: Badge(
              isLabelVisible: pendingCount > 0,
              label: Text('$pendingCount'),
              child: const Icon(Icons.fact_check_rounded),
            ),
            label: 'Approvals',
          ),
          const NavigationDestination(
            icon: Icon(Icons.grid_view_outlined),
            selectedIcon: Icon(Icons.grid_view_rounded),
            label: 'More',
          ),
        ],
      ),
    );
  }
}
