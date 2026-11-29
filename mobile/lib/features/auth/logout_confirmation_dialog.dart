import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/providers/app_providers.dart';

/// Shows the reusable Logout Confirmation dialog and signs the user out cleanly on confirmation.
Future<bool> showLogoutConfirmationDialog(BuildContext context) async {
  final result = await showDialog<bool>(
    context: context,
    barrierDismissible: true,
    builder: (_) => const LogoutConfirmationDialog(),
  );
  return result == true;
}

/// Screen 5 — Logout Confirmation Dialog.
///
/// Confirms intent before revoking the session on the backend, clearing secure tokens,
/// disconnecting Socket.IO, resetting cached Riverpod providers, and returning to Login.
class LogoutConfirmationDialog extends ConsumerStatefulWidget {
  const LogoutConfirmationDialog({super.key});

  @override
  ConsumerState<LogoutConfirmationDialog> createState() =>
      _LogoutConfirmationDialogState();
}

class _LogoutConfirmationDialogState
    extends ConsumerState<LogoutConfirmationDialog> {
  bool _signingOut = false;

  Future<void> _confirmLogout() async {
    setState(() => _signingOut = true);
    await ref.read(authControllerProvider.notifier).logout();
    if (mounted) {
      Navigator.of(context).pop(true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider).user;
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return PopScope(
      canPop: !_signingOut,
      child: AlertDialog(
        icon: Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(
            color: semantic.negativeTint,
            shape: BoxShape.circle,
          ),
          child: Icon(
            Icons.logout_rounded,
            color: semantic.negativeText,
            size: 24,
          ),
        ),
        title: const Text('Sign Out of HouseLedger?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Your local session tokens will be cleared securely and real-time updates will disconnect. You will need your email and password to sign back in.',
              style: theme.textTheme.bodySmall,
              textAlign: TextAlign.center,
            ),
            if (user != null) ...[
              const SizedBox(height: AppSpacing.md),
              Container(
                padding: const EdgeInsets.all(AppSpacing.sm),
                decoration: BoxDecoration(
                  color: semantic.surfaceSubtle,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: semantic.borderHairline),
                ),
                child: Row(
                  children: [
                    MemberAvatar(
                      name: user.fullName,
                      colorIndex: user.avatarColorIndex,
                      size: 36,
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            user.fullName,
                            style: theme.textTheme.titleSmall,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          Text(
                            user.email,
                            style: theme.textTheme.bodySmall,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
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
            ],
          ],
        ),
        actions: [
          Row(
            children: [
              Expanded(
                child: AppSecondaryButton(
                  key: const Key('logout_cancel_button'),
                  label: 'Cancel',
                  onPressed:
                      _signingOut ? null : () => Navigator.of(context).pop(false),
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: AppDangerButton(
                  key: const Key('logout_confirm_button'),
                  label: 'Sign Out',
                  isLoading: _signingOut,
                  onPressed: _confirmLogout,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
