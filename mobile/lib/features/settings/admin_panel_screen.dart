import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/providers/app_providers.dart';

/// Dedicated Admin Control Panel (strictly Admin-only).
///
/// Consolidates all administrative workflows into one structured hub:
/// - Member Management (view, add, edit, activate/deactivate)
/// - Combined Member Management (combine two members / uncombine with 50/50 split)
/// - Deposit Management (record deposits for individual members or Combined Groups)
/// - Password Reset & Admin Security
/// - Household Settings (name, address, notes, invite code)
class AdminPanelScreen extends ConsumerWidget {
  const AdminPanelScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final isAdmin = auth.isAdmin;

    if (!isAdmin) {
      return Scaffold(
        appBar: AppBar(title: const Text('Admin Panel')),
        body: Center(
          child: ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            padding: Responsive.screenPadding(context),
            child: const EmptyStateView(
              key: Key('admin_panel_unauthorized_view'),
              icon: Icons.admin_panel_settings_outlined,
              title: 'Admin access required',
              subtitle:
                  'Only household administrators can access member provisioning, deposits, combined group controls, and household settings.',
            ),
          ),
        ),
      );
    }

    final dashboardAsync = ref.watch(dashboardProvider);
    final groupsAsync = ref.watch(combinedGroupsProvider('ACTIVE'));
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    final dash = dashboardAsync.valueOrNull;
    final activeGroupsCount = groupsAsync.valueOrNull?.length ?? dash?.combinedGroups.length ?? 0;

    return Scaffold(
      appBar: AppBar(title: const Text('Admin Panel')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(dashboardProvider);
          ref.invalidate(combinedGroupsProvider('ACTIVE'));
          ref.invalidate(membersProvider);
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: Responsive.screenPadding(context, vertical: AppSpacing.md).copyWith(bottom: 96),
          children: [
            ResponsiveContentContainer(
              maxWidth: Responsive.maxListWidth,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Admin Status Banner & Household KPIs
                  AppSurfaceCard(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 42,
                              height: 42,
                              decoration: BoxDecoration(
                                color: semantic.positiveTint,
                                borderRadius: BorderRadius.circular(AppRadius.sm),
                              ),
                              child: Icon(
                                Icons.admin_panel_settings_rounded,
                                color: semantic.positiveText,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    auth.user?.household?.name ?? 'Household Administration',
                                    style: theme.textTheme.titleMedium,
                                  ),
                                  Text(
                                    'Signed in as ${auth.user?.fullName ?? 'Admin'} (ADMIN)',
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                            StatusPill(
                              label: 'ADMIN',
                              backgroundColor: semantic.positiveTint,
                              foregroundColor: semantic.positiveText,
                            ),
                          ],
                        ),
                        if (dash != null) ...[
                          const SizedBox(height: AppSpacing.md),
                          const Divider(),
                          const SizedBox(height: AppSpacing.sm),
                          Row(
                            children: [
                              Expanded(
                                child: _AdminStatChip(
                                  label: 'Active Members',
                                  value: '${dash.activeMembersCount}',
                                ),
                              ),
                              const SizedBox(width: AppSpacing.xs),
                              Expanded(
                                child: _AdminStatChip(
                                  label: 'Combined Groups',
                                  value: '$activeGroupsCount',
                                ),
                              ),
                              const SizedBox(width: AppSpacing.xs),
                              Expanded(
                                child: _AdminStatChip(
                                  label: 'Pending Approvals',
                                  value: '${dash.pendingRequestsCount}',
                                  highlight: dash.pendingRequestsCount > 0,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),

                  // 1. Member & Group Management
                  const AppSectionHeader(
                    title: 'Members & Combined Groups',
                    subtitle: 'Provision accounts, manage status, and group member balances',
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  AppSurfaceCard(
                    child: Column(
                      children: [
                        _AdminActionTile(
                          key: const Key('admin_panel_members_tile'),
                          icon: Icons.groups_outlined,
                          iconColor: colorScheme.primary,
                          title: 'Member Management',
                          subtitle: 'View all members, edit details, deactivate or reactivate accounts',
                          onTap: () => context.push(AppRoutes.members),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        _AdminActionTile(
                          key: const Key('admin_panel_add_member_tile'),
                          icon: Icons.person_add_alt_1_outlined,
                          iconColor: semantic.positiveText,
                          title: 'Create New Member',
                          subtitle: 'Provision email & temporary password (mandatory change on first login)',
                          onTap: () => context.push(AppRoutes.memberAdd),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        _AdminActionTile(
                          key: const Key('admin_panel_combined_members_tile'),
                          icon: Icons.groups_2_outlined,
                          iconColor: colorScheme.primary,
                          title: 'Combined Member Management',
                          subtitle: 'Combine two members or uncombine with deterministic 50/50 split',
                          onTap: () => context.push(AppRoutes.combinedMembersAdmin),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),

                  // 2. Financial Controls & Security
                  const AppSectionHeader(
                    title: 'Deposits, Security & Household',
                    subtitle: 'Admin-exclusive financial entries and account governance',
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  AppSurfaceCard(
                    child: Column(
                      children: [
                        _AdminActionTile(
                          key: const Key('admin_panel_deposit_tile'),
                          icon: Icons.account_balance_wallet_outlined,
                          iconColor: semantic.positiveText,
                          title: 'Deposit Management',
                          subtitle: 'Record a verified deposit for an individual member or Combined Group',
                          onTap: () => context.push(AppRoutes.depositAdd),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        _AdminActionTile(
                          key: const Key('admin_panel_password_reset_tile'),
                          icon: Icons.lock_reset_rounded,
                          iconColor: semantic.pendingText,
                          title: 'Password Reset & Admin Credentials',
                          subtitle: 'Change Admin password or issue temporary reset passwords for members',
                          onTap: () => context.push(AppRoutes.adminPasswordManagement),
                        ),
                        const Divider(indent: 16, endIndent: 16),
                        _AdminActionTile(
                          key: const Key('admin_panel_household_settings_tile'),
                          icon: Icons.settings_outlined,
                          iconColor: colorScheme.onSurface,
                          title: 'Household Settings',
                          subtitle: 'Update household name, address, rules & regenerate invite code',
                          onTap: () => context.push(AppRoutes.householdSettings),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  const AppInlineBanner(
                    tone: AppBannerTone.info,
                    icon: Icons.shield_outlined,
                    message:
                        'Peer Governance Active: Even as Admin, transaction edits and deletions require approval from another eligible household member.',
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

class _AdminStatChip extends StatelessWidget {
  const _AdminStatChip({
    required this.label,
    required this.value,
    this.highlight = false,
  });

  final String label;
  final String value;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm, vertical: AppSpacing.xs),
      decoration: BoxDecoration(
        color: highlight ? semantic.pendingTint : semantic.surfaceSubtle,
        borderRadius: BorderRadius.circular(AppRadius.sm),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value,
            style: AppTypography.titleAmount(
              color: highlight ? semantic.pendingText : theme.colorScheme.onSurface,
            ),
          ),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.labelSmall,
          ),
        ],
      ),
    );
  }
}

class _AdminActionTile extends StatelessWidget {
  const _AdminActionTile({
    super.key,
    required this.icon,
    required this.iconColor,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final Color iconColor;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final colorScheme = Theme.of(context).colorScheme;
    return ListTile(
      onTap: onTap,
      leading: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: semantic.surfaceSubtle,
          borderRadius: BorderRadius.circular(AppRadius.sm),
        ),
        child: Icon(icon, color: iconColor, size: 20),
      ),
      title: Text(title, style: Theme.of(context).textTheme.titleSmall),
      subtitle: Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
      trailing: Icon(Icons.chevron_right_rounded, color: colorScheme.onSurfaceVariant),
    );
  }
}
