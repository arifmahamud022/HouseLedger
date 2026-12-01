/// Centralized REST API v1 endpoint definitions matching the HouseLedger backend.
///
/// Permanent authentication rules enforced across client and server:
/// - Only Email/Username and Password login is supported.
/// - No public registration, Google OAuth, social login, or forgot-password endpoints exist.
class ApiEndpoints {
  const ApiEndpoints._();

  // Health
  static const String health = '/health';

  // Authentication
  static const String login = '/auth/login';
  static const String refresh = '/auth/refresh';
  static const String logout = '/auth/logout';
  static const String me = '/auth/me';
  static const String changePassword = '/auth/change-password';

  // Profile & Household Settings
  static const String profile = '/profile';
  static const String householdSettings = '/household/settings';
  static const String householdDatabaseStatus = '/household/database-status';
  static const String regenerateInviteCode = '/household/invite-code/regenerate';
  static const String auditLogs = '/household/audit-logs';

  // Members (Admin-controlled creation & lifecycle; household-scoped reads)
  static const String members = '/members';
  static String memberById(String memberId) => '/members/$memberId';
  static String memberStatus(String memberId) => '/members/$memberId/status';
  static String memberDeactivate(String memberId) => '/members/$memberId/deactivate';
  static String memberReactivate(String memberId) => '/members/$memberId/reactivate';
  static String memberResetPassword(String memberId) => '/members/$memberId/reset-password';

  // Combined Member Groups (Admin-managed financial grouping; shared visibility)
  static const String combinedGroups = '/combined-groups';
  static String combinedGroupById(String groupId) => '/combined-groups/$groupId';
  static String combinedGroupUncombinePreview(String groupId) =>
      '/combined-groups/$groupId/uncombine-preview';
  static String uncombineGroup(String groupId) => '/combined-groups/$groupId/uncombine';

  // Transactions (Deposits & Shared Expenses)
  static const String transactions = '/transactions';
  static const String deposits = '/transactions/deposits';
  static const String expenses = '/transactions/expenses';
  static String transactionById(String transactionId) => '/transactions/$transactionId';

  // Dashboards & Financial Summaries (Backend-calculated)
  static const String householdDashboard = '/dashboards/household';
  static String memberDashboard(String memberId) => '/dashboards/members/$memberId';
  static String combinedGroupDashboard(String groupId) =>
      '/dashboards/combined-groups/$groupId';
  static const String monthlySummary = '/dashboards/monthly-summary';

  // Shared Transaction Edit / Delete Approvals
  static const String approvals = '/approvals';
  static const String approvalEditRequest = '/approvals/edit';
  static const String approvalDeleteRequest = '/approvals/delete';
  static String approvalById(String requestId) => '/approvals/$requestId';
  static String approveRequest(String requestId) => '/approvals/$requestId/approve';
  static String rejectRequest(String requestId) => '/approvals/$requestId/reject';

  // Notifications
  static const String notifications = '/notifications';
  static const String markAllNotificationsRead = '/notifications/read-all';
  static String markNotificationRead(String notificationId) =>
      '/notifications/$notificationId/read';
}
