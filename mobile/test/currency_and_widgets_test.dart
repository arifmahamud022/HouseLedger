import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:houseledger_mobile/core/utils/currency_formatter.dart';
import 'package:houseledger_mobile/core/widgets/fintech_widgets.dart';

void main() {
  group('CurrencyFormatter (BDT Paisa Safety)', () {
    test('formats positive whole BDT amounts cleanly', () {
      expect(CurrencyFormatter.formatBdt(900000), '৳9,000');
      expect(CurrencyFormatter.formatBdt(500000, showPlus: true), '+৳5,000');
    });

    test('formats negative balances without restricting negative display', () {
      expect(CurrencyFormatter.formatBdt(-50000), '-৳500');
      expect(CurrencyFormatter.formatBdt(-125075), '-৳1,250.75');
    });

    test('formats fractional paisa values with 2 decimal digits', () {
      expect(CurrencyFormatter.formatBdt(33334), '৳333.34');
      expect(CurrencyFormatter.formatBdt(105), '৳1.05');
    });

    test('parses valid BDT inputs into exact integer paisa', () {
      expect(CurrencyFormatter.parseBdtToPaisa('1500'), 150000);
      expect(CurrencyFormatter.parseBdtToPaisa('1,250.50'), 125050);
      expect(CurrencyFormatter.parseBdtToPaisa('৳333.34'), 33334);
    });

    test('rejects zero, negative, or malformed BDT inputs', () {
      expect(CurrencyFormatter.parseBdtToPaisa('0'), isNull);
      expect(CurrencyFormatter.parseBdtToPaisa('-50'), isNull);
      expect(CurrencyFormatter.parseBdtToPaisa('abc'), isNull);
      expect(CurrencyFormatter.parseBdtToPaisa(''), isNull);
    });
  });

  group('Core Fintech Widgets', () {
    testWidgets('HeroBalanceCard renders household balance, deposits, expenses, and active count',
        (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: HeroBalanceCard(
              totalBalancePaisa: 1200000,
              totalDepositsPaisa: 1500000,
              totalExpensesPaisa: 300000,
              activeMembersCount: 4,
            ),
          ),
        ),
      );

      expect(find.text('Total Household Balance'), findsOneWidget);
      expect(find.text('৳12,000'), findsOneWidget);
      expect(find.text('৳15,000'), findsOneWidget);
      expect(find.text('৳3,000'), findsOneWidget);
      expect(find.text('4 Active'), findsOneWidget);
    });

    testWidgets('EmptyStateView and ErrorStateView render action button callbacks', (tester) async {
      var retried = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ErrorStateView(
              message: 'Network timeout',
              onRetry: () => retried = true,
            ),
          ),
        ),
      );

      expect(find.text('Something went wrong'), findsOneWidget);
      expect(find.text('Network timeout'), findsOneWidget);
      await tester.tap(find.text('Retry'));
      expect(retried, isTrue);
    });
  });
}
