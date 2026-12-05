int _parseNonNegativeInt(dynamic value) {
  if (value is num) {
    final parsed = value.toInt();
    return parsed < 0 ? 0 : parsed;
  }
  if (value is String) {
    final parsed = int.tryParse(value.trim());
    if (parsed != null) return parsed < 0 ? 0 : parsed;
  }
  return 0;
}

class HouseholdInfo {
  const HouseholdInfo({
    required this.id,
    required this.name,
    required this.currencyCode,
    required this.currencySymbol,
    this.inviteCode,
    this.address = '',
    this.notes = '',
  });

  final String id;
  final String name;
  final String currencyCode;
  final String currencySymbol;
  final String? inviteCode;
  final String address;
  final String notes;

  factory HouseholdInfo.fromJson(Map<String, dynamic> json) => HouseholdInfo(
        id: (json['id'] ?? json['_id'] ?? '').toString(),
        name: (json['name'] ?? '').toString(),
        currencyCode: (json['currencyCode'] ?? 'BDT').toString(),
        currencySymbol: (json['currencySymbol'] ?? '৳').toString(),
        inviteCode: json['inviteCode']?.toString(),
        address: (json['address'] ?? '').toString(),
        notes: (json['notes'] ?? '').toString(),
      );
}

class DatabaseStatusModel {
  const DatabaseStatusModel({
    required this.isLive,
    required this.statusLabel,
    this.engine = 'MongoDB',
    this.state = 'disconnected',
    this.latencyMs,
    this.membersCount = 0,
    this.transactionsCount = 0,
    this.approvalRequestsCount = 0,
    this.auditLogsCount = 0,
    this.checkedAt = '',
  });

  final bool isLive;
  final String statusLabel;
  final String engine;
  final String state;
  final int? latencyMs;
  final int membersCount;
  final int transactionsCount;
  final int approvalRequestsCount;
  final int auditLogsCount;
  final String checkedAt;

  factory DatabaseStatusModel.fromJson(Map<String, dynamic> json) {
    final collections = json['collections'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['collections'] as Map<dynamic, dynamic>)
        : const <String, dynamic>{};
    final live = json['isLive'] == true;
    return DatabaseStatusModel(
      isLive: live,
      statusLabel: (json['statusLabel'] ?? (live ? 'Database is Live' : 'Database Disconnected'))
          .toString(),
      engine: (json['engine'] ?? 'MongoDB').toString(),
      state: (json['state'] ?? (live ? 'connected' : 'disconnected')).toString(),
      latencyMs: (json['latencyMs'] as num?)?.toInt(),
      membersCount: (collections['members'] as num?)?.toInt() ?? 0,
      transactionsCount: (collections['transactions'] as num?)?.toInt() ?? 0,
      approvalRequestsCount: (collections['approvalRequests'] as num?)?.toInt() ?? 0,
      auditLogsCount: (collections['auditLogs'] as num?)?.toInt() ?? 0,
      checkedAt: (json['checkedAt'] ?? '').toString(),
    );
  }
}

class MemberModel {
  const MemberModel({
    required this.id,
    required this.userId,
    required this.displayName,
    required this.email,
    required this.phone,
    required this.role,
    required this.isActive,
    required this.joiningDate,
    required this.deactivatedDate,
    required this.avatarColorIndex,
    required this.totalDepositsPaisa,
    this.totalExpensePayerCreditPaisa = 0,
    required this.totalExpenseSharePaisa,
    required this.currentBalancePaisa,
    this.netSettlementTransferPaisa = 0,
    this.activeCombinedGroupId,
    this.mustChangePassword = false,
  });

  final String id;
  final String userId;
  final String displayName;
  final String email;
  final String phone;
  final String role;
  final bool isActive;
  final String joiningDate;
  final String deactivatedDate;
  final int avatarColorIndex;
  final int totalDepositsPaisa;
  final int totalExpensePayerCreditPaisa;
  final int totalExpenseSharePaisa;
  final int netSettlementTransferPaisa;
  final int currentBalancePaisa;
  final String? activeCombinedGroupId;
  final bool mustChangePassword;

  bool get isAdmin => role == 'ADMIN';
  bool get isCombined => activeCombinedGroupId != null && activeCombinedGroupId!.isNotEmpty;

  factory MemberModel.fromJson(Map<String, dynamic> json) => MemberModel(
        id: (json['id'] ?? json['memberId'] ?? json['_id'] ?? '').toString(),
        userId: (json['userId'] ?? '').toString(),
        displayName: (json['displayName'] ?? json['fullName'] ?? 'Member').toString(),
        email: (json['email'] ?? '').toString(),
        phone: (json['phone'] ?? '').toString(),
        role: (json['role'] ?? 'MEMBER').toString(),
        isActive: json['isActive'] != false,
        joiningDate: (json['joiningDate'] ?? '').toString(),
        deactivatedDate: (json['deactivatedDate'] ?? '').toString(),
        avatarColorIndex: (json['avatarColorIndex'] as num?)?.toInt() ?? 0,
        totalDepositsPaisa: (json['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
        totalExpensePayerCreditPaisa:
            (json['totalExpensePayerCreditPaisa'] as num?)?.toInt() ?? 0,
        totalExpenseSharePaisa: (json['totalExpenseSharePaisa'] as num?)?.toInt() ?? 0,
        netSettlementTransferPaisa: (json['netSettlementTransferPaisa'] as num?)?.toInt() ?? 0,
        currentBalancePaisa: (json['currentBalancePaisa'] as num?)?.toInt() ?? 0,
        activeCombinedGroupId: json['activeCombinedGroupId']?.toString(),
        mustChangePassword: json['mustChangePassword'] == true,
      );
}

class AuthUserProfile {
  const AuthUserProfile({
    required this.id,
    required this.fullName,
    required this.email,
    required this.phone,
    required this.avatarColorIndex,
    this.mustChangePassword = false,
    this.household,
    this.membershipId,
    this.role = 'MEMBER',
    this.joiningDate = '',
    this.isActive = true,
    this.currentBalancePaisa = 0,
    this.totalDepositsPaisa = 0,
    this.totalExpensePayerCreditPaisa = 0,
    this.totalExpenseSharePaisa = 0,
    this.netSettlementTransferPaisa = 0,
    this.activeCombinedGroupId,
  });

  final String id;
  final String fullName;
  final String email;
  final String phone;
  final int avatarColorIndex;
  final bool mustChangePassword;
  final HouseholdInfo? household;
  final String? membershipId;
  final String role;
  final String joiningDate;
  final bool isActive;
  final int currentBalancePaisa;
  final int totalDepositsPaisa;
  final int totalExpensePayerCreditPaisa;
  final int totalExpenseSharePaisa;
  final int netSettlementTransferPaisa;
  final String? activeCombinedGroupId;

  bool get isAdmin => role == 'ADMIN';
  bool get isCombined => activeCombinedGroupId != null && activeCombinedGroupId!.isNotEmpty;

  factory AuthUserProfile.fromJson(Map<String, dynamic> json) {
    final membership = json['membership'] as Map<String, dynamic>?;
    final household = json['household'] as Map<String, dynamic>?;
    return AuthUserProfile(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      fullName: (json['fullName'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      avatarColorIndex: (json['avatarColorIndex'] as num?)?.toInt() ?? 0,
      mustChangePassword: json['mustChangePassword'] == true,
      household: household != null ? HouseholdInfo.fromJson(household) : null,
      membershipId: membership?['id']?.toString(),
      role: (membership?['role'] ?? 'MEMBER').toString(),
      joiningDate: (membership?['joiningDate'] ?? '').toString(),
      isActive: membership?['isActive'] != false,
      currentBalancePaisa: (membership?['currentBalancePaisa'] as num?)?.toInt() ?? 0,
      totalDepositsPaisa: (membership?['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
      totalExpensePayerCreditPaisa:
          (membership?['totalExpensePayerCreditPaisa'] as num?)?.toInt() ?? 0,
      totalExpenseSharePaisa: (membership?['totalExpenseSharePaisa'] as num?)?.toInt() ?? 0,
      netSettlementTransferPaisa:
          (membership?['netSettlementTransferPaisa'] as num?)?.toInt() ?? 0,
      activeCombinedGroupId: membership?['activeCombinedGroupId']?.toString(),
    );
  }
}

class ExpenseShareModel {
  const ExpenseShareModel({
    required this.memberId,
    required this.memberName,
    required this.sharePaisa,
  });

  final String memberId;
  final String memberName;
  final int sharePaisa;

  factory ExpenseShareModel.fromJson(Map<String, dynamic> json) => ExpenseShareModel(
        memberId: (json['memberId'] ?? '').toString(),
        memberName: (json['memberName'] ?? 'Member').toString(),
        sharePaisa: (json['sharePaisa'] as num?)?.toInt() ?? 0,
      );
}

class TransactionMemberImpactModel {
  const TransactionMemberImpactModel({
    required this.memberId,
    required this.memberName,
    required this.isPayer,
    required this.payerCreditPaisa,
    required this.sharePaisa,
    required this.netImpactPaisa,
  });

  final String memberId;
  final String memberName;
  final bool isPayer;
  final int payerCreditPaisa;
  final int sharePaisa;
  final int netImpactPaisa;

  factory TransactionMemberImpactModel.fromJson(Map<String, dynamic> json) =>
      TransactionMemberImpactModel(
        memberId: (json['memberId'] ?? '').toString(),
        memberName: (json['memberName'] ?? 'Member').toString(),
        isPayer: json['isPayer'] == true,
        payerCreditPaisa: (json['payerCreditPaisa'] as num?)?.toInt() ?? 0,
        sharePaisa: (json['sharePaisa'] as num?)?.toInt() ?? 0,
        netImpactPaisa: (json['netImpactPaisa'] as num?)?.toInt() ?? 0,
      );
}

class TransactionFinancialBreakdownModel {
  const TransactionFinancialBreakdownModel({
    required this.entryCategory,
    this.expenseAmountPaisa = 0,
    this.payerCreditPaisa = 0,
    this.paidByMemberId,
    this.paidByName = '',
    this.payerCombinedGroupId,
    this.payerCombinedGroupName,
    this.totalExpenseSharesPaisa = 0,
    this.netHouseholdImpactPaisa = 0,
    this.memberImpacts = const [],
  });

  final String entryCategory;
  final int expenseAmountPaisa;
  final int payerCreditPaisa;
  final String? paidByMemberId;
  final String paidByName;
  final String? payerCombinedGroupId;
  final String? payerCombinedGroupName;
  final int totalExpenseSharesPaisa;
  final int netHouseholdImpactPaisa;
  final List<TransactionMemberImpactModel> memberImpacts;

  factory TransactionFinancialBreakdownModel.fromJson(Map<String, dynamic> json) =>
      TransactionFinancialBreakdownModel(
        entryCategory: (json['entryCategory'] ?? '').toString(),
        expenseAmountPaisa: (json['expenseAmountPaisa'] as num?)?.toInt() ?? 0,
        payerCreditPaisa: (json['payerCreditPaisa'] as num?)?.toInt() ?? 0,
        paidByMemberId: json['paidByMemberId']?.toString(),
        paidByName: (json['paidByName'] ?? '').toString(),
        payerCombinedGroupId: json['payerCombinedGroupId']?.toString(),
        payerCombinedGroupName: json['payerCombinedGroupName']?.toString(),
        totalExpenseSharesPaisa: (json['totalExpenseSharesPaisa'] as num?)?.toInt() ?? 0,
        netHouseholdImpactPaisa: (json['netHouseholdImpactPaisa'] as num?)?.toInt() ?? 0,
        memberImpacts: (json['memberImpacts'] as List<dynamic>? ?? const [])
            .map(
              (e) => TransactionMemberImpactModel.fromJson(
                Map<String, dynamic>.from(e as Map<dynamic, dynamic>),
              ),
            )
            .toList(growable: false),
      );
}

class TransactionModel {
  const TransactionModel({
    required this.id,
    required this.type,
    required this.status,
    required this.title,
    required this.description,
    required this.amountPaisa,
    required this.effectiveDate,
    required this.targetMemberId,
    required this.targetMemberName,
    required this.paidByMemberId,
    required this.paidByName,
    required this.createdByUserId,
    required this.createdByName,
    required this.shares,
    required this.revisionCount,
    this.payerCreditPaisa = 0,
    this.payerCombinedGroupId,
    this.fromMemberId = '',
    this.fromMemberName = '',
    this.toMemberId = '',
    this.toMemberName = '',
    this.combinedGroupId,
    this.groupSignedImpactPaisa,
    this.groupPayerCreditPaisa,
    this.groupCombinedSharePaisa,
    this.groupEntryCategory,
    this.memberSignedImpactPaisa,
    this.memberPayerCreditPaisa,
    this.memberSharePaisa,
    this.memberEntryCategory,
    this.financialBreakdown,
    this.createdAt = '',
    this.reversedAt = '',
  });

  final String id;
  final String type;
  final String status;
  final String title;
  final String description;
  final int amountPaisa;
  final String effectiveDate;
  final String targetMemberId;
  final String targetMemberName;
  final String paidByMemberId;
  final String paidByName;
  final String createdByUserId;
  final String createdByName;
  final List<ExpenseShareModel> shares;
  final int revisionCount;
  final int payerCreditPaisa;
  final String? payerCombinedGroupId;
  final String fromMemberId;
  final String fromMemberName;
  final String toMemberId;
  final String toMemberName;
  final String? combinedGroupId;
  final int? groupSignedImpactPaisa;
  final int? groupPayerCreditPaisa;
  final int? groupCombinedSharePaisa;
  final String? groupEntryCategory;
  final int? memberSignedImpactPaisa;
  final int? memberPayerCreditPaisa;
  final int? memberSharePaisa;
  final String? memberEntryCategory;
  final TransactionFinancialBreakdownModel? financialBreakdown;
  final String createdAt;
  final String reversedAt;

  bool get isDeposit => type == 'DEPOSIT';
  bool get isBalanceTransfer => type == 'BALANCE_TRANSFER';
  bool get isExpense => type == 'EXPENSE';
  bool get isReversed => status == 'REVERSED';

  factory TransactionModel.fromJson(Map<String, dynamic> json) {
    final groupImpact = json['groupImpact'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['groupImpact'] as Map<dynamic, dynamic>)
        : null;
    final memberImpact = json['memberImpact'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['memberImpact'] as Map<dynamic, dynamic>)
        : null;
    final breakdown = json['financialBreakdown'] is Map<dynamic, dynamic>
        ? TransactionFinancialBreakdownModel.fromJson(
            Map<String, dynamic>.from(json['financialBreakdown'] as Map<dynamic, dynamic>),
          )
        : null;
    final txType = (json['type'] ?? 'EXPENSE').toString();
    final amount = (json['amountPaisa'] as num?)?.toInt() ?? 0;
    final parsedPayerCredit = (json['payerCreditPaisa'] as num?)?.toInt() ??
        (txType == 'EXPENSE' ? amount : 0);

    return TransactionModel(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      type: txType,
      status: (json['status'] ?? 'ACTIVE').toString(),
      title: (json['title'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      amountPaisa: amount,
      effectiveDate: (json['effectiveDate'] ?? '').toString(),
      targetMemberId: (json['targetMemberId'] ?? '').toString(),
      targetMemberName: (json['targetMemberName'] ?? '').toString(),
      paidByMemberId: (json['paidByMemberId'] ?? '').toString(),
      paidByName: (json['paidByName'] ?? '').toString(),
      createdByUserId: (json['createdByUserId'] ?? '').toString(),
      createdByName: (json['createdByName'] ?? '').toString(),
      shares: (json['shares'] as List<dynamic>? ?? const [])
          .map((e) => ExpenseShareModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
          .toList(),
      revisionCount: (json['revisionCount'] as num?)?.toInt() ?? 0,
      payerCreditPaisa: parsedPayerCredit,
      payerCombinedGroupId: json['payerCombinedGroupId']?.toString(),
      fromMemberId: (json['fromMemberId'] ?? '').toString(),
      fromMemberName: (json['fromMemberName'] ?? '').toString(),
      toMemberId: (json['toMemberId'] ?? '').toString(),
      toMemberName: (json['toMemberName'] ?? '').toString(),
      combinedGroupId: json['combinedGroupId']?.toString(),
      groupSignedImpactPaisa: (groupImpact?['signedImpactPaisa'] as num?)?.toInt(),
      groupPayerCreditPaisa: (groupImpact?['payerCreditPaisa'] as num?)?.toInt(),
      groupCombinedSharePaisa: (groupImpact?['combinedSharePaisa'] as num?)?.toInt(),
      groupEntryCategory: groupImpact?['entryCategory']?.toString(),
      memberSignedImpactPaisa: (memberImpact?['signedImpactPaisa'] as num?)?.toInt(),
      memberPayerCreditPaisa: (memberImpact?['payerCreditPaisa'] as num?)?.toInt(),
      memberSharePaisa: (memberImpact?['sharePaisa'] as num?)?.toInt(),
      memberEntryCategory: memberImpact?['entryCategory']?.toString(),
      financialBreakdown: breakdown,
      createdAt: (json['createdAt'] ?? '').toString(),
      reversedAt: (json['reversedAt'] ?? '').toString(),
    );
  }
}

class ApprovalRequestModel {
  const ApprovalRequestModel({
    required this.id,
    required this.transactionId,
    required this.requestType,
    required this.status,
    required this.reason,
    required this.requesterUserId,
    required this.requesterName,
    required this.originalCreatorUserId,
    required this.originalCreatorName,
    required this.originalSnapshot,
    required this.proposedChanges,
    required this.reviewerName,
    required this.decisionNote,
    required this.canViewerDecide,
    required this.ineligibilityReason,
    this.createdAt = '',
    this.decidedAt = '',
  });

  final String id;
  final String transactionId;
  final String requestType;
  final String status;
  final String reason;
  final String requesterUserId;
  final String requesterName;
  final String originalCreatorUserId;
  final String originalCreatorName;
  final Map<String, dynamic> originalSnapshot;
  final Map<String, dynamic>? proposedChanges;
  final String reviewerName;
  final String decisionNote;
  final bool canViewerDecide;
  final String? ineligibilityReason;
  final String createdAt;
  final String decidedAt;

  bool get isPending => status == 'PENDING';
  bool get isApproved => status == 'APPROVED';
  bool get isRejected => status == 'REJECTED';
  bool get isEdit => requestType == 'EDIT';

  factory ApprovalRequestModel.fromJson(Map<String, dynamic> json) {
    final eligibility = json['viewerEligibility'] as Map<String, dynamic>?;
    return ApprovalRequestModel(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      transactionId: (json['transactionId'] ?? '').toString(),
      requestType: (json['requestType'] ?? 'EDIT').toString(),
      status: (json['status'] ?? 'PENDING').toString(),
      reason: (json['reason'] ?? '').toString(),
      requesterUserId: (json['requesterUserId'] ?? '').toString(),
      requesterName: (json['requesterName'] ?? '').toString(),
      originalCreatorUserId: (json['originalCreatorUserId'] ?? '').toString(),
      originalCreatorName: (json['originalCreatorName'] ?? '').toString(),
      originalSnapshot: json['originalSnapshot'] is Map<dynamic, dynamic>
          ? Map<String, dynamic>.from(json['originalSnapshot'] as Map<dynamic, dynamic>)
          : const {},
      proposedChanges: json['proposedChanges'] is Map<dynamic, dynamic>
          ? Map<String, dynamic>.from(json['proposedChanges'] as Map<dynamic, dynamic>)
          : null,
      reviewerName: (json['reviewerName'] ?? '').toString(),
      decisionNote: (json['decisionNote'] ?? '').toString(),
      canViewerDecide: eligibility?['eligible'] == true,
      ineligibilityReason: eligibility?['reason']?.toString(),
      createdAt: (json['createdAt'] ?? '').toString(),
      decidedAt: (json['decidedAt'] ?? '').toString(),
    );
  }
}

class MonthlyMemberStatementModel {
  const MonthlyMemberStatementModel({
    required this.memberId,
    required this.displayName,
    required this.openingBalancePaisa,
    required this.monthlyDepositsPaisa,
    this.monthlyExpensePayerCreditPaisa = 0,
    required this.monthlyExpenseSharePaisa,
    this.monthlyNetTransfersPaisa = 0,
    required this.closingBalancePaisa,
  });

  final String memberId;
  final String displayName;
  final int openingBalancePaisa;
  final int monthlyDepositsPaisa;
  final int monthlyExpensePayerCreditPaisa;
  final int monthlyExpenseSharePaisa;
  final int monthlyNetTransfersPaisa;
  final int closingBalancePaisa;

  factory MonthlyMemberStatementModel.fromJson(Map<String, dynamic> json) =>
      MonthlyMemberStatementModel(
        memberId: (json['memberId'] ?? '').toString(),
        displayName: (json['displayName'] ?? '').toString(),
        openingBalancePaisa: (json['openingBalancePaisa'] as num?)?.toInt() ?? 0,
        monthlyDepositsPaisa: (json['monthlyDepositsPaisa'] as num?)?.toInt() ?? 0,
        monthlyExpensePayerCreditPaisa:
            (json['monthlyExpensePayerCreditPaisa'] as num?)?.toInt() ?? 0,
        monthlyExpenseSharePaisa: (json['monthlyExpenseSharePaisa'] as num?)?.toInt() ?? 0,
        monthlyNetTransfersPaisa: (json['monthlyNetTransfersPaisa'] as num?)?.toInt() ?? 0,
        closingBalancePaisa: (json['closingBalancePaisa'] as num?)?.toInt() ?? 0,
      );
}

class MonthlyReportModel {
  const MonthlyReportModel({
    required this.yearMonth,
    required this.openingBalancePaisa,
    required this.monthlyDepositsPaisa,
    required this.monthlyExpensesPaisa,
    this.monthlyExpensePayerCreditsPaisa = 0,
    required this.closingBalancePaisa,
    required this.depositCount,
    required this.expenseCount,
    required this.memberStatements,
  });

  final String yearMonth;
  final int openingBalancePaisa;
  final int monthlyDepositsPaisa;
  final int monthlyExpensesPaisa;
  final int monthlyExpensePayerCreditsPaisa;
  final int closingBalancePaisa;
  final int depositCount;
  final int expenseCount;
  final List<MonthlyMemberStatementModel> memberStatements;

  factory MonthlyReportModel.fromJson(Map<String, dynamic> json) => MonthlyReportModel(
        yearMonth: (json['yearMonth'] ?? '').toString(),
        openingBalancePaisa: (json['openingBalancePaisa'] as num?)?.toInt() ?? 0,
        monthlyDepositsPaisa: (json['monthlyDepositsPaisa'] as num?)?.toInt() ?? 0,
        monthlyExpensesPaisa: (json['monthlyExpensesPaisa'] as num?)?.toInt() ?? 0,
        monthlyExpensePayerCreditsPaisa:
            (json['monthlyExpensePayerCreditsPaisa'] as num?)?.toInt() ?? 0,
        closingBalancePaisa: (json['closingBalancePaisa'] as num?)?.toInt() ?? 0,
        depositCount: (json['depositCount'] as num?)?.toInt() ?? 0,
        expenseCount: (json['expenseCount'] as num?)?.toInt() ?? 0,
        memberStatements: (json['memberStatements'] as List<dynamic>? ?? const [])
            .map((e) => MonthlyMemberStatementModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(),
      );
}

class NotificationModel {
  const NotificationModel({
    required this.id,
    required this.type,
    required this.title,
    required this.message,
    required this.referenceType,
    required this.referenceId,
    required this.isRead,
    required this.createdAt,
    this.actorName = '',
  });

  final String id;
  final String type;
  final String title;
  final String message;
  final String referenceType;
  final String referenceId;
  final bool isRead;
  final String createdAt;
  final String actorName;

  factory NotificationModel.fromJson(Map<String, dynamic> json) => NotificationModel(
        id: (json['id'] ?? json['_id'] ?? '').toString(),
        type: (json['type'] ?? '').toString(),
        title: (json['title'] ?? '').toString(),
        message: (json['message'] ?? '').toString(),
        referenceType: (json['referenceType'] ?? '').toString(),
        referenceId: (json['referenceId'] ?? '').toString(),
        isRead: json['isRead'] == true,
        createdAt: (json['createdAt'] ?? '').toString(),
        actorName: (json['actorName'] ?? '').toString(),
      );
}

class AuditLogModel {
  const AuditLogModel({
    required this.id,
    required this.action,
    required this.actorName,
    required this.targetType,
    required this.targetId,
    required this.summary,
    required this.createdAt,
  });

  final String id;
  final String action;
  final String actorName;
  final String targetType;
  final String targetId;
  final String summary;
  final String createdAt;

  factory AuditLogModel.fromJson(Map<String, dynamic> json) => AuditLogModel(
        id: (json['id'] ?? json['_id'] ?? '').toString(),
        action: (json['action'] ?? '').toString(),
        actorName: (json['actorName'] ?? 'Member').toString(),
        targetType: (json['targetType'] ?? '').toString(),
        targetId: (json['targetId'] ?? '').toString(),
        summary: (json['summary'] ?? '').toString(),
        createdAt: (json['createdAt'] ?? '').toString(),
      );
}

/// Backend-computed Combined Group summary (two individual members grouped financially;
/// still counted as 2 separate shares in all backend expense calculations).
class CombinedGroupModel {
  const CombinedGroupModel({
    required this.id,
    required this.name,
    required this.status,
    required this.memberIds,
    required this.memberCount,
    required this.combinedDate,
    required this.combinedByName,
    this.uncombinedDate = '',
    this.uncombinedByName = '',
    required this.totalDepositsPaisa,
    this.totalExpensePayerCreditPaisa = 0,
    required this.totalExpenseSharePaisa,
    this.netSettlementTransferPaisa = 0,
    required this.currentBalancePaisa,
    required this.members,
  });

  final String id;
  final String name;
  final String status;
  final List<String> memberIds;
  final int memberCount;
  final String combinedDate;
  final String combinedByName;
  final String uncombinedDate;
  final String uncombinedByName;
  final int totalDepositsPaisa;
  final int totalExpensePayerCreditPaisa;
  final int totalExpenseSharePaisa;
  final int netSettlementTransferPaisa;
  final int currentBalancePaisa;
  final List<MemberModel> members;

  bool get isActive => status == 'ACTIVE';

  factory CombinedGroupModel.fromJson(Map<String, dynamic> json) => CombinedGroupModel(
        id: (json['id'] ?? json['_id'] ?? '').toString(),
        name: (json['name'] ?? 'Combined Group').toString(),
        status: (json['status'] ?? 'ACTIVE').toString(),
        memberIds: (json['memberIds'] as List<dynamic>? ?? const [])
            .map((e) => e.toString())
            .toList(growable: false),
        memberCount: (json['memberCount'] as num?)?.toInt() ?? 2,
        combinedDate: (json['combinedDate'] ?? '').toString(),
        combinedByName: (json['combinedByName'] ?? '').toString(),
        uncombinedDate: (json['uncombinedDate'] ?? '').toString(),
        uncombinedByName: (json['uncombinedByName'] ?? '').toString(),
        totalDepositsPaisa: (json['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
        totalExpensePayerCreditPaisa:
            (json['totalExpensePayerCreditPaisa'] as num?)?.toInt() ?? 0,
        totalExpenseSharePaisa: (json['totalExpenseSharePaisa'] as num?)?.toInt() ?? 0,
        netSettlementTransferPaisa: (json['netSettlementTransferPaisa'] as num?)?.toInt() ?? 0,
        currentBalancePaisa: (json['currentBalancePaisa'] as num?)?.toInt() ?? 0,
        members: (json['members'] as List<dynamic>? ?? const [])
            .map((e) => MemberModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
      );
}

/// Backend-computed unified balance row for the Main Dashboard member balance overview.
/// Represents either a `COMBINED_GROUP` (2 individual members) or an ungrouped `MEMBER`.
class DisplayBalanceItem {
  const DisplayBalanceItem({
    required this.entityType,
    required this.id,
    required this.name,
    required this.memberCount,
    required this.memberIds,
    this.members = const [],
    this.isActive = true,
    this.role = 'MEMBER',
    this.avatarColorIndex = 0,
    this.joiningDate = '',
    required this.totalDepositsPaisa,
    this.totalExpensePayerCreditPaisa = 0,
    required this.totalExpenseSharePaisa,
    this.netSettlementTransferPaisa = 0,
    required this.currentBalancePaisa,
  });

  final String entityType;
  final String id;
  final String name;
  final int memberCount;
  final List<String> memberIds;
  final List<MemberModel> members;
  final bool isActive;
  final String role;
  final int avatarColorIndex;
  final String joiningDate;
  final int totalDepositsPaisa;
  final int totalExpensePayerCreditPaisa;
  final int totalExpenseSharePaisa;
  final int netSettlementTransferPaisa;
  final int currentBalancePaisa;

  bool get isCombinedGroup => entityType == 'COMBINED_GROUP';
  bool get isAdmin => !isCombinedGroup && role == 'ADMIN';

  factory DisplayBalanceItem.fromMember(MemberModel member) => DisplayBalanceItem(
        entityType: 'MEMBER',
        id: member.id,
        name: member.displayName,
        memberCount: 1,
        memberIds: [member.id],
        isActive: member.isActive,
        role: member.role,
        avatarColorIndex: member.avatarColorIndex,
        joiningDate: member.joiningDate,
        totalDepositsPaisa: member.totalDepositsPaisa,
        totalExpensePayerCreditPaisa: member.totalExpensePayerCreditPaisa,
        totalExpenseSharePaisa: member.totalExpenseSharePaisa,
        netSettlementTransferPaisa: member.netSettlementTransferPaisa,
        currentBalancePaisa: member.currentBalancePaisa,
      );

  factory DisplayBalanceItem.fromJson(Map<String, dynamic> json) => DisplayBalanceItem(
        entityType: (json['entityType'] ?? 'MEMBER').toString(),
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? '').toString(),
        memberCount: (json['memberCount'] as num?)?.toInt() ?? 1,
        memberIds: (json['memberIds'] as List<dynamic>? ?? const [])
            .map((e) => e.toString())
            .toList(growable: false),
        members: (json['members'] as List<dynamic>? ?? const [])
            .map((e) => MemberModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
        isActive: json['isActive'] != false,
        role: (json['role'] ?? 'MEMBER').toString(),
        avatarColorIndex: (json['avatarColorIndex'] as num?)?.toInt() ?? 0,
        joiningDate: (json['joiningDate'] ?? '').toString(),
        totalDepositsPaisa: (json['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
        totalExpensePayerCreditPaisa:
            (json['totalExpensePayerCreditPaisa'] as num?)?.toInt() ?? 0,
        totalExpenseSharePaisa: (json['totalExpenseSharePaisa'] as num?)?.toInt() ?? 0,
        netSettlementTransferPaisa: (json['netSettlementTransferPaisa'] as num?)?.toInt() ?? 0,
        currentBalancePaisa: (json['currentBalancePaisa'] as num?)?.toInt() ?? 0,
      );
}

class CombinedGroupMonthlyStatementModel {
  const CombinedGroupMonthlyStatementModel({
    required this.yearMonth,
    required this.openingBalancePaisa,
    required this.monthlyDepositsPaisa,
    this.monthlyExpensePayerCreditPaisa = 0,
    required this.monthlyExpenseSharePaisa,
    this.monthlyNetTransfersPaisa = 0,
    required this.closingBalancePaisa,
    this.memberStatements = const [],
  });

  final String yearMonth;
  final int openingBalancePaisa;
  final int monthlyDepositsPaisa;
  final int monthlyExpensePayerCreditPaisa;
  final int monthlyExpenseSharePaisa;
  final int monthlyNetTransfersPaisa;
  final int closingBalancePaisa;
  final List<MonthlyMemberStatementModel> memberStatements;

  factory CombinedGroupMonthlyStatementModel.fromJson(Map<String, dynamic> json) =>
      CombinedGroupMonthlyStatementModel(
        yearMonth: (json['yearMonth'] ?? '').toString(),
        openingBalancePaisa: (json['openingBalancePaisa'] as num?)?.toInt() ?? 0,
        monthlyDepositsPaisa: (json['monthlyDepositsPaisa'] as num?)?.toInt() ?? 0,
        monthlyExpensePayerCreditPaisa:
            (json['monthlyExpensePayerCreditPaisa'] as num?)?.toInt() ?? 0,
        monthlyExpenseSharePaisa: (json['monthlyExpenseSharePaisa'] as num?)?.toInt() ?? 0,
        monthlyNetTransfersPaisa: (json['monthlyNetTransfersPaisa'] as num?)?.toInt() ?? 0,
        closingBalancePaisa: (json['closingBalancePaisa'] as num?)?.toInt() ?? 0,
        memberStatements: (json['memberStatements'] as List<dynamic>? ?? const [])
            .map((e) => MonthlyMemberStatementModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
      );
}

class CombinedGroupDashboardData {
  const CombinedGroupDashboardData({
    required this.selectedMonth,
    required this.combinedGroup,
    this.monthlyStatement,
    required this.transactions,
    this.totalTransactionsCount = 0,
    this.activeDepositCount = 0,
    this.activeExpenseCount = 0,
  });

  final String selectedMonth;
  final CombinedGroupModel combinedGroup;
  final CombinedGroupMonthlyStatementModel? monthlyStatement;
  final List<TransactionModel> transactions;
  final int totalTransactionsCount;
  final int activeDepositCount;
  final int activeExpenseCount;

  factory CombinedGroupDashboardData.fromJson(Map<String, dynamic> json) {
    final activity = json['activitySummary'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['activitySummary'] as Map<dynamic, dynamic>)
        : const <String, dynamic>{};
    return CombinedGroupDashboardData(
      selectedMonth: (json['selectedMonth'] ?? '').toString(),
      combinedGroup: CombinedGroupModel.fromJson(
        Map<String, dynamic>.from(json['combinedGroup'] as Map<dynamic, dynamic>),
      ),
      monthlyStatement: json['monthlyStatement'] is Map<dynamic, dynamic>
          ? CombinedGroupMonthlyStatementModel.fromJson(
              Map<String, dynamic>.from(json['monthlyStatement'] as Map<dynamic, dynamic>),
            )
          : null,
      transactions: (json['transactions'] as List<dynamic>? ?? const [])
          .map((e) => TransactionModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
          .toList(growable: false),
      totalTransactionsCount: (activity['totalTransactionsCount'] as num?)?.toInt() ?? 0,
      activeDepositCount: (activity['activeDepositCount'] as num?)?.toInt() ?? 0,
      activeExpenseCount: (activity['activeExpenseCount'] as num?)?.toInt() ?? 0,
    );
  }
}

/// Backend-provided activity counts for an Individual Member Dashboard.
class MemberActivitySummary {
  const MemberActivitySummary({
    this.depositCount = 0,
    this.expenseShareCount = 0,
    this.paidByCount = 0,
    this.totalPaidOutOfPocketPaisa = 0,
    this.totalExpensePayerCreditPaisa = 0,
    this.pendingApprovalRequestsCount = 0,
  });

  final int depositCount;
  final int expenseShareCount;
  final int paidByCount;
  final int totalPaidOutOfPocketPaisa;
  final int totalExpensePayerCreditPaisa;
  final int pendingApprovalRequestsCount;

  factory MemberActivitySummary.fromJson(Map<String, dynamic> json) {
    final outOfPocket = (json['totalPaidOutOfPocketPaisa'] as num?)?.toInt() ?? 0;
    return MemberActivitySummary(
      depositCount: (json['depositCount'] as num?)?.toInt() ?? 0,
      expenseShareCount: (json['expenseShareCount'] as num?)?.toInt() ?? 0,
      paidByCount: (json['paidByCount'] as num?)?.toInt() ?? 0,
      totalPaidOutOfPocketPaisa: outOfPocket,
      totalExpensePayerCreditPaisa:
          (json['totalExpensePayerCreditPaisa'] as num?)?.toInt() ?? outOfPocket,
      pendingApprovalRequestsCount:
          (json['pendingApprovalRequestsCount'] as num?)?.toInt() ?? 0,
    );
  }
}

/// Backend-calculated Individual Member Dashboard payload (`GET /dashboards/members/:memberId`).
/// Includes [activeCombinedGroup] whenever the member belongs to an active Combined Group so
/// the UI presents the authoritative Combined Group balance without contradicting it locally.
class IndividualMemberDashboardData {
  const IndividualMemberDashboardData({
    required this.memberName,
    required this.memberSummary,
    this.activeCombinedGroup,
    this.combinedDashboardOnly = false,
    this.redirectToCombinedGroupId,
    required this.selectedMonth,
    this.monthlyStatement,
    this.relevantActivity = const MemberActivitySummary(),
    required this.transactions,
  });

  final String memberName;
  final MemberModel memberSummary;
  final CombinedGroupModel? activeCombinedGroup;
  final bool combinedDashboardOnly;
  final String? redirectToCombinedGroupId;
  final String selectedMonth;
  final MonthlyMemberStatementModel? monthlyStatement;
  final MemberActivitySummary relevantActivity;
  final List<TransactionModel> transactions;

  bool get isInActiveCombinedGroup =>
      combinedDashboardOnly ||
      activeCombinedGroup != null ||
      (redirectToCombinedGroupId != null && redirectToCombinedGroupId!.isNotEmpty);

  String? get effectiveCombinedGroupId =>
      (redirectToCombinedGroupId != null && redirectToCombinedGroupId!.isNotEmpty)
          ? redirectToCombinedGroupId
          : activeCombinedGroup?.id;

  factory IndividualMemberDashboardData.fromJson(Map<String, dynamic> json) {
    final summary = MemberModel.fromJson(
      Map<String, dynamic>.from(json['memberSummary'] as Map<dynamic, dynamic>),
    );
    final activeGroup = json['activeCombinedGroup'] is Map<dynamic, dynamic>
        ? CombinedGroupModel.fromJson(
            Map<String, dynamic>.from(json['activeCombinedGroup'] as Map<dynamic, dynamic>),
          )
        : null;
    final redirectId = json['redirectToCombinedGroupId']?.toString();
    return IndividualMemberDashboardData(
      memberName: (json['memberName'] ?? summary.displayName).toString(),
      memberSummary: summary,
      activeCombinedGroup: activeGroup,
      combinedDashboardOnly: json['combinedDashboardOnly'] == true ||
          json['isCombined'] == true ||
          activeGroup != null,
      redirectToCombinedGroupId:
          (redirectId != null && redirectId.isNotEmpty) ? redirectId : activeGroup?.id,
      selectedMonth: (json['selectedMonth'] ?? '').toString(),
      monthlyStatement: json['monthlyStatement'] is Map<dynamic, dynamic>
          ? MonthlyMemberStatementModel.fromJson(
              Map<String, dynamic>.from(json['monthlyStatement'] as Map<dynamic, dynamic>),
            )
          : null,
      relevantActivity: json['relevantActivity'] is Map<dynamic, dynamic>
          ? MemberActivitySummary.fromJson(
              Map<String, dynamic>.from(json['relevantActivity'] as Map<dynamic, dynamic>),
            )
          : const MemberActivitySummary(),
      transactions: (json['transactions'] as List<dynamic>? ?? const [])
          .map((e) => TransactionModel.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
          .toList(growable: false),
    );
  }
}

/// Single member before/after balance entry returned by `GET /combined-groups/:groupId/uncombine-preview`.
class UncombineBalanceEntry {
  const UncombineBalanceEntry({
    required this.memberId,
    required this.displayName,
    required this.balancePaisa,
  });

  final String memberId;
  final String displayName;
  final int balancePaisa;

  factory UncombineBalanceEntry.fromJson(Map<String, dynamic> json) => UncombineBalanceEntry(
        memberId: (json['memberId'] ?? '').toString(),
        displayName: (json['displayName'] ?? 'Member').toString(),
        balancePaisa: (json['balancePaisa'] as num?)?.toInt() ?? 0,
      );
}

/// Backend-computed deterministic 50/50 split preview for uncombining a Combined Group.
/// Handles positive, zero, negative, and odd-paisa balances authoritatively on the server.
class UncombinePreviewModel {
  const UncombinePreviewModel({
    required this.groupId,
    required this.groupName,
    required this.combinedBalancePaisa,
    required this.beforeBalances,
    required this.afterBalances,
    required this.transferAmountPaisa,
    this.fromMemberId,
    this.fromMemberName,
    this.toMemberId,
    this.toMemberName,
  });

  final String groupId;
  final String groupName;
  final int combinedBalancePaisa;
  final List<UncombineBalanceEntry> beforeBalances;
  final List<UncombineBalanceEntry> afterBalances;
  final int transferAmountPaisa;
  final String? fromMemberId;
  final String? fromMemberName;
  final String? toMemberId;
  final String? toMemberName;

  factory UncombinePreviewModel.fromJson(Map<String, dynamic> json) => UncombinePreviewModel(
        groupId: (json['groupId'] ?? '').toString(),
        groupName: (json['groupName'] ?? 'Combined Group').toString(),
        combinedBalancePaisa: (json['combinedBalancePaisa'] as num?)?.toInt() ?? 0,
        beforeBalances: (json['beforeBalances'] as List<dynamic>? ?? const [])
            .map((e) => UncombineBalanceEntry.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
        afterBalances: (json['afterBalances'] as List<dynamic>? ?? const [])
            .map((e) => UncombineBalanceEntry.fromJson(Map<String, dynamic>.from(e as Map<dynamic, dynamic>)))
            .toList(growable: false),
        transferAmountPaisa: (json['transferAmountPaisa'] as num?)?.toInt() ?? 0,
        fromMemberId: json['fromMemberId']?.toString(),
        fromMemberName: json['fromMemberName']?.toString(),
        toMemberId: json['toMemberId']?.toString(),
        toMemberName: json['toMemberName']?.toString(),
      );
}

class HouseholdDashboardData {
  const HouseholdDashboardData({
    required this.household,
    required this.totalBalancePaisa,
    required this.totalDepositsPaisa,
    required this.totalExpensesPaisa,
    this.totalExpensePayerCreditsPaisa = 0,
    required this.activeMembersCount,
    this.totalMembersCount = 0,
    required this.members,
    this.combinedGroups = const [],
    this.displayBalances = const [],
    this.viewerBalance,
    this.currentMonthReport,
    this.selectedMonth = '',
    this.generatedAt = '',
    this.isBalanced = true,
    required this.recentTransactions,
    required this.monthlyTrends,
    required this.pendingRequestsCount,
    required this.unreadNotificationsCount,
  });

  final HouseholdInfo household;
  final int totalBalancePaisa;
  final int totalDepositsPaisa;
  final int totalExpensesPaisa;
  final int totalExpensePayerCreditsPaisa;
  final int activeMembersCount;
  final int totalMembersCount;
  final List<MemberModel> members;
  final List<CombinedGroupModel> combinedGroups;
  final List<DisplayBalanceItem> displayBalances;
  final DisplayBalanceItem? viewerBalance;
  final MonthlyReportModel? currentMonthReport;
  final String selectedMonth;
  final String generatedAt;
  final bool isBalanced;
  final List<TransactionModel> recentTransactions;
  final List<({String label, int expensesPaisa, int depositsPaisa})> monthlyTrends;
  final int pendingRequestsCount;
  final int unreadNotificationsCount;

  /// Returns backend-provided [displayBalances] when present, falling back to wrapping
  /// backend [members] without performing any local financial calculations.
  List<DisplayBalanceItem> get resolvedDisplayBalances => displayBalances.isNotEmpty
      ? displayBalances
      : members.map(DisplayBalanceItem.fromMember).toList(growable: false);

  /// Finds the active Combined Group containing [membershipId], if any.
  CombinedGroupModel? findActiveCombinedGroupForMember(String? membershipId) {
    if (membershipId == null || membershipId.isEmpty) return null;
    for (final group in combinedGroups) {
      if (group.isActive && group.memberIds.contains(membershipId)) {
        return group;
      }
    }
    return null;
  }

  /// Resolves the logged-in user's authoritative balance card entry from backend data.
  /// When the user is in an active Combined Group, returns the Combined Group entry
  /// rather than any separate personal balance.
  DisplayBalanceItem? resolveViewerBalance(String? membershipId) {
    if (viewerBalance != null) return viewerBalance;
    if (membershipId == null || membershipId.isEmpty) return null;
    final entries = resolvedDisplayBalances;
    for (final item in entries) {
      if (item.isCombinedGroup && item.memberIds.contains(membershipId)) {
        return item;
      }
    }
    for (final item in entries) {
      if (!item.isCombinedGroup && item.id == membershipId) {
        return item;
      }
    }
    final activeGroup = findActiveCombinedGroupForMember(membershipId);
    if (activeGroup != null) {
      return DisplayBalanceItem(
        entityType: 'COMBINED_GROUP',
        id: activeGroup.id,
        name: activeGroup.name,
        memberCount: activeGroup.memberCount,
        memberIds: activeGroup.memberIds,
        members: activeGroup.members,
        totalDepositsPaisa: activeGroup.totalDepositsPaisa,
        totalExpensePayerCreditPaisa: activeGroup.totalExpensePayerCreditPaisa,
        totalExpenseSharePaisa: activeGroup.totalExpenseSharePaisa,
        netSettlementTransferPaisa: activeGroup.netSettlementTransferPaisa,
        currentBalancePaisa: activeGroup.currentBalancePaisa,
      );
    }
    return null;
  }

  factory HouseholdDashboardData.fromJson(Map<String, dynamic> json) {
    final summary = json['financialSummary'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['financialSummary'] as Map<dynamic, dynamic>)
        : const <String, dynamic>{};
    final householdMap = json['household'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['household'] as Map<dynamic, dynamic>)
        : const <String, dynamic>{};
    final trendsRaw = (json['monthlyTrends'] ?? json['expenseTrends']) is List<dynamic>
        ? (json['monthlyTrends'] ?? json['expenseTrends']) as List<dynamic>
        : const <dynamic>[];
    final membersRaw = summary['memberSummaries'] is List<dynamic>
        ? summary['memberSummaries'] as List<dynamic>
        : const <dynamic>[];
    final membersList = membersRaw
        .whereType<Map<dynamic, dynamic>>()
        .map((e) => MemberModel.fromJson(Map<String, dynamic>.from(e)))
        .toList(growable: false);
    final memberJoiningById = {for (final m in membersList) m.id: m.joiningDate};

    final displayBalancesRaw = json['displayBalances'] is List<dynamic>
        ? json['displayBalances'] as List<dynamic>
        : const <dynamic>[];
    final parsedDisplayBalances = displayBalancesRaw
        .whereType<Map<dynamic, dynamic>>()
        .map((e) {
          final map = Map<String, dynamic>.from(e);
          final id = (map['id'] ?? '').toString();
          if ((map['joiningDate'] == null || map['joiningDate'].toString().isEmpty) &&
              memberJoiningById.containsKey(id)) {
            map['joiningDate'] = memberJoiningById[id];
          }
          return DisplayBalanceItem.fromJson(map);
        })
        .toList(growable: false);

    final combinedGroupsRaw = json['combinedGroups'] is List<dynamic>
        ? json['combinedGroups'] as List<dynamic>
        : const <dynamic>[];
    final recentTransactionsRaw = json['recentTransactions'] is List<dynamic>
        ? json['recentTransactions'] as List<dynamic>
        : const <dynamic>[];

    final reconciliation = json['reconciliation'] is Map<dynamic, dynamic>
        ? Map<String, dynamic>.from(json['reconciliation'] as Map<dynamic, dynamic>)
        : null;

    return HouseholdDashboardData(
      household: HouseholdInfo.fromJson(householdMap),
      selectedMonth: (json['selectedMonth'] ?? '').toString(),
      generatedAt: (json['generatedAt'] ?? '').toString(),
      totalBalancePaisa: (summary['totalHouseholdBalancePaisa'] as num?)?.toInt() ?? 0,
      totalDepositsPaisa: (summary['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
      totalExpensesPaisa: (summary['totalExpensesPaisa'] as num?)?.toInt() ?? 0,
      totalExpensePayerCreditsPaisa:
          (summary['totalExpensePayerCreditsPaisa'] as num?)?.toInt() ?? 0,
      activeMembersCount: (summary['activeMembersCount'] as num?)?.toInt() ?? 0,
      totalMembersCount: (summary['totalMembersCount'] as num?)?.toInt() ?? membersList.length,
      members: membersList,
      combinedGroups: combinedGroupsRaw
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => CombinedGroupModel.fromJson(Map<String, dynamic>.from(e)))
          .toList(growable: false),
      displayBalances: parsedDisplayBalances,
      viewerBalance: json['viewerBalance'] is Map<dynamic, dynamic>
          ? DisplayBalanceItem.fromJson(
              Map<String, dynamic>.from(json['viewerBalance'] as Map<dynamic, dynamic>),
            )
          : null,
      currentMonthReport: json['currentMonthReport'] is Map<dynamic, dynamic>
          ? MonthlyReportModel.fromJson(
              Map<String, dynamic>.from(json['currentMonthReport'] as Map<dynamic, dynamic>),
            )
          : null,
      isBalanced: reconciliation == null || reconciliation['isBalanced'] != false,
      recentTransactions: recentTransactionsRaw
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => TransactionModel.fromJson(Map<String, dynamic>.from(e)))
          .toList(growable: false),
      monthlyTrends: trendsRaw.whereType<Map<dynamic, dynamic>>().map((e) {
        final m = Map<String, dynamic>.from(e);
        return (
          label: (m['shortLabel'] ?? '').toString(),
          expensesPaisa: (m['totalExpensesPaisa'] as num?)?.toInt() ?? 0,
          depositsPaisa: (m['totalDepositsPaisa'] as num?)?.toInt() ?? 0,
        );
      }).toList(growable: false),
      pendingRequestsCount: _parseNonNegativeInt(json['pendingRequestsCount']),
      unreadNotificationsCount: _parseNonNegativeInt(json['unreadNotificationsCount']),
    );
  }
}
