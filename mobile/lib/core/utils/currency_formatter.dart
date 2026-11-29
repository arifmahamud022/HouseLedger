import 'package:intl/intl.dart';

class CurrencyFormatter {
  const CurrencyFormatter._();

  static final NumberFormat _wholeFmt = NumberFormat('#,##0', 'en_US');

  /// Formats integer paisa to crisp BDT string (e.g., 900000 -> "৳9,000", -50000 -> "-৳500").
  static String formatBdt(
    int paisa, {
    String symbol = '৳',
    bool showPlus = false,
  }) {
    final isNegative = paisa < 0;
    final absPaisa = paisa.abs();
    final whole = absPaisa ~/ 100;
    final frac = absPaisa % 100;
    final wholeStr = _wholeFmt.format(whole);
    final numeric = frac == 0 ? wholeStr : '$wholeStr.${frac.toString().padLeft(2, '0')}';

    final sign = isNegative
        ? '-'
        : (showPlus && paisa > 0)
            ? '+'
            : '';
    return '$sign$symbol$numeric';
  }

  /// Parses BDT decimal string (e.g., "3000.50") to integer paisa.
  static int? parseBdtToPaisa(String raw) {
    final cleaned = raw.trim().replaceAll(',', '').replaceAll('৳', '');
    if (cleaned.isEmpty) return null;
    final parsed = double.tryParse(cleaned);
    if (parsed == null || !parsed.isFinite || parsed <= 0) return null;
    final paisa = (parsed * 100).round();
    if (paisa <= 0 || paisa > 100000000000) return null;
    return paisa;
  }

  static String formatPaisaForInput(int paisa) {
    final whole = paisa ~/ 100;
    final frac = paisa % 100;
    return frac == 0 ? '$whole' : '$whole.${frac.toString().padLeft(2, '0')}';
  }

  static String todayIsoDate() => DateFormat('yyyy-MM-dd').format(DateTime.now());

  static String currentYearMonth() => DateFormat('yyyy-MM').format(DateTime.now());

  static String formatDisplayDate(String isoDate) {
    try {
      final dt = DateFormat('yyyy-MM-dd').parseStrict(isoDate);
      return DateFormat('dd MMM yyyy').format(dt);
    } catch (_) {
      return isoDate;
    }
  }

  static String formatDisplayDateTime(String isoTimestamp) {
    final trimmed = isoTimestamp.trim();
    if (trimmed.isEmpty) return '';
    try {
      final dt = DateTime.parse(trimmed).toLocal();
      return DateFormat('dd MMM yyyy, hh:mm a').format(dt);
    } catch (_) {
      return formatDisplayDate(trimmed);
    }
  }

  static String formatYearMonth(String yearMonth) {
    try {
      final dt = DateFormat('yyyy-MM').parseStrict(yearMonth);
      return DateFormat('MMMM yyyy').format(dt);
    } catch (_) {
      return yearMonth;
    }
  }

  static String shiftYearMonth(String yearMonth, int deltaMonths) {
    final parts = yearMonth.split('-');
    final year = int.tryParse(parts.first) ?? DateTime.now().year;
    final month = int.tryParse(parts.length > 1 ? parts[1] : '') ?? DateTime.now().month;
    final shifted = DateTime.utc(year, month + deltaMonths, 1);
    return DateFormat('yyyy-MM').format(shifted);
  }
}
