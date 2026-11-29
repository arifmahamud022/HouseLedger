import 'package:flutter/material.dart';

/// Approved HouseLedger minimal fintech color palette (Light & Dark tokens).
class AppColors {
  const AppColors._();

  // Brand & Financial Identity
  static const Color deepNavy = Color(0xFF0F1E3A);
  static const Color deepNavyElevated = Color(0xFF162C54);
  static const Color deepNavyDarker = Color(0xFF0A1428);

  static const Color emeraldPrimary = Color(0xFF0D9488);
  static const Color emeraldVibrant = Color(0xFF10B981);
  static const Color emeraldPositive = Color(0xFF059669);
  static const Color emeraldSoftTint = Color(0xFFECFDF5);
  static const Color emeraldDarkTint = Color(0xFF0A2E26);
  static const Color emeraldPositiveDark = Color(0xFF34D399);

  // Semantic Financial States
  static const Color crimsonNegative = Color(0xFFDC2626);
  static const Color crimsonSoftTint = Color(0xFFFEF2F2);
  static const Color crimsonDarkTint = Color(0xFF331418);
  static const Color crimsonNegativeDark = Color(0xFFF87171);

  static const Color amberPending = Color(0xFFD97706);
  static const Color amberSoftTint = Color(0xFFFFFBEB);
  static const Color amberDarkTint = Color(0xFF33260F);
  static const Color amberPendingDark = Color(0xFFFBBF24);

  // Light Surfaces & Ink
  static const Color canvasLight = Color(0xFFF6F8FB);
  static const Color surfaceWhite = Color(0xFFFFFFFF);
  static const Color surfaceSubtle = Color(0xFFEEF2F7);
  static const Color borderHairline = Color(0xFFE2E8F0);
  static const Color textPrimary = Color(0xFF0F1E3A);
  static const Color textSecondary = Color(0xFF4B5B76);
  static const Color textMuted = Color(0xFF7B8AA4);

  // Dark Surfaces & Ink
  static const Color canvasDark = Color(0xFF0B1324);
  static const Color surfaceDark = Color(0xFF131E33);
  static const Color surfaceSubtleDark = Color(0xFF1B2942);
  static const Color borderHairlineDark = Color(0xFF263654);
  static const Color textPrimaryDark = Color(0xFFF1F5F9);
  static const Color textSecondaryDark = Color(0xFF94A3B8);
  static const Color textMutedDark = Color(0xFF64748B);

  // Deterministic Member Avatar Palette
  static const List<Color> avatarPalette = [
    Color(0xFF0D9488), // Teal
    Color(0xFF2563EB), // Royal Blue
    Color(0xFF7C3AED), // Indigo Violet
    Color(0xFFD97706), // Warm Amber
    Color(0xFF059669), // Emerald
    Color(0xFFE11D48), // Rose
    Color(0xFF0284C7), // Ocean
    Color(0xFF4F46E5), // Deep Indigo
  ];
}

/// ThemeExtension providing adaptive financial semantic colors across Light and Dark themes.
@immutable
class AppSemanticColors extends ThemeExtension<AppSemanticColors> {
  const AppSemanticColors({
    required this.positiveText,
    required this.positiveTint,
    required this.negativeText,
    required this.negativeTint,
    required this.pendingText,
    required this.pendingTint,
    required this.heroSurface,
    required this.heroBorder,
    required this.surfaceSubtle,
    required this.borderHairline,
    required this.textMuted,
  });

  final Color positiveText;
  final Color positiveTint;
  final Color negativeText;
  final Color negativeTint;
  final Color pendingText;
  final Color pendingTint;
  final Color heroSurface;
  final Color heroBorder;
  final Color surfaceSubtle;
  final Color borderHairline;
  final Color textMuted;

  static const AppSemanticColors light = AppSemanticColors(
    positiveText: AppColors.emeraldPositive,
    positiveTint: AppColors.emeraldSoftTint,
    negativeText: AppColors.crimsonNegative,
    negativeTint: AppColors.crimsonSoftTint,
    pendingText: AppColors.amberPending,
    pendingTint: AppColors.amberSoftTint,
    heroSurface: AppColors.deepNavy,
    heroBorder: AppColors.deepNavyElevated,
    surfaceSubtle: AppColors.surfaceSubtle,
    borderHairline: AppColors.borderHairline,
    textMuted: AppColors.textMuted,
  );

  static const AppSemanticColors dark = AppSemanticColors(
    positiveText: AppColors.emeraldPositiveDark,
    positiveTint: AppColors.emeraldDarkTint,
    negativeText: AppColors.crimsonNegativeDark,
    negativeTint: AppColors.crimsonDarkTint,
    pendingText: AppColors.amberPendingDark,
    pendingTint: AppColors.amberDarkTint,
    heroSurface: AppColors.deepNavyElevated,
    heroBorder: AppColors.borderHairlineDark,
    surfaceSubtle: AppColors.surfaceSubtleDark,
    borderHairline: AppColors.borderHairlineDark,
    textMuted: AppColors.textMutedDark,
  );

  @override
  AppSemanticColors copyWith({
    Color? positiveText,
    Color? positiveTint,
    Color? negativeText,
    Color? negativeTint,
    Color? pendingText,
    Color? pendingTint,
    Color? heroSurface,
    Color? heroBorder,
    Color? surfaceSubtle,
    Color? borderHairline,
    Color? textMuted,
  }) {
    return AppSemanticColors(
      positiveText: positiveText ?? this.positiveText,
      positiveTint: positiveTint ?? this.positiveTint,
      negativeText: negativeText ?? this.negativeText,
      negativeTint: negativeTint ?? this.negativeTint,
      pendingText: pendingText ?? this.pendingText,
      pendingTint: pendingTint ?? this.pendingTint,
      heroSurface: heroSurface ?? this.heroSurface,
      heroBorder: heroBorder ?? this.heroBorder,
      surfaceSubtle: surfaceSubtle ?? this.surfaceSubtle,
      borderHairline: borderHairline ?? this.borderHairline,
      textMuted: textMuted ?? this.textMuted,
    );
  }

  @override
  AppSemanticColors lerp(covariant ThemeExtension<AppSemanticColors>? other, double t) {
    if (other is! AppSemanticColors) return this;
    return AppSemanticColors(
      positiveText: Color.lerp(positiveText, other.positiveText, t)!,
      positiveTint: Color.lerp(positiveTint, other.positiveTint, t)!,
      negativeText: Color.lerp(negativeText, other.negativeText, t)!,
      negativeTint: Color.lerp(negativeTint, other.negativeTint, t)!,
      pendingText: Color.lerp(pendingText, other.pendingText, t)!,
      pendingTint: Color.lerp(pendingTint, other.pendingTint, t)!,
      heroSurface: Color.lerp(heroSurface, other.heroSurface, t)!,
      heroBorder: Color.lerp(heroBorder, other.heroBorder, t)!,
      surfaceSubtle: Color.lerp(surfaceSubtle, other.surfaceSubtle, t)!,
      borderHairline: Color.lerp(borderHairline, other.borderHairline, t)!,
      textMuted: Color.lerp(textMuted, other.textMuted, t)!,
    );
  }
}

extension AppSemanticColorsX on BuildContext {
  AppSemanticColors get semanticColors =>
      Theme.of(this).extension<AppSemanticColors>() ?? AppSemanticColors.light;
}
