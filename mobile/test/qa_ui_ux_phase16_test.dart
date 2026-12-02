import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/core/utils/responsive.dart';
import 'package:houseledger_mobile/core/widgets/fintech_widgets.dart';
import 'package:houseledger_mobile/features/auth/login_screen.dart';
import 'package:houseledger_mobile/features/auth/mandatory_change_password_screen.dart';

Future<void> _setViewport(WidgetTester tester, Size size) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(() {
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });
}

void main() {
  group('Phase 16 Section 8 — Android Screen Sizes, Accessibility & State Views', () {
    const viewports = <String, Size>{
      'small_phone_360x640': Size(360, 640),
      'standard_phone_412x915': Size(412, 915),
      'tablet_840x1180': Size(840, 1180),
    };

    for (final entry in viewports.entries) {
      testWidgets('LoginScreen renders without overflow on ${entry.key} at 1.3x text scale',
          (tester) async {
        await _setViewport(tester, entry.value);

        await tester.pumpWidget(
          ProviderScope(
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: MediaQuery(
                data: MediaQueryData(
                  size: entry.value,
                  textScaler: const TextScaler.linear(1.3),
                ),
                child: const LoginScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        expect(find.byType(LoginScreen), findsOneWidget);
        expect(find.textContaining('Sign Up'), findsNothing);
        expect(find.textContaining('Google'), findsNothing);
      });

      testWidgets(
          'MandatoryChangePasswordScreen enforces PopScope(canPop: false) and renders cleanly on ${entry.key}',
          (tester) async {
        await _setViewport(tester, entry.value);

        await tester.pumpWidget(
          ProviderScope(
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: MediaQuery(
                data: MediaQueryData(
                  size: entry.value,
                  textScaler: const TextScaler.linear(1.3),
                ),
                child: const MandatoryChangePasswordScreen(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        final popScope = tester.widget<PopScope<dynamic>>(
          find
              .descendant(
                of: find.byType(MandatoryChangePasswordScreen),
                matching: find.byWidgetPredicate((w) => w is PopScope),
              )
              .first,
        );
        expect(popScope.canPop, isFalse);
        expect(find.byKey(const Key('mandatory_submit_button')), findsOneWidget);
      });
    }

    testWidgets('Primary & secondary buttons meet >= 48dp accessibility touch target requirement',
        (tester) async {
      await _setViewport(tester, const Size(412, 915));
      var primaryTapped = false;
      var secondaryTapped = false;

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  AppPrimaryButton(
                    key: const Key('qa_primary_btn'),
                    label: 'Add Shared Expense',
                    onPressed: () => primaryTapped = true,
                  ),
                  const SizedBox(height: 12),
                  AppSecondaryButton(
                    key: const Key('qa_secondary_btn'),
                    label: 'Cancel',
                    onPressed: () => secondaryTapped = true,
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      final primarySize = tester.getSize(find.byKey(const Key('qa_primary_btn')));
      final secondarySize = tester.getSize(find.byKey(const Key('qa_secondary_btn')));

      expect(primarySize.height, greaterThanOrEqualTo(48.0));
      expect(secondarySize.height, greaterThanOrEqualTo(48.0));

      await tester.tap(find.byKey(const Key('qa_primary_btn')));
      await tester.tap(find.byKey(const Key('qa_secondary_btn')));
      expect(primaryTapped, isTrue);
      expect(secondaryTapped, isTrue);
    });

    testWidgets('Loading, Empty, Error, and Skeleton feedback views render with retry actions',
        (tester) async {
      await _setViewport(tester, const Size(360, 640));
      var retried = false;

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: Scaffold(
            body: SingleChildScrollView(
              child: Column(
                children: [
                  const LoadingStateView(message: 'Loading ledger…'),
                  const EmptyStateView(
                    title: 'No transactions yet',
                    subtitle: 'Add a deposit or shared expense to get started.',
                  ),
                  ErrorStateView(
                    title: 'Connection unavailable',
                    message: 'Could not reach household ledger server.',
                    onRetry: () => retried = true,
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      expect(tester.takeException(), isNull);
      expect(find.text('Loading ledger…'), findsOneWidget);
      expect(find.text('No transactions yet'), findsOneWidget);
      expect(find.text('Connection unavailable'), findsOneWidget);

      await tester.ensureVisible(find.text('Retry'));
      await tester.tap(find.text('Retry'));
      await tester.pump();
      expect(retried, isTrue);
    });

    test('Responsive size class maps compact phone vs medium/expanded tablet navigation rail correctly',
        () {
      expect(Responsive.sizeClassForWidth(360), ScreenSizeClass.compact);
      expect(Responsive.sizeClassForWidth(412), ScreenSizeClass.compact);
      expect(Responsive.sizeClassForWidth(680), ScreenSizeClass.medium);
      expect(Responsive.sizeClassForWidth(900), ScreenSizeClass.expanded);
    });
  });
}
