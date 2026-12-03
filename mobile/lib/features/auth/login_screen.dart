import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/providers/app_providers.dart';
import 'password_policy.dart';

/// Screen 1 — Login Screen
///
/// Permanent authentication rules:
/// - Supports Email/Username and Password sign-in only.
/// - No Google Login, OAuth, Social Login, Sign Up, public Registration, or Forgot Password.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  void _onInputChanged(String _) {
    ref.read(authControllerProvider.notifier).clearError();
  }

  Future<void> _submit() async {
    FocusScope.of(context).unfocus();
    if (!_formKey.currentState!.validate()) return;

    final succeeded = await ref.read(authControllerProvider.notifier).login(
          email: _emailCtrl.text.trim(),
          password: _passwordCtrl.text,
        );
    if (succeeded && mounted) {
      _passwordCtrl.clear();
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Scaffold(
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
                        Icons.account_balance_wallet_rounded,
                        color: AppColors.emeraldVibrant,
                        size: 30,
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    'HouseLedger',
                    style: theme.textTheme.headlineMedium,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: AppSpacing.xxs),
                  Text(
                    'Shared household deposits, equal expense splits & peer approvals in BDT (৳).',
                    style: theme.textTheme.bodySmall,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  AppSurfaceCard(
                    padding: const EdgeInsets.all(AppSpacing.lg),
                    child: Form(
                      key: _formKey,
                      child: AutofillGroup(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              'Sign in to your household',
                              style: theme.textTheme.titleLarge,
                            ),
                            const SizedBox(height: AppSpacing.xxs),
                            Text(
                              'Use the email and password provisioned by your household Admin.',
                              style: theme.textTheme.bodySmall,
                            ),
                            const SizedBox(height: AppSpacing.lg),
                            if (auth.errorMessage != null) ...[
                              AppInlineBanner(
                                message: auth.errorMessage!,
                                tone: AppBannerTone.error,
                              ),
                              const SizedBox(height: AppSpacing.md),
                            ],
                            AppTextField(
                              key: const Key('login_email_field'),
                              controller: _emailCtrl,
                              label: 'Email Address',
                              hintText: 'member@household.com',
                              prefixIcon: Icons.email_outlined,
                              keyboardType: TextInputType.emailAddress,
                              textInputAction: TextInputAction.next,
                              autofillHints: const [AutofillHints.username, AutofillHints.email],
                              autocorrect: false,
                              enabled: !auth.isBusy,
                              onChanged: _onInputChanged,
                              validator: PasswordPolicy.validateLoginIdentifier,
                            ),
                            const SizedBox(height: AppSpacing.md),
                            AppPasswordField(
                              key: const Key('login_password_field'),
                              controller: _passwordCtrl,
                              label: 'Password',
                              textInputAction: TextInputAction.done,
                              autofillHints: const [AutofillHints.password],
                              enabled: !auth.isBusy,
                              onChanged: _onInputChanged,
                              onFieldSubmitted: (_) {
                                if (!auth.isBusy) _submit();
                              },
                              validator: PasswordPolicy.validateLoginPassword,
                            ),
                            const SizedBox(height: AppSpacing.lg),
                            AppPrimaryButton(
                              key: const Key('login_submit_button'),
                              label: 'Sign In',
                              icon: Icons.login_rounded,
                              isLoading: auth.isBusy,
                              onPressed: _submit,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  const AppInlineBanner(
                    tone: AppBannerTone.info,
                    icon: Icons.verified_user_outlined,
                    message:
                        'Access is invitation-only. Need credentials or a password reset? Ask your household Admin.',
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
