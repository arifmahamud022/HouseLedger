import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/providers/app_providers.dart';
import 'password_policy.dart';

/// Reusable self-service password change form used by both Members and Admins.
///
/// All API calls and secure token rotation are delegated to [AuthController.changeOwnPassword].
class OwnPasswordChangeForm extends ConsumerStatefulWidget {
  const OwnPasswordChangeForm({
    super.key,
    this.title = 'Update Your Account Password',
    this.subtitle =
        'Verify your current password to set a new private password. Your session tokens will rotate automatically.',
    this.submitLabel = 'Update Password',
    this.onSuccess,
  });

  final String title;
  final String subtitle;
  final String submitLabel;
  final VoidCallback? onSuccess;

  @override
  ConsumerState<OwnPasswordChangeForm> createState() => _OwnPasswordChangeFormState();
}

class _OwnPasswordChangeFormState extends ConsumerState<OwnPasswordChangeForm> {
  final _formKey = GlobalKey<FormState>();
  final _currentCtrl = TextEditingController();
  final _newCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();

  bool _submitting = false;
  String? _errorMessage;
  String? _successMessage;

  @override
  void initState() {
    super.initState();
    _currentCtrl.addListener(_onFieldChanged);
    _newCtrl.addListener(_onFieldChanged);
    _confirmCtrl.addListener(_onFieldChanged);
  }

  void _onFieldChanged() {
    if (!mounted) return;
    if (_errorMessage != null || _successMessage != null) {
      _errorMessage = null;
      _successMessage = null;
    }
    setState(() {});
  }

  @override
  void dispose() {
    _currentCtrl.dispose();
    _newCtrl.dispose();
    _confirmCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    FocusScope.of(context).unfocus();
    setState(() {
      _errorMessage = null;
      _successMessage = null;
    });

    if (!_formKey.currentState!.validate()) return;

    setState(() => _submitting = true);
    final result = await ref.read(authControllerProvider.notifier).changeOwnPassword(
          currentPassword: _currentCtrl.text,
          newPassword: _newCtrl.text,
          confirmPassword: _confirmCtrl.text,
        );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (result.success) {
      _currentCtrl.clear();
      _newCtrl.clear();
      _confirmCtrl.clear();
      setState(() {
        _successMessage = 'Password updated and session tokens rotated securely.';
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Password changed and session tokens rotated securely.'),
        ),
      );
      widget.onSuccess?.call();
    } else {
      setState(() {
        _errorMessage = result.errorMessage ?? 'Unable to update password.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final evaluation = PasswordPolicy.evaluate(
      newPassword: _newCtrl.text,
      currentPassword: _currentCtrl.text,
      confirmPassword: _confirmCtrl.text,
    );

    return AppSurfaceCard(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(widget.title, style: theme.textTheme.titleMedium),
            const SizedBox(height: AppSpacing.xxs),
            Text(widget.subtitle, style: theme.textTheme.bodySmall),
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
            AppPasswordField(
              key: const Key('own_current_password_field'),
              controller: _currentCtrl,
              label: 'Current Password',
              textInputAction: TextInputAction.next,
              enabled: !_submitting,
              validator: PasswordPolicy.validateCurrentPassword,
            ),
            const SizedBox(height: AppSpacing.sm),
            AppPasswordField(
              key: const Key('own_new_password_field'),
              controller: _newCtrl,
              label: 'New Password',
              textInputAction: TextInputAction.next,
              enabled: !_submitting,
              validator: (v) => PasswordPolicy.validateNewPassword(
                v,
                currentPassword: _currentCtrl.text,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            AppPasswordField(
              key: const Key('own_confirm_password_field'),
              controller: _confirmCtrl,
              label: 'Confirm New Password',
              textInputAction: TextInputAction.done,
              enabled: !_submitting,
              onFieldSubmitted: (_) {
                if (!_submitting) _submit();
              },
              validator: (v) => PasswordPolicy.validateConfirmPassword(
                v,
                _newCtrl.text,
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            PasswordPolicyChecklist(evaluation: evaluation),
            const SizedBox(height: AppSpacing.lg),
            AppPrimaryButton(
              key: const Key('own_change_password_submit_button'),
              label: widget.submitLabel,
              icon: Icons.lock_reset_rounded,
              isLoading: _submitting,
              onPressed: _submit,
            ),
          ],
        ),
      ),
    );
  }
}

/// Screen 4 — Member Password Change Screen (Authenticated Self-Service).
class MemberChangePasswordScreen extends ConsumerWidget {
  const MemberChangePasswordScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider).user;
    final semantic = context.semanticColors;
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(title: const Text('Change Password')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: Responsive.screenPadding(context),
          child: ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (user != null) ...[
                  AppSurfaceCard(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Row(
                      children: [
                        MemberAvatar(
                          name: user.fullName,
                          colorIndex: user.avatarColorIndex,
                          size: 42,
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(user.fullName, style: theme.textTheme.titleSmall),
                              Text(user.email, style: theme.textTheme.bodySmall),
                            ],
                          ),
                        ),
                        StatusPill(
                          label: user.role,
                          backgroundColor: semantic.positiveTint,
                          foregroundColor: semantic.positiveText,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                OwnPasswordChangeForm(
                  onSuccess: () {
                    if (context.mounted && context.canPop()) {
                      context.pop();
                    }
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
