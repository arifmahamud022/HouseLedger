import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Screen 20 — Notifications & Household Activity Screen
///
/// Combines two real-time backend feeds:
/// 1. Notifications (`GET /notifications`): transaction updates, approval updates,
///    combine/uncombine notices, member updates, and household setting changes with
///    category filtering, unread tracking, and full deep-link navigation.
/// 2. Household Activity (`GET /household/audit-logs`): append-only backend audit trail
///    of all important household actions.
class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  static const int _pageSize = 50;

  String _activeTab = 'NOTIFICATIONS'; // 'NOTIFICATIONS' | 'ACTIVITY'
  String _categoryFilter = 'ALL'; // 'ALL' | 'TRANSACTIONS' | 'APPROVALS' | 'COMBINED' | 'HOUSEHOLD'
  bool _markingAll = false;

  List<NotificationModel>? _notifications;
  int _unreadCount = 0;
  int _notifPage = 1;
  bool _notifHasMore = false;
  int _notifTotal = 0;
  bool _notifLoading = true;
  bool _notifLoadingMore = false;
  String? _notifError;

  List<AuditLogModel>? _auditLogs;
  int _auditPage = 1;
  bool _auditHasMore = false;
  int _auditTotal = 0;
  bool _auditLoading = false;
  bool _auditLoadingMore = false;
  String? _auditError;

  @override
  void initState() {
    super.initState();
    _loadNotifications();
  }

  Future<void> _loadNotifications() async {
    setState(() {
      _notifLoading = true;
      _notifLoadingMore = false;
      _notifPage = 1;
      _notifError = null;
    });
    try {
      final result = await ref.read(repositoryProvider).fetchNotificationsPage(
            page: 1,
            limit: _pageSize,
          );
      if (mounted) {
        setState(() {
          _notifications = result.items;
          _unreadCount = result.unreadCount;
          _notifPage = result.meta.page;
          _notifHasMore = result.meta.hasNextPage;
          _notifTotal = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _notifError = e.toString());
    } finally {
      if (mounted) setState(() => _notifLoading = false);
    }
  }

  Future<void> _loadMoreNotifications() async {
    if (_notifLoading || _notifLoadingMore || !_notifHasMore) return;
    setState(() => _notifLoadingMore = true);
    try {
      final result = await ref.read(repositoryProvider).fetchNotificationsPage(
            page: _notifPage + 1,
            limit: _pageSize,
          );
      if (mounted) {
        final existing = _notifications ?? const <NotificationModel>[];
        final seenIds = existing.map((n) => n.id).toSet();
        setState(() {
          _notifications = [
            ...existing,
            ...result.items.where((n) => !seenIds.contains(n.id)),
          ];
          _unreadCount = result.unreadCount;
          _notifPage = result.meta.page;
          _notifHasMore = result.meta.hasNextPage;
          _notifTotal = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not load more notifications: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _notifLoadingMore = false);
    }
  }

  Future<void> _loadAuditLogs() async {
    setState(() {
      _auditLoading = true;
      _auditLoadingMore = false;
      _auditPage = 1;
      _auditError = null;
    });
    try {
      final result = await ref.read(repositoryProvider).fetchAuditLogsPage(
            page: 1,
            limit: _pageSize,
          );
      if (mounted) {
        setState(() {
          _auditLogs = result.items;
          _auditPage = result.meta.page;
          _auditHasMore = result.meta.hasNextPage;
          _auditTotal = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _auditError = e.toString());
    } finally {
      if (mounted) setState(() => _auditLoading = false);
    }
  }

  Future<void> _loadMoreAuditLogs() async {
    if (_auditLoading || _auditLoadingMore || !_auditHasMore) return;
    setState(() => _auditLoadingMore = true);
    try {
      final result = await ref.read(repositoryProvider).fetchAuditLogsPage(
            page: _auditPage + 1,
            limit: _pageSize,
          );
      if (mounted) {
        final existing = _auditLogs ?? const <AuditLogModel>[];
        final seenIds = existing.map((l) => l.id).toSet();
        setState(() {
          _auditLogs = [
            ...existing,
            ...result.items.where((l) => !seenIds.contains(l.id)),
          ];
          _auditPage = result.meta.page;
          _auditHasMore = result.meta.hasNextPage;
          _auditTotal = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not load more activity logs: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _auditLoadingMore = false);
    }
  }

  bool _matchesCategory(NotificationModel n) {
    switch (_categoryFilter) {
      case 'TRANSACTIONS':
        return n.referenceType == 'TRANSACTION' ||
            n.type == 'DEPOSIT_CREATED' ||
            n.type == 'EXPENSE_CREATED';
      case 'APPROVALS':
        return n.referenceType == 'APPROVAL_REQUEST' || n.type.startsWith('REQUEST_');
      case 'COMBINED':
        return n.referenceType == 'COMBINED_GROUP' ||
            n.type == 'MEMBERS_COMBINED' ||
            n.type == 'MEMBERS_UNCOMBINED';
      case 'HOUSEHOLD':
        return n.referenceType == 'MEMBER' ||
            n.referenceType == 'HOUSEHOLD' ||
            n.type.startsWith('MEMBER_') ||
            n.type == 'HOUSEHOLD_SETTINGS_UPDATED';
      default:
        return true;
    }
  }

  Future<void> _handleNotificationTap(NotificationModel n) async {
    if (!n.isRead && n.id.isNotEmpty) {
      try {
        await ref.read(repositoryProvider).markNotificationRead(n.id);
        ref.invalidate(notificationsProvider);
        ref.invalidate(dashboardProvider);
        await _loadNotifications();
      } catch (_) {}
    }

    if (!mounted) return;
    _navigateToReference(n.referenceType, n.referenceId);
  }

  void _navigateToReference(String referenceType, String referenceId) {
    final isAdmin = ref.read(authControllerProvider).isAdmin;
    if (referenceType == 'TRANSACTION' && referenceId.isNotEmpty) {
      context.push(AppRoutes.transactionDetails(referenceId));
    } else if (referenceType == 'APPROVAL_REQUEST' && referenceId.isNotEmpty) {
      context.push(AppRoutes.approvalDetails(referenceId));
    } else if (referenceType == 'COMBINED_GROUP' && referenceId.isNotEmpty) {
      context.push(AppRoutes.combinedGroupDashboard(referenceId));
    } else if (referenceType == 'MEMBER' && referenceId.isNotEmpty) {
      context.push(AppRoutes.memberDashboard(referenceId));
    } else if (referenceType == 'HOUSEHOLD') {
      context.push(isAdmin ? AppRoutes.householdSettings : AppRoutes.dashboard);
    }
  }

  Future<void> _markAllRead() async {
    if (_markingAll) return;
    setState(() => _markingAll = true);
    try {
      await ref.read(repositoryProvider).markAllNotificationsRead();
      ref.invalidate(notificationsProvider);
      ref.invalidate(dashboardProvider);
      await _loadNotifications();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('All notifications marked as read.')),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Unable to mark notifications as read.')),
        );
      }
    } finally {
      if (mounted) setState(() => _markingAll = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Keep paginated feeds synchronized when Socket.IO events invalidate providers
    ref.listen(notificationsProvider, (_, __) => _loadNotifications());
    ref.listen(auditLogsProvider, (_, __) {
      if (_auditLogs != null) _loadAuditLogs();
    });

    final unreadCount = _unreadCount;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications & Activity'),
        actions: [
          if (_activeTab == 'NOTIFICATIONS' && unreadCount > 0)
            AppTextActionButton(
              key: const Key('notifications_mark_all_read_button'),
              label: _markingAll ? 'Updating…' : 'Mark All Read',
              onPressed: _markingAll ? null : _markAllRead,
            ),
        ],
      ),
      body: Column(
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            padding: Responsive.screenPadding(context, vertical: AppSpacing.xs),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SegmentedButton<String>(
                  key: const Key('notifications_activity_tab_switcher'),
                  segments: [
                    ButtonSegment(
                      value: 'NOTIFICATIONS',
                      icon: const Icon(Icons.notifications_outlined, size: 16),
                      label: Text(
                        unreadCount > 0 ? 'Notifications ($unreadCount)' : 'Notifications',
                      ),
                    ),
                    const ButtonSegment(
                      value: 'ACTIVITY',
                      icon: Icon(Icons.history_rounded, size: 16),
                      label: Text('Activity Log'),
                    ),
                  ],
                  selected: {_activeTab},
                  onSelectionChanged: (set) {
                    final nextTab = set.first;
                    setState(() => _activeTab = nextTab);
                    if (nextTab == 'ACTIVITY' && _auditLogs == null && !_auditLoading) {
                      _loadAuditLogs();
                    }
                  },
                ),
                if (_activeTab == 'NOTIFICATIONS') ...[
                  const SizedBox(height: AppSpacing.xs),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final entry in const [
                          ('ALL', 'All'),
                          ('TRANSACTIONS', 'Transactions'),
                          ('APPROVALS', 'Approvals'),
                          ('COMBINED', 'Combined Groups'),
                          ('HOUSEHOLD', 'Members & Household'),
                        ]) ...[
                          FilterChip(
                            key: Key('notif_filter_${entry.$1.toLowerCase()}'),
                            label: Text(entry.$2),
                            selected: _categoryFilter == entry.$1,
                            onSelected: (_) => setState(() => _categoryFilter = entry.$1),
                          ),
                          const SizedBox(width: AppSpacing.xs),
                        ],
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
          Expanded(
            child: _activeTab == 'NOTIFICATIONS'
                ? _buildNotificationsFeed()
                : _buildActivityFeed(),
          ),
        ],
      ),
    );
  }

  Widget _buildNotificationsFeed() {
    if (_notifLoading && _notifications == null) {
      return const LoadingStateView(message: 'Loading notifications…');
    }
    if (_notifError != null && _notifications == null) {
      return ErrorStateView(
        message: _notifError!,
        onRetry: _loadNotifications,
      );
    }

    final allItems = _notifications ?? const <NotificationModel>[];
    final filtered = allItems.where(_matchesCategory).toList(growable: false);
    if (filtered.isEmpty) {
      return Center(
        child: ResponsiveContentContainer(
          maxWidth: Responsive.maxFormWidth,
          padding: Responsive.screenPadding(context),
          child: EmptyStateView(
            icon: Icons.notifications_none_rounded,
            title: _categoryFilter == 'ALL' ? 'All caught up' : 'No matching alerts',
            subtitle: _categoryFilter == 'ALL'
                ? 'Transaction updates, approval decisions, and combine/uncombine alerts will appear here.'
                : 'Try selecting another category to view all household notifications.',
            actionLabel: _categoryFilter == 'ALL' ? null : 'Show All',
            onAction: _categoryFilter == 'ALL'
                ? null
                : () => setState(() => _categoryFilter = 'ALL'),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _loadNotifications,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: Responsive.screenPadding(context, vertical: AppSpacing.xs).copyWith(bottom: 96),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            child: Column(
              children: [
                AppSurfaceCard(
                  child: Column(
                    children: [
                      for (var i = 0; i < filtered.length; i++) ...[
                        _NotificationTile(
                          notification: filtered[i],
                          onTap: () => _handleNotificationTap(filtered[i]),
                        ),
                        if (i < filtered.length - 1) const Divider(indent: 16, endIndent: 16),
                      ],
                    ],
                  ),
                ),
                if (_notifHasMore) ...[
                  const SizedBox(height: AppSpacing.md),
                  Center(
                    child: OutlinedButton.icon(
                      key: const Key('notifications_load_more_button'),
                      onPressed: _notifLoadingMore ? null : _loadMoreNotifications,
                      icon: _notifLoadingMore
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.expand_more_rounded),
                      label: Text(
                        _notifLoadingMore
                            ? 'Loading more…'
                            : 'Load More (${allItems.length} of $_notifTotal)',
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildActivityFeed() {
    if (_auditLoading && _auditLogs == null) {
      return const LoadingStateView(message: 'Loading household activity…');
    }
    if (_auditError != null && _auditLogs == null) {
      return ErrorStateView(
        message: _auditError!,
        onRetry: _loadAuditLogs,
      );
    }

    final logs = _auditLogs ?? const <AuditLogModel>[];
    if (logs.isEmpty) {
      return Center(
        child: ResponsiveContentContainer(
          maxWidth: Responsive.maxFormWidth,
          padding: Responsive.screenPadding(context),
          child: const EmptyStateView(
            icon: Icons.history_rounded,
            title: 'No household activity yet',
            subtitle: 'Deposits, expenses, approvals, and member updates are logged here permanently.',
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _loadAuditLogs,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: Responsive.screenPadding(context, vertical: AppSpacing.xs).copyWith(bottom: 96),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            child: Column(
              children: [
                AppSurfaceCard(
                  child: Column(
                    children: [
                      for (var i = 0; i < logs.length; i++) ...[
                        _AuditLogTile(
                          log: logs[i],
                          onTap: () => _navigateToReference(logs[i].targetType, logs[i].targetId),
                        ),
                        if (i < logs.length - 1) const Divider(indent: 16, endIndent: 16),
                      ],
                    ],
                  ),
                ),
                if (_auditHasMore) ...[
                  const SizedBox(height: AppSpacing.md),
                  Center(
                    child: OutlinedButton.icon(
                      key: const Key('audit_logs_load_more_button'),
                      onPressed: _auditLoadingMore ? null : _loadMoreAuditLogs,
                      icon: _auditLoadingMore
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.expand_more_rounded),
                      label: Text(
                        _auditLoadingMore
                            ? 'Loading more…'
                            : 'Load More (${logs.length} of $_auditTotal)',
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _NotificationTile extends StatelessWidget {
  const _NotificationTile({
    required this.notification,
    required this.onTap,
  });

  final NotificationModel notification;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    final (IconData icon, Color accentBg, Color accentFg) = switch (notification.referenceType) {
      'APPROVAL_REQUEST' => (
          Icons.fact_check_outlined,
          semantic.pendingTint,
          semantic.pendingText,
        ),
      'COMBINED_GROUP' => (
          Icons.groups_2_outlined,
          semantic.positiveTint,
          semantic.positiveText,
        ),
      'MEMBER' => (
          Icons.person_outline_rounded,
          semantic.surfaceSubtle,
          colorScheme.primary,
        ),
      'HOUSEHOLD' => (
          Icons.home_outlined,
          semantic.surfaceSubtle,
          colorScheme.onSurface,
        ),
      _ => (
          notification.type == 'DEPOSIT_CREATED'
              ? Icons.arrow_downward_rounded
              : Icons.receipt_long_outlined,
          notification.type == 'DEPOSIT_CREATED'
              ? semantic.positiveTint
              : semantic.surfaceSubtle,
          notification.type == 'DEPOSIT_CREATED'
              ? semantic.positiveText
              : colorScheme.onSurface,
        ),
    };

    final timeLabel = CurrencyFormatter.formatDisplayDateTime(notification.createdAt);

    return InkWell(
      key: Key('notification_tile_${notification.id}'),
      onTap: onTap,
      child: Container(
        color: notification.isRead
            ? null
            : semantic.positiveTint.withValues(alpha: 0.35),
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: AppSpacing.sm),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: notification.isRead ? semantic.surfaceSubtle : accentBg,
                shape: BoxShape.circle,
              ),
              child: Icon(
                icon,
                color: notification.isRead ? colorScheme.onSurfaceVariant : accentFg,
                size: 19,
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          notification.title,
                          style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight:
                                notification.isRead ? FontWeight.w500 : FontWeight.w700,
                          ),
                        ),
                      ),
                      if (!notification.isRead) ...[
                        const SizedBox(width: 6),
                        Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: colorScheme.primary,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    notification.message,
                    style: theme.textTheme.bodySmall,
                  ),
                  if (notification.actorName.isNotEmpty || timeLabel.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      [
                        if (notification.actorName.isNotEmpty) notification.actorName,
                        if (timeLabel.isNotEmpty) timeLabel,
                      ].join(' · '),
                      style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _AuditLogTile extends StatelessWidget {
  const _AuditLogTile({
    required this.log,
    required this.onTap,
  });

  final AuditLogModel log;
  final VoidCallback onTap;

  String _formatActionLabel(String action) {
    return action
        .split('_')
        .where((s) => s.isNotEmpty)
        .map((w) => '${w[0]}${w.substring(1).toLowerCase()}')
        .join(' ');
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;
    final timeLabel = CurrencyFormatter.formatDisplayDateTime(log.createdAt);

    return ListTile(
      key: Key('audit_log_tile_${log.id}'),
      onTap: onTap,
      leading: Container(
        width: 36,
        height: 36,
        decoration: BoxDecoration(
          color: semantic.surfaceSubtle,
          shape: BoxShape.circle,
        ),
        child: Icon(
          Icons.history_edu_outlined,
          size: 18,
          color: colorScheme.onSurfaceVariant,
        ),
      ),
      title: Text(log.summary, style: theme.textTheme.bodyMedium),
      subtitle: Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Wrap(
          spacing: 6,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            StatusPill(
              label: _formatActionLabel(log.action),
              backgroundColor: semantic.surfaceSubtle,
              foregroundColor: colorScheme.onSurfaceVariant,
            ),
            Text(
              '${log.actorName}${timeLabel.isNotEmpty ? ' · $timeLabel' : ''}',
              style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}
