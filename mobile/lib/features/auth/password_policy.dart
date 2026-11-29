import 'package:flutter/material.dart';
import '../../core/theme/app_theme.dart';

/// Immutable evaluation snapshot of password strength and confirmation rules.
class PasswordPolicyEvaluation {
  const PasswordPolicyEvaluation({
    required this.hasMinLength,
    required this.hasMaxLength,
    required this.hasUppercase,
    required this.hasLowercase,
    required this.hasNumber,
    required this.differsFromCurrent,
    required this.matchesConfirmation,
  });

  final bool hasMinLength;
  final bool hasMaxLength;
  final bool hasUppercase;
  final bool hasLowercase;
  final bool hasNumber;
  final bool differsFromCurrent;
  final bool matchesConfirmation;

  bool get meetsBasePolicy =>
      hasMinLength && hasMaxLength && hasUppercase && hasLowercase && hasNumber;

  bool get isValidForSelfChange =>
      meetsBasePolicy && differsFromCurrent && matchesConfirmation;

  bool get isValidForAdminReset => meetsBasePolicy && matchesConfirmation;
}

/// Shared credential and password policy validation matching the HouseLedger backend.
class PasswordPolicy {
  const PasswordPolicy._();

  static const int minLength = 8;
  static const int maxLength = 128;

  static final RegExp _emailPattern = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
  static final RegExp _uppercasePattern = RegExp(r'[A-Z]');
  static final RegExp _lowercasePattern = RegExp(r'[a-z]');
  static final RegExp _numberPattern = RegExp(r'[0-9]');

  static PasswordPolicyEvaluation evaluate({
    required String newPassword,
    String? currentPassword,
    String? confirmPassword,
  }) {
    return PasswordPolicyEvaluation(
      hasMinLength: newPassword.length >= minLength,
      hasMaxLength: newPassword.length <= maxLength,
      hasUppercase: _uppercasePattern.hasMatch(newPassword),
      hasLowercase: _lowercasePattern.hasMatch(newPassword),
      hasNumber: _numberPattern.hasMatch(newPassword),
      differsFromCurrent: currentPassword == null
          ? newPassword.isNotEmpty
          : newPassword.isNotEmpty && newPassword != currentPassword,
      matchesConfirmation: confirmPassword == null
          ? true
          : confirmPassword.isNotEmpty && newPassword == confirmPassword,
    );
  }

  static String? validateLoginIdentifier(String? value) {
    final trimmed = value?.trim() ?? '';
    if (trimmed.isEmpty) {
      return 'Email address is required';
    }
    if (!_emailPattern.hasMatch(trimmed)) {
      return 'Enter a valid email address';
    }
    return null;
  }

  static String? validateLoginPassword(String? value) {
    if (value == null || value.isEmpty) {
      return 'Password is required';
    }
    if (value.length > maxLength) {
      return 'Password cannot exceed $maxLength characters';
    }
    return null;
  }

  static String? validateCurrentPassword(String? value) {
    if (value == null || value.isEmpty) {
      return 'Current password is required';
    }
    return null;
  }

  static String? validateNewPassword(
    String? value, {
    String? currentPassword,
  }) {
    final password = value ?? '';
    if (password.length < minLength) {
      return 'Password must be at least $minLength characters long';
    }
    if (password.length > maxLength) {
      return 'Password cannot exceed $maxLength characters';
    }
    if (!_uppercasePattern.hasMatch(password)) {
      return 'Include at least one uppercase letter';
    }
    if (!_lowercasePattern.hasMatch(password)) {
      return 'Include at least one lowercase letter';
    }
    if (!_numberPattern.hasMatch(password)) {
      return 'Include at least one number';
    }
    if (currentPassword != null && password == currentPassword) {
      return 'New password must differ from current password';
    }
    return null;
  }

  static String? validateConfirmPassword(String? value, String newPassword) {
    if (value == null || value.isEmpty) {
      return 'Please confirm your new password';
    }
    if (value != newPassword) {
      return 'Passwords do not match';
    }
    return null;
  }
}

/// Reusable, Light & Dark theme-aware password requirements checklist.
class PasswordPolicyChecklist extends StatelessWidget {
  const PasswordPolicyChecklist({
    super.key,
    required this.evaluation,
    this.showDiffersFromCurrent = true,
    this.showMatchesConfirmation = true,
    this.differsFromCurrentLabel = 'Different from current password',
  });

  final PasswordPolicyEvaluation evaluation;
  final bool showDiffersFromCurrent;
  final bool showMatchesConfirmation;
  final String differsFromCurrentLabel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: BoxDecoration(
        color: semantic.surfaceSubtle,
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: semantic.borderHairline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Password Requirements',
            style: theme.textTheme.labelMedium?.copyWith(
              color: theme.colorScheme.onSurface,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          _PolicyRuleRow(
            met: evaluation.hasMinLength,
            label: 'At least ${PasswordPolicy.minLength} characters',
          ),
          _PolicyRuleRow(
            met: evaluation.hasUppercase,
            label: 'At least one uppercase letter (A–Z)',
          ),
          _PolicyRuleRow(
            met: evaluation.hasLowercase,
            label: 'At least one lowercase letter (a–z)',
          ),
          _PolicyRuleRow(
            met: evaluation.hasNumber,
            label: 'At least one number (0–9)',
          ),
          if (showDiffersFromCurrent)
            _PolicyRuleRow(
              met: evaluation.differsFromCurrent,
              label: differsFromCurrentLabel,
            ),
          if (showMatchesConfirmation)
            _PolicyRuleRow(
              met: evaluation.matchesConfirmation,
              label: 'Matches confirmation password',
            ),
        ],
      ),
    );
  }
}

class _PolicyRuleRow extends StatelessWidget {
  const _PolicyRuleRow({
    required this.met,
    required this.label,
  });

  final bool met;
  final String label;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2.5),
      child: Row(
        children: [
          Icon(
            met ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
            size: 16,
            color: met ? semantic.positiveText : semantic.textMuted,
          ),
          const SizedBox(width: AppSpacing.xs),
          Expanded(
            child: Text(
              label,
              style: theme.textTheme.bodySmall?.copyWith(
                color: met ? theme.colorScheme.onSurface : theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
