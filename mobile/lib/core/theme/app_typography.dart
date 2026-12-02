import 'package:flutter/material.dart';
import 'app_colors.dart';

/// Fintech typography system pairing bundled Plus Jakarta Sans (headings/hero amounts)
/// with bundled Inter (body/controls) and mandatory tabular lining figures (`tnum`)
/// for effortless scanning of monetary values, fully offline-safe with zero runtime font fetches.
class AppTypography {
  const AppTypography._();

  static const String headingFontFamily = 'Plus Jakarta Sans';
  static const String bodyFontFamily = 'Inter';

  static const List<FontFeature> tabularFeatures = [FontFeature.tabularFigures()];

  static TextStyle displayAmount({Color color = AppColors.textPrimary}) => TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 32,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.8,
        height: 1.15,
        color: color,
        fontFeatures: tabularFeatures,
      );

  static TextStyle titleAmount({Color color = AppColors.textPrimary}) => TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 18,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.3,
        height: 1.25,
        color: color,
        fontFeatures: tabularFeatures,
      );

  static TextStyle bodyAmount({Color color = AppColors.textPrimary}) => TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.3,
        color: color,
        fontFeatures: tabularFeatures,
      );

  static TextStyle smallAmount({Color color = AppColors.textSecondary}) => TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 12,
        fontWeight: FontWeight.w600,
        height: 1.3,
        color: color,
        fontFeatures: tabularFeatures,
      );

  static TextTheme buildTextTheme({
    required Color primaryInk,
    required Color secondaryInk,
  }) {
    final base = Typography.material2021().englishLike.apply(
          fontFamily: bodyFontFamily,
          bodyColor: primaryInk,
          displayColor: primaryInk,
        );
    return base.copyWith(
      displayLarge: TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 34,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.8,
        height: 1.15,
        color: primaryInk,
        fontFeatures: tabularFeatures,
      ),
      headlineLarge: TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 26,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.5,
        height: 1.22,
        color: primaryInk,
      ),
      headlineMedium: TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 22,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.4,
        height: 1.25,
        color: primaryInk,
      ),
      headlineSmall: TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 18,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.2,
        height: 1.3,
        color: primaryInk,
      ),
      titleLarge: TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 20,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.3,
        height: 1.25,
        color: primaryInk,
      ),
      titleMedium: TextStyle(
        fontFamily: headingFontFamily,
        fontSize: 16,
        fontWeight: FontWeight.w600,
        height: 1.3,
        color: primaryInk,
      ),
      titleSmall: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 14,
        fontWeight: FontWeight.w600,
        height: 1.35,
        color: primaryInk,
      ),
      bodyLarge: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 15,
        fontWeight: FontWeight.w400,
        height: 1.45,
        color: primaryInk,
      ),
      bodyMedium: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 14,
        fontWeight: FontWeight.w400,
        height: 1.4,
        color: primaryInk,
      ),
      bodySmall: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 12.5,
        fontWeight: FontWeight.w400,
        height: 1.35,
        color: secondaryInk,
      ),
      labelLarge: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 14,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.1,
        color: primaryInk,
      ),
      labelMedium: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 12,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.2,
        color: secondaryInk,
      ),
      labelSmall: TextStyle(
        fontFamily: bodyFontFamily,
        fontSize: 11,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.25,
        color: secondaryInk,
      ),
    );
  }
}
