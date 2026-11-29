import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import '../utils/currency_formatter.dart';
import 'app_cards.dart';

export 'app_buttons.dart';
export 'app_cards.dart';
export 'app_feedback_views.dart';
export 'app_text_fields.dart';

/// Backward-compatible alias over [AppSurfaceCard] so existing feature screens adapt to Light & Dark themes.
class SurfaceGroup extends StatelessWidget {
  const SurfaceGroup({
    super.key,
    required this.child,
    this.padding = EdgeInsets.zero,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return AppSurfaceCard(padding: padding, onTap: onTap, child: child);
  }
}

class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    required this.backgroundColor,
    required this.foregroundColor,
  });

  final String label;
  final Color backgroundColor;
  final Color foregroundColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: foregroundColor,
        ),
      ),
    );
  }
}

class MemberAvatar extends StatelessWidget {
  const MemberAvatar({
    super.key,
    required this.name,
    this.colorIndex = 0,
    this.size = 40,
  });

  final String name;
  final int colorIndex;
  final double size;

  String get _initials {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.length >= 2) return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
    if (parts.length == 1) return parts[0].substring(0, parts[0].length >= 2 ? 2 : 1).toUpperCase();
    return 'HM';
  }

  @override
  Widget build(BuildContext context) {
    final color = AppColors.avatarPalette[colorIndex.abs() % AppColors.avatarPalette.length];
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
      alignment: Alignment.center,
      child: Text(
        _initials,
        style: TextStyle(
          color: Colors.white,
          fontWeight: FontWeight.w700,
          fontSize: size * 0.36,
        ),
      ),
    );
  }
}

class BalanceAmountText extends StatelessWidget {
  const BalanceAmountText({
    super.key,
    required this.amountPaisa,
    this.currencySymbol = '৳',
    this.showPlus = false,
    this.style,
  });

  final int amountPaisa;
  final String currencySymbol;
  final bool showPlus;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final colorScheme = Theme.of(context).colorScheme;
    final color = amountPaisa < 0
        ? semantic.negativeText
        : amountPaisa > 0
            ? semantic.positiveText
            : colorScheme.onSurface;
    return Text(
      CurrencyFormatter.formatBdt(amountPaisa, symbol: currencySymbol, showPlus: showPlus),
      style: (style ?? AppTypography.bodyAmount(color: color)).copyWith(color: color),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
  }
}

/// Restrained institutional fintech hero panel (solid Deep Navy surface, zero unnecessary gradients).
class HeroBalanceCard extends StatelessWidget {
  const HeroBalanceCard({
    super.key,
    required this.totalBalancePaisa,
    required this.totalDepositsPaisa,
    required this.totalExpensesPaisa,
    required this.activeMembersCount,
    this.currencySymbol = '৳',
  });

  final int totalBalancePaisa;
  final int totalDepositsPaisa;
  final int totalExpensesPaisa;
  final int activeMembersCount;
  final String currencySymbol;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.lg),
      decoration: BoxDecoration(
        color: semantic.heroSurface,
        borderRadius: BorderRadius.circular(AppRadius.xl),
        border: Border.all(color: semantic.heroBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: const BoxDecoration(
                      color: AppColors.emeraldVibrant,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Text(
                    'Total Household Balance',
                    style: TextStyle(
                      color: Colors.white.withValues(alpha: 0.8),
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
              StatusPill(
                label: '$activeMembersCount Active',
                backgroundColor: Colors.white.withValues(alpha: 0.14),
                foregroundColor: Colors.white,
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            CurrencyFormatter.formatBdt(totalBalancePaisa, symbol: currencySymbol),
            style: AppTypography.displayAmount(
              color: totalBalancePaisa < 0 ? const Color(0xFFFCA5A5) : Colors.white,
            ),
          ),
          const SizedBox(height: 18),
          Divider(color: Colors.white.withValues(alpha: 0.14)),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Total Deposits',
                      style: TextStyle(color: Colors.white.withValues(alpha: 0.7), fontSize: 12),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      CurrencyFormatter.formatBdt(totalDepositsPaisa, symbol: currencySymbol),
                      style: AppTypography.titleAmount(color: const Color(0xFF6EE7B7)),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Total Expenses',
                      style: TextStyle(color: Colors.white.withValues(alpha: 0.7), fontSize: 12),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      CurrencyFormatter.formatBdt(totalExpensesPaisa, symbol: currencySymbol),
                      style: AppTypography.titleAmount(color: Colors.white),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class MonthlyTrendBarChart extends StatelessWidget {
  const MonthlyTrendBarChart({
    super.key,
    required this.points,
    this.currencySymbol = '৳',
  });

  final List<({String label, int expensesPaisa, int depositsPaisa})> points;
  final String currencySymbol;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    if (points.isEmpty) {
      return SizedBox(
        height: 120,
        child: Center(child: Text('No monthly data yet', style: theme.textTheme.bodySmall)),
      );
    }
    final maxExpense =
        points.fold<int>(100, (prev, p) => p.expensesPaisa > prev ? p.expensesPaisa : prev);
    return SizedBox(
      height: 170,
      child: BarChart(
        BarChartData(
          maxY: (maxExpense / 100.0) * 1.15,
          borderData: FlBorderData(show: false),
          gridData: FlGridData(
            show: true,
            drawVerticalLine: false,
            getDrawingHorizontalLine: (_) => FlLine(
              color: semantic.borderHairline,
              strokeWidth: 1,
              dashArray: const [6, 6],
            ),
          ),
          titlesData: FlTitlesData(
            topTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
            rightTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
            leftTitles: const AxisTitles(sideTitles: SideTitles(showTitles: false)),
            bottomTitles: AxisTitles(
              sideTitles: SideTitles(
                showTitles: true,
                getTitlesWidget: (value, _) {
                  final idx = value.toInt();
                  if (idx < 0 || idx >= points.length) return const SizedBox.shrink();
                  return Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      points[idx].label,
                      style: theme.textTheme.labelSmall,
                    ),
                  );
                },
              ),
            ),
          ),
          barGroups: List.generate(points.length, (idx) {
            final isLast = idx == points.length - 1;
            return BarChartGroupData(
              x: idx,
              barRods: [
                BarChartRodData(
                  toY: points[idx].expensesPaisa / 100.0,
                  width: 20,
                  color: isLast ? theme.colorScheme.primary : semantic.surfaceSubtle,
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(6)),
                ),
              ],
            );
          }),
        ),
      ),
    );
  }
}
