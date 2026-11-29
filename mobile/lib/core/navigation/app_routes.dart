/// Type-safe route path constants and URI builders for HouseLedger GoRouter navigation.
///
/// Auth route rules:
/// - Only `/login` and `/mandatory-change-password` exist for authentication.
/// - No public registration, sign-up, OAuth callback, or forgot-password routes exist.
class AppRoutes {
  const AppRoutes._();

  // Authentication
  static const String login = '/login';
  static const String mandatoryChangePassword = '/mandatory-change-password';

  // Primary Shell Tabs
  static const String dashboard = '/dashboard';
  static const String transactions = '/transactions';
  static const String approvals = '/approvals';
  static const String more = '/more';

  // Members & Combined Member Groups
  static const String members = '/members';
  static const String memberAdd = '/members/add';
  static const String memberDashboardPattern = '/members/:memberId/dashboard';
  static const String memberDetailsPattern = '/members/:memberId/details';
  static const String memberEditPattern = '/members/:memberId/edit';
  static const String combinedMembersAdmin = '/admin/combined-groups';
  static const String combinedGroupDashboardPattern = '/combined-groups/:groupId/dashboard';

  // Transactions (Deposits & Expenses)
  static const String depositAdd = '/deposits/add';
  static const String expenseAdd = '/expenses/add';
  static const String transactionDetailsPattern = '/transactions/:transactionId';
  static const String transactionEditRequestPattern =
      '/transactions/:transactionId/edit-request';
  static const String transactionDeleteRequestPattern =
      '/transactions/:transactionId/delete-request';

  // Approvals
  static const String approvalDetailsPattern = '/approvals/:requestId';

  // Reports, Admin Panel & Settings
  static const String monthlySummary = '/monthly-summary';
  static const String profile = '/profile';
  static const String changePassword = '/profile/change-password';
  static const String adminPanel = '/admin';
  static const String adminPasswordManagement = '/admin/password-management';
  static const String householdSettings = '/settings/household';
  static const String notifications = '/notifications';

  // Parameterized URI Builders
  static String memberDashboard(String memberId) => '/members/$memberId/dashboard';
  static String memberDetails(String memberId) => '/members/$memberId/details';
  static String memberEdit(String memberId) => '/members/$memberId/edit';
  static String combinedGroupDashboard(String groupId) =>
      '/combined-groups/$groupId/dashboard';

  static String adminPasswordManagementUri({int tab = 0, String? memberId}) {
    final params = <String, String>{
      if (tab != 0) 'tab': '$tab',
      if (memberId != null && memberId.isNotEmpty) 'memberId': memberId,
    };
    if (params.isEmpty) return adminPasswordManagement;
    return Uri(path: adminPasswordManagement, queryParameters: params).toString();
  }

  static String depositAddForMember({String? memberId}) {
    if (memberId == null || memberId.isEmpty) {
      return depositAdd;
    }
    return Uri(path: depositAdd, queryParameters: {'memberId': memberId}).toString();
  }

  static String transactionDetails(String transactionId) => '/transactions/$transactionId';
  static String transactionEditRequest(String transactionId) =>
      '/transactions/$transactionId/edit-request';
  static String transactionDeleteRequest(String transactionId) =>
      '/transactions/$transactionId/delete-request';

  static String approvalDetails(String requestId) => '/approvals/$requestId';
}
