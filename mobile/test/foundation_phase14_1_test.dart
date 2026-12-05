import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:houseledger_mobile/core/config/app_config.dart';
import 'package:houseledger_mobile/core/navigation/app_routes.dart';
import 'package:houseledger_mobile/core/network/api_client.dart';
import 'package:houseledger_mobile/core/realtime/socket_service.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/core/utils/responsive.dart';
import 'package:houseledger_mobile/core/widgets/fintech_widgets.dart';

void main() {
  setUpAll(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  group('AppConfig & Environment Parsing', () {
    test('parses environment names case-insensitively with safe fallback', () {
      expect(AppEnvironment.fromName('production'), AppEnvironment.production);
      expect(AppEnvironment.fromName('PROD'), AppEnvironment.production);
      expect(AppEnvironment.fromName('staging'), AppEnvironment.staging);
      expect(AppEnvironment.fromName('stage'), AppEnvironment.staging);
      expect(AppEnvironment.fromName('development'), AppEnvironment.development);
      expect(AppEnvironment.fromName('unknown'), AppEnvironment.development);
    });

    test('defaults to production HTTPS configuration without trailing slash', () {
      expect(AppConfig.environment, AppEnvironment.production);
      expect(AppConfig.apiBaseUrl, 'https://house-ledger-weld.vercel.app/api/v1');
      expect(AppConfig.socketUrl, 'https://house-ledger-weld.vercel.app');
      expect(AppConfig.apiBaseUrl.endsWith('/'), isFalse);
      expect(AppConfig.socketUrl.endsWith('/'), isFalse);
      expect(AppConfig.isSecureProductionTransport, isTrue);
      expect(AppConfig.connectTimeout.inSeconds, greaterThan(0));
      expect(AppConfig.receiveTimeout.inSeconds, greaterThan(0));
      expect(AppConfig.sendTimeout.inSeconds, greaterThan(0));
    });
    test('resolves platform-appropriate development loopback host for Android and iOS', () {
      expect(AppConfig.developmentLoopbackHostFor(TargetPlatform.android), '10.0.2.2');
      expect(AppConfig.developmentLoopbackHostFor(TargetPlatform.iOS), '127.0.0.1');
      expect(AppConfig.developmentLoopbackHostFor(TargetPlatform.macOS), '127.0.0.1');
      expect(
        AppConfig.developmentLoopbackHostFor(TargetPlatform.android, isWeb: true),
        '127.0.0.1',
      );
    });
  });

  group('Theme, Colors & Tabular Typography', () {
    test('light and dark themes register adaptive AppSemanticColors extensions', () {
      final light = AppTheme.lightTheme;
      final dark = AppTheme.darkTheme;

      expect(light.brightness, Brightness.light);
      expect(dark.brightness, Brightness.dark);
      expect(light.scaffoldBackgroundColor, AppColors.canvasLight);
      expect(dark.scaffoldBackgroundColor, AppColors.canvasDark);

      final lightSemantic = light.extension<AppSemanticColors>();
      final darkSemantic = dark.extension<AppSemanticColors>();
      expect(lightSemantic, isNotNull);
      expect(darkSemantic, isNotNull);
      expect(lightSemantic!.positiveText, AppColors.emeraldPositive);
      expect(darkSemantic!.positiveText, AppColors.emeraldPositiveDark);

      expect(
        light.pageTransitionsTheme.builders[TargetPlatform.iOS],
        isA<CupertinoPageTransitionsBuilder>(),
      );
      expect(
        light.pageTransitionsTheme.builders[TargetPlatform.android],
        isA<ZoomPageTransitionsBuilder>(),
      );
    });

    test('SocketService pauses cleanly for background and triggers resync on foreground resume', () {
      final socket = SocketService();
      var resyncCount = 0;
      socket.connect(
        accessToken: 'test-token',
        onReconnectFallback: () => resyncCount += 1,
      );
      expect(socket.currentStatus, SocketConnectionStatus.polling);

      socket.pauseForBackground();
      socket.resumeFromForeground();

      expect(socket.currentStatus, SocketConnectionStatus.polling);
      expect(resyncCount, 1);
      socket.dispose();
    });

    test('monetary typography enables tabular lining figures', () {
      expect(
        AppTypography.displayAmount().fontFeatures,
        contains(const FontFeature.tabularFigures()),
      );
      expect(
        AppTypography.titleAmount().fontFeatures,
        contains(const FontFeature.tabularFigures()),
      );
      expect(
        AppTypography.bodyAmount().fontFeatures,
        contains(const FontFeature.tabularFigures()),
      );
    });
  });

  group('Responsive Breakpoints', () {
    test('maps compact, medium, and expanded Material 3 breakpoints', () {
      expect(Responsive.sizeClassForWidth(360), ScreenSizeClass.compact);
      expect(Responsive.sizeClassForWidth(599), ScreenSizeClass.compact);
      expect(Responsive.sizeClassForWidth(600), ScreenSizeClass.medium);
      expect(Responsive.sizeClassForWidth(839), ScreenSizeClass.medium);
      expect(Responsive.sizeClassForWidth(840), ScreenSizeClass.expanded);
      expect(Responsive.sizeClassForWidth(1200), ScreenSizeClass.expanded);
    });
  });

  group('API Endpoints, Pagination & Navigation Routes', () {
    test('builds parameterized REST endpoints cleanly', () {
      expect(ApiEndpoints.login, '/auth/login');
      expect(ApiEndpoints.changePassword, '/auth/change-password');
      expect(ApiEndpoints.memberDashboard('m123'), '/dashboards/members/m123');
      expect(ApiEndpoints.approveRequest('req1'), '/approvals/req1/approve');
      expect(ApiEndpoints.rejectRequest('req1'), '/approvals/req1/reject');
    });

    test('parses PaginationMeta accurately', () {
      final meta = PaginationMeta.fromJson({
        'page': 2,
        'limit': 20,
        'total': 55,
        'totalPages': 3,
      });
      expect(meta.page, 2);
      expect(meta.limit, 20);
      expect(meta.total, 55);
      expect(meta.totalPages, 3);
      expect(meta.hasNextPage, isTrue);
      expect(meta.hasPreviousPage, isTrue);
    });

    test('builds parameterized navigation routes without public signup paths', () {
      expect(AppRoutes.login, '/login');
      expect(AppRoutes.mandatoryChangePassword, '/mandatory-change-password');
      expect(AppRoutes.memberDashboard('u9'), '/members/u9/dashboard');
      expect(AppRoutes.depositAddForMember(memberId: 'u9'), '/deposits/add?memberId=u9');
      expect(AppRoutes.depositAddForMember(), '/deposits/add');
      expect(AppRoutes.transactionEditRequest('t4'), '/transactions/t4/edit-request');
    });
  });

  group('Reusable Fintech Widgets', () {
    testWidgets('AppPrimaryButton handles taps and disables during loading', (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: Column(
              children: [
                AppPrimaryButton(
                  label: 'Save Expense',
                  onPressed: () => taps++,
                ),
                AppPrimaryButton(
                  label: 'Submitting',
                  isLoading: true,
                  onPressed: () => taps += 10,
                ),
              ],
            ),
          ),
        ),
      );

      await tester.tap(find.text('Save Expense'));
      await tester.pump();
      expect(taps, 1);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    });

    testWidgets('AppPasswordField toggles password visibility', (tester) async {
      final controller = TextEditingController(text: 'SecretPass123!');
      addTearDown(controller.dispose);

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: AppPasswordField(
              controller: controller,
              label: 'Password',
            ),
          ),
        ),
      );

      expect(find.byTooltip('Show password'), findsOneWidget);
      await tester.tap(find.byTooltip('Show password'));
      await tester.pump();
      expect(find.byTooltip('Hide password'), findsOneWidget);
    });

    testWidgets('AppAmountField enforces valid decimal currency input', (tester) async {
      final controller = TextEditingController();
      addTearDown(controller.dispose);

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: AppAmountField(controller: controller),
          ),
        ),
      );

      await tester.enterText(find.byType(TextFormField), '1250.75');
      expect(controller.text, '1250.75');

      await tester.enterText(find.byType(TextFormField), '1250.759');
      expect(controller.text, '1250.75');
    });

    testWidgets('AppMetricTile, ErrorStateView, EmptyStateView, and AppInlineBanner render in Dark Theme',
        (tester) async {
      var retried = false;

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: Scaffold(
            body: SingleChildScrollView(
              child: Column(
                children: [
                  const AppSectionHeader(title: 'Overview', subtitle: 'Current month'),
                  const AppMetricTile(
                    label: 'Total Deposits',
                    amountPaisa: 1250000,
                    caption: '4 active members',
                  ),
                  const AppInlineBanner(
                    title: 'Password Update Required',
                    message: 'Please set a permanent password before continuing.',
                    tone: AppBannerTone.warning,
                  ),
                  const EmptyStateView(
                    title: 'No Transactions Yet',
                    subtitle: 'Deposits and shared expenses will appear here.',
                  ),
                  ErrorStateView(
                    message: 'Could not reach server.',
                    onRetry: () => retried = true,
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      expect(find.text('Overview'), findsOneWidget);
      expect(find.text('Total Deposits'), findsOneWidget);
      expect(find.text('Password Update Required'), findsOneWidget);
      expect(find.text('No Transactions Yet'), findsOneWidget);

      await tester.tap(find.text('Retry'));
      await tester.pump();
      expect(retried, isTrue);
    });

    testWidgets('LoadingStateView and DashboardSkeletonView render cleanly', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: const Scaffold(
            body: Column(
              children: [
                LoadingStateView(message: 'Syncing ledger…'),
                Expanded(child: DashboardSkeletonView()),
              ],
            ),
          ),
        ),
      );

      expect(find.text('Syncing ledger…'), findsOneWidget);
      expect(find.byType(SkeletonBox), findsWidgets);
    });
  });
}
