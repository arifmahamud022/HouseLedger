import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

export 'approval_request_form_screens.dart';

/// Helper enforcing peer governance eligibility client-side in addition to server-side authority:
/// - Only PENDING requests can be decided.
/// - Requester cannot approve or reject their own request.
/// - Original transaction creator cannot approve or reject a request on their transaction.
bool _canCurrentUserDecide(ApprovalRequestModel req, String currentUserId) {
  if (!req.isPending || !req.canViewerDecide) return false;
  if (currentUserId.isNotEmpty && currentUserId == req.requesterUserId) return false;
  if (currentUserId.isNotEmpty && currentUserId == req.originalCreatorUserId) return false;
  return true;
}

/// Screen 14 — Peer Approval Queue Screen (Pending & History Tabs)
class PendingApprovalRequestsScreen extends ConsumerStatefulWidget {
  const PendingApprovalRequestsScreen({super.key});

  @override
  ConsumerState<PendingApprovalRequestsScreen> createState() =>
      _PendingApprovalRequestsScreenState();
}

class _PendingApprovalRequestsScreenState extends ConsumerState<PendingApprovalRequestsScreen> {
  static const int _pageSize = 50;

  String _tab = 'PENDING';
  List<ApprovalRequestModel>? _requests;
  int _currentPage = 1;
  bool _hasMore = false;
  int _totalCount = 0;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadingMore = false;
      _currentPage = 1;
      _error = null;
    });
    try {
      final result = await ref.read(repositoryProvider).fetchApprovalRequestsPage(
            page: 1,
            limit: _pageSize,
          );
      if (mounted) {
        setState(() {
          _requests = result.items;
          _currentPage = result.meta.page;
          _hasMore = result.meta.hasNextPage;
          _totalCount = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadMore() async {
    if (_loading || _loadingMore || !_hasMore) return;
    setState(() => _loadingMore = true);
    try {
      final result = await ref.read(repositoryProvider).fetchApprovalRequestsPage(
            page: _currentPage + 1,
            limit: _pageSize,
          );
      if (mounted) {
        final existing = _requests ?? const <ApprovalRequestModel>[];
        final seenIds = existing.map((r) => r.id).toSet();
        setState(() {
          _requests = [
            ...existing,
            ...result.items.where((r) => !seenIds.contains(r.id)),
          ];
          _currentPage = result.meta.page;
          _hasMore = result.meta.hasNextPage;
          _totalCount = result.meta.total;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not load more requests: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final currentUserId = auth.user?.id ?? '';
    final currency = auth.user?.household?.currencySymbol ?? '৳';

    // Real-time refresh when Socket.IO events invalidate approvalsProvider
    ref.listen(approvalsProvider, (_, __) => _load());

    final allRequests = _requests ?? const <ApprovalRequestModel>[];
    final pendingCount = allRequests.where((r) => r.isPending).length;
    final historyCount = allRequests.where((r) => !r.isPending).length;

    return Scaffold(
      appBar: AppBar(title: const Text('Peer Approvals')),
      body: Column(
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxListWidth,
            padding: Responsive.screenPadding(context, vertical: AppSpacing.xs),
            child: SegmentedButton<String>(
              key: const Key('approvals_tab_switcher'),
              segments: [
                ButtonSegment(
                  value: 'PENDING',
                  label: Text('Pending${pendingCount > 0 ? ' ($pendingCount)' : ''}'),
                ),
                ButtonSegment(
                  value: 'HISTORY',
                  label: Text('History${historyCount > 0 ? ' ($historyCount)' : ''}'),
                ),
              ],
              selected: {_tab},
              onSelectionChanged: (set) => setState(() => _tab = set.first),
            ),
          ),
          Expanded(
            child: _loading && _requests == null
                ? const LoadingStateView(message: 'Loading approval queue…')
                : _error != null && _requests == null
                    ? ErrorStateView(
                        message: _error!,
                        onRetry: _load,
                      )
                    : Builder(
                        builder: (context) {
                          final filtered = allRequests
                              .where((r) => _tab == 'PENDING' ? r.isPending : !r.isPending)
                              .toList(growable: false);

                          if (filtered.isEmpty) {
                            return Center(
                              child: ResponsiveContentContainer(
                                maxWidth: Responsive.maxFormWidth,
                                padding: Responsive.screenPadding(context),
                                child: EmptyStateView(
                                  icon: Icons.fact_check_outlined,
                                  title: _tab == 'PENDING'
                                      ? 'No pending approvals'
                                      : 'No resolved requests yet',
                                  subtitle: _tab == 'PENDING'
                                      ? 'All edit and deletion requests have been reviewed.'
                                      : 'Approved and rejected requests appear here with full reviewer audit logs.',
                                ),
                              ),
                            );
                          }

                          final showLoadMore = _hasMore;
                          final totalRows = filtered.length + (showLoadMore ? 1 : 0);

                          return RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.separated(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: Responsive.screenPadding(context, vertical: AppSpacing.xs)
                                  .copyWith(bottom: 96),
                              itemCount: totalRows,
                              separatorBuilder: (_, __) => const SizedBox(height: AppSpacing.sm),
                              itemBuilder: (context, idx) {
                                if (showLoadMore && idx == filtered.length) {
                                  return Center(
                                    child: OutlinedButton.icon(
                                      key: const Key('approvals_load_more_button'),
                                      onPressed: _loadingMore ? null : _loadMore,
                                      icon: _loadingMore
                                          ? const SizedBox(
                                              width: 16,
                                              height: 16,
                                              child: CircularProgressIndicator(strokeWidth: 2),
                                            )
                                          : const Icon(Icons.expand_more_rounded),
                                      label: Text(
                                        _loadingMore
                                            ? 'Loading more…'
                                            : 'Load More (${allRequests.length} of $_totalCount)',
                                      ),
                                    ),
                                  );
                                }
                                final req = filtered[idx];
                                return ResponsiveContentContainer(
                                  maxWidth: Responsive.maxListWidth,
                                  child: _ApprovalRequestCard(
                                    request: req,
                                    currentUserId: currentUserId,
                                    currencySymbol: currency,
                                    onTap: () => context.push(AppRoutes.approvalDetails(req.id)),
                                  ),
                                );
                              },
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

class _ApprovalRequestCard extends StatelessWidget {
  const _ApprovalRequestCard({
    required this.request,
    required this.currentUserId,
    required this.currencySymbol,
    required this.onTap,
  });

  final ApprovalRequestModel request;
  final String currentUserId;
  final String currencySymbol;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    final origTitle = (request.originalSnapshot['title'] ?? 'Transaction').toString();
    final origAmount = (request.originalSnapshot['amountPaisa'] as num?)?.toInt();
    final canDecide = _canCurrentUserDecide(request, currentUserId);

    final (Color statusBg, Color statusFg) = request.isPending
        ? (semantic.pendingTint, semantic.pendingText)
        : request.isApproved
            ? (semantic.positiveTint, semantic.positiveText)
            : (semantic.negativeTint, semantic.negativeText);

    return AppSurfaceCard(
      key: Key('approval_card_${request.id}'),
      padding: const EdgeInsets.all(AppSpacing.md),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: AppSpacing.xs,
            runSpacing: AppSpacing.xxs,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              StatusPill(
                label: request.requestType,
                backgroundColor: request.isEdit ? semantic.pendingTint : semantic.negativeTint,
                foregroundColor: request.isEdit ? semantic.pendingText : semantic.negativeText,
              ),
              StatusPill(
                label: request.status,
                backgroundColor: statusBg,
                foregroundColor: statusFg,
              ),
              if (request.isPending)
                StatusPill(
                  label: canDecide ? 'You Can Review' : 'Awaiting Peer',
                  backgroundColor:
                      canDecide ? semantic.positiveTint : semantic.surfaceSubtle,
                  foregroundColor:
                      canDecide ? semantic.positiveText : semantic.textMuted,
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  origTitle,
                  style: theme.textTheme.titleMedium,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (origAmount != null) ...[
                const SizedBox(width: AppSpacing.xs),
                Text(
                  CurrencyFormatter.formatBdt(origAmount, symbol: currencySymbol),
                  style: AppTypography.bodyAmount(color: colorScheme.onSurface),
                ),
              ],
            ],
          ),
          const SizedBox(height: 4),
          Text(
            'Requested by ${request.requesterName} · Original creator: ${request.originalCreatorName}',
            style: theme.textTheme.bodySmall,
          ),
          if (request.createdAt.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              'Submitted ${CurrencyFormatter.formatDisplayDateTime(request.createdAt)}',
              style: theme.textTheme.labelSmall?.copyWith(color: semantic.textMuted),
            ),
          ],
          const SizedBox(height: AppSpacing.xs),
          Text(
            request.reason,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.bodyMedium,
          ),
          if (!request.isPending && request.reviewerName.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.xs),
            const Divider(),
            const SizedBox(height: AppSpacing.xxs),
            Text(
              'Reviewed by ${request.reviewerName}'
              '${request.decidedAt.isNotEmpty ? ' · ${CurrencyFormatter.formatDisplayDateTime(request.decidedAt)}' : ''}',
              style: theme.textTheme.labelSmall?.copyWith(color: colorScheme.onSurfaceVariant),
            ),
          ],
        ],
      ),
    );
  }
}

/// Screen 15 — Approval Request Details & Peer Decision Screen
///
/// Reactively backed by `approvalDetailsProvider(requestId)` so Socket.IO
/// `approval:approved` / `approval:rejected` events immediately update the view.
/// Enforces single-processing, confirmation dialogs, and strict peer eligibility.
class RequestDetailsScreen extends ConsumerStatefulWidget {
  const RequestDetailsScreen({super.key, required this.requestId});

  final String requestId;

  @override
  ConsumerState<RequestDetailsScreen> createState() => _RequestDetailsScreenState();
}

class _RequestDetailsScreenState extends ConsumerState<RequestDetailsScreen> {
  final _noteCtrl = TextEditingController();
  bool _deciding = false;
  String? _actionError;

  @override
  void dispose() {
    _noteCtrl.dispose();
    super.dispose();
  }

  String _resolveMemberName(List<MemberModel> members, String memberId) {
    for (final m in members) {
      if (m.id == memberId) return m.displayName;
    }
    return memberId;
  }

  Future<void> _decide(ApprovalRequestModel req, {required bool approve}) async {
    if (_deciding || !req.isPending) return;

    final actionTitle = approve
        ? (req.isEdit ? 'Approve Edit Request?' : 'Approve Deletion / Reversal?')
        : 'Reject Request?';

    final actionBody = approve
        ? (req.isEdit
            ? 'Approving will immediately update the transaction and recalculate all affected household and member balances on the server. This action can only be processed once.'
            : 'Approving will immediately mark this transaction REVERSED, preserve it in audit history, and recalculate all affected household and member balances. This action can only be processed once.')
        : 'Rejecting will keep the original transaction completely unchanged and close this request permanently.';

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        key: const Key('approval_decision_confirm_dialog'),
        title: Text(actionTitle),
        content: Text(actionBody),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('approval_decision_confirm_button'),
            style: FilledButton.styleFrom(
              backgroundColor:
                  approve ? AppColors.emeraldPrimary : AppColors.crimsonNegative,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(approve ? 'Confirm Approve' : 'Confirm Reject'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() {
      _deciding = true;
      _actionError = null;
    });
    try {
      if (approve) {
        await ref.read(repositoryProvider).approveRequest(
              widget.requestId,
              decisionNote: _noteCtrl.text.trim(),
            );
      } else {
        await ref.read(repositoryProvider).rejectRequest(
              widget.requestId,
              decisionNote: _noteCtrl.text.trim(),
            );
      }

      // Invalidate all affected ledger and balance providers so UI stays authoritative
      ref.invalidate(approvalDetailsProvider(widget.requestId));
      ref.invalidate(approvalsProvider);
      if (req.transactionId.isNotEmpty) {
        ref.invalidate(transactionDetailsProvider(req.transactionId));
      }
      ref.invalidate(transactionsProvider);
      ref.invalidate(dashboardProvider);
      ref.invalidate(membersProvider);
      ref.invalidate(memberDetailsProvider);
      ref.invalidate(memberDashboardProvider);
      ref.invalidate(combinedGroupsProvider);
      ref.invalidate(combinedGroupDashboardProvider);
      ref.invalidate(notificationsProvider);

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              approve
                  ? 'Request approved and household balances recalculated.'
                  : 'Request rejected. Original transaction remains unchanged.',
            ),
          ),
        );
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _actionError = e.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _actionError = e.toString());
      }
    } finally {
      if (mounted) setState(() => _deciding = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final requestAsync = ref.watch(approvalDetailsProvider(widget.requestId));
    final membersAsync = ref.watch(membersProvider);
    final auth = ref.watch(authControllerProvider);
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final currentUserId = auth.user?.id ?? '';
    final members = membersAsync.valueOrNull ?? const <MemberModel>[];

    return Scaffold(
      appBar: AppBar(title: const Text('Approval Request Details')),
      body: requestAsync.when(
        loading: () => const LoadingStateView(message: 'Loading approval request…'),
        error: (err, _) => ErrorStateView(
          message: err.toString(),
          onRetry: () => ref.invalidate(approvalDetailsProvider(widget.requestId)),
        ),
        data: (req) => RefreshIndicator(
          onRefresh: () async {
            ref.invalidate(approvalDetailsProvider(widget.requestId));
            await ref.read(approvalDetailsProvider(widget.requestId).future);
          },
          child: _buildContent(context, req, members, currency, currentUserId),
        ),
      ),
    );
  }

  Widget _buildContent(
    BuildContext context,
    ApprovalRequestModel req,
    List<MemberModel> members,
    String currency,
    String currentUserId,
  ) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    final snap = req.originalSnapshot;
    final proposed = req.proposedChanges ?? const <String, dynamic>{};
    final origAmount = (snap['amountPaisa'] as num?)?.toInt() ?? 0;

    final isRequester = currentUserId.isNotEmpty && currentUserId == req.requesterUserId;
    final isOriginalCreator =
        currentUserId.isNotEmpty && currentUserId == req.originalCreatorUserId;
    final canDecide = _canCurrentUserDecide(req, currentUserId);

    final (Color statusBg, Color statusFg) = req.isPending
        ? (semantic.pendingTint, semantic.pendingText)
        : req.isApproved
            ? (semantic.positiveTint, semantic.positiveText)
            : (semantic.negativeTint, semantic.negativeText);

    final String ineligibilityExplanation = isRequester
        ? 'You submitted this request. Peer governance rules prohibit requesters from approving or rejecting their own requests.'
        : isOriginalCreator
            ? 'You are the original creator of this transaction. Peer governance rules prohibit the original creator from approving or rejecting edits or deletions on their own entry.'
            : (req.ineligibilityReason != null && req.ineligibilityReason!.isNotEmpty
                ? req.ineligibilityReason!
                : 'You are not eligible to review this request. Another authorized household member must process it.');

    final origPaidByName = (snap['paidByName'] ?? '').toString();
    final proposedPaidById = proposed['paidByMemberId']?.toString();
    final proposedPaidByLabel = (proposed['paidByName'] ?? '').toString();
    final proposedPaidByName = proposedPaidById != null && proposedPaidById.isNotEmpty
        ? (proposedPaidByLabel.isNotEmpty
            ? proposedPaidByLabel
            : _resolveMemberName(members, proposedPaidById))
        : null;

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: Responsive.screenPadding(context, vertical: AppSpacing.md).copyWith(bottom: 96),
      children: [
        ResponsiveContentContainer(
          maxWidth: Responsive.maxListWidth,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Request Header & Metadata
              AppSurfaceCard(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: AppSpacing.xs,
                      runSpacing: AppSpacing.xs,
                      children: [
                        StatusPill(
                          label: '${req.requestType} REQUEST',
                          backgroundColor:
                              req.isEdit ? semantic.pendingTint : semantic.negativeTint,
                          foregroundColor:
                              req.isEdit ? semantic.pendingText : semantic.negativeText,
                        ),
                        StatusPill(
                          label: req.status,
                          backgroundColor: statusBg,
                          foregroundColor: statusFg,
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      (snap['title'] ?? 'Transaction').toString(),
                      style: theme.textTheme.titleLarge,
                    ),
                    if (req.transactionId.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      AppTextActionButton(
                        key: const Key('approval_view_original_tx_button'),
                        label: 'View Original Transaction',
                        icon: Icons.receipt_long_outlined,
                        onPressed: () =>
                            context.push(AppRoutes.transactionDetails(req.transactionId)),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.xs),
                    const Divider(),
                    const SizedBox(height: AppSpacing.xs),
                    _MetaPair(label: 'Requested By', value: req.requesterName),
                    _MetaPair(label: 'Original Creator', value: req.originalCreatorName),
                    if (req.createdAt.isNotEmpty)
                      _MetaPair(
                        label: 'Submitted On',
                        value: CurrencyFormatter.formatDisplayDateTime(req.createdAt),
                      ),
                    _MetaPair(label: 'Current Status', value: req.status),
                    const SizedBox(height: AppSpacing.xs),
                    const Divider(),
                    const SizedBox(height: AppSpacing.xs),
                    Text('Submitted Reason', style: theme.textTheme.titleSmall),
                    const SizedBox(height: 4),
                    Text(req.reason, style: theme.textTheme.bodyMedium),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),

              // Original Snapshot & Proposed Diff
              AppSurfaceCard(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      req.isEdit
                          ? 'Original vs Proposed Changes'
                          : 'Transaction to be Reversed',
                      style: theme.textTheme.titleMedium,
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    _DiffRow(
                      label: 'Title',
                      originalValue: (snap['title'] ?? '—').toString(),
                      proposedValue:
                          proposed.containsKey('title') ? proposed['title'].toString() : null,
                    ),
                    _DiffRow(
                      label: 'Amount',
                      originalValue:
                          CurrencyFormatter.formatBdt(origAmount, symbol: currency),
                      proposedValue: proposed.containsKey('amountPaisa')
                          ? CurrencyFormatter.formatBdt(
                              (proposed['amountPaisa'] as num).toInt(),
                              symbol: currency,
                            )
                          : null,
                    ),
                    _DiffRow(
                      label: 'Effective Date',
                      originalValue: CurrencyFormatter.formatDisplayDate(
                        (snap['effectiveDate'] ?? '').toString(),
                      ),
                      proposedValue: proposed.containsKey('effectiveDate')
                          ? CurrencyFormatter.formatDisplayDate(
                              proposed['effectiveDate'].toString(),
                            )
                          : null,
                    ),
                    if (origPaidByName.isNotEmpty || proposedPaidByName != null)
                      _DiffRow(
                        label: 'Paid By',
                        originalValue: origPaidByName.isNotEmpty ? origPaidByName : '—',
                        proposedValue: proposedPaidByName,
                      ),
                    if (proposed.containsKey('description') ||
                        (snap['description'] ?? '').toString().isNotEmpty)
                      _DiffRow(
                        label: 'Description',
                        originalValue: (snap['description'] ?? '—').toString(),
                        proposedValue: proposed.containsKey('description')
                            ? proposed['description'].toString()
                            : null,
                      ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),

              // Decision Audit or Peer Decision Panel
              if (!req.isPending)
                AppSurfaceCard(
                  key: const Key('approval_decision_audit_card'),
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(
                            req.isApproved
                                ? Icons.check_circle_outline_rounded
                                : Icons.cancel_outlined,
                            color: req.isApproved
                                ? semantic.positiveText
                                : semantic.negativeText,
                            size: 20,
                          ),
                          const SizedBox(width: AppSpacing.xs),
                          Text('Decision Audit', style: theme.textTheme.titleMedium),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      _MetaPair(label: 'Decision Status', value: req.status),
                      _MetaPair(
                        label: 'Reviewed By',
                        value: req.reviewerName.isNotEmpty ? req.reviewerName : 'Member',
                      ),
                      if (req.decidedAt.isNotEmpty)
                        _MetaPair(
                          label: 'Decision Date',
                          value: CurrencyFormatter.formatDisplayDateTime(req.decidedAt),
                        ),
                      if (req.decisionNote.isNotEmpty)
                        _MetaPair(label: 'Decision Note', value: req.decisionNote),
                    ],
                  ),
                )
              else if (!canDecide)
                AppInlineBanner(
                  key: const Key('approval_ineligible_banner'),
                  tone: AppBannerTone.info,
                  icon: Icons.lock_outline_rounded,
                  title: 'Peer Governance Restriction',
                  message: ineligibilityExplanation,
                )
              else
                AppSurfaceCard(
                  key: const Key('approval_decision_panel'),
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Your Peer Decision', style: theme.textTheme.titleMedium),
                      const SizedBox(height: AppSpacing.xxs),
                      Text(
                        'Once approved or rejected, this request is finalized and cannot be processed again.',
                        style: theme.textTheme.bodySmall,
                      ),
                      if (_actionError != null) ...[
                        const SizedBox(height: AppSpacing.sm),
                        AppInlineBanner(
                          key: const Key('approval_action_error_banner'),
                          tone: AppBannerTone.error,
                          message: _actionError!,
                        ),
                      ],
                      const SizedBox(height: AppSpacing.sm),
                      AppTextField(
                        key: const Key('approval_decision_note_field'),
                        controller: _noteCtrl,
                        label: 'Decision Note (Optional)',
                        hintText: 'Add a short note for the household audit log',
                        maxLines: 2,
                        maxLength: 300,
                        enabled: !_deciding,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        children: [
                          Expanded(
                            child: AppDangerButton(
                              key: const Key('approval_reject_button'),
                              label: 'Reject',
                              icon: Icons.close_rounded,
                              outlined: true,
                              isLoading: _deciding,
                              onPressed: () => _decide(req, approve: false),
                            ),
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: AppPrimaryButton(
                              key: const Key('approval_approve_button'),
                              label: 'Approve',
                              icon: Icons.check_rounded,
                              isLoading: _deciding,
                              onPressed: () => _decide(req, approve: true),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _MetaPair extends StatelessWidget {
  const _MetaPair({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 132,
            child: Text(label, style: theme.textTheme.bodySmall),
          ),
          Expanded(
            child: Text(
              value,
              textAlign: TextAlign.end,
              style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w500),
            ),
          ),
        ],
      ),
    );
  }
}

class _DiffRow extends StatelessWidget {
  const _DiffRow({
    required this.label,
    required this.originalValue,
    this.proposedValue,
  });

  final String label;
  final String originalValue;
  final String? proposedValue;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;
    final changed = proposedValue != null && proposedValue != originalValue;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 112,
            child: Text(label, style: theme.textTheme.bodySmall),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  originalValue,
                  textAlign: TextAlign.end,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: changed ? semantic.textMuted : colorScheme.onSurface,
                    decoration: changed ? TextDecoration.lineThrough : null,
                  ),
                ),
                if (changed) ...[
                  const SizedBox(height: 2),
                  Text(
                    '→ $proposedValue',
                    textAlign: TextAlign.end,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                      color: semantic.positiveText,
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
