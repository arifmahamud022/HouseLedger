import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Screen 12 — Edit Transaction Request Screen (Peer Approval Required)
///
/// Any authorized household member may propose edits to an ACTIVE Expense or Deposit.
/// Backend `submitEditRequestSchema` permits modifying:
/// - `title`, `amountPaisa`, `effectiveDate`, `description`
/// - `paidByMemberId` (EXPENSE only; Deposit credited member cannot be reassigned via edit)
///
/// Neither the requester nor the original creator may approve the resulting request.
class EditTransactionRequestScreen extends ConsumerStatefulWidget {
  const EditTransactionRequestScreen({super.key, required this.transactionId});

  final String transactionId;

  @override
  ConsumerState<EditTransactionRequestScreen> createState() =>
      _EditTransactionRequestScreenState();
}

class _EditTransactionRequestScreenState extends ConsumerState<EditTransactionRequestScreen> {
  final _formKey = GlobalKey<FormState>();
  final _titleCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _reasonCtrl = TextEditingController();

  TransactionModel? _original;
  String _effectiveDate = CurrencyFormatter.todayIsoDate();
  String? _paidByMemberId;
  bool _loading = true;
  bool _submitting = false;
  String? _loadError;
  String? _submitError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _amountCtrl.dispose();
    _descCtrl.dispose();
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final result =
          await ref.read(repositoryProvider).fetchTransactionDetails(widget.transactionId);
      final tx = result.transaction;
      if (mounted) {
        setState(() {
          _original = tx;
          _titleCtrl.text = tx.title;
          _amountCtrl.text = CurrencyFormatter.formatPaisaForInput(tx.amountPaisa);
          _descCtrl.text = tx.description;
          _effectiveDate = tx.effectiveDate;
          _paidByMemberId = tx.paidByMemberId.isNotEmpty ? tx.paidByMemberId : null;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadError = e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _pickDate() async {
    final initial = DateTime.tryParse(_effectiveDate) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020, 1, 1),
      lastDate: DateTime.now().add(const Duration(days: 30)),
    );
    if (picked != null && mounted) {
      setState(() {
        _effectiveDate = DateFormat('yyyy-MM-dd').format(picked);
        _submitError = null;
      });
    }
  }

  Future<void> _submit() async {
    if (_submitting || _original == null) return;
    setState(() => _submitError = null);

    if (!_formKey.currentState!.validate()) return;

    final tx = _original!;
    final proposedAmountPaisa = CurrencyFormatter.parseBdtToPaisa(_amountCtrl.text);
    if (proposedAmountPaisa == null) {
      setState(() => _submitError = 'Please enter a valid positive amount.');
      return;
    }

    final proposed = <String, dynamic>{};
    if (_titleCtrl.text.trim() != tx.title) {
      proposed['title'] = _titleCtrl.text.trim();
    }
    if (proposedAmountPaisa != tx.amountPaisa) {
      proposed['amountPaisa'] = proposedAmountPaisa;
    }
    if (_effectiveDate != tx.effectiveDate) {
      proposed['effectiveDate'] = _effectiveDate;
    }
    if (_descCtrl.text.trim() != tx.description) {
      proposed['description'] = _descCtrl.text.trim();
    }
    // Backend only allows paidByMemberId updates on EXPENSE transactions.
    if (!tx.isDeposit &&
        !tx.isBalanceTransfer &&
        _paidByMemberId != null &&
        _paidByMemberId!.isNotEmpty &&
        _paidByMemberId != tx.paidByMemberId) {
      proposed['paidByMemberId'] = _paidByMemberId;
    }

    if (proposed.isEmpty) {
      setState(() {
        _submitError = 'Modify at least one field before submitting an edit request.';
      });
      return;
    }

    setState(() => _submitting = true);
    try {
      await ref.read(repositoryProvider).submitEditRequest(
            transactionId: tx.id,
            reason: _reasonCtrl.text.trim(),
            proposedChanges: proposed,
          );
      ref.invalidate(approvalsProvider);
      ref.invalidate(approvalDetailsProvider);
      ref.invalidate(transactionDetailsProvider(tx.id));
      ref.invalidate(dashboardProvider);
      ref.invalidate(notificationsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Edit request submitted for peer approval.')),
        );
        if (context.canPop()) {
          context.pop();
        }
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _submitError = e.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _submitError = e.toString());
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final membersAsync = ref.watch(membersProvider);
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final requesterName = auth.user?.fullName ?? 'Current Member';
    final members = membersAsync.valueOrNull ?? const <MemberModel>[];

    return Scaffold(
      appBar: AppBar(title: const Text('Request Transaction Edit')),
      body: _loading
          ? const LoadingStateView(message: 'Loading transaction…')
          : _loadError != null
              ? ErrorStateView(message: _loadError!, onRetry: _load)
              : _original == null
                  ? ErrorStateView(message: 'Transaction not found.', onRetry: _load)
                  : _buildForm(context, _original!, members, currency, requesterName),
    );
  }

  Widget _buildForm(
    BuildContext context,
    TransactionModel tx,
    List<MemberModel> members,
    String currency,
    String requesterName,
  ) {
    if (tx.isBalanceTransfer || tx.isReversed) {
      return ListView(
        padding: Responsive.screenPadding(context, vertical: AppSpacing.md),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            child: AppInlineBanner(
              key: const Key('edit_request_ineligible_tx_banner'),
              tone: AppBannerTone.warning,
              title: tx.isBalanceTransfer
                  ? 'Settlement Transfers Cannot Be Edited'
                  : 'Reversed Transactions Cannot Be Edited',
              message: tx.isBalanceTransfer
                  ? 'System balance transfers created during an Uncombine are immutable audit entries.'
                  : 'This transaction has already been reversed and is preserved permanently for audit history.',
            ),
          ),
        ],
      );
    }

    final eligiblePaidByMembers = members
        .where((m) => m.isActive || m.id == tx.paidByMemberId)
        .toList(growable: false);
    final paidByValue = _paidByMemberId != null &&
            eligiblePaidByMembers.any((m) => m.id == _paidByMemberId)
        ? _paidByMemberId
        : null;

    return Form(
      key: _formKey,
      child: ListView(
        padding: Responsive.screenPadding(context, vertical: AppSpacing.md).copyWith(bottom: 96),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const AppInlineBanner(
                  tone: AppBannerTone.warning,
                  icon: Icons.verified_user_outlined,
                  title: 'Peer Approval Required',
                  message:
                      'Proposed changes only take effect after another eligible household member approves this request. Neither you nor the original creator can approve it.',
                ),
                const SizedBox(height: AppSpacing.md),
                _OriginalTransactionReferenceCard(
                  tx: tx,
                  currencySymbol: currency,
                  requesterName: requesterName,
                  requestTypeLabel: 'EDIT REQUEST',
                ),
                if (_submitError != null) ...[
                  const SizedBox(height: AppSpacing.md),
                  AppInlineBanner(
                    key: const Key('edit_request_error_banner'),
                    tone: AppBannerTone.error,
                    message: _submitError!,
                  ),
                ],
                const SizedBox(height: AppSpacing.md),
                AppSurfaceCard(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Proposed Changes',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      AppTextField(
                        key: const Key('edit_request_title_field'),
                        controller: _titleCtrl,
                        label: 'Title',
                        enabled: !_submitting,
                        onChanged: (_) {
                          if (_submitError != null) setState(() => _submitError = null);
                        },
                        validator: (v) =>
                            v == null || v.trim().length < 2 ? 'Enter a valid title (min 2 chars)' : null,
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      AppAmountField(
                        key: const Key('edit_request_amount_field'),
                        controller: _amountCtrl,
                        label: 'Amount',
                        currencySymbol: currency,
                        enabled: !_submitting,
                        onChanged: (_) {
                          if (_submitError != null) setState(() => _submitError = null);
                        },
                        validator: (v) => CurrencyFormatter.parseBdtToPaisa(v ?? '') == null
                            ? 'Enter a valid positive amount'
                            : null,
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      InkWell(
                        key: const Key('edit_request_date_field'),
                        onTap: _submitting ? null : _pickDate,
                        borderRadius: BorderRadius.circular(AppRadius.sm),
                        child: InputDecorator(
                          decoration: const InputDecoration(
                            labelText: 'Effective Date',
                            prefixIcon: Icon(Icons.calendar_today_outlined, size: 20),
                          ),
                          child: Text(CurrencyFormatter.formatDisplayDate(_effectiveDate)),
                        ),
                      ),
                      if (!tx.isDeposit && eligiblePaidByMembers.isNotEmpty) ...[
                        const SizedBox(height: AppSpacing.sm),
                        KeyedSubtree(
                          key: ValueKey<String?>(paidByValue),
                          child: DropdownButtonFormField<String>(
                            key: const Key('edit_request_paid_by_dropdown'),
                            initialValue: paidByValue,
                            isExpanded: true,
                            decoration: const InputDecoration(
                              labelText: 'Paid By (Receives Payer Credit)',
                              prefixIcon: Icon(Icons.person_outline_rounded, size: 20),
                            ),
                            items: eligiblePaidByMembers
                                .map(
                                  (m) => DropdownMenuItem<String>(
                                    value: m.id,
                                    child: Text(
                                      m.isActive ? m.displayName : '${m.displayName} (Inactive)',
                                    ),
                                  ),
                                )
                                .toList(growable: false),
                            onChanged: _submitting
                                ? null
                                : (val) => setState(() {
                                      _paidByMemberId = val;
                                      _submitError = null;
                                    }),
                          ),
                        ),
                      ] else if (tx.isDeposit) ...[
                        const SizedBox(height: AppSpacing.sm),
                        AppInlineBanner(
                          tone: AppBannerTone.info,
                          message:
                              'Credited member (${tx.targetMemberName}) cannot be reassigned in an edit request. To credit a different member, request deletion/reversal of this deposit.',
                        ),
                      ],
                      const SizedBox(height: AppSpacing.sm),
                      AppTextField(
                        key: const Key('edit_request_description_field'),
                        controller: _descCtrl,
                        label: 'Description / Notes',
                        maxLines: 2,
                        enabled: !_submitting,
                        onChanged: (_) {
                          if (_submitError != null) setState(() => _submitError = null);
                        },
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      AppTextField(
                        key: const Key('edit_request_reason_field'),
                        controller: _reasonCtrl,
                        label: 'Reason for Edit (Required)',
                        hintText: 'Explain why this transaction should be updated',
                        maxLines: 3,
                        maxLength: 300,
                        enabled: !_submitting,
                        validator: (v) {
                          final trimmed = v?.trim() ?? '';
                          if (trimmed.length < 3) {
                            return 'Please provide a clear reason (at least 3 characters)';
                          }
                          if (trimmed.length > 300) {
                            return 'Reason must be 300 characters or fewer';
                          }
                          return null;
                        },
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                AppPrimaryButton(
                  key: const Key('edit_request_submit_button'),
                  label: 'Submit Edit Request',
                  icon: Icons.send_rounded,
                  isLoading: _submitting,
                  onPressed: _submit,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Screen 13 — Delete / Reversal Transaction Request Screen
///
/// Enforces HouseLedger's "No Silent Deletion" policy: submits a peer-reviewed
/// deletion/reversal request with a mandatory reason. Upon peer approval, the backend
/// marks the transaction REVERSED, preserves it in audit history, and recalculates balances.
class DeleteTransactionRequestScreen extends ConsumerStatefulWidget {
  const DeleteTransactionRequestScreen({super.key, required this.transactionId});

  final String transactionId;

  @override
  ConsumerState<DeleteTransactionRequestScreen> createState() =>
      _DeleteTransactionRequestScreenState();
}

class _DeleteTransactionRequestScreenState
    extends ConsumerState<DeleteTransactionRequestScreen> {
  final _formKey = GlobalKey<FormState>();
  final _reasonCtrl = TextEditingController();

  TransactionModel? _tx;
  bool _loading = true;
  bool _submitting = false;
  String? _loadError;
  String? _submitError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final result =
          await ref.read(repositoryProvider).fetchTransactionDetails(widget.transactionId);
      if (mounted) {
        setState(() {
          _tx = result.transaction;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadError = e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _submit() async {
    if (_submitting || _tx == null) return;
    setState(() => _submitError = null);

    if (!_formKey.currentState!.validate()) return;

    setState(() => _submitting = true);
    try {
      await ref.read(repositoryProvider).submitDeleteRequest(
            transactionId: _tx!.id,
            reason: _reasonCtrl.text.trim(),
          );
      ref.invalidate(approvalsProvider);
      ref.invalidate(approvalDetailsProvider);
      ref.invalidate(transactionDetailsProvider(_tx!.id));
      ref.invalidate(dashboardProvider);
      ref.invalidate(notificationsProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Deletion/reversal request submitted for peer approval.'),
          ),
        );
        if (context.canPop()) {
          context.pop();
        }
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _submitError = e.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _submitError = e.toString());
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final requesterName = auth.user?.fullName ?? 'Current Member';

    return Scaffold(
      appBar: AppBar(title: const Text('Request Transaction Deletion')),
      body: _loading
          ? const LoadingStateView(message: 'Loading transaction…')
          : _loadError != null
              ? ErrorStateView(message: _loadError!, onRetry: _load)
              : _tx == null
                  ? ErrorStateView(message: 'Transaction not found.', onRetry: _load)
                  : _buildForm(context, _tx!, currency, requesterName),
    );
  }

  Widget _buildForm(
    BuildContext context,
    TransactionModel tx,
    String currency,
    String requesterName,
  ) {
    if (tx.isBalanceTransfer || tx.isReversed) {
      return ListView(
        padding: Responsive.screenPadding(context, vertical: AppSpacing.md),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            child: AppInlineBanner(
              key: const Key('delete_request_ineligible_tx_banner'),
              tone: AppBannerTone.warning,
              title: tx.isBalanceTransfer
                  ? 'Settlement Transfers Cannot Be Deleted'
                  : 'Transaction Already Reversed',
              message: tx.isBalanceTransfer
                  ? 'System balance transfers created during an Uncombine cannot be deleted.'
                  : 'This transaction is already reversed and preserved in the permanent audit ledger.',
            ),
          ),
        ],
      );
    }

    return Form(
      key: _formKey,
      child: ListView(
        padding: Responsive.screenPadding(context, vertical: AppSpacing.md).copyWith(bottom: 96),
        children: [
          ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const AppInlineBanner(
                  tone: AppBannerTone.error,
                  icon: Icons.warning_amber_rounded,
                  title: 'No Silent Deletion',
                  message:
                      'Upon peer approval, this transaction will be marked REVERSED, kept permanently in audit history, and all affected household and member balances will be recalculated by the server.',
                ),
                const SizedBox(height: AppSpacing.md),
                _OriginalTransactionReferenceCard(
                  tx: tx,
                  currencySymbol: currency,
                  requesterName: requesterName,
                  requestTypeLabel: 'DELETE REQUEST',
                ),
                if (_submitError != null) ...[
                  const SizedBox(height: AppSpacing.md),
                  AppInlineBanner(
                    key: const Key('delete_request_error_banner'),
                    tone: AppBannerTone.error,
                    message: _submitError!,
                  ),
                ],
                const SizedBox(height: AppSpacing.md),
                AppSurfaceCard(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: AppTextField(
                    key: const Key('delete_request_reason_field'),
                    controller: _reasonCtrl,
                    label: 'Reason for Deletion / Reversal (Required)',
                    hintText: 'e.g., Duplicate entry recorded by mistake',
                    maxLines: 4,
                    maxLength: 300,
                    enabled: !_submitting,
                    validator: (v) {
                      final trimmed = v?.trim() ?? '';
                      if (trimmed.length < 3) {
                        return 'Please provide a clear reason (at least 3 characters)';
                      }
                      if (trimmed.length > 300) {
                        return 'Reason must be 300 characters or fewer';
                      }
                      return null;
                    },
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                AppDangerButton(
                  key: const Key('delete_request_submit_button'),
                  label: 'Submit Deletion Request',
                  icon: Icons.delete_outline_rounded,
                  isLoading: _submitting,
                  onPressed: _submit,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _OriginalTransactionReferenceCard extends StatelessWidget {
  const _OriginalTransactionReferenceCard({
    required this.tx,
    required this.currencySymbol,
    required this.requesterName,
    required this.requestTypeLabel,
  });

  final TransactionModel tx;
  final String currencySymbol;
  final String requesterName;
  final String requestTypeLabel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    return AppSurfaceCard(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: AppSpacing.xs,
            runSpacing: 4,
            children: [
              StatusPill(
                label: requestTypeLabel,
                backgroundColor: requestTypeLabel.startsWith('DELETE')
                    ? semantic.negativeTint
                    : semantic.pendingTint,
                foregroundColor: requestTypeLabel.startsWith('DELETE')
                    ? semantic.negativeText
                    : semantic.pendingText,
              ),
              StatusPill(
                label: tx.type,
                backgroundColor: semantic.surfaceSubtle,
                foregroundColor: colorScheme.onSurfaceVariant,
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(tx.title, style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(
            '${CurrencyFormatter.formatBdt(tx.amountPaisa, symbol: currencySymbol)} · ${CurrencyFormatter.formatDisplayDate(tx.effectiveDate)}',
            style: AppTypography.bodyAmount(color: colorScheme.onSurface),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            tx.isDeposit
                ? 'Credited to ${tx.targetMemberName} · Created by ${tx.createdByName}'
                : 'Paid by ${tx.paidByName} · Created by ${tx.createdByName}',
            style: theme.textTheme.bodySmall,
          ),
          const SizedBox(height: 4),
          Text(
            'Requester: $requesterName · Status on submit: PENDING',
            style: theme.textTheme.bodySmall?.copyWith(color: semantic.textMuted),
          ),
        ],
      ),
    );
  }
}
