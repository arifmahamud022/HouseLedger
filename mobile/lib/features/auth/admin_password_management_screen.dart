import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';
import 'member_change_password_screen.dart';
import 'password_policy.dart';

/// Screen 3 — Admin Password Change & Member Password Reset Screen (Admin Only).
///
/// Allows a household Admin to:
/// 1. Change their own Admin account password (verifying current password).
/// 2. Reset any other household member's password by assigning a new temporary password
///    without ever viewing the member's existing password (enforcing mandatory change on next login).
class AdminPasswordManagementScreen extends ConsumerStatefulWidget {
  const AdminPasswordManagementScreen({
    super.key,
    this.initialTabIndex = 0,
    this.preselectedMemberId,
  });

  /// 0 = My Admin Password, 1 = Reset Member Password.
  final int initialTabIndex;
  final String? preselectedMemberId;

  @override
  ConsumerState<AdminPasswordManagementScreen> createState() =>
      _AdminPasswordManagementScreenState();
}

class _AdminPasswordManagementScreenState
    extends ConsumerState<AdminPasswordManagementScreen> {
  late int _selectedTab;

  @override
  void initState() {
    super.initState();
    _selectedTab = widget.initialTabIndex.clamp(0, 1);
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final isAdmin = auth.user?.isAdmin == true;

    if (!isAdmin) {
      return Scaffold(
        appBar: AppBar(title: const Text('Admin Password Security')),
        body: const Padding(
          padding: EdgeInsets.all(AppSpacing.lg),
          child: Center(
            child: EmptyStateView(
              icon: Icons.admin_panel_settings_outlined,
              title: 'Admin access required',
              subtitle:
                  'Only household Admins can manage Admin security and reset member passwords.',
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Admin Password Security')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: Responsive.screenPadding(context),
          child: ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SegmentedButton<int>(
                  segments: const [
                    ButtonSegment<int>(
                      value: 0,
                      icon: Icon(Icons.shield_outlined, size: 18),
                      label: Text('My Admin Password'),
                    ),
                    ButtonSegment<int>(
                      value: 1,
                      icon: Icon(Icons.manage_accounts_outlined, size: 18),
                      label: Text('Reset Member'),
                    ),
                  ],
                  selected: {_selectedTab},
                  onSelectionChanged: (selection) {
                    if (selection.isNotEmpty) {
                      setState(() => _selectedTab = selection.first);
                    }
                  },
                ),
                const SizedBox(height: AppSpacing.md),
                if (_selectedTab == 0)
                  const OwnPasswordChangeForm(
                    title: 'Change Admin Password',
                    subtitle:
                        'Update your Admin credentials after verifying your current password. Existing sessions will rotate securely.',
                    submitLabel: 'Update Admin Password',
                  )
                else
                  _AdminResetMemberPasswordPanel(
                    preselectedMemberId: widget.preselectedMemberId,
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _AdminResetMemberPasswordPanel extends ConsumerStatefulWidget {
  const _AdminResetMemberPasswordPanel({this.preselectedMemberId});

  final String? preselectedMemberId;

  @override
  ConsumerState<_AdminResetMemberPasswordPanel> createState() =>
      _AdminResetMemberPasswordPanelState();
}

class _AdminResetMemberPasswordPanelState
    extends ConsumerState<_AdminResetMemberPasswordPanel> {
  final _formKey = GlobalKey<FormState>();
  final _tempPasswordCtrl = TextEditingController();
  final _confirmTempPasswordCtrl = TextEditingController();

  String? _selectedMemberId;
  bool _submitting = false;
  String? _errorMessage;
  String? _successMessage;

  @override
  void initState() {
    super.initState();
    _selectedMemberId = widget.preselectedMemberId;
    _tempPasswordCtrl.addListener(_onInputChanged);
    _confirmTempPasswordCtrl.addListener(_onInputChanged);
  }

  void _onInputChanged() {
    if (!mounted) return;
    if (_errorMessage != null || _successMessage != null) {
      _errorMessage = null;
      _successMessage = null;
    }
    setState(() {});
  }

  @override
  void dispose() {
    _tempPasswordCtrl.dispose();
    _confirmTempPasswordCtrl.dispose();
    super.dispose();
  }

  Future<void> _confirmAndReset(MemberModel member) async {
    FocusScope.of(context).unfocus();
    setState(() {
      _errorMessage = null;
      _successMessage = null;
    });

    if (!_formKey.currentState!.validate()) return;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: Text('Reset Password for ${member.displayName}?'),
        content: Text(
          '${member.displayName} (${member.email}) will be signed out of active sessions and required to create a personal password on next login.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('confirm_admin_reset_button'),
            onPressed: () => Navigator.of(dialogCtx).pop(true),
            child: const Text('Confirm Reset'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    setState(() => _submitting = true);
    final result = await ref
        .read(authControllerProvider.notifier)
        .adminResetMemberPassword(
          memberId: member.id,
          temporaryPassword: _tempPasswordCtrl.text,
        );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (result.success) {
      _tempPasswordCtrl.clear();
      _confirmTempPasswordCtrl.clear();
      setState(() {
        _successMessage =
            'Temporary password set for ${member.displayName}. Mandatory password change is now enforced on next login.';
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Password reset for ${member.displayName}. Share the temporary password securely offline.',
          ),
        ),
      );
    } else {
      setState(() {
        _errorMessage = result.errorMessage ?? 'Unable to reset member password.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentUser = ref.watch(authControllerProvider).user;
    final membersAsync = ref.watch(membersProvider);
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    final evaluation = PasswordPolicy.evaluate(
      newPassword: _tempPasswordCtrl.text,
      confirmPassword: _confirmTempPasswordCtrl.text,
    );

    return membersAsync.when(
      loading: () => const LoadingStateView(message: 'Loading household members…'),
      error: (err, _) => ErrorStateView(
        message: err.toString(),
        onRetry: () => ref.invalidate(membersProvider),
      ),
      data: (allMembers) {
        final resettableMembers = allMembers
            .where((m) => m.id != currentUser?.membershipId)
            .toList(growable: false);

        if (resettableMembers.isEmpty) {
          return const EmptyStateView(
            icon: Icons.group_outlined,
            title: 'No other household members',
            subtitle:
                'Add household members first to issue temporary password resets.',
          );
        }

        final selectedMember = resettableMembers.firstWhere(
          (m) => m.id == _selectedMemberId,
          orElse: () => resettableMembers.first,
        );
        _selectedMemberId ??= selectedMember.id;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const AppInlineBanner(
              tone: AppBannerTone.info,
              icon: Icons.privacy_tip_outlined,
              title: 'Zero-Visibility Password Reset',
              message:
                  'Existing member passwords are never visible. Issuing a temporary password revokes active sessions and enforces a mandatory password change on next login.',
            ),
            const SizedBox(height: AppSpacing.md),
            AppSurfaceCard(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text('Reset Member Password', style: theme.textTheme.titleMedium),
                    const SizedBox(height: AppSpacing.xxs),
                    Text(
                      'Select a member and assign a one-time temporary password.',
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    if (_errorMessage != null) ...[
                      AppInlineBanner(
                        tone: AppBannerTone.error,
                        message: _errorMessage!,
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],
                    if (_successMessage != null) ...[
                      AppInlineBanner(
                        tone: AppBannerTone.success,
                        message: _successMessage!,
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],
                    KeyedSubtree(
                      key: ValueKey<String>(selectedMember.id),
                      child: DropdownButtonFormField<String>(
                        key: const Key('admin_reset_member_dropdown'),
                        initialValue: selectedMember.id,
                        isExpanded: true,
                        decoration: const InputDecoration(
                          labelText: 'Select Household Member',
                          prefixIcon: Icon(Icons.person_outline_rounded, size: 20),
                        ),
                        items: resettableMembers
                            .map(
                              (m) => DropdownMenuItem<String>(
                                value: m.id,
                                child: Text(
                                  '${m.displayName} (${m.email})',
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            )
                            .toList(growable: false),
                        onChanged: _submitting
                            ? null
                            : (value) {
                                setState(() {
                                  _selectedMemberId = value;
                                  _errorMessage = null;
                                  _successMessage = null;
                                });
                              },
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Row(
                      children: [
                        StatusPill(
                          label: selectedMember.isActive ? 'Active' : 'Inactive',
                          backgroundColor: selectedMember.isActive
                              ? semantic.positiveTint
                              : semantic.surfaceSubtle,
                          foregroundColor: selectedMember.isActive
                              ? semantic.positiveText
                              : theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        if (selectedMember.mustChangePassword)
                          StatusPill(
                            label: 'Password Change Pending',
                            backgroundColor: semantic.pendingTint,
                            foregroundColor: semantic.pendingText,
                          ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.md),
                    AppPasswordField(
                      key: const Key('admin_reset_temp_password_field'),
                      controller: _tempPasswordCtrl,
                      label: 'New Temporary Password',
                      textInputAction: TextInputAction.next,
                      enabled: !_submitting,
                      validator: (v) => PasswordPolicy.validateNewPassword(v),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    AppPasswordField(
                      key: const Key('admin_reset_confirm_password_field'),
                      controller: _confirmTempPasswordCtrl,
                      label: 'Confirm Temporary Password',
                      textInputAction: TextInputAction.done,
                      enabled: !_submitting,
                      onFieldSubmitted: (_) {
                        if (!_submitting) _confirmAndReset(selectedMember);
                      },
                      validator: (v) => PasswordPolicy.validateConfirmPassword(
                        v,
                        _tempPasswordCtrl.text,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    PasswordPolicyChecklist(
                      evaluation: evaluation,
                      showDiffersFromCurrent: false,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    AppPrimaryButton(
                      key: const Key('admin_reset_submit_button'),
                      label: 'Reset Member Password',
                      icon: Icons.lock_reset_rounded,
                      isLoading: _submitting,
                      onPressed: () => _confirmAndReset(selectedMember),
                    ),
                  ],
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}
