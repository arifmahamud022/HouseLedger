import 'package:flutter/material.dart';
import '../theme/app_theme.dart';
import 'app_buttons.dart';
import 'app_cards.dart';

/// Centered loading indicator with calm fintech typography.
class LoadingStateView extends StatelessWidget {
  const LoadingStateView({
    super.key,
    this.message = 'Syncing household ledger…',
  });

  final String message;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(
              color: theme.colorScheme.primary,
              strokeWidth: 2.5,
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              message,
              style: theme.textTheme.bodySmall,
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}

/// Subtle pulsing skeleton placeholder for ledger rows and KPI panels.
class SkeletonBox extends StatefulWidget {
  const SkeletonBox({
    super.key,
    this.width = double.infinity,
    required this.height,
    this.borderRadius = AppRadius.sm,
  });

  final double width;
  final double height;
  final double borderRadius;

  @override
  State<SkeletonBox> createState() => _SkeletonBoxState();
}

class _SkeletonBoxState extends State<SkeletonBox> with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1100),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final baseColor = context.semanticColors.surfaceSubtle;
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) {
        final alpha = 0.45 + (_controller.value * 0.45);
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            color: baseColor.withValues(alpha: alpha),
            borderRadius: BorderRadius.circular(widget.borderRadius),
          ),
        );
      },
    );
  }
}

/// Reusable skeleton screen for initial dashboard and ledger fetches.
class DashboardSkeletonView extends StatelessWidget {
  const DashboardSkeletonView({super.key});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(AppSpacing.md),
      physics: const NeverScrollableScrollPhysics(),
      children: const [
        SkeletonBox(height: 156, borderRadius: AppRadius.xl),
        SizedBox(height: AppSpacing.lg),
        Row(
          children: [
            Expanded(child: SkeletonBox(height: 84, borderRadius: AppRadius.lg)),
            SizedBox(width: AppSpacing.sm),
            Expanded(child: SkeletonBox(height: 84, borderRadius: AppRadius.lg)),
          ],
        ),
        SizedBox(height: AppSpacing.lg),
        SkeletonBox(width: 140, height: 18),
        SizedBox(height: AppSpacing.sm),
        SkeletonBox(height: 68, borderRadius: AppRadius.lg),
        SizedBox(height: AppSpacing.xs),
        SkeletonBox(height: 68, borderRadius: AppRadius.lg),
        SizedBox(height: AppSpacing.xs),
        SkeletonBox(height: 68, borderRadius: AppRadius.lg),
      ],
    );
  }
}

/// Clean empty-state panel with icon, title, subtitle, and optional CTA.
class EmptyStateView extends StatelessWidget {
  const EmptyStateView({
    super.key,
    required this.title,
    required this.subtitle,
    this.icon = Icons.inbox_rounded,
    this.actionLabel,
    this.onAction,
  });

  final String title;
  final String subtitle;
  final IconData icon;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return AppSurfaceCard(
      padding: const EdgeInsets.all(AppSpacing.xl),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              color: semantic.surfaceSubtle,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: theme.colorScheme.onSurfaceVariant, size: 26),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            title,
            style: theme.textTheme.titleMedium,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppSpacing.xxs),
          Text(
            subtitle,
            style: theme.textTheme.bodySmall,
            textAlign: TextAlign.center,
          ),
          if (actionLabel != null && onAction != null) ...[
            const SizedBox(height: AppSpacing.md),
            AppSecondaryButton(
              label: actionLabel!,
              onPressed: onAction,
              fullWidth: false,
            ),
          ],
        ],
      ),
    );
  }
}

/// Centered error state panel with optional retry action.
class ErrorStateView extends StatelessWidget {
  const ErrorStateView({
    super.key,
    required this.message,
    this.title = 'Something went wrong',
    this.onRetry,
  });

  final String message;
  final String title;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: EmptyStateView(
          icon: Icons.error_outline_rounded,
          title: title,
          subtitle: message,
          actionLabel: onRetry != null ? 'Retry' : null,
          onAction: onRetry,
        ),
      ),
    );
  }
}

enum AppBannerTone { info, success, warning, error }

/// Inline contextual notice banner (e.g., mandatory password change or validation summary).
class AppInlineBanner extends StatelessWidget {
  const AppInlineBanner({
    super.key,
    required this.message,
    this.tone = AppBannerTone.info,
    this.title,
    this.icon,
  });

  final String message;
  final AppBannerTone tone;
  final String? title;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final colorScheme = Theme.of(context).colorScheme;

    final (Color bg, Color fg, IconData defaultIcon) = switch (tone) {
      AppBannerTone.success => (
          semantic.positiveTint,
          semantic.positiveText,
          Icons.check_circle_outline_rounded,
        ),
      AppBannerTone.warning => (
          semantic.pendingTint,
          semantic.pendingText,
          Icons.info_outline_rounded,
        ),
      AppBannerTone.error => (
          semantic.negativeTint,
          semantic.negativeText,
          Icons.error_outline_rounded,
        ),
      AppBannerTone.info => (
          semantic.surfaceSubtle,
          colorScheme.onSurface,
          Icons.info_outline_rounded,
        ),
    };

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: fg.withValues(alpha: 0.22)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon ?? defaultIcon, size: 18, color: fg),
          const SizedBox(width: AppSpacing.xs),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (title != null) ...[
                  Text(
                    title!,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(color: fg),
                  ),
                  const SizedBox(height: 2),
                ],
                Text(
                  message,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(color: fg),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
