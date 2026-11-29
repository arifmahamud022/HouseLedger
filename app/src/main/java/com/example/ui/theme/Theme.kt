package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

@Immutable
data class LedgerSemanticColors(
    val positiveText: Color,
    val positiveContainer: Color,
    val negativeText: Color,
    val negativeContainer: Color,
    val pendingText: Color,
    val pendingContainer: Color,
    val hairlineBorder: Color,
    val heroStart: Color,
    val heroEnd: Color,
    val heroAccent: Color,
    val mutedText: Color
)

private val LightLedgerColors = LedgerSemanticColors(
    positiveText = EmeraldPositive,
    positiveContainer = EmeraldSoftTint,
    negativeText = CrimsonNegative,
    negativeContainer = CrimsonSoftTint,
    pendingText = AmberPending,
    pendingContainer = AmberSoftTint,
    hairlineBorder = HairlineBorderLight,
    heroStart = DeepNavy,
    heroEnd = DeepNavyElevated,
    heroAccent = EmeraldVibrant,
    mutedText = InkMutedLight
)

private val DarkLedgerColors = LedgerSemanticColors(
    positiveText = EmeraldVibrant,
    positiveContainer = EmeraldDarkTint,
    negativeText = Color(0xFFF87171),
    negativeContainer = CrimsonDarkTint,
    pendingText = Color(0xFFFBBF24),
    pendingContainer = AmberDarkTint,
    hairlineBorder = HairlineBorderDark,
    heroStart = DeepNavyDarker,
    heroEnd = DeepNavyElevated,
    heroAccent = EmeraldVibrant,
    mutedText = InkSecondaryDark
)

val LocalLedgerColors = staticCompositionLocalOf { LightLedgerColors }

private val LightColorScheme = lightColorScheme(
    primary = EmeraldPrimary,
    onPrimary = Color.White,
    primaryContainer = EmeraldSoftTint,
    onPrimaryContainer = DeepNavy,
    secondary = DeepNavy,
    onSecondary = Color.White,
    secondaryContainer = SoftSurfaceVariantLight,
    onSecondaryContainer = DeepNavy,
    tertiary = EmeraldVibrant,
    onTertiary = Color.White,
    background = SlateCanvasLight,
    onBackground = InkPrimaryLight,
    surface = PureWhiteSurface,
    onSurface = InkPrimaryLight,
    surfaceVariant = SoftSurfaceVariantLight,
    onSurfaceVariant = InkSecondaryLight,
    outline = HairlineBorderLight,
    outlineVariant = HairlineBorderLight,
    error = CrimsonNegative,
    onError = Color.White,
    errorContainer = CrimsonSoftTint,
    onErrorContainer = CrimsonNegative
)

private val DarkColorScheme = darkColorScheme(
    primary = EmeraldVibrant,
    onPrimary = DeepNavyDarker,
    primaryContainer = EmeraldDarkTint,
    onPrimaryContainer = EmeraldSoftTint,
    secondary = Color(0xFF93C5FD),
    onSecondary = DeepNavyDarker,
    secondaryContainer = DarkSurfaceVariant,
    onSecondaryContainer = InkPrimaryDark,
    tertiary = EmeraldPrimary,
    onTertiary = Color.White,
    background = DarkCanvas,
    onBackground = InkPrimaryDark,
    surface = DarkSurface,
    onSurface = InkPrimaryDark,
    surfaceVariant = DarkSurfaceVariant,
    onSurfaceVariant = InkSecondaryDark,
    outline = HairlineBorderDark,
    outlineVariant = HairlineBorderDark,
    error = Color(0xFFF87171),
    onError = DeepNavyDarker,
    errorContainer = CrimsonDarkTint,
    onErrorContainer = Color(0xFFFCA5A5)
)

val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(8.dp),
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = RoundedCornerShape(24.dp)
)

object LedgerTheme {
    val colors: LedgerSemanticColors
        @Composable get() = LocalLedgerColors.current
}

@Composable
fun HouseLedgerTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    val semanticColors = if (darkTheme) DarkLedgerColors else LightLedgerColors

    CompositionLocalProvider(LocalLedgerColors provides semanticColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = AppTypography,
            shapes = AppShapes,
            content = content
        )
    }
}
