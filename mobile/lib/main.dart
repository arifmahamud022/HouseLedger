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

class HouseLedgerApp extends ConsumerWidget {
  const HouseLedgerApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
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
        home: const Scaffold(
          body: LoadingStateView(message: 'Restoring household session…'),
        ),
      );
    }

    return MaterialApp.router(
      title: 'HouseLedger',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: themeMode,
      routerConfig: router,
    );
  }
}
