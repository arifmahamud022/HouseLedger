import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/providers/app_providers.dart';
import 'password_policy.dart';

/// Screen 2 — Mandatory First-Login / Post-Reset Password Change Screen.
///
/// Triggered whenever the backend returns `mustChangePassword = true`.
/// Blocks access to the Dashboard and all protected routes via `GoRouter` redirect
/// and `PopScope(canPop: false)` until the user establishes a private password.
class MandatoryChangePasswordScreen extends ConsumerStatefulWidget {
  const MandatoryChangePasswordScreen({super.key});

  @override
  ConsumerState<MandatoryChangePasswordScreen> createState() =>
      _MandatoryChangePasswordScreenState();
}

class _MandatoryChangePasswordScreenState
    extends ConsumerState<MandatoryChangePasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _currentCtrl = TextEditingController();
  final _newCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  String? _localError;

  @override
  void initState() {
    super.initState();
    _currentCtrl.addListener(_onInputChanged);
    _newCtrl.addListener(_onInputChanged);
    _confirmCtrl.addListener(_onInputChanged);
  }

  void _onInputChanged() {
    if (!mounted) return;
    if (_localError != null) {
      _localError = null;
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
    setState(() => _localError = null);
    if (!_formKey.currentState!.validate()) return;

    final result = await ref
        .read(authControllerProvider.notifier)
        .completeMandatoryPasswordChange(
          currentPassword: _currentCtrl.text,
          newPassword: _newCtrl.text,
          confirmPassword: _confirmCtrl.text,
        );

    if (!mounted) return;
    if (result.success) {
      _currentCtrl.clear();
      _newCtrl.clear();
      _confirmCtrl.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Password updated! Welcome to your household dashboard.'),
        ),
      );
    } else {
      setState(() => _localError = result.errorMessage);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final errorText = _localError ?? auth.errorMessage;

    final evaluation = PasswordPolicy.evaluate(
      newPassword: _newCtrl.text,
      currentPassword: _currentCtrl.text,
      confirmPassword: _confirmCtrl.text,
    );

    return PopScope(
      canPop: false,
      child: Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: Responsive.screenPadding(context, vertical: AppSpacing.lg),
              child: ResponsiveContentContainer(
                maxWidth: Responsive.maxFormWidth,
                alignment: Alignment.center,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 64,
                        height: 64,
                        decoration: BoxDecoration(
                          color: semantic.heroSurface,
                          borderRadius: BorderRadius.circular(AppRadius.lg),
                          border: Border.all(color: semantic.heroBorder),
                        ),
                        child: const Icon(
                          Icons.shield_outlined,
                          color: AppColors.emeraldVibrant,
                          size: 30,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      'Set Your Personal Password',
                      style: theme.textTheme.headlineMedium,
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: AppSpacing.xxs),
                    Text(
                      'Your account is using a temporary password issued by your household Admin. Choose a private password to continue.',
                      style: theme.textTheme.bodySmall,
                      textAlign: TextAlign.center,
                    ),
                    if (auth.user != null) ...[
                      const SizedBox(height: AppSpacing.sm),
                      Center(
                        child: StatusPill(
                          label: '${auth.user!.fullName} · ${auth.user!.email}',
                          backgroundColor: semantic.surfaceSubtle,
                          foregroundColor: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.lg),
                    AppSurfaceCard(
                      padding: const EdgeInsets.all(AppSpacing.lg),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const AppInlineBanner(
                              tone: AppBannerTone.warning,
                              icon: Icons.lock_clock_outlined,
                              message:
                                  'Dashboard and ledger access remain locked until your password is updated.',
                            ),
                            const SizedBox(height: AppSpacing.md),
                            if (errorText != null) ...[
                              AppInlineBanner(
                                tone: AppBannerTone.error,
                                message: errorText,
                              ),
                              const SizedBox(height: AppSpacing.md),
                            ],
                            AppPasswordField(
                              key: const Key('mandatory_current_password_field'),
                              controller: _currentCtrl,
                              label: 'Current (Temporary) Password',
                              textInputAction: TextInputAction.next,
                              enabled: !auth.isBusy,
                              validator: PasswordPolicy.validateCurrentPassword,
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            AppPasswordField(
                              key: const Key('mandatory_new_password_field'),
                              controller: _newCtrl,
                              label: 'New Password',
                              textInputAction: TextInputAction.next,
                              enabled: !auth.isBusy,
                              validator: (v) => PasswordPolicy.validateNewPassword(
                                v,
                                currentPassword: _currentCtrl.text,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            AppPasswordField(
                              key: const Key('mandatory_confirm_password_field'),
                              controller: _confirmCtrl,
                              label: 'Confirm New Password',
                              textInputAction: TextInputAction.done,
                              enabled: !auth.isBusy,
                              onFieldSubmitted: (_) {
                                if (!auth.isBusy) _submit();
                              },
                              validator: (v) => PasswordPolicy.validateConfirmPassword(
                                v,
                                _newCtrl.text,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.md),
                            PasswordPolicyChecklist(
                              evaluation: evaluation,
                              differsFromCurrentLabel:
                                  'Different from temporary/current password',
                            ),
                            const SizedBox(height: AppSpacing.lg),
                            AppPrimaryButton(
                              key: const Key('mandatory_submit_button'),
                              label: 'Update Password',
                              icon: Icons.verified_outlined,
                              isLoading: auth.isBusy,
                              onPressed: _submit,
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Center(
                              child: AppTextActionButton(
                                key: const Key('mandatory_cancel_button'),
                                label: 'Cancel & Return to Sign In',
                                onPressed: auth.isBusy
                                    ? null
                                    : () => ref
                                        .read(authControllerProvider.notifier)
                                        .forceLogoutLocal(),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
