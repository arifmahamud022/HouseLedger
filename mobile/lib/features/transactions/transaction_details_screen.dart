import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../dashboard/dashboard_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Screen 11 — Transaction Details Screen
///
/// Displays the immutable backend transaction snapshot, original attribution
/// (Created By, Paid By / Credited Member / Transfer Parties), optional Combined Group
/// association (without ever replacing the original creator's identity), locked equal-share
/// snapshot for expenses, full peer approval history, and Edit/Delete request triggers.
class TransactionDetailsScreen extends ConsumerWidget {
  const TransactionDetailsScreen({super.key, required this.transactionId});

  final String transactionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detailsAsync = ref.watch(transactionDetailsProvider(transactionId));
    final combinedGroupsAsync = ref.watch(combinedGroupsProvider('ALL'));
    final currency =
        ref.watch(authControllerProvider).user?.household?.currencySymbol ?? '৳';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Transaction Details'),
      ),
      body: detailsAsync.when(
        loading: () => const LoadingStateView(message: 'Loading transaction snapshot…'),
        error: (err, _) => ErrorStateView(
          message: err.toString(),
          onRetry: () => ref.invalidate(transactionDetailsProvider(transactionId)),
        ),
        data: (details) {
          final groups = combinedGroupsAsync.valueOrNull ?? const <CombinedGroupModel>[];
          return RefreshIndicator(
            onRefresh: () async {
              ref.invalidate(transactionDetailsProvider(transactionId));
              ref.invalidate(combinedGroupsProvider('ALL'));
              await ref.read(transactionDetailsProvider(transactionId).future);
            },
            child: _TransactionDetailsBody(
              details: details,
              allCombinedGroups: groups,
              currencySymbol: currency,
              onChanged: () {
                ref.invalidate(transactionDetailsProvider(transactionId));
                ref.invalidate(transactionsProvider);
                ref.invalidate(approvalsProvider);
              },
            ),
          );
        },
      ),
    );
  }
}

class _TransactionDetailsBody extends StatelessWidget {
  const _TransactionDetailsBody({
    required this.details,
    required this.allCombinedGroups,
    required this.currencySymbol,
    required this.onChanged,
  });

  final ({TransactionModel transaction, List<ApprovalRequestModel> requests}) details;
  final List<CombinedGroupModel> allCombinedGroups;
  final String currencySymbol;
  final VoidCallback onChanged;

  CombinedGroupModel? _resolveRelatedCombinedGroup(TransactionModel tx) {
    final explicitGroupId = (tx.combinedGroupId != null && tx.combinedGroupId!.isNotEmpty)
        ? tx.combinedGroupId
        : (tx.payerCombinedGroupId != null && tx.payerCombinedGroupId!.isNotEmpty)
            ? tx.payerCombinedGroupId
            : null;
    if (explicitGroupId != null) {
      for (final g in allCombinedGroups) {
        if (g.id == explicitGroupId) return g;
      }
    }
    final memberCandidateId = tx.isDeposit
        ? tx.targetMemberId
        : tx.isBalanceTransfer
            ? tx.fromMemberId
            : tx.paidByMemberId;
    if (memberCandidateId.isEmpty) return null;
    for (final g in allCombinedGroups) {
      if (g.isActive && g.memberIds.contains(memberCandidateId)) {
        return g;
      }
    }
    return null;
  }

  ApprovalRequestModel? _findPendingRequest() {
    for (final r in details.requests) {
      if (r.isPending) return r;
    }
    return null;
  }

  String _formatTypeLabel(TransactionModel tx) {
    if (tx.isDeposit) return 'ADMIN DEPOSIT';
    if (tx.isBalanceTransfer) return 'SETTLEMENT TRANSFER';
    return 'EXPENSE';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;
    final tx = details.transaction;
    final pendingRequest = _findPendingRequest();
    final relatedGroup = _resolveRelatedCombinedGroup(tx);

    final (Color typeBg, Color typeFg) = tx.isDeposit
        ? (semantic.positiveTint, semantic.positiveText)
        : tx.isBalanceTransfer
            ? (semantic.pendingTint, semantic.pendingText)
            : (semantic.surfaceSubtle, colorScheme.onSurface);

    final formattedAmount = tx.isBalanceTransfer
        ? CurrencyFormatter.formatBdt(tx.amountPaisa, symbol: currencySymbol)
        : CurrencyFormatter.formatBdt(
            tx.isDeposit ? tx.amountPaisa : -tx.amountPaisa,
            symbol: currencySymbol,
            showPlus: tx.isDeposit,
          );

    final amountColor = tx.isReversed
        ? semantic.textMuted
        : tx.isDeposit
            ? semantic.positiveText
            : colorScheme.onSurface;

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: Responsive.screenPadding(context, vertical: AppSpacing.md).copyWith(bottom: 96),
      children: [
        ResponsiveContentContainer(
          maxWidth: Responsive.maxListWidth,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Main Transaction Summary Card
              AppSurfaceCard(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: AppSpacing.xs,
                      runSpacing: AppSpacing.xs,
                      children: [
                        StatusPill(
                          label: _formatTypeLabel(tx),
                          backgroundColor: typeBg,
                          foregroundColor: typeFg,
                        ),
                        StatusPill(
                          label: tx.status,
                          backgroundColor: tx.isReversed
                              ? semantic.negativeTint
                              : semantic.positiveTint,
                          foregroundColor: tx.isReversed
                              ? semantic.negativeText
                              : semantic.positiveText,
                        ),
                        if (tx.revisionCount > 0)
                          StatusPill(
                            label: 'Rev ${tx.revisionCount}',
                            backgroundColor: semantic.surfaceSubtle,
                            foregroundColor: colorScheme.onSurfaceVariant,
                          ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      tx.title,
                      style: theme.textTheme.titleLarge?.copyWith(
                        decoration: tx.isReversed ? TextDecoration.lineThrough : null,
                        color: tx.isReversed ? semantic.textMuted : colorScheme.onSurface,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xxs),
                    Text(
                      formattedAmount,
                      style: AppTypography.displayAmount(color: amountColor),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    const Divider(),
                    const SizedBox(height: AppSpacing.xs),
                    _DetailMetaRow(
                      label: 'Effective Date',
                      value: CurrencyFormatter.formatDisplayDate(tx.effectiveDate),
                    ),
                    if (tx.isDeposit)
                      _DetailMetaRow(
                        label: 'Credited Member',
                        value: tx.targetMemberName.isNotEmpty ? tx.targetMemberName : '—',
                      )
                    else if (tx.isBalanceTransfer) ...[
                      _DetailMetaRow(
                        label: 'Transferred From',
                        value: tx.fromMemberName.isNotEmpty ? tx.fromMemberName : '—',
                      ),
                      _DetailMetaRow(
                        label: 'Transferred To',
                        value: tx.toMemberName.isNotEmpty ? tx.toMemberName : '—',
                      ),
                    ] else ...[
                      _DetailMetaRow(
                        label: 'Paid By',
                        value: tx.paidByName.isNotEmpty ? tx.paidByName : '—',
                      ),
                      _DetailMetaRow(
                        label: 'Expense Payer Credit',
                        value: tx.isReversed
                            ? 'Reversed (0)'
                            : CurrencyFormatter.formatBdt(
                                tx.financialBreakdown?.payerCreditPaisa ??
                                    (tx.payerCreditPaisa > 0 ? tx.payerCreditPaisa : tx.amountPaisa),
                                symbol: currencySymbol,
                                showPlus: true,
                              ),
                      ),
                      if (tx.financialBreakdown?.payerCombinedGroupName != null &&
                          tx.financialBreakdown!.payerCombinedGroupName!.isNotEmpty)
                        _DetailMetaRow(
                          label: 'Credited Combined Group',
                          value: tx.financialBreakdown!.payerCombinedGroupName!,
                        ),
                    ],
                    _DetailMetaRow(
                      label: 'Created By',
                      value: tx.createdByName.isNotEmpty ? tx.createdByName : '—',
                    ),
                    if (tx.createdAt.isNotEmpty)
                      _DetailMetaRow(
                        label: 'Recorded On',
                        value: CurrencyFormatter.formatDisplayDateTime(tx.createdAt),
                      ),
                    if (tx.isReversed && tx.reversedAt.isNotEmpty)
                      _DetailMetaRow(
                        label: 'Reversed On',
                        value: CurrencyFormatter.formatDisplayDateTime(tx.reversedAt),
                      ),
                    if (tx.description.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.xs),
                      const Divider(),
                      const SizedBox(height: AppSpacing.xs),
                      Text('Description / Notes', style: theme.textTheme.labelMedium),
                      const SizedBox(height: 4),
                      Text(tx.description, style: theme.textTheme.bodyMedium),
                    ],
                  ],
                ),
              ),

              // Related Combined Group Association (Preserves Original Creator Identity)
              if (relatedGroup != null) ...[
                const SizedBox(height: AppSpacing.md),
                AppSurfaceCard(
                  key: const Key('tx_details_combined_group_card'),
                  padding: const EdgeInsets.all(AppSpacing.md),
                  onTap: () => context.push(AppRoutes.combinedGroupDashboard(relatedGroup.id)),
                  child: Row(
                    children: [
                      CombinedGroupAvatar(
                        members: relatedGroup.members,
                        fallbackName: relatedGroup.name,
                        size: 38,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              spacing: AppSpacing.xs,
                              runSpacing: 4,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Text(
                                  relatedGroup.name,
                                  style: theme.textTheme.titleSmall,
                                ),
                                StatusPill(
                                  label: relatedGroup.isActive
                                      ? 'Active Group'
                                      : 'Uncombined · Historical',
                                  backgroundColor: relatedGroup.isActive
                                      ? semantic.positiveTint
                                      : semantic.surfaceSubtle,
                                  foregroundColor: relatedGroup.isActive
                                      ? semantic.positiveText
                                      : colorScheme.onSurfaceVariant,
                                ),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text(
                              'Related Combined Group · Original creator (${tx.createdByName}) is preserved.',
                              style: theme.textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      Icon(
                        Icons.chevron_right_rounded,
                        color: colorScheme.onSurfaceVariant,
                      ),
                    ],
                  ),
                ),
              ],

              // Immutable Equal-Share & Net Impact Snapshot (Expenses Only)
              if (!tx.isDeposit && !tx.isBalanceTransfer && tx.shares.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.lg),
                AppSectionHeader(
                  title: 'Expense Payer Credit & Equal Shares',
                  subtitle:
                      'Payer credit (${tx.paidByName}) minus ${tx.shares.length} equal ${tx.shares.length == 1 ? 'share' : 'shares'} · Net household impact 0',
                ),
                const SizedBox(height: AppSpacing.xs),
                AppSurfaceCard(
                  child: Column(
                    children: [
                      if (tx.financialBreakdown != null &&
                          tx.financialBreakdown!.memberImpacts.isNotEmpty)
                        for (var i = 0; i < tx.financialBreakdown!.memberImpacts.length; i++) ...[
                          Builder(
                            builder: (_) {
                              final impact = tx.financialBreakdown!.memberImpacts[i];
                              final creditText = impact.payerCreditPaisa > 0
                                  ? 'Payer Credit ${CurrencyFormatter.formatBdt(impact.payerCreditPaisa, symbol: currencySymbol, showPlus: true)} · '
                                  : '';
                              final shareText =
                                  'Expense Share ${CurrencyFormatter.formatBdt(-impact.sharePaisa, symbol: currencySymbol)}';
                              return ListTile(
                                dense: true,
                                leading: MemberAvatar(
                                  name: impact.memberName,
                                  colorIndex: i,
                                  size: 32,
                                ),
                                title: Wrap(
                                  spacing: 6,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: [
                                    Text(
                                      impact.memberName,
                                      style: theme.textTheme.titleSmall,
                                    ),
                                    if (impact.isPayer)
                                      StatusPill(
                                        label: 'Paid By',
                                        backgroundColor: semantic.positiveTint,
                                        foregroundColor: semantic.positiveText,
                                      ),
                                  ],
                                ),
                                subtitle: Text(
                                  '$creditText$shareText',
                                  style: theme.textTheme.bodySmall,
                                ),
                                trailing: BalanceAmountText(
                                  amountPaisa: impact.netImpactPaisa,
                                  currencySymbol: currencySymbol,
                                ),
                              );
                            },
                          ),
                          if (i < tx.financialBreakdown!.memberImpacts.length - 1)
                            const Divider(indent: 16, endIndent: 16),
                        ]
                      else
                        for (var i = 0; i < tx.shares.length; i++) ...[
                          ListTile(
                            dense: true,
                            leading: MemberAvatar(
                              name: tx.shares[i].memberName,
                              colorIndex: i,
                              size: 32,
                            ),
                            title: Text(
                              tx.shares[i].memberName,
                              style: theme.textTheme.titleSmall,
                            ),
                            trailing: Text(
                              CurrencyFormatter.formatBdt(
                                -tx.shares[i].sharePaisa,
                                symbol: currencySymbol,
                              ),
                              style: AppTypography.bodyAmount(color: colorScheme.onSurface),
                            ),
                          ),
                          if (i < tx.shares.length - 1)
                            const Divider(indent: 16, endIndent: 16),
                        ],
                    ],
                  ),
                ),
              ],

              // Approval & Audit History
              if (details.requests.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.lg),
                const AppSectionHeader(
                  title: 'Approval History',
                  subtitle: 'Peer-reviewed edit and reversal audit trail',
                ),
                const SizedBox(height: AppSpacing.xs),
                AppSurfaceCard(
                  child: Column(
                    children: [
                      for (var i = 0; i < details.requests.length; i++) ...[
                        _ApprovalHistoryTile(
                          request: details.requests[i],
                          onTap: () async {
                            await context.push(
                              AppRoutes.approvalDetails(details.requests[i].id),
                            );
                            onChanged();
                          },
                        ),
                        if (i < details.requests.length - 1)
                          const Divider(indent: 16, endIndent: 16),
                      ],
                    ],
                  ),
                ),
              ],

              // Governance Footer / Action Controls
              const SizedBox(height: AppSpacing.lg),
              if (tx.isBalanceTransfer)
                const AppInlineBanner(
                  key: Key('tx_details_balance_transfer_banner'),
                  tone: AppBannerTone.info,
                  icon: Icons.swap_horiz_rounded,
                  title: 'System Uncombine Settlement',
                  message:
                      'This 50/50 settlement transfer was automatically created when a Combined Group was uncombined. It is preserved as an immutable audit record and cannot be edited or deleted.',
                )
              else if (tx.isReversed)
                const AppInlineBanner(
                  key: Key('tx_details_reversed_banner'),
                  tone: AppBannerTone.warning,
                  icon: Icons.history_rounded,
                  title: 'Transaction Reversed',
                  message:
                      'This transaction was reversed through peer approval. Reversed records remain permanently visible for audit transparency and cannot be edited or deleted again.',
                )
              else if (pendingRequest != null) ...[
                AppInlineBanner(
                  key: const Key('tx_details_pending_banner'),
                  tone: AppBannerTone.warning,
                  icon: Icons.hourglass_top_rounded,
                  title: 'Pending ${pendingRequest.requestType} Request',
                  message:
                      'Submitted by ${pendingRequest.requesterName}. A peer review must be completed before another edit or deletion request can be submitted.',
                ),
                const SizedBox(height: AppSpacing.sm),
                AppSecondaryButton(
                  key: const Key('tx_details_view_pending_request_button'),
                  label: 'View Pending Request',
                  icon: Icons.fact_check_outlined,
                  onPressed: () async {
                    await context.push(AppRoutes.approvalDetails(pendingRequest.id));
                    onChanged();
                  },
                ),
              ] else ...[
                const AppInlineBanner(
                  tone: AppBannerTone.info,
                  icon: Icons.verified_user_outlined,
                  message:
                      'No silent edits or deletions: changes only take effect after another eligible household member approves your request.',
                ),
                const SizedBox(height: AppSpacing.md),
                Row(
                  children: [
                    Expanded(
                      child: AppSecondaryButton(
                        key: const Key('tx_details_request_edit_button'),
                        label: 'Request Edit',
                        icon: Icons.edit_note_rounded,
                        onPressed: () async {
                          await context.push(AppRoutes.transactionEditRequest(tx.id));
                          onChanged();
                        },
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: AppDangerButton(
                        key: const Key('tx_details_request_delete_button'),
                        label: 'Request Delete',
                        icon: Icons.delete_outline_rounded,
                        outlined: true,
                        onPressed: () async {
                          await context.push(AppRoutes.transactionDeleteRequest(tx.id));
                          onChanged();
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _ApprovalHistoryTile extends StatelessWidget {
  const _ApprovalHistoryTile({
    required this.request,
    required this.onTap,
  });

  final ApprovalRequestModel request;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final colorScheme = Theme.of(context).colorScheme;
    final theme = Theme.of(context);

    final (Color bg, Color fg) = request.isPending
        ? (semantic.pendingTint, semantic.pendingText)
        : request.isApproved
            ? (semantic.positiveTint, semantic.positiveText)
            : (semantic.negativeTint, semantic.negativeText);

    final submittedLabel = request.createdAt.isNotEmpty
        ? ' · ${CurrencyFormatter.formatDisplayDateTime(request.createdAt)}'
        : '';
    final decisionInfo = !request.isPending && request.reviewerName.isNotEmpty
        ? 'Reviewed by ${request.reviewerName}'
        : request.reason;

    return ListTile(
      onTap: onTap,
      title: Row(
        children: [
          Expanded(
            child: Text(
              '${request.requestType} Request',
              style: theme.textTheme.titleSmall,
            ),
          ),
          StatusPill(label: request.status, backgroundColor: bg, foregroundColor: fg),
        ],
      ),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 2),
          Text(
            'By ${request.requesterName}$submittedLabel',
            style: theme.textTheme.bodySmall,
          ),
          if (decisionInfo.isNotEmpty)
            Text(
              decisionInfo,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall?.copyWith(color: colorScheme.onSurfaceVariant),
            ),
        ],
      ),
      trailing: Icon(Icons.chevron_right_rounded, color: colorScheme.onSurfaceVariant),
    );
  }
}

class _DetailMetaRow extends StatelessWidget {
  const _DetailMetaRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 148,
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
