import 'package:flutter/material.dart';
import '../theme/app_spacing.dart';

/// Material 3 window width size classes for adaptive layouts across phones, foldables, and tablets.
enum ScreenSizeClass {
  compact,
  medium,
  expanded,
}

/// Responsive layout breakpoints and adaptive spacing helpers.
class Responsive {
  const Responsive._();

  static const double mediumBreakpoint = 600;
  static const double expandedBreakpoint = 840;

  static const double maxFormWidth = 520;
  static const double maxDashboardWidth = 960;
  static const double maxListWidth = 760;

  static ScreenSizeClass sizeClassForWidth(double width) {
    if (width >= expandedBreakpoint) return ScreenSizeClass.expanded;
    if (width >= mediumBreakpoint) return ScreenSizeClass.medium;
    return ScreenSizeClass.compact;
  }

  static ScreenSizeClass of(BuildContext context) {
    return sizeClassForWidth(MediaQuery.sizeOf(context).width);
  }

  static double horizontalPadding(BuildContext context) {
    switch (of(context)) {
      case ScreenSizeClass.compact:
        return AppSpacing.md;
      case ScreenSizeClass.medium:
        return AppSpacing.xl;
      case ScreenSizeClass.expanded:
        return AppSpacing.xxl;
    }
  }

  static EdgeInsets screenPadding(BuildContext context, {double vertical = AppSpacing.md}) {
    final horizontal = horizontalPadding(context);
    return EdgeInsets.symmetric(horizontal: horizontal, vertical: vertical);
  }

  static int gridColumnCount(BuildContext context, {int compact = 1, int medium = 2, int expanded = 3}) {
    switch (of(context)) {
      case ScreenSizeClass.compact:
        return compact;
      case ScreenSizeClass.medium:
        return medium;
      case ScreenSizeClass.expanded:
        return expanded;
    }
  }
}

extension ResponsiveContextX on BuildContext {
  ScreenSizeClass get screenSize => Responsive.of(this);
  bool get isCompact => screenSize == ScreenSizeClass.compact;
  bool get isMedium => screenSize == ScreenSizeClass.medium;
  bool get isExpanded => screenSize == ScreenSizeClass.expanded;
  bool get useNavigationRail => !isCompact;
}

/// Centers content horizontally and caps width on tablets/wide displays
/// so forms, cards, and ledgers stay crisp and scannable.
class ResponsiveContentContainer extends StatelessWidget {
  const ResponsiveContentContainer({
    super.key,
    required this.child,
    this.maxWidth = Responsive.maxDashboardWidth,
    this.padding,
    this.alignment = Alignment.topCenter,
  });

  final Widget child;
  final double maxWidth;
  final EdgeInsetsGeometry? padding;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: alignment,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: padding != null ? Padding(padding: padding!, child: child) : child,
      ),
    );
  }
}

/// Container-width-based responsive builder (safe for split-screen and foldables).
class ResponsiveLayoutBuilder extends StatelessWidget {
  const ResponsiveLayoutBuilder({
    super.key,
    required this.compact,
    this.medium,
    this.expanded,
  });

  final WidgetBuilder compact;
  final WidgetBuilder? medium;
  final WidgetBuilder? expanded;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final sizeClass = Responsive.sizeClassForWidth(constraints.maxWidth);
        switch (sizeClass) {
          case ScreenSizeClass.expanded:
            return (expanded ?? medium ?? compact)(context);
          case ScreenSizeClass.medium:
            return (medium ?? compact)(context);
          case ScreenSizeClass.compact:
            return compact(context);
        }
      },
    );
  }
}
