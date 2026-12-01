import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Screen 19 — Household Settings Screen (Admin Only)
///
/// Allows the household Admin to update household name, address, house rules/notes,
/// copy the invite code, or regenerate the invite code after explicit confirmation.
class HouseholdSettingsScreen extends ConsumerStatefulWidget {
  const HouseholdSettingsScreen({super.key});

  @override
  ConsumerState<HouseholdSettingsScreen> createState() => _HouseholdSettingsScreenState();
}

class _HouseholdSettingsScreenState extends ConsumerState<HouseholdSettingsScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();

  HouseholdInfo? _info;
  DatabaseStatusModel? _dbStatus;
  bool _loading = true;
  bool _checkingDb = false;
  bool _saving = false;
  bool _regenerating = false;
  String? _loadError;
  String? _dbError;
  String? _actionError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _addressCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
      _dbError = null;
    });
    try {
      final repo = ref.read(repositoryProvider);
      final info = await repo.fetchHouseholdSettings();
      DatabaseStatusModel? dbStatus;
      String? dbError;
      try {
        dbStatus = await repo.fetchDatabaseStatus();
      } catch (e) {
        dbError = e.toString();
      }
      if (mounted) {
        setState(() {
          _info = info;
          _dbStatus = dbStatus;
          _dbError = dbError;
          _nameCtrl.text = info.name;
          _addressCtrl.text = info.address;
          _notesCtrl.text = info.notes;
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

  Future<void> _refreshDatabaseStatus() async {
    if (_checkingDb) return;
    setState(() {
      _checkingDb = true;
      _dbError = null;
    });
    try {
      final status = await ref.read(repositoryProvider).fetchDatabaseStatus();
      if (mounted) {
        setState(() {
          _dbStatus = status;
          _checkingDb = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _dbStatus = null;
          _dbError = e.toString();
          _checkingDb = false;
        });
      }
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _actionError = null);
    if (!_formKey.currentState!.validate()) return;

    setState(() => _saving = true);
    try {
      final updated = await ref.read(repositoryProvider).updateHouseholdSettings(
            name: _nameCtrl.text.trim(),
            address: _addressCtrl.text.trim(),
            notes: _notesCtrl.text.trim(),
          );
      await ref.read(authControllerProvider.notifier).refreshProfile();
      ref.invalidate(dashboardProvider);
      ref.invalidate(auditLogsProvider);
      if (mounted) {
        setState(() => _info = updated);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Household settings saved.')),
        );
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _actionError = e.message);
    } catch (e) {
      if (mounted) setState(() => _actionError = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _confirmAndRegenerateInviteCode() async {
    if (_regenerating) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        key: const Key('household_regenerate_code_dialog'),
        title: const Text('Regenerate Invite Code?'),
        content: const Text(
          'Generating a new household code will immediately replace the current code. Existing household members will not be affected.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('household_regenerate_code_confirm'),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Regenerate'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() {
      _regenerating = true;
      _actionError = null;
    });
    try {
      final newCode = await ref.read(repositoryProvider).regenerateInviteCode();
      ref.invalidate(auditLogsProvider);
      if (mounted && _info != null) {
        setState(() {
          _info = HouseholdInfo(
            id: _info!.id,
            name: _info!.name,
            currencyCode: _info!.currencyCode,
            currencySymbol: _info!.currencySymbol,
            inviteCode: newCode,
            address: _info!.address,
            notes: _info!.notes,
          );
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Household invite code regenerated.')),
        );
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _actionError = e.message);
    } catch (e) {
      if (mounted) setState(() => _actionError = e.toString());
    } finally {
      if (mounted) setState(() => _regenerating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = ref.watch(authControllerProvider).isAdmin;
    final theme = Theme.of(context);
    final semantic = context.semanticColors;

    if (!isAdmin) {
      return Scaffold(
        appBar: AppBar(title: const Text('Household Settings')),
        body: Center(
          child: ResponsiveContentContainer(
            maxWidth: Responsive.maxFormWidth,
            padding: Responsive.screenPadding(context),
            child: const EmptyStateView(
              key: Key('household_settings_unauthorized_view'),
              icon: Icons.admin_panel_settings_outlined,
              title: 'Admin access required',
              subtitle: 'Only household administrators can update household settings.',
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Household Settings')),
      body: _loading
          ? const LoadingStateView(message: 'Loading household settings…')
          : _loadError != null
              ? ErrorStateView(message: _loadError!, onRetry: _load)
              : Form(
                  key: _formKey,
                  child: ListView(
                    padding: Responsive.screenPadding(context, vertical: AppSpacing.md)
                        .copyWith(bottom: 96),
                    children: [
                      ResponsiveContentContainer(
                        maxWidth: Responsive.maxFormWidth,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            if (_actionError != null) ...[
                              AppInlineBanner(
                                key: const Key('household_settings_error_banner'),
                                tone: AppBannerTone.error,
                                message: _actionError!,
                              ),
                              const SizedBox(height: AppSpacing.md),
                            ],
                            _DatabaseLiveStatusCard(
                              status: _dbStatus,
                              checking: _checkingDb,
                              error: _dbError,
                              onRefresh: _refreshDatabaseStatus,
                            ),
                            const SizedBox(height: AppSpacing.md),
                            AppSurfaceCard(
                              padding: const EdgeInsets.all(AppSpacing.md),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'General Information',
                                    style: theme.textTheme.titleMedium,
                                  ),
                                  const SizedBox(height: AppSpacing.md),
                                  AppTextField(
                                    key: const Key('household_name_field'),
                                    controller: _nameCtrl,
                                    label: 'Household Name',
                                    prefixIcon: Icons.home_outlined,
                                    enabled: !_saving,
                                    validator: (v) => v == null || v.trim().length < 2
                                        ? 'Enter a household name (min 2 chars)'
                                        : null,
                                  ),
                                  const SizedBox(height: AppSpacing.sm),
                                  AppTextField(
                                    key: const Key('household_address_field'),
                                    controller: _addressCtrl,
                                    label: 'Address (Optional)',
                                    prefixIcon: Icons.location_on_outlined,
                                    enabled: !_saving,
                                  ),
                                  const SizedBox(height: AppSpacing.sm),
                                  AppTextField(
                                    key: const Key('household_notes_field'),
                                    controller: _notesCtrl,
                                    label: 'House Rules / Notes',
                                    maxLines: 3,
                                    enabled: !_saving,
                                  ),
                                  const SizedBox(height: AppSpacing.sm),
                                  const Divider(),
                                  ListTile(
                                    contentPadding: EdgeInsets.zero,
                                    title: Text('Currency', style: theme.textTheme.titleSmall),
                                    subtitle: Text(
                                      'Fixed to Bangladeshi Taka for exact integer paisa accounting',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                    trailing: StatusPill(
                                      label:
                                          '${_info?.currencyCode ?? 'BDT'} (${_info?.currencySymbol ?? '৳'})',
                                      backgroundColor: semantic.positiveTint,
                                      foregroundColor: semantic.positiveText,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (_info?.inviteCode != null && _info!.inviteCode!.isNotEmpty) ...[
                              const SizedBox(height: AppSpacing.md),
                              AppSurfaceCard(
                                padding: const EdgeInsets.all(AppSpacing.md),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Household Reference Code',
                                      style: theme.textTheme.titleSmall,
                                    ),
                                    const SizedBox(height: AppSpacing.xs),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: Container(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 14,
                                              vertical: 12,
                                            ),
                                            decoration: BoxDecoration(
                                              color: semantic.surfaceSubtle,
                                              borderRadius: BorderRadius.circular(AppRadius.sm),
                                            ),
                                            child: Text(
                                              _info!.inviteCode!,
                                              key: const Key('household_invite_code_text'),
                                              style: AppTypography.titleAmount(
                                                color: theme.colorScheme.onSurface,
                                              ),
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: AppSpacing.xs),
                                        IconButton.outlined(
                                          key: const Key('household_copy_code_button'),
                                          tooltip: 'Copy invite code',
                                          onPressed: () {
                                            Clipboard.setData(
                                              ClipboardData(text: _info!.inviteCode!),
                                            );
                                            ScaffoldMessenger.of(context).showSnackBar(
                                              const SnackBar(
                                                content: Text('Invite code copied to clipboard.'),
                                              ),
                                            );
                                          },
                                          icon: const Icon(Icons.copy_rounded),
                                        ),
                                        IconButton.outlined(
                                          key: const Key('household_regenerate_code_button'),
                                          tooltip: 'Regenerate invite code',
                                          onPressed: _regenerating
                                              ? null
                                              : _confirmAndRegenerateInviteCode,
                                          icon: _regenerating
                                              ? const SizedBox(
                                                  width: 18,
                                                  height: 18,
                                                  child: CircularProgressIndicator(strokeWidth: 2),
                                                )
                                              : const Icon(Icons.refresh_rounded),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ],
                            const SizedBox(height: AppSpacing.lg),
                            AppPrimaryButton(
                              key: const Key('household_settings_save_button'),
                              label: 'Save Settings',
                              icon: Icons.check_rounded,
                              isLoading: _saving,
                              onPressed: _save,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
    );
  }
}

class _DatabaseLiveStatusCard extends StatelessWidget {
  const _DatabaseLiveStatusCard({
    required this.status,
    required this.checking,
    required this.error,
    required this.onRefresh,
  });

  final DatabaseStatusModel? status;
  final bool checking;
  final String? error;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final semantic = context.semanticColors;
    final isLive = status?.isLive == true && error == null;
    final statusLabel = isLive
        ? (status!.statusLabel.isNotEmpty ? status!.statusLabel : 'Database is Live')
        : 'Database Offline';
    final pillBg = isLive ? semantic.positiveTint : semantic.negativeTint;
    final pillFg = isLive ? semantic.positiveText : semantic.negativeText;

    return AppSurfaceCard(
      key: const Key('admin_database_status_card'),
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: pillBg,
                  borderRadius: BorderRadius.circular(AppRadius.sm),
                ),
                child: Icon(
                  isLive ? Icons.cloud_done_outlined : Icons.cloud_off_outlined,
                  color: pillFg,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'MongoDB Cloud Storage',
                      style: theme.textTheme.titleSmall,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isLive
                          ? (status!.latencyMs != null
                              ? 'Connected & saving records live (${status!.latencyMs} ms ping)'
                              : 'Connected & saving household records live')
                          : (error ?? 'Unable to verify database connection'),
                      style: theme.textTheme.bodySmall,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              IconButton(
                key: const Key('admin_database_status_refresh_button'),
                tooltip: 'Check database connection',
                onPressed: checking ? null : onRefresh,
                icon: checking
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.refresh_rounded),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  color: pillFg,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              StatusPill(
                key: const Key('admin_database_status_pill'),
                label: statusLabel,
                backgroundColor: pillBg,
                foregroundColor: pillFg,
              ),
            ],
          ),
          if (isLive && status != null) ...[
            const SizedBox(height: AppSpacing.sm),
            const Divider(),
            const SizedBox(height: AppSpacing.xs),
            Wrap(
              spacing: AppSpacing.xs,
              runSpacing: AppSpacing.xs,
              children: [
                _DbCountChip(label: 'Members', count: status!.membersCount),
                _DbCountChip(label: 'Transactions', count: status!.transactionsCount),
                _DbCountChip(label: 'Approvals', count: status!.approvalRequestsCount),
                _DbCountChip(label: 'Audit Logs', count: status!.auditLogsCount),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _DbCountChip extends StatelessWidget {
  const _DbCountChip({required this.label, required this.count});

  final String label;
  final int count;

  @override
  Widget build(BuildContext context) {
    final semantic = context.semanticColors;
    final theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: semantic.surfaceSubtle,
        borderRadius: BorderRadius.circular(AppRadius.sm),
      ),
      child: Text(
        '$label: $count',
        style: theme.textTheme.labelMedium?.copyWith(
          color: theme.colorScheme.onSurface,
        ),
      ),
    );
  }
}

