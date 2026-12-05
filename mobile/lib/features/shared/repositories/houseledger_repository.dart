import 'package:uuid/uuid.dart';
import '../../../core/network/api_client.dart';
import '../models/ledger_models.dart';

class HouseLedgerRepository {
  HouseLedgerRepository(this._api);

  final ApiClient _api;
  static const _uuid = Uuid();

  // --- Auth & Profile ---
  Future<({
    bool mustChangePassword,
    String? passwordChangeToken,
    String? accessToken,
    String? refreshToken,
    AuthUserProfile user,
  })> login({
    required String email,
    required String password,
  }) =>
      _api.post(
        '/auth/login',
        data: {'email': email, 'password': password, 'deviceInfo': 'flutter-android'},
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          return (
            mustChangePassword: map['mustChangePassword'] == true,
            passwordChangeToken: map['passwordChangeToken']?.toString(),
            accessToken: map['accessToken']?.toString(),
            refreshToken: map['refreshToken']?.toString(),
            user: AuthUserProfile.fromJson(Map<String, dynamic>.from(map['user'] as Map<dynamic, dynamic>)),
          );
        },
      );

  Future<AuthUserProfile> fetchMe() => _api.get(
        '/auth/me',
        parser: (data) => AuthUserProfile.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<void> logout(String? refreshToken) => _api.post(
        '/auth/logout',
        data: refreshToken != null ? {'refreshToken': refreshToken} : {},
        parser: (_) {},
      );

  Future<({String accessToken, String refreshToken, AuthUserProfile? user})> changePassword({
    required String currentPassword,
    required String newPassword,
    String? confirmPassword,
  }) =>
      _api.put(
        '/auth/change-password',
        data: {
          'currentPassword': currentPassword,
          'newPassword': newPassword,
          'confirmPassword': confirmPassword ?? newPassword,
          'deviceInfo': 'flutter-mobile',
        },
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          return (
            accessToken: map['accessToken'].toString(),
            refreshToken: map['refreshToken'].toString(),
            user: map['user'] is Map<dynamic, dynamic>
                ? AuthUserProfile.fromJson(Map<String, dynamic>.from(map['user'] as Map<dynamic, dynamic>))
                : null,
          );
        },
      );

  Future<void> updateProfile({
    required String fullName,
    required String phone,
    required int avatarColorIndex,
  }) =>
      _api.patch(
        ApiEndpoints.profile,
        data: {'fullName': fullName, 'phone': phone, 'avatarColorIndex': avatarColorIndex},
        parser: (_) {},
      );

  // --- Dashboards & Reports ---
  Future<HouseholdDashboardData> fetchHouseholdDashboard({String? yearMonth}) => _api.get(
        ApiEndpoints.householdDashboard,
        queryParameters: yearMonth != null ? {'yearMonth': yearMonth} : null,
        parser: (data) => HouseholdDashboardData.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<CombinedGroupDashboardData> fetchCombinedGroupDashboard(
    String groupId, {
    String? yearMonth,
  }) =>
      _api.get(
        ApiEndpoints.combinedGroupDashboard(groupId),
        queryParameters: yearMonth != null ? {'yearMonth': yearMonth} : null,
        parser: (data) =>
            CombinedGroupDashboardData.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<IndividualMemberDashboardData> fetchMemberDashboard(
    String memberId, {
    String? yearMonth,
  }) =>
      _api.get(
        ApiEndpoints.memberDashboard(memberId),
        queryParameters: yearMonth != null ? {'yearMonth': yearMonth} : null,
        parser: (data) =>
            IndividualMemberDashboardData.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<({
    MonthlyReportModel report,
    List<({String label, int expensesPaisa, int depositsPaisa})> trends,
  })> fetchMonthlySummary({String? yearMonth}) =>
      _api.get(
        ApiEndpoints.monthlySummary,
        queryParameters: yearMonth != null ? {'yearMonth': yearMonth} : null,
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          final trendsRaw = map['trends'] as List<dynamic>? ?? const [];
          return (
            report: MonthlyReportModel.fromJson(Map<String, dynamic>.from(map['report'] as Map<dynamic, dynamic>)),
            trends: trendsRaw.map((e) {
              final m = Map<String, dynamic>.from(e as Map<dynamic, dynamic>);
              return (
                label: (m['shortLabel'] ?? '').toString(),
                expensesPaisa: (m['totalExpensesPaisa'] as num?)?.toInt() ?? 0,
                depositsPaisa: (m['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
              );
            }).toList(),
          );
        },
      );

  // --- Members & Combined Groups ---
  Future<List<MemberModel>> fetchMembers() => _api.get(
        ApiEndpoints.members,
        parser: (data) => (data as List<dynamic>)
            .map((e) => MemberModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(),
      );

  Future<MemberModel> fetchMemberDetails(String memberId) => _api.get(
        ApiEndpoints.memberById(memberId),
        parser: (data) => MemberModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<MemberModel> createMember({
    required String fullName,
    required String email,
    required String temporaryPassword,
    required String role,
    required String joiningDate,
    String phone = '',
    int avatarColorIndex = 0,
  }) =>
      _api.post(
        ApiEndpoints.members,
        data: {
          'fullName': fullName,
          'email': email,
          'temporaryPassword': temporaryPassword,
          'role': role,
          'joiningDate': joiningDate,
          'phone': phone,
          'avatarColorIndex': avatarColorIndex,
        },
        parser: (data) => MemberModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<MemberModel> updateMember({
    required String memberId,
    required String displayName,
    required String role,
    required String joiningDate,
    String phone = '',
    int avatarColorIndex = 0,
  }) =>
      _api.patch(
        ApiEndpoints.memberById(memberId),
        data: {
          'displayName': displayName,
          'role': role,
          'joiningDate': joiningDate,
          'phone': phone,
          'avatarColorIndex': avatarColorIndex,
        },
        parser: (data) => MemberModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<MemberModel> setMemberStatus({
    required String memberId,
    required bool isActive,
    String? effectiveDate,
  }) =>
      _api.patch(
        ApiEndpoints.memberStatus(memberId),
        data: {
          'isActive': isActive,
          if (effectiveDate != null) 'effectiveDate': effectiveDate,
        },
        parser: (data) => MemberModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<void> resetMemberPassword({
    required String memberId,
    required String temporaryPassword,
  }) =>
      _api.post(
        ApiEndpoints.memberResetPassword(memberId),
        data: {'temporaryPassword': temporaryPassword},
        parser: (_) {},
      );

  Future<List<CombinedGroupModel>> fetchCombinedGroups({String status = 'ACTIVE'}) => _api.get(
        ApiEndpoints.combinedGroups,
        queryParameters: {'status': status},
        parser: (data) => (data as List<dynamic>)
            .map((e) => CombinedGroupModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
      );

  Future<CombinedGroupModel> createCombinedGroup({
    required List<String> memberIds,
    String? name,
  }) =>
      _api.post(
        ApiEndpoints.combinedGroups,
        idempotencyKey: _uuid.v4(),
        data: {
          'memberIds': memberIds,
          if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
        },
        parser: (data) => CombinedGroupModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<UncombinePreviewModel> fetchUncombinePreview(String groupId) => _api.get(
        ApiEndpoints.combinedGroupUncombinePreview(groupId),
        parser: (data) => UncombinePreviewModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<CombinedGroupModel> uncombineCombinedGroup(String groupId) => _api.post(
        ApiEndpoints.uncombineGroup(groupId),
        idempotencyKey: _uuid.v4(),
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          final groupJson = map['combinedGroup'] is Map<dynamic, dynamic>
              ? Map<String, dynamic>.from(map['combinedGroup'] as Map<dynamic, dynamic>)
              : map;
          return CombinedGroupModel.fromJson(groupJson);
        },
      );

  Future<HouseholdInfo> fetchHouseholdSettings() => _api.get(
        ApiEndpoints.householdSettings,
        parser: (data) => HouseholdInfo.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<DatabaseStatusModel> fetchDatabaseStatus() => _api.get(
        ApiEndpoints.householdDatabaseStatus,
        parser: (data) =>
            DatabaseStatusModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<HouseholdInfo> updateHouseholdSettings({
    required String name,
    String address = '',
    String notes = '',
  }) =>
      _api.patch(
        ApiEndpoints.householdSettings,
        data: {'name': name, 'address': address, 'notes': notes},
        parser: (data) => HouseholdInfo.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<String> regenerateInviteCode() => _api.post(
        ApiEndpoints.regenerateInviteCode,
        parser: (data) => Map<String, dynamic>.from(data as Map<dynamic, dynamic>)['inviteCode'].toString(),
      );

  Future<List<AuditLogModel>> fetchAuditLogs({int limit = 50}) => _api.get(
        ApiEndpoints.auditLogs,
        queryParameters: {'limit': limit},
        parser: (data) => (data as List<dynamic>)
            .map((e) => AuditLogModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
      );

  Future<PaginatedResult<AuditLogModel>> fetchAuditLogsPage({
    int page = 1,
    int limit = 50,
  }) =>
      _api.getPaginated(
        ApiEndpoints.auditLogs,
        queryParameters: {'page': page, 'limit': limit},
        itemParser: AuditLogModel.fromJson,
      );

  // --- Transactions ---
  Future<List<TransactionModel>> fetchTransactions({
    String? search,
    String? type,
    String? status,
    String? memberId,
    String? combinedGroupId,
    String? yearMonth,
    String? startDate,
    String? endDate,
    String sort = 'newest',
  }) async {
    final result = await fetchTransactionsPage(
      page: 1,
      limit: 100,
      search: search,
      type: type,
      status: status,
      memberId: memberId,
      combinedGroupId: combinedGroupId,
      yearMonth: yearMonth,
      startDate: startDate,
      endDate: endDate,
      sort: sort,
    );
    return result.items;
  }

  Future<PaginatedResult<TransactionModel>> fetchTransactionsPage({
    int page = 1,
    int limit = 50,
    String? search,
    String? type,
    String? status,
    String? memberId,
    String? combinedGroupId,
    String? yearMonth,
    String? startDate,
    String? endDate,
    String sort = 'newest',
  }) =>
      _api.getPaginated(
        ApiEndpoints.transactions,
        queryParameters: {
          'page': page,
          'limit': limit,
          'sort': sort,
          if (search != null && search.isNotEmpty) 'search': search,
          if (type != null && type.isNotEmpty) 'type': type,
          if (status != null && status.isNotEmpty) 'status': status,
          if (memberId != null && memberId.isNotEmpty) 'memberId': memberId,
          if (combinedGroupId != null && combinedGroupId.isNotEmpty)
            'combinedGroupId': combinedGroupId,
          if (yearMonth != null && yearMonth.isNotEmpty) 'yearMonth': yearMonth,
          if (startDate != null && startDate.isNotEmpty) 'startDate': startDate,
          if (endDate != null && endDate.isNotEmpty) 'endDate': endDate,
        },
        itemParser: TransactionModel.fromJson,
      );

  Future<({TransactionModel transaction, List<ApprovalRequestModel> requests})>
      fetchTransactionDetails(
    String transactionId,
  ) =>
          _api.get(
            ApiEndpoints.transactionById(transactionId),
            parser: (data) {
              final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
              return (
                transaction:
                    TransactionModel.fromJson(Map<String, dynamic>.from(map['transaction'] as Map<dynamic, dynamic>)),
                requests: (map['approvalRequests'] as List<dynamic>? ?? const [])
                    .map((e) => ApprovalRequestModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
                    .toList(growable: false),
              );
            },
          );

  Future<TransactionModel> createDeposit({
    required String targetMemberId,
    required int amountPaisa,
    required String effectiveDate,
    String title = 'Balance Deposit',
    String description = '',
    String? idempotencyKey,
  }) =>
      _api.post(
        ApiEndpoints.deposits,
        idempotencyKey: idempotencyKey ?? _uuid.v4(),
        data: {
          'targetMemberId': targetMemberId,
          'amountPaisa': amountPaisa,
          'effectiveDate': effectiveDate,
          'title': title,
          'description': description,
        },
        parser: (data) => TransactionModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  Future<TransactionModel> createExpense({
    required String title,
    required int amountPaisa,
    required String effectiveDate,
    required String paidByMemberId,
    String description = '',
    String? idempotencyKey,
  }) =>
      _api.post(
        ApiEndpoints.expenses,
        idempotencyKey: idempotencyKey ?? _uuid.v4(),
        data: {
          'title': title,
          'amountPaisa': amountPaisa,
          'effectiveDate': effectiveDate,
          'paidByMemberId': paidByMemberId,
          'description': description,
        },
        parser: (data) => TransactionModel.fromJson(Map<String, dynamic>.from(data as Map<dynamic, dynamic>)),
      );

  // --- Peer Approval Workflow ---
  Future<List<ApprovalRequestModel>> fetchApprovalRequests({String? status}) async {
    final result = await fetchApprovalRequestsPage(page: 1, limit: 100, status: status);
    return result.items;
  }

  Future<PaginatedResult<ApprovalRequestModel>> fetchApprovalRequestsPage({
    int page = 1,
    int limit = 50,
    String? status,
  }) =>
      _api.getPaginated(
        ApiEndpoints.approvals,
        queryParameters: {
          'page': page,
          'limit': limit,
          if (status != null && status.isNotEmpty) 'status': status,
        },
        itemParser: ApprovalRequestModel.fromJson,
      );

  Future<ApprovalRequestModel> fetchApprovalRequestDetails(String requestId) => _api.get(
        ApiEndpoints.approvalById(requestId),
        parser: (data) {
          final map = Map<String, dynamic>.from(data as Map<dynamic, dynamic>);
          return ApprovalRequestModel.fromJson(Map<String, dynamic>.from(map['request'] as Map<dynamic, dynamic>));
        },
      );

  Future<void> submitEditRequest({
    required String transactionId,
    required String reason,
    required Map<String, dynamic> proposedChanges,
    String? idempotencyKey,
  }) =>
      _api.post(
        ApiEndpoints.approvalEditRequest,
        idempotencyKey: idempotencyKey ?? _uuid.v4(),
        data: {
          'transactionId': transactionId,
          'reason': reason,
          'proposedChanges': proposedChanges,
        },
        parser: (_) {},
      );

  Future<void> submitDeleteRequest({
    required String transactionId,
    required String reason,
    String? idempotencyKey,
  }) =>
      _api.post(
        ApiEndpoints.approvalDeleteRequest,
        idempotencyKey: idempotencyKey ?? _uuid.v4(),
        data: {'transactionId': transactionId, 'reason': reason},
        parser: (_) {},
      );

  Future<void> approveRequest(
    String requestId, {
    String decisionNote = '',
    String? idempotencyKey,
  }) =>
      _api.post(
        ApiEndpoints.approveRequest(requestId),
        idempotencyKey: idempotencyKey ?? _uuid.v4(),
        data: {'decisionNote': decisionNote},
        parser: (_) {},
      );

  Future<void> rejectRequest(
    String requestId, {
    String decisionNote = '',
    String? idempotencyKey,
  }) =>
      _api.post(
        ApiEndpoints.rejectRequest(requestId),
        idempotencyKey: idempotencyKey ?? _uuid.v4(),
        data: {'decisionNote': decisionNote},
        parser: (_) {},
      );

  // --- Notifications ---
  Future<({List<NotificationModel> items, int unreadCount})> fetchNotifications() async {
    final pageResult = await fetchNotificationsPage(page: 1, limit: 50);
    return (items: pageResult.items, unreadCount: pageResult.unreadCount);
  }

  Future<({List<NotificationModel> items, int unreadCount, PaginationMeta meta})>
      fetchNotificationsPage({
    int page = 1,
    int limit = 50,
  }) =>
          _api.get(
            ApiEndpoints.notifications,
            queryParameters: {'page': page, 'limit': limit},
            parser: (data) {
              final map = data is Map<dynamic, dynamic>
                  ? Map<String, dynamic>.from(data)
                  : const <String, dynamic>{};
              final rawItems = map['items'] is List<dynamic>
                  ? map['items'] as List<dynamic>
                  : const <dynamic>[];
              final items = rawItems
                  .whereType<Map<dynamic, dynamic>>()
                  .map(
                    (e) => NotificationModel.fromJson(
                      Map<String, dynamic>.from(e),
                    ),
                  )
                  .toList(growable: false);
              final pagination = map['pagination'] is Map<dynamic, dynamic>
                  ? Map<String, dynamic>.from(map['pagination'] as Map<dynamic, dynamic>)
                  : null;
              final rawUnread = map['unreadCount'];
              final parsedUnread = rawUnread is num
                  ? rawUnread.toInt()
                  : (rawUnread is String ? int.tryParse(rawUnread.trim()) ?? 0 : 0);
              return (
                items: items,
                unreadCount: parsedUnread < 0 ? 0 : parsedUnread,
                meta: PaginationMeta.fromJson(pagination, fallbackCount: items.length),
              );
            },
          );

  Future<void> markNotificationRead(String notificationId) => _api.patch(
        ApiEndpoints.markNotificationRead(notificationId),
        parser: (_) {},
      );

  Future<void> markAllNotificationsRead() => _api.patch(
        ApiEndpoints.markAllNotificationsRead,
        parser: (_) {},
      );
}
