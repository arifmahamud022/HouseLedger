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

/// Phase 14.5 — Add Deposit Screen (Admin Only).
///
/// Key Financial & Architectural Rules:
/// - Strictly Admin-only (guarded by GoRouter and inline RBAC fallback).
/// - Supports selecting either an individual member or an active Combined Group's member while
///   preserving the exact `targetMemberId` required by `POST /transactions/deposits`.
/// - Displays backend-authoritative Member or Combined Group balances without performing local
///   projected-balance arithmetic in Flutter.
/// - Created By is automatically populated from the authenticated Admin and is strictly read-only.
/// - Duplicate submission is prevented via both UI submit locking and stable draft idempotency keys.
class AddDepositScreen extends ConsumerStatefulWidget {
  const AddDepositScreen({
    super.key,
    this.preselectedMemberId,
    this.preselectedGroupId,
  });

  final String? preselectedMemberId;
  final String? preselectedGroupId;

  @override
  ConsumerState<AddDepositScreen> createState() => _AddDepositScreenState();
}

class _AddDepositScreenState extends ConsumerState<AddDepositScreen> {
  static const _uuid = Uuid();

  final _formKey = GlobalKey<FormState>();
  final _amountCtrl = TextEditingController();
  final _titleCtrl = TextEditingController(text: 'Balance Deposit');
  final _descCtrl = TextEditingController();
  late final TextEditingController _createdByCtrl;

  String? _selectedMemberId;
  String _effectiveDate = CurrencyFormatter.todayIsoDate();
  bool _submitting = false;
  String? _errorMessage;
  String _draftIdempotencyKey = _uuid.v4();

  @override
  void initState() {
    super.initState();
    _selectedMemberId = widget.preselectedMemberId;
    _createdByCtrl = TextEditingController();
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    _titleCtrl.dispose();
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

    if (_selectedMemberId == null || _selectedMemberId!.isEmpty) {
      setState(() => _errorMessage = 'Please select a household member for this deposit.');
      return;
    }

    final amountPaisa = CurrencyFormatter.parseBdtToPaisa(_amountCtrl.text);
    if (amountPaisa == null || amountPaisa <= 0) {
      setState(() => _errorMessage = 'Enter a valid positive deposit amount greater than 0.');
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });

    try {
      await ref.read(repositoryProvider).createDeposit(
            targetMemberId: _selectedMemberId!,
            amountPaisa: amountPaisa,
            effectiveDate: _effectiveDate,
            title: _titleCtrl.text.trim().isEmpty ? 'Balance Deposit' : _titleCtrl.text.trim(),
            description: _descCtrl.text.trim(),
            idempotencyKey: _draftIdempotencyKey,
          );
      _invalidateAllFinancialProviders();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Deposit recorded and balances updated.')),
      );
      context.pop();
    } on ApiException catch (e) {
      if (mounted) setState(() => _errorMessage = e.message);
    } catch (_) {
      if (mounted) {
        setState(
          () => _errorMessage = 'Unable to record deposit. Please check your connection and try again.',
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  CombinedGroupModel? _findActiveGroupForMember(
    MemberModel member,
    List<CombinedGroupModel> activeGroups,
  ) {
    final groupId = member.activeCombinedGroupId;
    if (groupId == null || groupId.isEmpty) return null;
    for (final g in activeGroups) {
      if (g.id == groupId) return g;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final isAdmin = auth.isAdmin;
    final currency = auth.user?.household?.currencySymbol ?? '৳';
    final createdByName = auth.user?.fullName ?? 'Household Admin';
    if (_createdByCtrl.text != createdByName) {
      _createdByCtrl.text = createdByName;
    }

    if (!isAdmin) {
      return Scaffold(
        appBar: AppBar(title: const Text('Add Deposit')),
        body: const Padding(
          padding: EdgeInsets.all(AppSpacing.lg),
          child: EmptyStateView(
            icon: Icons.admin_panel_settings_outlined,
            title: 'Admin permission required',
            subtitle: 'Only household Admins can record member deposits.',
          ),
        ),
      );
    }

    final membersAsync = ref.watch(membersProvider);
    final groupsAsync = ref.watch(combinedGroupsProvider('ACTIVE'));
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    return Scaffold(
      appBar: AppBar(title: const Text('Add Deposit')),
      body: membersAsync.when(
        loading: () => const LoadingStateView(message: 'Loading members…'),
        error: (err, _) => ErrorStateView(
          title: 'Unable to load members',
          message: err.toString(),
          onRetry: () => ref.invalidate(membersProvider),
        ),
        data: (members) {
          if (members.isEmpty) {
            return const Padding(
              padding: EdgeInsets.all(AppSpacing.lg),
              child: EmptyStateView(
                icon: Icons.groups_outlined,
                title: 'No household members found',
                subtitle: 'Add a household member before recording deposits.',
              ),
            );
          }

          final activeGroups = groupsAsync.valueOrNull ?? const <CombinedGroupModel>[];
          final groupById = {for (final g in activeGroups) g.id: g};

          // Initialize selection from preselectedMemberId, preselectedGroupId, or first member.
          if (_selectedMemberId == null ||
              !members.any((m) => m.id == _selectedMemberId)) {
            if (widget.preselectedGroupId != null &&
                groupById.containsKey(widget.preselectedGroupId) &&
                groupById[widget.preselectedGroupId]!.memberIds.isNotEmpty) {
              _selectedMemberId = groupById[widget.preselectedGroupId]!.memberIds.first;
            } else {
              _selectedMemberId = members.first.id;
            }
          }

          final selectedMember = members.firstWhere(
            (m) => m.id == _selectedMemberId,
            orElse: () => members.first,
          );
          final selectedGroup = _findActiveGroupForMember(selectedMember, activeGroups);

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
                        key: const Key('add_deposit_error_banner'),
                        tone: AppBannerTone.error,
                        message: _errorMessage!,
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],
                    if (activeGroups.isNotEmpty) ...[
                      AppSurfaceCard(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Combined Groups Quick Pick', style: theme.textTheme.titleSmall),
                            const SizedBox(height: 4),
                            Text(
                              'Select a Combined Group, then choose the member whose deposit is being recorded.',
                              style: theme.textTheme.bodySmall,
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                for (final group in activeGroups)
                                  ChoiceChip(
                                    key: Key('deposit_group_chip_${group.id}'),
                                    avatar: const Icon(Icons.groups_2_outlined, size: 16),
                                    label: Text(group.name),
                                    selected: selectedGroup?.id == group.id,
                                    onSelected: _submitting
                                        ? null
                                        : (_) {
                                            if (group.memberIds.isNotEmpty) {
                                              setState(
                                                () => _selectedMemberId = group.memberIds.first,
                                              );
                                              _onDraftEdited();
                                            }
                                          },
                                  ),
                              ],
                            ),
                            if (selectedGroup != null && selectedGroup.members.length >= 2) ...[
                              const SizedBox(height: AppSpacing.sm),
                              Text(
                                'Attribute Deposit to Member in "${selectedGroup.name}":',
                                style: theme.textTheme.labelMedium,
                              ),
                              const SizedBox(height: AppSpacing.xs),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: [
                                  for (final gm in selectedGroup.members)
                                    ChoiceChip(
                                      key: Key('deposit_group_member_chip_${gm.id}'),
                                      label: Text(gm.displayName),
                                      selected: _selectedMemberId == gm.id,
                                      onSelected: _submitting
                                          ? null
                                          : (_) {
                                              setState(() => _selectedMemberId = gm.id);
                                              _onDraftEdited();
                                            },
                                    ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],
                    AppSurfaceCard(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text('Deposit Details', style: theme.textTheme.titleMedium),
                          const SizedBox(height: AppSpacing.md),
                          KeyedSubtree(
                            key: ValueKey<String>(selectedMember.id),
                            child: DropdownButtonFormField<String>(
                              key: const Key('add_deposit_member_dropdown'),
                              initialValue: selectedMember.id,
                              isExpanded: true,
                              decoration: const InputDecoration(
                                labelText: 'Member (Deposit Recipient)',
                                prefixIcon: Icon(Icons.person_outline_rounded, size: 20),
                              ),
                              items: members.map((m) {
                                final group = _findActiveGroupForMember(m, activeGroups);
                                final statusTag = m.isActive ? '' : ' (Inactive)';
                                final groupTag = group != null ? ' · Combined: ${group.name}' : '';
                                return DropdownMenuItem<String>(
                                  value: m.id,
                                  child: Text(
                                    '${m.displayName}$statusTag$groupTag',
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                );
                              }).toList(growable: false),
                              onChanged: _submitting
                                  ? null
                                  : (v) {
                                      setState(() => _selectedMemberId = v);
                                      _onDraftEdited();
                                    },
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppAmountField(
                            key: const Key('add_deposit_amount_field'),
                            controller: _amountCtrl,
                            label: 'Deposit Amount',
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
                            key: const Key('add_deposit_date_field'),
                            onTap: _submitting ? null : _pickDate,
                            borderRadius: BorderRadius.circular(AppRadius.sm),
                            child: InputDecorator(
                              decoration: const InputDecoration(
                                labelText: 'Deposit Date',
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
                          AppTextField(
                            key: const Key('add_deposit_title_field'),
                            controller: _titleCtrl,
                            label: 'Title (Optional)',
                            hintText: 'e.g., Monthly Contribution',
                            prefixIcon: Icons.label_outline_rounded,
                            maxLength: 120,
                            enabled: !_submitting,
                            onChanged: (_) => _onDraftEdited(),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppTextField(
                            key: const Key('add_deposit_description_field'),
                            controller: _descCtrl,
                            label: 'Description / Reference (Optional)',
                            hintText: 'e.g., Cash handed over or bKash reference',
                            maxLines: 2,
                            maxLength: 500,
                            enabled: !_submitting,
                            onChanged: (_) => _onDraftEdited(),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          AppTextField(
                            key: const Key('add_deposit_created_by_field'),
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
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    _AuthoritativeBalanceStatusCard(
                      member: selectedMember,
                      combinedGroup: selectedGroup,
                      currencySymbol: currency,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    AppPrimaryButton(
                      key: const Key('add_deposit_submit_button'),
                      label: 'Record Deposit',
                      icon: Icons.account_balance_wallet_outlined,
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

/// Displays authoritative backend balances for either the selected Combined Group or
/// ungrouped individual member without performing local balance projection math.
class _AuthoritativeBalanceStatusCard extends StatelessWidget {
  const _AuthoritativeBalanceStatusCard({
    required this.member,
    required this.combinedGroup,
    required this.currencySymbol,
  });

  final MemberModel member;
  final CombinedGroupModel? combinedGroup;
  final String currencySymbol;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    if (combinedGroup != null) {
      final group = combinedGroup!;
      return AppSurfaceCard(
        key: Key('deposit_combined_balance_card_${group.id}'),
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CombinedGroupAvatar(
                  members: group.members,
                  fallbackName: group.name,
                  size: 36,
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(group.name, style: theme.textTheme.titleSmall),
                      Text(
                        'Authoritative Combined Group Balance',
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                StatusPill(
                  label: 'Combined',
                  backgroundColor: semantic.positiveTint,
                  foregroundColor: semantic.positiveText,
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            BalanceAmountText(
              amountPaisa: group.currentBalancePaisa,
              currencySymbol: currencySymbol,
              style: AppTypography.titleAmount(),
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              'Combined Deposits ${CurrencyFormatter.formatBdt(group.totalDepositsPaisa, symbol: currencySymbol)} · '
              'Combined Shares ${CurrencyFormatter.formatBdt(group.totalExpenseSharePaisa, symbol: currencySymbol)}',
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            AppInlineBanner(
              tone: AppBannerTone.info,
              message:
                  'This deposit is attributed to ${member.displayName} and automatically credits ${group.name}. The original member association and transaction creator remain preserved.',
            ),
          ],
        ),
      );
    }

    return AppSurfaceCard(
      key: Key('deposit_member_balance_card_${member.id}'),
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              MemberAvatar(
                name: member.displayName,
                colorIndex: member.avatarColorIndex,
                size: 36,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(member.displayName, style: theme.textTheme.titleSmall),
                    Text('Current Backend Balance', style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
              BalanceAmountText(
                amountPaisa: member.currentBalancePaisa,
                currencySymbol: currencySymbol,
                style: AppTypography.titleAmount(),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            'Total Deposits ${CurrencyFormatter.formatBdt(member.totalDepositsPaisa, symbol: currencySymbol)} · '
            'Expense Shares ${CurrencyFormatter.formatBdt(member.totalExpenseSharePaisa, symbol: currencySymbol)}',
            style: theme.textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}
