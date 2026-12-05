import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/config/app_config.dart';
import 'core/navigation/app_router.dart';
import 'core/theme/app_theme.dart';
import 'core/widgets/fintech_widgets.dart';
import 'features/shared/providers/app_providers.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  AppConfig.assertValidConfiguration();
  runApp(const ProviderScope(child: HouseLedgerApp()));
}

class HouseLedgerApp extends ConsumerStatefulWidget {
  const HouseLedgerApp({super.key});

  @override
  ConsumerState<HouseLedgerApp> createState() => _HouseLedgerAppState();
}

class _HouseLedgerAppState extends ConsumerState<HouseLedgerApp>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.read(authControllerProvider.notifier).onAppLifecycleChanged(isResumed: true);
    } else if (state == AppLifecycleState.paused || state == AppLifecycleState.detached) {
      ref.read(authControllerProvider.notifier).onAppLifecycleChanged(isResumed: false);
    }
  }

  Widget _dismissKeyboardWrapper(BuildContext context, Widget? child) {
    return GestureDetector(
      behavior: HitTestBehavior.translucent,
      onTap: () {
        final currentFocus = FocusManager.instance.primaryFocus;
        if (currentFocus != null && !currentFocus.hasPrimaryFocus) {
          currentFocus.unfocus();
        } else {
          currentFocus?.unfocus();
        }
      },
      child: child ?? const SizedBox.shrink(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final router = ref.watch(appRouterProvider);
    final themeMode = ref.watch(themeModeProvider);

    if (auth.status == AuthStatus.unknown) {
      return MaterialApp(
        title: 'HouseLedger',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        themeMode: themeMode,
        builder: _dismissKeyboardWrapper,
        home: const Scaffold(
          body: SafeArea(
            child: LoadingStateView(message: 'Restoring household session…'),
          ),
        ),
      );
    }

    return MaterialApp.router(
      title: 'HouseLedger',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: themeMode,
      builder: _dismissKeyboardWrapper,
      routerConfig: router,
    );
  }
}
