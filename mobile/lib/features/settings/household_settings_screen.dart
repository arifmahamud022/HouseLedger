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
  bool _loading = true;
  bool _saving = false;
  bool _regenerating = false;
  String? _loadError;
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
    });
    try {
      final info = await ref.read(repositoryProvider).fetchHouseholdSettings();
      if (mounted) {
        setState(() {
          _info = info;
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
