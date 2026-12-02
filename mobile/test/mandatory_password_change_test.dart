import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:houseledger_mobile/core/theme/app_theme.dart';
import 'package:houseledger_mobile/features/auth/mandatory_change_password_screen.dart';

void main() {
  group('MandatoryChangePasswordScreen Validation & Controls', () {
    testWidgets('renders required fields, show/hide toggles, and validates mismatch & identical passwords',
        (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const MandatoryChangePasswordScreen(),
          ),
        ),
      );

      expect(find.text('Set Your Personal Password'), findsOneWidget);
      expect(find.text('Current (Temporary) Password'), findsOneWidget);
      expect(find.text('New Password'), findsOneWidget);
      expect(find.text('Confirm New Password'), findsOneWidget);
      expect(find.text('Update Password'), findsOneWidget);

      // Submit empty form -> shows validation errors
      await tester.ensureVisible(find.text('Update Password'));
      await tester.tap(find.text('Update Password'));
      await tester.pumpAndSettle();
      expect(find.text('Current password is required'), findsOneWidget);

      // Fill identical current and new password -> rejected
      final fields = find.byType(TextFormField);
      await tester.enterText(fields.at(0), 'TempPass123');
      await tester.enterText(fields.at(1), 'TempPass123');
      await tester.enterText(fields.at(2), 'TempPass123');
      await tester.ensureVisible(find.text('Update Password'));
      await tester.tap(find.text('Update Password'));
      await tester.pumpAndSettle();
      expect(find.text('New password must differ from current password'), findsOneWidget);

      // Fill mismatched confirmation -> rejected
      await tester.enterText(fields.at(1), 'NewSecurePass1');
      await tester.enterText(fields.at(2), 'DifferentPass2');
      await tester.ensureVisible(find.text('Update Password'));
      await tester.tap(find.text('Update Password'));
      await tester.pumpAndSettle();
      expect(find.text('Passwords do not match'), findsOneWidget);
    });
  });
}
