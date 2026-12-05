import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../auth/password_policy.dart';
import '../dashboard/dashboard_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

export 'combined_members_admin_screen.dart';
export 'individual_member_dashboard_screen.dart';

/// All Household Members Directory (visible to all authorized members; Admin gets Add & Combine controls).
class AllMembersScreen extends ConsumerWidget {
  const AllMembersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final isAdmin = auth.isAdmin;
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final membersAsync = ref.watch(membersProvider);
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    return Scaffold(
      appBar: AppBar(
        title: const Text('All Household Members'),
        actions: [
          if (isAdmin)
            AppTextActionButton(
              key: const Key('all_members_combined_groups_button'),
              label: 'Combined',
              icon: Icons.groups_2_outlined,
              onPressed: () => context.push(AppRoutes.combinedMembersAdmin),
            ),
        ],
      ),
      floatingActionButton: isAdmin
          ? FloatingActionButton.extended(
              key: const Key('all_members_add_member_fab'),
              onPressed: () => context.push(AppRoutes.memberAdd),
              icon: const Icon(Icons.person_add_alt_1_rounded),
              label: const Text('Add Member'),
            )
          : null,
      body: membersAsync.when(
        loading: () => const LoadingStateView(message: 'Loading household members…'),
        error: (err, _) => ErrorStateView(
          title: 'Unable to load members',
          message: err.toString(),
          onRetry: () => ref.invalidate(membersProvider),
        ),
        data: (members) {
          if (members.isEmpty) {
            return Padding(
              padding: Responsive.screenPadding(context),
              child: const EmptyStateView(
                icon: Icons.groups_outlined,
                title: 'No household members',
                subtitle: 'Household members added by the Admin will appear here.',
              ),
            );
          }

          return RefreshIndicator(
            onRefresh: () => ref.refresh(membersProvider.future),
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: Responsive.screenPadding(context).copyWith(bottom: 96),
              child: ResponsiveContentContainer(
                maxWidth: Responsive.maxListWidth,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (isAdmin) ...[
                      AppSurfaceCard(
                        key: const Key('all_members_combined_shortcut_card'),
                        padding: const EdgeInsets.all(AppSpacing.md),
                        onTap: () => context.push(AppRoutes.combinedMembersAdmin),
                        child: Row(
                          children: [
                            Container(
                              width: 40,
                              height: 40,
                              decoration: BoxDecoration(
                                color: semantic.positiveTint,
                                borderRadius: BorderRadius.circular(AppRadius.sm),
                              ),
                              child: Icon(
                                Icons.groups_2_outlined,
                                color: semantic.positiveText,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('Combined Members', style: theme.textTheme.titleSmall),
                                  Text(
                                    'Combine two members into a shared balance group or uncombine with 50/50 split',
                                    style: theme.textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                            const Icon(Icons.chevron_right_rounded),
                          ],
                        ),
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],
                    AppSurfaceCard(
                      child: Column(
                        children: [
                          for (var i = 0; i < members.length; i++) ...[
                            ListTile(
                              key: Key('all_members_tile_${members[i].id}'),
                              onTap: () {
                                if (members[i].isCombined) {
                                  context.push(
                                    AppRoutes.combinedGroupDashboard(
                                      members[i].activeCombinedGroupId!,
                                    ),
                                  );
                                } else {
                                  context.push(AppRoutes.memberDashboard(members[i].id));
                                }
                              },
                              leading: MemberAvatar(
                                name: members[i].displayName,
                                colorIndex: members[i].avatarColorIndex,
                              ),
                              title: Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      members[i].displayName,
                                      style: theme.textTheme.titleSmall,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  if (members[i].isCombined) ...[
                                    const SizedBox(width: 6),
                                    StatusPill(
                                      label: 'Combined',
                                      backgroundColor: semantic.positiveTint,
                                      foregroundColor: semantic.positiveText,
                                    ),
                                  ] else if (members[i].isAdmin) ...[
                                    const SizedBox(width: 6),
                                    StatusPill(
                                      label: 'ADMIN',
                                      backgroundColor: semantic.surfaceSubtle,
                                      foregroundColor: colorScheme.onSurface,
                                    ),
                                  ],
                                ],
                              ),
                              subtitle: Text(
                                '${members[i].isActive ? 'Active' : 'Inactive'} · Joined ${CurrencyFormatter.formatDisplayDate(members[i].joiningDate)}',
                                style: theme.textTheme.bodySmall,
                              ),
                              trailing: members[i].isCombined
                                  ? StatusPill(
                                      label: 'View Group',
                                      backgroundColor: semantic.surfaceSubtle,
                                      foregroundColor: colorScheme.primary,
                                    )
                                  : BalanceAmountText(
                                      amountPaisa: members[i].currentBalancePaisa,
                                      currencySymbol: currency,
                                    ),
                            ),
                            if (i < members.length - 1)
                              const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                          ],
                        ],
                      ),
                    ),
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

/// Member Details Screen (role, status, joining date, Combined Group link, Admin controls).
class MemberDetailsScreen extends ConsumerStatefulWidget {
  const MemberDetailsScreen({super.key, required this.memberId});

  final String memberId;

  @override
  ConsumerState<MemberDetailsScreen> createState() => _MemberDetailsScreenState();
}

class _MemberDetailsScreenState extends ConsumerState<MemberDetailsScreen> {
  bool _togglingStatus = false;

  Future<void> _confirmAndToggleStatus(MemberModel member) async {
    if (_togglingStatus) return;

    final activating = !member.isActive;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: Text(
          activating ? 'Reactivate ${member.displayName}?' : 'Deactivate ${member.displayName}?',
        ),
        content: Text(
          activating
              ? 'This member will regain access and participate in new shared household expenses from today onward.'
              : 'Historical expenses and balances remain intact. Inactive members are excluded from new shared expenses and cannot sign in.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogCtx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('confirm_member_status_dialog_button'),
            style: activating
                ? null
                : FilledButton.styleFrom(
                    backgroundColor: AppColors.crimsonNegative,
                    foregroundColor: Colors.white,
                  ),
            onPressed: () => Navigator.pop(dialogCtx, true),
            child: Text(activating ? 'Reactivate' : 'Deactivate'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    setState(() => _togglingStatus = true);
    try {
      await ref.read(repositoryProvider).setMemberStatus(
            memberId: member.id,
            isActive: activating,
            effectiveDate: CurrencyFormatter.todayIsoDate(),
          );
      ref.invalidate(memberDetailsProvider(widget.memberId));
      ref.invalidate(memberDashboardProvider);
      ref.invalidate(membersProvider);
      ref.invalidate(dashboardProvider);
      ref.invalidate(combinedGroupsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              activating
                  ? '${member.displayName} reactivated.'
                  : '${member.displayName} deactivated.',
            ),
          ),
        );
      }
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally {
      if (mounted) setState(() => _togglingStatus = false);
    }
  }

  Future<void> _showResetPasswordDialog(MemberModel member) async {
    final formKey = GlobalKey<FormState>();
    final tempPasswordCtrl = TextEditingController();
    var submitting = false;
    String? dialogError;

    final didReset = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Reset Password for ${member.displayName}'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Assign a new temporary password. Existing passwords are never visible. The member will be signed out and required to set a private password on next login.',
                  style: Theme.of(ctx).textTheme.bodySmall,
                ),
                const SizedBox(height: AppSpacing.sm),
                if (dialogError != null) ...[
                  AppInlineBanner(
                    tone: AppBannerTone.error,
                    message: dialogError!,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                ],
                AppPasswordField(
                  controller: tempPasswordCtrl,
                  label: 'New Temporary Password',
                  enabled: !submitting,
                  validator: (v) => PasswordPolicy.validateNewPassword(v),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: submitting ? null : () => Navigator.pop(dialogCtx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: submitting
                  ? null
                  : () async {
                      if (!formKey.currentState!.validate()) return;
                      setDialogState(() {
                        submitting = true;
                        dialogError = null;
                      });
                      final result = await ref
                          .read(authControllerProvider.notifier)
                          .adminResetMemberPassword(
                            memberId: member.id,
                            temporaryPassword: tempPasswordCtrl.text,
                          );
                      if (result.success) {
                        if (dialogCtx.mounted) Navigator.pop(dialogCtx, true);
                      } else {
                        setDialogState(() {
                          submitting = false;
                          dialogError = result.errorMessage ?? 'Unable to reset password.';
                        });
                      }
                    },
              child: submitting
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                    )
                  : const Text('Reset Password'),
            ),
          ],
        ),
      ),
    );

    tempPasswordCtrl.dispose();

    if (didReset == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Password reset for ${member.displayName}. Mandatory change enforced on next login.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final isAdmin = auth.isAdmin;
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final memberAsync = ref.watch(memberDetailsProvider(widget.memberId));
    final memberDashArgs = (memberId: widget.memberId, yearMonth: null);
    final memberDashAsync = ref.watch(memberDashboardProvider(memberDashArgs));
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Scaffold(
      appBar: AppBar(title: const Text('Member Details')),
      body: memberAsync.when(
        loading: () => const LoadingStateView(message: 'Loading member details…'),
        error: (err, _) => ErrorStateView(
          title: 'Unable to load member details',
          message: err.toString(),
          onRetry: () {
            ref.invalidate(memberDetailsProvider(widget.memberId));
            ref.invalidate(memberDashboardProvider(memberDashArgs));
          },
        ),
        data: (member) => RefreshIndicator(
          onRefresh: () async {
            ref.invalidate(memberDetailsProvider(widget.memberId));
            ref.invalidate(memberDashboardProvider(memberDashArgs));
            await ref.read(memberDetailsProvider(widget.memberId).future);
          },
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: Responsive.screenPadding(context).copyWith(bottom: 96),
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
                            MemberAvatar(
                              name: member.displayName,
                              colorIndex: member.avatarColorIndex,
                              size: 54,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(member.displayName, style: theme.textTheme.titleLarge),
                                  Text(member.email, style: theme.textTheme.bodySmall),
                                  if (member.mustChangePassword) ...[
                                    const SizedBox(height: 6),
                                    StatusPill(
                                      label: 'Password Change Pending',
                                      backgroundColor: semantic.pendingTint,
                                      foregroundColor: semantic.pendingText,
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.md),
                        const Divider(),
                        const SizedBox(height: AppSpacing.xs),
                        _DetailRow('Role', member.role),
                        _DetailRow('Status', member.isActive ? 'Active' : 'Inactive'),
                        if (member.phone.isNotEmpty) _DetailRow('Phone', member.phone),
                        _DetailRow(
                          'Joining Date',
                          CurrencyFormatter.formatDisplayDate(member.joiningDate),
                        ),
                        if (member.deactivatedDate.isNotEmpty)
                          _DetailRow(
                            'Deactivated Date',
                            CurrencyFormatter.formatDisplayDate(member.deactivatedDate),
                          ),
                        if (!member.isCombined) ...[
                          _DetailRow(
                            'Current Balance',
                            CurrencyFormatter.formatBdt(
                              member.currentBalancePaisa,
                              symbol: currency,
                            ),
                          ),
                          _DetailRow(
                            'Total Deposits',
                            CurrencyFormatter.formatBdt(
                              member.totalDepositsPaisa,
                              symbol: currency,
                            ),
                          ),
                          _DetailRow(
                            'Expense Payer Credits',
                            CurrencyFormatter.formatBdt(
                              member.totalExpensePayerCreditPaisa,
                              symbol: currency,
                            ),
                          ),
                          _DetailRow(
                            'Expense Share',
                            CurrencyFormatter.formatBdt(
                              member.totalExpenseSharePaisa,
                              symbol: currency,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (member.isCombined) ...[
                    const SizedBox(height: AppSpacing.md),
                    AppSurfaceCard(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      onTap: () => context.push(
                        AppRoutes.combinedGroupDashboard(member.activeCombinedGroupId!),
                      ),
                      child: Row(
                        children: [
                          Icon(Icons.groups_2_outlined, color: semantic.positiveText),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Active Combined Group Member',
                                  style: theme.textTheme.titleSmall,
                                ),
                                Text(
                                  'Tap to inspect authoritative Combined Group balance & history',
                                  style: theme.textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.chevron_right_rounded),
                        ],
                      ),
                    ),
                  ],
                  if (isAdmin) ...[
                    const SizedBox(height: AppSpacing.lg),
                    Row(
                      children: [
                        Expanded(
                          child: AppPrimaryButton(
                            key: const Key('member_details_edit_button'),
                            label: 'Edit Member',
                            icon: Icons.edit_outlined,
                            onPressed: () => context.push(AppRoutes.memberEdit(member.id)),
                          ),
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        Expanded(
                          child: member.isActive
                              ? AppDangerButton(
                                  key: const Key('member_details_toggle_status_button'),
                                  label: 'Deactivate',
                                  outlined: true,
                                  isLoading: _togglingStatus,
                                  onPressed: () => _confirmAndToggleStatus(member),
                                )
                              : AppSecondaryButton(
                                  key: const Key('member_details_toggle_status_button'),
                                  label: 'Reactivate',
                                  isLoading: _togglingStatus,
                                  onPressed: () => _confirmAndToggleStatus(member),
                                ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    AppSecondaryButton(
                      key: const Key('member_details_reset_password_button'),
                      label: 'Reset Member Password',
                      icon: Icons.lock_reset_rounded,
                      onPressed: () => _showResetPasswordDialog(member),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    AppSecondaryButton(
                      key: const Key('member_details_combined_admin_button'),
                      label: 'Manage Combined Members',
                      icon: Icons.groups_2_outlined,
                      onPressed: () => context.push(AppRoutes.combinedMembersAdmin),
                    ),
                  ],
                  if (!member.isCombined) ...[
                    const SizedBox(height: AppSpacing.lg),
                    AppSectionHeader(
                      title: 'Transaction History',
                      subtitle: 'Deposits, shared expenses & transfers involving ${member.displayName}',
                      actionLabel: 'Full Dashboard',
                      onAction: () => context.push(AppRoutes.memberDashboard(member.id)),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    memberDashAsync.when(
                      loading: () => const Padding(
                        padding: EdgeInsets.symmetric(vertical: AppSpacing.md),
                        child: LoadingStateView(message: 'Loading member transactions…'),
                      ),
                      error: (err, _) => const AppInlineBanner(
                        tone: AppBannerTone.warning,
                        message: 'Unable to load member transactions right now.',
                      ),
                      data: (dashData) {
                        if (dashData.transactions.isEmpty) {
                          return const EmptyStateView(
                            icon: Icons.receipt_long_outlined,
                            title: 'No member transactions yet',
                            subtitle: 'Deposits and expense shares for this member will appear here.',
                          );
                        }
                        final recent = dashData.transactions.take(12).toList(growable: false);
                        return AppSurfaceCard(
                          key: const Key('member_details_transactions_card'),
                          child: Column(
                            children: [
                              for (var i = 0; i < recent.length; i++) ...[
                                DashboardTransactionTile(
                                  tx: recent[i],
                                  currencySymbol: currency,
                                  overrideSignedAmountPaisa: recent[i].memberSignedImpactPaisa,
                                  onTap: () => context.push(
                                    AppRoutes.transactionDetails(recent[i].id),
                                  ),
                                ),
                                if (i < recent.length - 1)
                                  const Divider(indent: AppSpacing.md, endIndent: AppSpacing.md),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Add Member / Edit Member Screen (Admin Only).
/// Member creation enforces the backend mandatory first-login password change flow.
class AddEditMemberScreen extends ConsumerStatefulWidget {
  const AddEditMemberScreen({super.key, this.memberId});

  final String? memberId;

  @override
  ConsumerState<AddEditMemberScreen> createState() => _AddEditMemberScreenState();
}

class _AddEditMemberScreenState extends ConsumerState<AddEditMemberScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  String _role = 'MEMBER';
  String _joiningDate = CurrencyFormatter.todayIsoDate();
  int _avatarIdx = 0;
  bool _isSaving = false;
  bool _loadedExisting = false;
  String? _errorMessage;

  bool get _isEdit => widget.memberId != null;

  @override
  void initState() {
    super.initState();
    _passwordCtrl.addListener(() => setState(() {}));
    if (_isEdit) {
      _loadMember();
    }
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _phoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadMember() async {
    try {
      final m = await ref.read(repositoryProvider).fetchMemberDetails(widget.memberId!);
      if (!mounted) return;
      setState(() {
        _nameCtrl.text = m.displayName;
        _emailCtrl.text = m.email;
        _phoneCtrl.text = m.phone;
        _role = m.role;
        _joiningDate = m.joiningDate;
        _avatarIdx = m.avatarColorIndex;
        _loadedExisting = true;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _errorMessage = e.toString();
          _loadedExisting = true;
        });
      }
    }
  }

  Future<void> _save() async {
    if (_isSaving || !_formKey.currentState!.validate()) return;
    setState(() {
      _isSaving = true;
      _errorMessage = null;
    });
    try {
      final repo = ref.read(repositoryProvider);
      if (_isEdit) {
        await repo.updateMember(
          memberId: widget.memberId!,
          displayName: _nameCtrl.text.trim(),
          role: _role,
          joiningDate: _joiningDate,
          phone: _phoneCtrl.text.trim(),
          avatarColorIndex: _avatarIdx,
        );
        ref.invalidate(memberDetailsProvider(widget.memberId!));
      } else {
        await repo.createMember(
          fullName: _nameCtrl.text.trim(),
          email: _emailCtrl.text.trim().toLowerCase(),
          temporaryPassword: _passwordCtrl.text,
          role: _role,
          joiningDate: _joiningDate,
          phone: _phoneCtrl.text.trim(),
          avatarColorIndex: _avatarIdx,
        );
        _passwordCtrl.clear();
      }
      ref.invalidate(membersProvider);
      ref.invalidate(memberDashboardProvider);
      ref.invalidate(dashboardProvider);
      ref.invalidate(combinedGroupsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              _isEdit
                  ? 'Member information updated.'
                  : 'Member created. Mandatory password change required on first login.',
            ),
          ),
        );
        context.pop();
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _errorMessage = e.message);
    } catch (_) {
      if (mounted) {
        setState(() => _errorMessage = 'Unable to save member. Please try again.');
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = ref.watch(authControllerProvider).isAdmin;
    final theme = Theme.of(context);

    if (!isAdmin) {
      return Scaffold(
        appBar: AppBar(title: Text(_isEdit ? 'Edit Member' : 'Add Member')),
        body: const Padding(
          padding: EdgeInsets.all(AppSpacing.lg),
          child: EmptyStateView(
            icon: Icons.admin_panel_settings_outlined,
            title: 'Admin Permission Required',
            subtitle: 'Only household Admins can add or edit members.',
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(_isEdit ? 'Edit Member' : 'Add Member')),
      body: _isEdit && !_loadedExisting
          ? const LoadingStateView(message: 'Loading member…')
          : SingleChildScrollView(
              padding: Responsive.screenPadding(context),
              child: ResponsiveContentContainer(
                maxWidth: Responsive.maxFormWidth,
                child: Form(
                  key: _formKey,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (!_isEdit) ...[
                        const AppInlineBanner(
                          tone: AppBannerTone.info,
                          title: 'Admin-Managed Onboarding',
                          message:
                              'New members receive an initial temporary password and must create a private password on first login. Public self-registration is disabled.',
                        ),
                        const SizedBox(height: AppSpacing.md),
                      ],
                      if (_errorMessage != null) ...[
                        AppInlineBanner(
                          tone: AppBannerTone.error,
                          message: _errorMessage!,
                        ),
                        const SizedBox(height: AppSpacing.md),
                      ],
                      AppSurfaceCard(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            AppTextField(
                              key: const Key('member_form_name_field'),
                              controller: _nameCtrl,
                              label: 'Full Name',
                              prefixIcon: Icons.person_outline_rounded,
                              textCapitalization: TextCapitalization.words,
                              enabled: !_isSaving,
                              validator: (v) => (v == null || v.trim().length < 2)
                                  ? 'Enter at least 2 characters'
                                  : null,
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            if (!_isEdit) ...[
                              AppTextField(
                                key: const Key('member_form_email_field'),
                                controller: _emailCtrl,
                                label: 'Email Address',
                                prefixIcon: Icons.email_outlined,
                                keyboardType: TextInputType.emailAddress,
                                autocorrect: false,
                                enabled: !_isSaving,
                                validator: (v) => (v == null || !v.trim().contains('@'))
                                    ? 'Valid email required'
                                    : null,
                              ),
                              const SizedBox(height: AppSpacing.sm),
                              AppPasswordField(
                                key: const Key('member_form_temp_password_field'),
                                controller: _passwordCtrl,
                                label: 'Initial Temporary Password',
                                enabled: !_isSaving,
                                validator: (v) => PasswordPolicy.validateNewPassword(v),
                              ),
                              const SizedBox(height: AppSpacing.xs),
                              PasswordPolicyChecklist(
                                evaluation: PasswordPolicy.evaluate(
                                  newPassword: _passwordCtrl.text,
                                ),
                                showDiffersFromCurrent: false,
                                showMatchesConfirmation: false,
                              ),
                              const SizedBox(height: AppSpacing.sm),
                            ],
                            AppTextField(
                              controller: _phoneCtrl,
                              label: 'Phone (Optional)',
                              prefixIcon: Icons.phone_outlined,
                              keyboardType: TextInputType.phone,
                              enabled: !_isSaving,
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            KeyedSubtree(
                              key: ValueKey<String>(_role),
                              child: DropdownButtonFormField<String>(
                                initialValue: _role,
                                decoration: const InputDecoration(
                                  labelText: 'Role',
                                  prefixIcon: Icon(Icons.badge_outlined, size: 20),
                                ),
                                items: const [
                                  DropdownMenuItem<String>(value: 'MEMBER', child: Text('Member')),
                                  DropdownMenuItem<String>(value: 'ADMIN', child: Text('Admin')),
                                ],
                                onChanged:
                                    _isSaving ? null : (v) => setState(() => _role = v ?? 'MEMBER'),
                              ),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            ListTile(
                              contentPadding: EdgeInsets.zero,
                              title: const Text('Joining Date'),
                              subtitle: Text(
                                '${CurrencyFormatter.formatDisplayDate(_joiningDate)} · Shares expenses on/after this date',
                              ),
                              trailing: const Icon(Icons.calendar_today_outlined),
                              onTap: _isSaving
                                  ? null
                                  : () async {
                                      final picked = await showDatePicker(
                                        context: context,
                                        initialDate:
                                            DateTime.tryParse(_joiningDate) ?? DateTime.now(),
                                        firstDate: DateTime(2020),
                                        lastDate: DateTime(2035),
                                      );
                                      if (picked != null) {
                                        setState(
                                          () => _joiningDate =
                                              picked.toIso8601String().substring(0, 10),
                                        );
                                      }
                                    },
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Text('Avatar Accent Color', style: theme.textTheme.bodySmall),
                            const SizedBox(height: AppSpacing.xs),
                            Wrap(
                              spacing: 10,
                              runSpacing: 10,
                              children: List.generate(AppColors.avatarPalette.length, (idx) {
                                final selected = _avatarIdx == idx;
                                return GestureDetector(
                                  onTap: _isSaving ? null : () => setState(() => _avatarIdx = idx),
                                  child: Container(
                                    width: 34,
                                    height: 34,
                                    decoration: BoxDecoration(
                                      color: AppColors.avatarPalette[idx],
                                      shape: BoxShape.circle,
                                      border: selected
                                          ? Border.all(
                                              color: theme.colorScheme.onSurface,
                                              width: 2.5,
                                            )
                                          : null,
                                    ),
                                    child: selected
                                        ? const Icon(
                                            Icons.check_rounded,
                                            color: Colors.white,
                                            size: 18,
                                          )
                                        : null,
                                  ),
                                );
                              }),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: AppSpacing.lg),
                      AppPrimaryButton(
                        key: const Key('member_form_submit_button'),
                        label: _isEdit ? 'Save Changes' : 'Add Member',
                        isLoading: _isSaving,
                        onPressed: _save,
                      ),
                      const SizedBox(height: AppSpacing.xl),
                    ],
                  ),
                ),
              ),
            ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(width: AppSpacing.sm),
          Flexible(
            child: Text(
              value,
              style: AppTypography.bodyAmount(color: Theme.of(context).colorScheme.onSurface),
              textAlign: TextAlign.end,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}
