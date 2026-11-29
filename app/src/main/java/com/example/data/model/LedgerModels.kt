package com.example.data.model

enum class MemberRole {
    ADMIN,
    MEMBER;

    companion object {
        fun fromRaw(raw: String?): MemberRole =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: MEMBER
    }
}

enum class TransactionType {
    DEPOSIT,
    EXPENSE;

    companion object {
        fun fromRaw(raw: String?): TransactionType =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: EXPENSE
    }
}

enum class TransactionStatus {
    ACTIVE,
    REVERSED;

    companion object {
        fun fromRaw(raw: String?): TransactionStatus =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: ACTIVE
    }
}

enum class RequestType {
    EDIT,
    DELETE;

    companion object {
        fun fromRaw(raw: String?): RequestType =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: EDIT
    }
}

enum class RequestStatus {
    PENDING,
    APPROVED,
    REJECTED;

    companion object {
        fun fromRaw(raw: String?): RequestStatus =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: PENDING
    }
}

enum class NotificationType {
    DEPOSIT,
    EXPENSE,
    REQUEST_SUBMITTED,
    REQUEST_APPROVED,
    REQUEST_REJECTED,
    MEMBER_ADDED,
    MEMBER_STATUS,
    SETTINGS_UPDATED;

    companion object {
        fun fromRaw(raw: String?): NotificationType =
            entries.firstOrNull { it.name.equals(raw, ignoreCase = true) } ?: EXPENSE
    }
}

data class UserProfile(
    val id: String = "",
    val userId: String = "",
    val displayName: String = "",
    val email: String = "",
    val activeHouseholdId: String = "",
    val householdIds: List<String> = emptyList(),
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
)

data class Household(
    val id: String = "",
    val name: String = "",
    val currencyCode: String = "BDT",
    val currencySymbol: String = "৳",
    val inviteCode: String = "",
    val adminUids: List<String> = emptyList(),
    val memberUids: List<String> = emptyList(),
    val createdByUid: String = "",
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
)

data class HouseholdMember(
    val id: String = "",
    val householdId: String = "",
    val memberUids: List<String> = emptyList(),
    val fullName: String = "",
    val email: String = "",
    val role: String = MemberRole.MEMBER.name,
    val active: Boolean = true,
    val mustChangePassword: Boolean = false,
    val joiningDate: String = "",
    val deactivatedDate: String = "",
    val linkedUid: String = "",
    val avatarColorIndex: Long = 0L,
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
) {
    val parsedRole: MemberRole get() = MemberRole.fromRaw(role)
}

data class LedgerTransaction(
    val id: String = "",
    val householdId: String = "",
    val memberUids: List<String> = emptyList(),
    val type: String = TransactionType.EXPENSE.name,
    val status: String = TransactionStatus.ACTIVE.name,
    val title: String = "",
    val description: String = "",
    val amountPaisa: Long = 0L,
    val effectiveDate: String = "",
    val targetMemberId: String = "",
    val targetMemberName: String = "",
    val paidByMemberId: String = "",
    val paidByMemberName: String = "",
    val createdByUid: String = "",
    val createdByMemberId: String = "",
    val createdByName: String = "",
    val eligibleMemberIds: List<String> = emptyList(),
    val sharesPaisa: Map<String, Long> = emptyMap(),
    val revisionCount: Long = 0L,
    val lastRequestId: String = "",
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
) {
    val parsedType: TransactionType get() = TransactionType.fromRaw(type)
    val parsedStatus: TransactionStatus get() = TransactionStatus.fromRaw(status)
    val yearMonth: String get() = if (effectiveDate.length >= 7) effectiveDate.substring(0, 7) else ""
}

data class TransactionRequest(
    val id: String = "",
    val householdId: String = "",
    val memberUids: List<String> = emptyList(),
    val transactionId: String = "",
    val requestType: String = RequestType.EDIT.name,
    val status: String = RequestStatus.PENDING.name,
    val reason: String = "",
    val requesterUid: String = "",
    val requesterMemberId: String = "",
    val requesterName: String = "",
    val originalCreatorUid: String = "",
    val originalCreatorName: String = "",
    val originalTitle: String = "",
    val originalAmountPaisa: Long = 0L,
    val originalEffectiveDate: String = "",
    val originalPaidByMemberId: String = "",
    val originalPaidByMemberName: String = "",
    val originalDescription: String = "",
    val originalType: String = TransactionType.EXPENSE.name,
    val proposedTitle: String = "",
    val proposedAmountPaisa: Long = 0L,
    val proposedEffectiveDate: String = "",
    val proposedPaidByMemberId: String = "",
    val proposedPaidByMemberName: String = "",
    val proposedDescription: String = "",
    val approverUid: String = "",
    val approverMemberId: String = "",
    val approverName: String = "",
    val decisionNote: String = "",
    val decidedAtMillis: Long = 0L,
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
) {
    val parsedRequestType: RequestType get() = RequestType.fromRaw(requestType)
    val parsedStatus: RequestStatus get() = RequestStatus.fromRaw(status)
    val parsedOriginalType: TransactionType get() = TransactionType.fromRaw(originalType)
}

data class HouseholdNotification(
    val id: String = "",
    val householdId: String = "",
    val memberUids: List<String> = emptyList(),
    val type: String = NotificationType.EXPENSE.name,
    val title: String = "",
    val message: String = "",
    val actorUid: String = "",
    val actorName: String = "",
    val referenceId: String = "",
    val readByUids: List<String> = emptyList(),
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
) {
    val parsedType: NotificationType get() = NotificationType.fromRaw(type)
}

data class AuditLog(
    val id: String = "",
    val householdId: String = "",
    val memberUids: List<String> = emptyList(),
    val action: String = "",
    val actorUid: String = "",
    val actorName: String = "",
    val targetId: String = "",
    val summary: String = "",
    val details: String = "",
    val createdAtMillis: Long = System.currentTimeMillis()
)
