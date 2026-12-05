import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../auth/logout_confirmation_dialog.dart';
import '../auth/member_change_password_screen.dart';
import '../shared/providers/app_providers.dart';

export 'admin_panel_screen.dart';
export 'household_settings_screen.dart';
export 'notifications_screen.dart';
export 'profile_screen.dart';

/// More Menu Hub (Shell Tab 4)
///
/// Role-aware navigation hub adapting to Light & Dark themes and compact/wide viewports.
/// Admin controls (including Admin Panel, Deposit Management, Combined Members, Member Creation,
/// Password Resets, and Household Settings) are strictly hidden for non-Admin members.
class MoreMenuScreen extends ConsumerWidget {
  const MoreMenuScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final user = auth.user;
    final isAdmin = auth.isAdmin;
    final unread = ref.watch(notificationsProvider).valueOrNull?.unreadCount ?? 0;
    final dashboard = ref.watch(dashboardProvider).valueOrNull;
    final activeGroup = dashboard?.findActiveCombinedGroupForMember(user?.membershipId);
    final activeCombinedGroupId = activeGroup?.id ??
        (user?.isCombined == true ? user!.activeCombinedGroupId : null);
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    return Scaffold(
      appBar: AppBar(title: const Text('More & Settings')),
      body: ListView(
        padding: Responsive.screenPadding(context, vertical: AppSpacing.sm).copyWith(bottom: 96),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (user != null)
                  AppSurfaceCard(
                    child: ListTile(
                      key: const Key('more_menu_profile_tile'),
                      onTap: () => context.push(AppRoutes.profile),
                      leading: MemberAvatar(
                        name: user.fullName,
                        colorIndex: user.avatarColorIndex,
                        size: 46,
                      ),
                      title: Text(user.fullName, style: theme.textTheme.titleMedium),
                      subtitle: Text(
                        '${user.household?.name ?? 'Household'} · ${user.role}',
                        style: theme.textTheme.bodySmall,
                      ),
                      trailing: Icon(
                        Icons.chevron_right_rounded,
                        color: colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                const SizedBox(height: AppSpacing.lg),
                Text('Household & Analytics', style: theme.textTheme.titleSmall),
                const SizedBox(height: AppSpacing.xs),
                AppSurfaceCard(
                  child: Column(
                    children: [
                      if (user?.membershipId != null && user!.membershipId!.isNotEmpty) ...[
                        ListTile(
                          key: const Key('more_menu_personal_dashboard_tile'),
                          leading: Icon(
                            activeCombinedGroupId != null && activeCombinedGroupId.isNotEmpty
                                ? Icons.groups_2_outlined
                                : Icons.person_search_outlined,
                            color: colorScheme.primary,
                          ),
                          title: Text(
                            activeCombinedGroupId != null && activeCombinedGroupId.isNotEmpty
                                ? 'My Combined Dashboard'
                                : 'My Personal Dashboard',
                          ),
                          subtitle: Text(
                            activeCombinedGroupId != null && activeCombinedGroupId.isNotEmpty
                                ? (activeGroup != null
                                    ? '${activeGroup.name} · Combined balance & history'
                                    : 'View your combined group balance & history')
                                : 'View your carry-forward balance & history',
                          ),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () {
                            if (activeCombinedGroupId != null && activeCombinedGroupId.isNotEmpty) {
                              context.push(
                                AppRoutes.combinedGroupDashboard(activeCombinedGroupId),
                              );
                            } else {
                              context.push(AppRoutes.memberDashboard(user.membershipId!));
                            }
                          },
                        ),
                        const Divider(indent: 16, endIndent: 16),
                      ],
                      ListTile(
                        key: const Key('more_menu_members_tile'),
                        leading: Icon(Icons.groups_outlined, color: colorScheme.onSurface),
                        title: const Text('All Household Members'),
                        subtitle: const Text('Balances, joining dates & status'),
                        trailing: Icon(
                          Icons.chevron_right_rounded,
                          color: colorScheme.onSurfaceVariant,
                        ),
                        onTap: () => context.push(AppRoutes.members),
                      ),
                      const Divider(indent: 16, endIndent: 16),
                      ListTile(
                        key: const Key('more_menu_monthly_summary_tile'),
                        leading: Icon(Icons.bar_chart_rounded, color: colorScheme.primary),
                        title: const Text('Monthly Financial Summary'),
                        subtitle: const Text('Opening, deposits, expenses & carry-forward'),
                        trailing: Icon(
                          Icons.chevron_right_rounded,
                          color: colorScheme.onSurfaceVariant,
                        ),
                        onTap: () => context.push(AppRoutes.monthlySummary),
                      ),
                      const Divider(indent: 16, endIndent: 16),
                      ListTile(
                        key: const Key('more_menu_notifications_tile'),
                        leading: Icon(
                          Icons.notifications_outlined,
                          color: colorScheme.onSurface,
                        ),
                        title: const Text('Notifications & Activity'),
                        subtitle: const Text('Real-time ledger, approval & household activity'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (unread > 0)
                              StatusPill(
                                label: '$unread',
                                backgroundColor: semantic.negativeTint,
                                foregroundColor: semantic.negativeText,
                              ),
                            const SizedBox(width: 4),
                            Icon(
                              Icons.chevron_right_rounded,
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ],
                        ),
                        onTap: () => context.push(AppRoutes.notifications),
                      ),
                    ],
                  ),
                ),
                if (isAdmin) ...[
                  const SizedBox(height: AppSpacing.lg),
                  Text('Admin Controls', style: theme.textTheme.titleSmall),
                  const SizedBox(height: AppSpacing.xs),
                  AppSurfaceCard(
                    child: Column(
                      children: [
                        ListTile(
                          key: const Key('more_menu_admin_panel_tile'),
                          leading: Icon(
                            Icons.admin_panel_settings_rounded,
                            color: colorScheme.primary,
                          ),
                          title: const Text('Admin Control Panel'),
                          subtitle: const Text('All member, group, deposit & household controls'),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () => context.push(AppRoutes.adminPanel),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        ListTile(
                          key: const Key('more_menu_add_deposit_tile'),
                          leading: Icon(
                            Icons.account_balance_wallet_outlined,
                            color: semantic.positiveText,
                          ),
                          title: const Text('Record Member Deposit'),
                          subtitle: const Text('Admin-only deposit entry'),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () => context.push(AppRoutes.depositAdd),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        ListTile(
                          key: const Key('more_menu_add_member_tile'),
                          leading: Icon(
                            Icons.person_add_alt_1_outlined,
                            color: colorScheme.onSurface,
                          ),
                          title: const Text('Add Household Member'),
                          subtitle: const Text('Create member account with joining date'),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () => context.push(AppRoutes.memberAdd),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        ListTile(
                          key: const Key('more_menu_combined_members_tile'),
                          leading: Icon(
                            Icons.groups_2_outlined,
                            color: colorScheme.primary,
                          ),
                          title: const Text('Combined Members'),
                          subtitle: const Text('Combine two members or uncombine with 50/50 split'),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () => context.push(AppRoutes.combinedMembersAdmin),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        ListTile(
                          key: const Key('more_menu_admin_passwords_tile'),
                          leading: Icon(
                            Icons.lock_reset_rounded,
                            color: semantic.pendingText,
                          ),
                          title: const Text('Admin Password & Member Resets'),
                          subtitle: const Text('Change Admin password or reset member credentials'),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () => context.push(AppRoutes.adminPasswordManagement),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        ListTile(
                          key: const Key('more_menu_household_settings_tile'),
                          leading: Icon(
                            Icons.settings_outlined,
                            color: colorScheme.onSurface,
                          ),
                          title: const Text('Household Settings'),
                          subtitle: const Text('Name, address, notes & invite code'),
                          trailing: Icon(
                            Icons.chevron_right_rounded,
                            color: colorScheme.onSurfaceVariant,
                          ),
                          onTap: () => context.push(AppRoutes.householdSettings),
                        ),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.lg),
                Text('Account & Security', style: theme.textTheme.titleSmall),
                const SizedBox(height: AppSpacing.xs),
                AppSurfaceCard(
                  child: Column(
                    children: [
                      ListTile(
                        key: const Key('more_menu_change_password_tile'),
                        leading: Icon(Icons.lock_outline_rounded, color: colorScheme.onSurface),
                        title: const Text('Change Password'),
                        subtitle: const Text('Update your personal sign-in password'),
                        trailing: Icon(
                          Icons.chevron_right_rounded,
                          color: colorScheme.onSurfaceVariant,
                        ),
                        onTap: () => context.push(AppRoutes.changePassword),
                      ),
                      const Divider(indent: 16, endIndent: 16),
                      ListTile(
                        key: const Key('more_menu_sign_out_tile'),
                        leading: Icon(Icons.logout_rounded, color: semantic.negativeText),
                        title: Text(
                          'Sign Out',
                          style: TextStyle(
                            color: semantic.negativeText,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        subtitle: const Text('End session & clear secure tokens'),
                        onTap: () => showLogoutConfirmationDialog(context),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Screen 18 — Backward-compatible alias delegating to [MemberChangePasswordScreen].
class ChangePasswordScreen extends StatelessWidget {
  const ChangePasswordScreen({super.key});

  @override
  Widget build(BuildContext context) => const MemberChangePasswordScreen();
}
