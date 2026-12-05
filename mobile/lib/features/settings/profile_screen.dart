import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/navigation/app_routes.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/currency_formatter.dart';
import '../../core/utils/responsive.dart';
import '../../core/widgets/fintech_widgets.dart';
import '../auth/logout_confirmation_dialog.dart';
import '../shared/models/ledger_models.dart';
import '../shared/providers/app_providers.dart';

/// Screen 17 — Profile Screen
///
/// Allows authenticated members and Admins to:
/// - View authoritative read-only account, household, role, status, and balance summary
/// - Update permitted profile details (Full Name, Phone Number, Avatar Accent Color)
/// - Switch application appearance (System / Light / Dark)
/// - Navigate to Change Password (or Admin Password Management)
/// - Sign out with confirmation dialog
class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  int _avatarColorIndex = 0;
  bool _saving = false;
  bool _initialized = false;
  String? _errorMessage;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    super.dispose();
  }

  void _syncFromUser(AuthUserProfile user) {
    if (_initialized) return;
    _nameCtrl.text = user.fullName;
    _phoneCtrl.text = user.phone;
    _avatarColorIndex = user.avatarColorIndex;
    _initialized = true;
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _errorMessage = null);
    if (!_formKey.currentState!.validate()) return;

    setState(() => _saving = true);
    try {
      await ref.read(repositoryProvider).updateProfile(
            fullName: _nameCtrl.text.trim(),
            phone: _phoneCtrl.text.trim(),
            avatarColorIndex: _avatarColorIndex,
          );
      await ref.read(authControllerProvider.notifier).refreshProfile();
      ref.invalidate(dashboardProvider);
      ref.invalidate(membersProvider);
      ref.invalidate(memberDetailsProvider);
      ref.invalidate(memberDashboardProvider);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Profile updated successfully.')),
        );
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _errorMessage = e.message);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _errorMessage = e.toString());
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider).user;
    final themeMode = ref.watch(themeModeProvider);
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final semantic = context.semanticColors;

    if (user == null) {
      return const Scaffold(body: LoadingStateView(message: 'Loading profile…'));
    }
    _syncFromUser(user);
    final currency = user.household?.currencySymbol ?? '৳';

    return Scaffold(
      appBar: AppBar(title: const Text('My Profile')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: Responsive.screenPadding(context, vertical: AppSpacing.md).copyWith(bottom: 96),
          children: [
            ResponsiveContentContainer(
              maxWidth: Responsive.maxFormWidth,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Read-Only Identity & Authoritative Balance Header
                  AppSurfaceCard(
                    padding: const EdgeInsets.all(AppSpacing.lg),
                    child: Column(
                      children: [
                        MemberAvatar(
                          name: _nameCtrl.text.trim().isNotEmpty
                              ? _nameCtrl.text.trim()
                              : user.fullName,
                          colorIndex: _avatarColorIndex,
                          size: 72,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Text(user.fullName, style: theme.textTheme.titleLarge),
                        const SizedBox(height: 2),
                        Text(user.email, style: theme.textTheme.bodySmall),
                        const SizedBox(height: AppSpacing.xs),
                        Wrap(
                          spacing: AppSpacing.xs,
                          runSpacing: AppSpacing.xs,
                          alignment: WrapAlignment.center,
                          children: [
                            StatusPill(
                              label: user.role,
                              backgroundColor: semantic.positiveTint,
                              foregroundColor: semantic.positiveText,
                            ),
                            StatusPill(
                              label: user.isActive ? 'ACTIVE' : 'INACTIVE',
                              backgroundColor: user.isActive
                                  ? semantic.positiveTint
                                  : semantic.negativeTint,
                              foregroundColor: user.isActive
                                  ? semantic.positiveText
                                  : semantic.negativeText,
                            ),
                            if (user.joiningDate.isNotEmpty)
                              StatusPill(
                                label:
                                    'Joined ${CurrencyFormatter.formatDisplayDate(user.joiningDate)}',
                                backgroundColor: semantic.surfaceSubtle,
                                foregroundColor: colorScheme.onSurfaceVariant,
                              ),
                          ],
                        ),
                        if (user.household != null) ...[
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            user.household!.name,
                            style: theme.textTheme.labelMedium,
                          ),
                        ],
                        const SizedBox(height: AppSpacing.md),
                        const Divider(),
                        const SizedBox(height: AppSpacing.sm),
                        Builder(
                          builder: (ctx) {
                            final dashboard = ref.watch(dashboardProvider).valueOrNull;
                            final activeGroup =
                                dashboard?.findActiveCombinedGroupForMember(user.membershipId);
                            final combinedGroupId = activeGroup?.id ??
                                (user.isCombined ? user.activeCombinedGroupId : null);
                            final isCombined =
                                combinedGroupId != null && combinedGroupId.isNotEmpty;

                            if (isCombined) {
                              return Column(
                                children: [
                                  if (activeGroup != null) ...[
                                    BalanceAmountText(
                                      key: const Key('profile_current_balance_amount'),
                                      amountPaisa: activeGroup.currentBalancePaisa,
                                      currencySymbol: currency,
                                      style: AppTypography.titleAmount(),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      'Combined Group Balance · ${activeGroup.name} (Read-Only)',
                                      style: theme.textTheme.labelSmall
                                          ?.copyWith(color: semantic.textMuted),
                                      textAlign: TextAlign.center,
                                    ),
                                  ] else
                                    StatusPill(
                                      label: 'Combined Member · Shared Group Balance',
                                      backgroundColor: semantic.positiveTint,
                                      foregroundColor: semantic.positiveText,
                                    ),
                                  const SizedBox(height: AppSpacing.xs),
                                  AppTextActionButton(
                                    key: const Key('profile_personal_dashboard_button'),
                                    label: 'Open My Combined Dashboard',
                                    icon: Icons.open_in_new_rounded,
                                    onPressed: () => context.push(
                                      AppRoutes.combinedGroupDashboard(combinedGroupId),
                                    ),
                                  ),
                                ],
                              );
                            }

                            final liveBalance =
                                dashboard?.resolveViewerBalance(user.membershipId)?.currentBalancePaisa ??
                                    user.currentBalancePaisa;
                            return Column(
                              children: [
                                BalanceAmountText(
                                  key: const Key('profile_current_balance_amount'),
                                  amountPaisa: liveBalance,
                                  currencySymbol: currency,
                                  style: AppTypography.titleAmount(),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'Current Balance (Server-Calculated · Read-Only)',
                                  style: theme.textTheme.labelSmall
                                      ?.copyWith(color: semantic.textMuted),
                                ),
                                if (user.membershipId != null && user.membershipId!.isNotEmpty) ...[
                                  const SizedBox(height: AppSpacing.xs),
                                  AppTextActionButton(
                                    key: const Key('profile_personal_dashboard_button'),
                                    label: 'Open My Personal Dashboard',
                                    icon: Icons.open_in_new_rounded,
                                    onPressed: () => context.push(
                                      AppRoutes.memberDashboard(user.membershipId!),
                                    ),
                                  ),
                                ],
                              ],
                            );
                          },
                        ),
                      ],
                    ),
                  ),

                  if (_errorMessage != null) ...[
                    const SizedBox(height: AppSpacing.md),
                    AppInlineBanner(
                      key: const Key('profile_error_banner'),
                      tone: AppBannerTone.error,
                      message: _errorMessage!,
                    ),
                  ],

                  const SizedBox(height: AppSpacing.md),

                  // Permitted Editable Fields
                  AppSurfaceCard(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Editable Account Information', style: theme.textTheme.titleMedium),
                        const SizedBox(height: 4),
                        Text(
                          'Email, household role, and balances are managed by the household Admin and backend ledger.',
                          style: theme.textTheme.bodySmall,
                        ),
                        const SizedBox(height: AppSpacing.md),
                        AppTextField(
                          key: const Key('profile_name_field'),
                          controller: _nameCtrl,
                          label: 'Full Name',
                          prefixIcon: Icons.person_outline_rounded,
                          enabled: !_saving,
                          textCapitalization: TextCapitalization.words,
                          onChanged: (_) => setState(() => _errorMessage = null),
                          validator: (v) => v == null || v.trim().length < 2
                              ? 'Enter your full name (at least 2 characters)'
                              : null,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        AppTextField(
                          key: const Key('profile_phone_field'),
                          controller: _phoneCtrl,
                          label: 'Phone Number (Optional)',
                          prefixIcon: Icons.phone_outlined,
                          keyboardType: TextInputType.phone,
                          enabled: !_saving,
                          onChanged: (_) {
                            if (_errorMessage != null) setState(() => _errorMessage = null);
                          },
                        ),
                        const SizedBox(height: AppSpacing.md),
                        Text('Avatar Accent Color', style: theme.textTheme.labelMedium),
                        const SizedBox(height: AppSpacing.xs),
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          children: List.generate(AppColors.avatarPalette.length, (idx) {
                            final selected = _avatarColorIndex == idx;
                            return Semantics(
                              button: true,
                              selected: selected,
                              label: 'Avatar color option ${idx + 1}',
                              child: InkWell(
                                onTap: _saving
                                    ? null
                                    : () => setState(() => _avatarColorIndex = idx),
                                customBorder: const CircleBorder(),
                                child: Padding(
                                  padding: const EdgeInsets.all(4),
                                  child: Container(
                                    width: 36,
                                    height: 36,
                                    decoration: BoxDecoration(
                                      color: AppColors.avatarPalette[idx],
                                      shape: BoxShape.circle,
                                      border: selected
                                          ? Border.all(color: colorScheme.onSurface, width: 2.5)
                                          : null,
                                    ),
                                    child: selected
                                        ? const Icon(
                                            Icons.check_rounded,
                                            color: Colors.white,
                                            size: 18,
                                          )
                                        : null,
                                  ),
                                ),
                              ),
                            );
                          }),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: AppSpacing.md),

                  // Appearance Selector (Light / Dark / System)
                  AppSurfaceCard(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Appearance', style: theme.textTheme.titleMedium),
                        const SizedBox(height: AppSpacing.xs),
                        SegmentedButton<ThemeMode>(
                          key: const Key('profile_theme_mode_selector'),
                          segments: const [
                            ButtonSegment(
                              value: ThemeMode.system,
                              icon: Icon(Icons.brightness_auto_outlined, size: 16),
                              label: Text('System'),
                            ),
                            ButtonSegment(
                              value: ThemeMode.light,
                              icon: Icon(Icons.light_mode_outlined, size: 16),
                              label: Text('Light'),
                            ),
                            ButtonSegment(
                              value: ThemeMode.dark,
                              icon: Icon(Icons.dark_mode_outlined, size: 16),
                              label: Text('Dark'),
                            ),
                          ],
                          selected: {themeMode},
                          onSelectionChanged: (selection) {
                            ref.read(themeModeProvider.notifier).state = selection.first;
                          },
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: AppSpacing.lg),

                  AppPrimaryButton(
                    key: const Key('profile_save_button'),
                    label: 'Save Profile',
                    icon: Icons.check_rounded,
                    isLoading: _saving,
                    onPressed: _save,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  AppSecondaryButton(
                    key: const Key('profile_change_password_button'),
                    label: user.isAdmin
                        ? 'Admin Password & Member Resets'
                        : 'Change Password',
                    icon: Icons.lock_reset_rounded,
                    onPressed: () => context.push(
                      user.isAdmin
                          ? AppRoutes.adminPasswordManagement
                          : AppRoutes.changePassword,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  AppDangerButton(
                    key: const Key('profile_sign_out_button'),
                    label: 'Sign Out',
                    icon: Icons.logout_rounded,
                    outlined: true,
                    onPressed: () => showLogoutConfirmationDialog(context),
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
