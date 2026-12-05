import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:uuid/uuid.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../dashboard/dashboard_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Phase 14.5 — Add Expense Screen (accessible to all active household members, even with deficit balance).
///
/// Key Financial & Architectural Rules:
/// - Free-text Expense Title only (no predefined categories).
/// - Paid By defaults to the authenticated member and may be changed to any eligible active member.
/// - The selected Paid By member (or their active Combined Group, credited once) receives an
///   expense-linked payer credit equal to the full expense amount (distinct from Admin Deposits),
///   while all eligible active members are deducted their equal expense share.
/// - Created By is populated from the authenticated user and is strictly read-only.
/// - Combined members represent 2 individual shares; all equal-share math and eligible-member
///   snapshots are computed authoritatively on the backend (zero share calculation in Flutter).
class AddExpenseScreen extends ConsumerStatefulWidget {
  const AddExpenseScreen({super.key});

  @override
  ConsumerState<AddExpenseScreen> createState() => _AddExpenseScreenState();
}

class _AddExpenseScreenState extends ConsumerState<AddExpenseScreen> {
  static const _uuid = Uuid();

  final _formKey = GlobalKey<FormState>();
  final _titleCtrl = TextEditingController();
  final _amountCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  late final TextEditingController _createdByCtrl;

  String? _paidByMemberId;
  String _effectiveDate = CurrencyFormatter.todayIsoDate();
  bool _submitting = false;
  String? _errorMessage;
  String _draftIdempotencyKey = _uuid.v4();

  @override
  void initState() {
    super.initState();
    _createdByCtrl = TextEditingController();
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _amountCtrl.dispose();
    _descCtrl.dispose();
    _createdByCtrl.dispose();
    super.dispose();
  }

  void _onDraftEdited() {
    if (_errorMessage != null) {
      setState(() {
        _errorMessage = null;
        _draftIdempotencyKey = _uuid.v4();
      });
    } else {
      _draftIdempotencyKey = _uuid.v4();
    }
  }

  Future<void> _pickDate() async {
    final initial = DateTime.tryParse(_effectiveDate) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020),
      lastDate: DateTime.now().add(const Duration(days: 30)),
    );
    if (picked != null) {
      setState(() {
        _effectiveDate = DateFormat('yyyy-MM-dd').format(picked);
        _errorMessage = null;
        _draftIdempotencyKey = _uuid.v4();
      });
    }
  }

  void _invalidateAllFinancialProviders() {
    ref.invalidate(dashboardProvider);
    ref.invalidate(membersProvider);
    ref.invalidate(memberDetailsProvider);
    ref.invalidate(memberDashboardProvider);
    ref.invalidate(combinedGroupsProvider);
    ref.invalidate(combinedGroupDashboardProvider);
    ref.invalidate(transactionsProvider);
    ref.invalidate(notificationsProvider);
  }

  Future<void> _submit() async {
    if (_submitting) return;
    if (!_formKey.currentState!.validate()) return;

    if (_paidByMemberId == null || _paidByMemberId!.isEmpty) {
      setState(() => _errorMessage = 'Please select who physically paid for this expense.');
      return;
    }

    final amountPaisa = CurrencyFormatter.parseBdtToPaisa(_amountCtrl.text);
    if (amountPaisa == null || amountPaisa <= 0) {
      setState(() => _errorMessage = 'Enter a valid positive amount greater than 0.');
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });

    try {
      final created = await ref.read(repositoryProvider).createExpense(
            title: _titleCtrl.text.trim(),
            amountPaisa: amountPaisa,
            effectiveDate: _effectiveDate,
            paidByMemberId: _paidByMemberId!,
            description: _descCtrl.text.trim(),
            idempotencyKey: _draftIdempotencyKey,
          );
      _invalidateAllFinancialProviders();
      if (!mounted) return;
      final shareCount = created.shares.length;
      final message = shareCount > 0
          ? 'Expense saved: payer credit applied and split equally across $shareCount eligible members.'
          : 'Expense saved and balances updated.';
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
      context.pop();
    } on ApiException catch (e) {
      if (mounted) setState(() => _errorMessage = e.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => _errorMessage = 'Unable to save expense. Please check your connection and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final membersAsync = ref.watch(membersProvider);
    final groupsAsync = ref.watch(combinedGroupsProvider('ACTIVE'));
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final createdByName = auth.user?.fullName ?? 'Authenticated Member';
    if (_createdByCtrl.text != createdByName) {
      _createdByCtrl.text = createdByName;
    }

    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Scaffold(
      appBar: AppBar(title: const Text('Add Expense')),
      body: membersAsync.when(
        loading: () => const LoadingStateView(message: 'Loading household members…'),
        error: (err, _) => ErrorStateView(
          title: 'Unable to load members',
          message: err.toString(),
          onRetry: () => ref.invalidate(membersProvider),
        ),
        data: (allMembers) {
          final activeMembers = allMembers.where((m) => m.isActive).toList(growable: false);
          final selectablePayers = activeMembers.isNotEmpty ? activeMembers : allMembers;
          final activeGroups = groupsAsync.valueOrNull ?? const <CombinedGroupModel>[];

          if (selectablePayers.isEmpty) {
            return const Padding(
              padding: EdgeInsets.all(AppSpacing.lg),
              child: EmptyStateView(
                icon: Icons.groups_outlined,
                title: 'No household members available',
                subtitle: 'At least one active household member is required before adding expenses.',
              ),
            );
          }

          // Default Paid By to the currently logged-in household member.
          final validSelection = selectablePayers.any((m) => m.id == _paidByMemberId);
          if (!validSelection) {
            MemberModel? selfMember;
            for (final m in selectablePayers) {
              if (m.id == auth.user?.membershipId) {
                selfMember = m;
                break;
              }
            }
            _paidByMemberId = selfMember?.id ?? selectablePayers.first.id;
          }

          final groupNameById = {for (final g in activeGroups) g.id: g.name};

          return SingleChildScrollView(
            padding: Responsive.screenPadding(context),
            child: ResponsiveContentContainer(
              maxWidth: Responsive.maxFormWidth,
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_errorMessage != null) ...[
                      AppInlineBanner(
                        key: const Key('add_expense_error_banner'),
                        tone: AppBannerTone.error,
                        message: _errorMessage!,
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],
                    AppSurfaceCard(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text('Expense Details', style: theme.textTheme.titleMedium),
                          const SizedBox(height: AppSpacing.md),
                          AppTextField(
                            key: const Key('add_expense_title_field'),
                            controller: _titleCtrl,
                            label: 'Expense Title',
                            hintText: 'e.g., Weekly Groceries, Electricity Bill',
                            prefixIcon: Icons.receipt_long_outlined,
                            textCapitalization: TextCapitalization.sentences,
                            maxLength: 120,
                            enabled: !_submitting,
                            onChanged: (_) => _onDraftEdited(),
                            validator: (v) {
                              final trimmed = (v ?? '').trim();
                              if (trimmed.isEmpty) return 'Expense title is required';
                              if (trimmed.length > 120) {
                                return 'Title must be 120 characters or fewer';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppAmountField(
                            key: const Key('add_expense_amount_field'),
                            controller: _amountCtrl,
                            label: 'Amount',
                            currencySymbol: currency,
                            enabled: !_submitting,
                            onChanged: (_) => _onDraftEdited(),
                            validator: (v) {
                              final paisa = CurrencyFormatter.parseBdtToPaisa(v ?? '');
                              if (paisa == null || paisa <= 0) {
                                return 'Enter a valid amount greater than 0';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          InkWell(
                            key: const Key('add_expense_date_field'),
                            onTap: _submitting ? null : _pickDate,
                            borderRadius: BorderRadius.circular(AppRadius.sm),
                            child: InputDecorator(
                              decoration: const InputDecoration(
                                labelText: 'Expense Date',
                                prefixIcon: Icon(Icons.calendar_today_outlined, size: 20),
                                suffixIcon: Icon(Icons.edit_calendar_outlined, size: 18),
                              ),
                              child: Text(
                                CurrencyFormatter.formatDisplayDate(_effectiveDate),
                                style: theme.textTheme.bodyMedium,
                              ),
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          KeyedSubtree(
                            key: ValueKey<String?>(_paidByMemberId),
                            child: DropdownButtonFormField<String>(
                              key: const Key('add_expense_paid_by_dropdown'),
                              initialValue: _paidByMemberId,
                              isExpanded: true,
                              decoration: const InputDecoration(
                                labelText: 'Paid By (Receives Payer Credit)',
                                prefixIcon: Icon(Icons.payments_outlined, size: 20),
                              ),
                              items: selectablePayers.map((m) {
                                final groupName = m.activeCombinedGroupId != null
                                    ? groupNameById[m.activeCombinedGroupId]
                                    : null;
                                final isYou = m.id == auth.user?.membershipId;
                                final suffix = isYou && groupName != null
                                    ? ' (You · $groupName)'
                                    : isYou
                                        ? ' (You)'
                                        : groupName != null
                                            ? ' · $groupName'
                                            : '';
                                return DropdownMenuItem<String>(
                                  value: m.id,
                                  child: Text(
                                    '${m.displayName}$suffix',
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                );
                              }).toList(growable: false),
                              onChanged: _submitting
                                  ? null
                                  : (v) {
                                      setState(() => _paidByMemberId = v);
                                      _onDraftEdited();
                                    },
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppTextField(
                            key: const Key('add_expense_created_by_field'),
                            controller: _createdByCtrl,
                            label: 'Created By (Read-Only)',
                            prefixIcon: Icons.verified_user_outlined,
                            suffixIcon: Icon(
                              Icons.lock_outline_rounded,
                              size: 18,
                              color: semantic.textMuted,
                            ),
                            readOnly: true,
                            enabled: false,
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppTextField(
                            key: const Key('add_expense_description_field'),
                            controller: _descCtrl,
                            label: 'Description (Optional)',
                            hintText: 'Receipt details or context for household members',
                            maxLines: 2,
                            maxLength: 500,
                            enabled: !_submitting,
                            onChanged: (_) => _onDraftEdited(),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    const AppInlineBanner(
                      key: Key('add_expense_paid_by_policy_banner'),
                      tone: AppBannerTone.info,
                      title: 'How Paid By Credit & Equal Splitting Work',
                      message:
                          'The selected Paid By member (or their active Combined Group) receives full expense payer credit—kept separate from Admin Deposits—while the server splits the expense equally among all eligible active members and locks the snapshot.',
                    ),
                    const SizedBox(height: AppSpacing.md),
                    _BackendShareParticipantsCard(
                      activeMembers: activeMembers,
                      activeGroups: activeGroups,
                      effectiveDate: _effectiveDate,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    AppPrimaryButton(
                      key: const Key('add_expense_submit_button'),
                      label: 'Save Expense',
                      icon: Icons.check_circle_outline_rounded,
                      isLoading: _submitting,
                      onPressed: _submit,
                    ),
                    const SizedBox(height: AppSpacing.xl),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Informational summary of active household members & Combined Groups.
/// Strictly avoids computing or distributing expense amounts in Flutter.
class _BackendShareParticipantsCard extends StatelessWidget {
  const _BackendShareParticipantsCard({
    required this.activeMembers,
    required this.activeGroups,
    required this.effectiveDate,
  });

  final List<MemberModel> activeMembers;
  final List<CombinedGroupModel> activeGroups;
  final String effectiveDate;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final colorScheme = theme.colorScheme;

    final groupedMemberIds = <String>{
      for (final g in activeGroups) ...g.memberIds,
    };
    final ungroupedActive = activeMembers
        .where((m) => !groupedMemberIds.contains(m.id))
        .toList(growable: false);

    return AppSurfaceCard(
      key: const Key('add_expense_participants_card'),
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Equal Share Participants',
                  style: theme.textTheme.titleSmall,
                ),
              ),
              StatusPill(
                label: 'Backend Snapshot',
                backgroundColor: semantic.positiveTint,
                foregroundColor: semantic.positiveText,
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            'Calculated authoritatively by the server for ${CurrencyFormatter.formatDisplayDate(effectiveDate)}. Combined Groups count as 2 individual shares.',
            style: theme.textTheme.bodySmall,
          ),
          const SizedBox(height: AppSpacing.sm),
          for (final group in activeGroups) ...[
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  CombinedGroupAvatar(
                    members: group.members,
                    fallbackName: group.name,
                    size: 30,
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(group.name, style: theme.textTheme.bodyMedium),
                        Text(
                          '${group.members.map((m) => m.displayName).join(' + ')} (Combined share = A + B)',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                  StatusPill(
                    label: '${group.memberCount} shares',
                    backgroundColor: semantic.positiveTint,
                    foregroundColor: semantic.positiveText,
                  ),
                ],
              ),
            ),
            const Divider(),
          ],
          for (var i = 0; i < ungroupedActive.length; i++) ...[
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  MemberAvatar(
                    name: ungroupedActive[i].displayName,
                    colorIndex: ungroupedActive[i].avatarColorIndex,
                    size: 28,
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      ungroupedActive[i].displayName,
                      style: theme.textTheme.bodyMedium,
                    ),
                  ),
                  StatusPill(
                    label: '1 share',
                    backgroundColor: semantic.surfaceSubtle,
                    foregroundColor: colorScheme.onSurfaceVariant,
                  ),
                ],
              ),
            ),
            if (i < ungroupedActive.length - 1) const Divider(),
          ],
        ],
      ),
    );
  }
}
