import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../dashboard/dashboard_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Admin-Only Combined Members Management Panel (`/admin/combined-groups`).
///
/// Allows the Household Admin to:
/// - Select exactly two eligible active ungrouped members and combine them into a Combined Group,
/// - Optionally specify a custom Combined Group display name (defaults to `Member A & Member B`),
/// - Inspect all active (and historical uncombined) Combined Groups with backend balances,
/// - Open the Combined Group Overview / unified transaction history,
/// - Preview the authoritative backend 50/50 split and uncombine an active Combined Group.
class CombinedMembersAdminScreen extends ConsumerStatefulWidget {
  const CombinedMembersAdminScreen({super.key});

  @override
  ConsumerState<CombinedMembersAdminScreen> createState() =>
      _CombinedMembersAdminScreenState();
}

class _CombinedMembersAdminScreenState
    extends ConsumerState<CombinedMembersAdminScreen> {
  final _groupNameCtrl = TextEditingController();
  final List<String> _selectedMemberIds = [];
  String _statusFilter = 'ACTIVE';
  bool _combining = false;
  String? _uncombiningGroupId;
  String? _bannerError;

  @override
  void dispose() {
    _groupNameCtrl.dispose();
    super.dispose();
  }

  void _toggleMemberSelection(MemberModel member) {
    setState(() {
      _bannerError = null;
      if (_selectedMemberIds.contains(member.id)) {
        _selectedMemberIds.remove(member.id);
      } else if (_selectedMemberIds.length < 2) {
        _selectedMemberIds.add(member.id);
      }
    });
  }

  void _invalidateAllRelatedProviders() {
    ref.invalidate(combinedGroupsProvider);
    ref.invalidate(combinedGroupDashboardProvider);
    ref.invalidate(membersProvider);
    ref.invalidate(memberDetailsProvider);
    ref.invalidate(memberDashboardProvider);
    ref.invalidate(dashboardProvider);
    ref.invalidate(transactionsProvider);
  }

  MemberModel? _findMemberById(List<MemberModel> list, String id) {
    for (final m in list) {
      if (m.id == id) return m;
    }
    return null;
  }

  Future<void> _confirmAndCombine(List<MemberModel> allMembers) async {
    if (_combining || _selectedMemberIds.length != 2) return;

    final selected = _selectedMemberIds
        .map((id) => _findMemberById(allMembers, id))
        .whereType<MemberModel>()
        .toList();
    if (selected.length != 2) {
      setState(() => _bannerError = 'Please select two valid eligible household members.');
      return;
    }

    final trimmedName = _groupNameCtrl.text.trim();
    if (trimmedName.isNotEmpty && (trimmedName.length < 2 || trimmedName.length > 120)) {
      setState(
        () => _bannerError = 'Combined Group display name must be between 2 and 120 characters.',
      );
      return;
    }

    final effectiveName =
        trimmedName.isNotEmpty ? trimmedName : '${selected[0].displayName} & ${selected[1].displayName}';

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text('Combine Household Members?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Create Combined Group "$effectiveName" for ${selected[0].displayName} and ${selected[1].displayName}.',
              style: Theme.of(dialogCtx).textTheme.bodyMedium,
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              '• Both members keep their individual login accounts.\n'
              '• Their balances and transactions display together as one Combined Group.\n'
              '• Expense splitting continues to count them as 2 individual shares.',
              style: Theme.of(dialogCtx).textTheme.bodySmall,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogCtx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('confirm_combine_dialog_button'),
            onPressed: () => Navigator.pop(dialogCtx, true),
            child: const Text('Confirm Combine'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    setState(() {
      _combining = true;
      _bannerError = null;
    });

    try {
      final created = await ref.read(repositoryProvider).createCombinedGroup(
            memberIds: List<String>.from(_selectedMemberIds),
            name: trimmedName.isNotEmpty ? trimmedName : null,
          );
      _invalidateAllRelatedProviders();
      if (!mounted) return;
      setState(() {
        _selectedMemberIds.clear();
        _groupNameCtrl.clear();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Combined Group "${created.name}" created.')),
      );
    } on ApiException catch (e) {
      if (mounted) setState(() => _bannerError = e.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => _bannerError = 'Unable to combine selected members. Please try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _combining = false);
    }
  }

  Future<void> _initiateUncombine(CombinedGroupModel group, String currency) async {
    if (_uncombiningGroupId != null) return;

    setState(() {
      _uncombiningGroupId = group.id;
      _bannerError = null;
    });

    UncombinePreviewModel preview;
    try {
      preview = await ref.read(repositoryProvider).fetchUncombinePreview(group.id);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _uncombiningGroupId = null;
          _bannerError = e.message;
        });
      }
      return;
    } catch (_) {
      if (mounted) {
        setState(() {
          _uncombiningGroupId = null;
          _bannerError = 'Unable to load backend uncombine split preview. Please retry.';
        });
      }
      return;
    }

    if (!mounted) return;
    setState(() => _uncombiningGroupId = null);

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) {
        final theme = Theme.of(dialogCtx);
        final semantic = dialogCtx.semanticColors;
        return AlertDialog(
          title: Text('Uncombine "${preview.groupName}"?'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Authoritative 50/50 split preview calculated by the server:',
                  style: theme.textTheme.bodySmall,
                ),
                const SizedBox(height: AppSpacing.sm),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  decoration: BoxDecoration(
                    color: semantic.surfaceSubtle,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Current Combined Balance', style: theme.textTheme.labelSmall),
                      const SizedBox(height: 2),
                      BalanceAmountText(
                        amountPaisa: preview.combinedBalancePaisa,
                        currencySymbol: currency,
                        style: AppTypography.titleAmount(),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Text('Resulting Individual Balances (50/50)', style: theme.textTheme.titleSmall),
                const SizedBox(height: AppSpacing.xs),
                for (final entry in preview.afterBalances)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            entry.displayName,
                            style: theme.textTheme.bodyMedium,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        BalanceAmountText(
                          amountPaisa: entry.balancePaisa,
                          currencySymbol: currency,
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'All historical deposits, expenses, and audit trails remain preserved without duplication.',
                  style: theme.textTheme.bodySmall,
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogCtx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              key: const Key('confirm_uncombine_dialog_button'),
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.crimsonNegative,
                foregroundColor: Colors.white,
              ),
              onPressed: () => Navigator.pop(dialogCtx, true),
              child: const Text('Confirm Uncombine'),
            ),
          ],
        );
      },
    );

    if (confirmed != true || !mounted) return;

    setState(() {
      _uncombiningGroupId = group.id;
      _bannerError = null;
    });

    try {
      await ref.read(repositoryProvider).uncombineCombinedGroup(group.id);
      _invalidateAllRelatedProviders();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('"${group.name}" uncombined with equal 50/50 split.')),
        );
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _bannerError = e.message);
    } catch (_) {
      if (mounted) {
        setState(() => _bannerError = 'Unable to uncombine group. Please try again.');
      }
    } finally {
      if (mounted) setState(() => _uncombiningGroupId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final currency = auth.user?.household?.currencySymbol ?? '৳';

    if (!auth.isAdmin) {
      return Scaffold(
        appBar: AppBar(title: const Text('Combined Members')),
        body: const Padding(
          padding: EdgeInsets.all(AppSpacing.lg),
          child: EmptyStateView(
            icon: Icons.admin_panel_settings_outlined,
            title: 'Admin permission required',
            subtitle: 'Only household Admins can combine or uncombine household members.',
          ),
        ),
      );
    }

    final membersAsync = ref.watch(membersProvider);
    final groupsAsync = ref.watch(combinedGroupsProvider(_statusFilter));

    return Scaffold(
      appBar: AppBar(title: const Text('Combined Members')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(membersProvider);
          ref.invalidate(combinedGroupsProvider(_statusFilter));
          await Future.wait([
            ref.read(membersProvider.future),
            ref.read(combinedGroupsProvider(_statusFilter).future),
          ]);
        },
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: Responsive.screenPadding(context),
          child: ResponsiveContentContainer(
            maxWidth: Responsive.maxDashboardWidth,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_bannerError != null) ...[
                  AppInlineBanner(
                    key: const Key('combined_admin_error_banner'),
                    tone: AppBannerTone.error,
                    message: _bannerError!,
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                ResponsiveLayoutBuilder(
                  compact: (_) => Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _buildCreateSection(context, membersAsync, currency),
                      const SizedBox(height: AppSpacing.xl),
                      _buildGroupsListSection(context, groupsAsync, currency),
                    ],
                  ),
                  expanded: (_) => Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        flex: 5,
                        child: _buildCreateSection(context, membersAsync, currency),
                      ),
                      const SizedBox(width: AppSpacing.lg),
                      Expanded(
                        flex: 6,
                        child: _buildGroupsListSection(context, groupsAsync, currency),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xl),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildCreateSection(
    BuildContext context,
    AsyncValue<List<MemberModel>> membersAsync,
    String currency,
  ) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppSectionHeader(
          title: 'Combine Two Members',
          subtitle: '${_selectedMemberIds.length} of 2 eligible members selected',
        ),
        const SizedBox(height: AppSpacing.xs),
        membersAsync.when(
          loading: () => const LoadingStateView(message: 'Loading eligible members…'),
          error: (err, _) => ErrorStateView(
            message: err.toString(),
            onRetry: () => ref.invalidate(membersProvider),
          ),
          data: (allMembers) {
            final eligible = allMembers
                .where((m) => m.isActive && !m.isCombined)
                .toList(growable: false);
            final selectedMembers = _selectedMemberIds
                .map((id) => _findMemberById(eligible, id))
                .whereType<MemberModel>()
                .toList(growable: false);

            // Prune stale selections if a member became combined/inactive via Socket.IO
            if (selectedMembers.length != _selectedMemberIds.length) {
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (!mounted) return;
                setState(() {
                  _selectedMemberIds
                    ..clear()
                    ..addAll(selectedMembers.map((m) => m.id));
                });
              });
            }

            if (eligible.length < 2) {
              return const EmptyStateView(
                icon: Icons.group_add_outlined,
                title: 'Not enough eligible members',
                subtitle:
                    'At least two active household members who are not already in a Combined Group are required.',
              );
            }

            final suggestedName = selectedMembers.length == 2
                ? '${selectedMembers[0].displayName} & ${selectedMembers[1].displayName}'
                : 'e.g., Member A & Member B';

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AppSurfaceCard(
                  child: Column(
                    children: [
                      for (var i = 0; i < eligible.length; i++) ...[
                        _SelectableMemberRow(
                          member: eligible[i],
                          currencySymbol: currency,
                          selected: _selectedMemberIds.contains(eligible[i].id),
                          disabled: _combining ||
                              (_selectedMemberIds.length >= 2 &&
                                  !_selectedMemberIds.contains(eligible[i].id)),
                          onTap: () => _toggleMemberSelection(eligible[i]),
                        ),
                        if (i < eligible.length - 1)
                          const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                      ],
                    ],
                  ),
                ),
                if (selectedMembers.length == 2) ...[
                  const SizedBox(height: AppSpacing.md),
                  AppSurfaceCard(
                    key: const Key('combine_review_card'),
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            CombinedGroupAvatar(members: selectedMembers, size: 40),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('Review Combined Group', style: theme.textTheme.titleSmall),
                                  Text(
                                    '${selectedMembers[0].displayName} + ${selectedMembers[1].displayName}',
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                            StatusPill(
                              label: '2 shares',
                              backgroundColor: semantic.positiveTint,
                              foregroundColor: semantic.positiveText,
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        AppTextField(
                          key: const Key('combined_group_name_field'),
                          controller: _groupNameCtrl,
                          label: 'Combined Group Name (Optional)',
                          hintText: suggestedName,
                          helperText: 'Leave blank to use "$suggestedName"',
                          prefixIcon: Icons.groups_2_outlined,
                          maxLength: 120,
                          enabled: !_combining,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        const AppInlineBanner(
                          tone: AppBannerTone.info,
                          message:
                              'Both members retain separate logins and count as 2 individual shares in expense splitting. Backend computes the authoritative Combined Balance.',
                        ),
                        const SizedBox(height: AppSpacing.md),
                        AppPrimaryButton(
                          key: const Key('combine_members_submit_button'),
                          label: 'Combine Selected Members',
                          icon: Icons.merge_type_rounded,
                          isLoading: _combining,
                          onPressed: () => _confirmAndCombine(allMembers),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            );
          },
        ),
      ],
    );
  }

  Widget _buildGroupsListSection(
    BuildContext context,
    AsyncValue<List<CombinedGroupModel>> groupsAsync,
    String currency,
  ) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Text('Combined Groups', style: theme.textTheme.titleMedium),
            ),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'ACTIVE', label: Text('Active')),
                ButtonSegment(value: 'ALL', label: Text('All')),
              ],
              selected: {_statusFilter},
              onSelectionChanged: (values) {
                if (values.isNotEmpty) {
                  setState(() => _statusFilter = values.first);
                }
              },
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        groupsAsync.when(
          loading: () => const LoadingStateView(message: 'Loading combined groups…'),
          error: (err, _) => ErrorStateView(
            message: err.toString(),
            onRetry: () => ref.invalidate(combinedGroupsProvider(_statusFilter)),
          ),
          data: (groups) {
            if (groups.isEmpty) {
              return EmptyStateView(
                icon: Icons.groups_outlined,
                title: _statusFilter == 'ACTIVE'
                    ? 'No active Combined Groups'
                    : 'No Combined Groups found',
                subtitle:
                    'Select two eligible active members to combine their deposits and balances.',
              );
            }

            return Column(
              children: [
                for (var i = 0; i < groups.length; i++) ...[
                  AppSurfaceCard(
                    key: Key('admin_combined_group_card_${groups[i].id}'),
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            CombinedGroupAvatar(
                              members: groups[i].members,
                              fallbackName: groups[i].name,
                              size: 44,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    groups[i].name,
                                    style: theme.textTheme.titleMedium,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                  Text(
                                    groups[i].members.map((m) => m.displayName).join(' & '),
                                    style: theme.textTheme.bodySmall,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ],
                              ),
                            ),
                            StatusPill(
                              label: groups[i].isActive ? 'ACTIVE' : 'UNCOMBINED',
                              backgroundColor: groups[i].isActive
                                  ? semantic.positiveTint
                                  : semantic.surfaceSubtle,
                              foregroundColor: groups[i].isActive
                                  ? semantic.positiveText
                                  : theme.colorScheme.onSurfaceVariant,
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Row(
                          children: [
                            Expanded(
                              child: AppMetricTile(
                                label: 'Combined Balance',
                                amountPaisa: groups[i].currentBalancePaisa,
                                currencySymbol: currency,
                                amountColor: groups[i].currentBalancePaisa < 0
                                    ? semantic.negativeText
                                    : semantic.positiveText,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            Expanded(
                              child: AppMetricTile(
                                label: 'Combined Deposits',
                                amountPaisa: groups[i].totalDepositsPaisa,
                                currencySymbol: currency,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Text(
                          'Combined Expense Shares: ${CurrencyFormatter.formatBdt(groups[i].totalExpenseSharePaisa, symbol: currency)} · '
                          '${groups[i].memberCount} individual shares',
                          style: theme.textTheme.bodySmall,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Row(
                          children: [
                            Expanded(
                              child: AppSecondaryButton(
                                key: Key('view_group_history_${groups[i].id}'),
                                label: 'View History',
                                icon: Icons.receipt_long_outlined,
                                onPressed: () => context.push(
                                  AppRoutes.combinedGroupDashboard(groups[i].id),
                                ),
                              ),
                            ),
                            if (groups[i].isActive) ...[
                              const SizedBox(width: AppSpacing.xs),
                              Expanded(
                                child: AppDangerButton(
                                  key: Key('uncombine_group_button_${groups[i].id}'),
                                  label: 'Uncombine',
                                  icon: Icons.call_split_rounded,
                                  outlined: true,
                                  isLoading: _uncombiningGroupId == groups[i].id,
                                  onPressed: _uncombiningGroupId != null
                                      ? null
                                      : () => _initiateUncombine(groups[i], currency),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ],
                    ),
                  ),
                  if (i < groups.length - 1) const SizedBox(height: AppSpacing.sm),
                ],
              ],
            );
          },
        ),
      ],
    );
  }
}

class _SelectableMemberRow extends StatelessWidget {
  const _SelectableMemberRow({
    required this.member,
    required this.currencySymbol,
    required this.selected,
    required this.disabled,
    required this.onTap,
  });

  final MemberModel member;
  final String currencySymbol;
  final bool selected;
  final bool disabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return InkWell(
      key: Key('eligible_member_option_${member.id}'),
      onTap: disabled ? null : onTap,
      child: Opacity(
        opacity: disabled ? 0.52 : 1.0,
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.md,
            vertical: AppSpacing.sm,
          ),
          child: Row(
            children: [
              Checkbox(
                value: selected,
                onChanged: disabled ? null : (_) => onTap(),
              ),
              MemberAvatar(
                name: member.displayName,
                colorIndex: member.avatarColorIndex,
                size: 38,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      member.displayName,
                      style: theme.textTheme.titleSmall,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      'Deposits ${CurrencyFormatter.formatBdt(member.totalDepositsPaisa, symbol: currencySymbol)} · '
                      'Shares ${CurrencyFormatter.formatBdt(member.totalExpenseSharePaisa, symbol: currencySymbol)}',
                      style: theme.textTheme.bodySmall,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              BalanceAmountText(
                amountPaisa: member.currentBalancePaisa,
                currencySymbol: currencySymbol,
                style: AppTypography.bodyAmount(
                  color: member.currentBalancePaisa < 0
                      ? semantic.negativeText
                      : semantic.positiveText,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
