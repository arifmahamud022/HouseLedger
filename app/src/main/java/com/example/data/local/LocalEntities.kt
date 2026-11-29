package com.example.data.local

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.TypeConverter
import com.example.data.model.AuditLog
import com.example.data.model.Household
import com.example.data.model.HouseholdMember
import com.example.data.model.HouseholdNotification
import com.example.data.model.LedgerTransaction
import com.example.data.model.TransactionRequest

@Entity(tableName = "households")
data class HouseholdEntity(
    @PrimaryKey val id: String,
    val name: String,
    val currencyCode: String = "BDT",
    val currencySymbol: String = "৳",
    val inviteCode: String = "",
    val createdByMemberId: String = "",
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
)

@Entity(
    tableName = "member_accounts",
    indices = [
        Index(value = ["emailNormalized"], unique = true),
        Index(value = ["householdId"])
    ]
)
data class MemberAccountEntity(
    @PrimaryKey val id: String,
    val householdId: String,
    val fullName: String,
    val email: String,
    val emailNormalized: String,
    val passwordHash: String,
    val mustChangePassword: Boolean,
    val role: String,
    val active: Boolean,
    val joiningDate: String,
    val deactivatedDate: String = "",
    val avatarColorIndex: Long = 0L,
    val createdAtMillis: Long = System.currentTimeMillis(),
    val updatedAtMillis: Long = System.currentTimeMillis()
)

@Entity(
    tableName = "transactions",
    indices = [Index(value = ["householdId", "effectiveDate"])]
)
data class TransactionEntity(
    @PrimaryKey val id: String,
    val householdId: String,
    val type: String,
    val status: String,
    val title: String,
    val description: String,
    val amountPaisa: Long,
    val effectiveDate: String,
    val targetMemberId: String,
    val targetMemberName: String,
    val paidByMemberId: String,
    val paidByMemberName: String,
    val createdByMemberId: String,
    val createdByName: String,
    val eligibleMemberIds: List<String>,
    val sharesPaisa: Map<String, Long>,
    val revisionCount: Long,
    val lastRequestId: String,
    val createdAtMillis: Long,
    val updatedAtMillis: Long
)

@Entity(
    tableName = "transaction_requests",
    indices = [Index(value = ["householdId", "status"])]
)
data class RequestEntity(
    @PrimaryKey val id: String,
    val householdId: String,
    val transactionId: String,
    val requestType: String,
    val status: String,
    val reason: String,
    val requesterMemberId: String,
    val requesterName: String,
    val originalCreatorMemberId: String,
    val originalCreatorName: String,
    val originalTitle: String,
    val originalAmountPaisa: Long,
    val originalEffectiveDate: String,
    val originalPaidByMemberId: String,
    val originalPaidByMemberName: String,
    val originalDescription: String,
    val originalType: String,
    val proposedTitle: String,
    val proposedAmountPaisa: Long,
    val proposedEffectiveDate: String,
    val proposedPaidByMemberId: String,
    val proposedPaidByMemberName: String,
    val proposedDescription: String,
    val approverMemberId: String,
    val approverName: String,
    val decisionNote: String,
    val decidedAtMillis: Long,
    val createdAtMillis: Long,
    val updatedAtMillis: Long
)

@Entity(
    tableName = "notifications",
    indices = [Index(value = ["householdId", "createdAtMillis"])]
)
data class NotificationEntity(
    @PrimaryKey val id: String,
    val householdId: String,
    val type: String,
    val title: String,
    val message: String,
    val actorMemberId: String,
    val actorName: String,
    val referenceId: String,
    val readByMemberIds: List<String>,
    val createdAtMillis: Long,
    val updatedAtMillis: Long
)

@Entity(
    tableName = "audit_logs",
    indices = [Index(value = ["householdId", "createdAtMillis"])]
)
data class AuditLogEntity(
    @PrimaryKey val id: String,
    val householdId: String,
    val action: String,
    val actorMemberId: String,
    val actorName: String,
    val targetId: String,
    val summary: String,
    val details: String,
    val createdAtMillis: Long
)

class LedgerRoomConverters {
    @TypeConverter
    fun fromStringList(list: List<String>): String =
        list.filter { it.isNotBlank() }.joinToString(separator = "|")

    @TypeConverter
    fun toStringList(raw: String): List<String> =
        if (raw.isBlank()) emptyList() else raw.split("|").filter { it.isNotBlank() }

    @TypeConverter
    fun fromSharesMap(map: Map<String, Long>): String =
        map.entries.joinToString(separator = ";") { "${it.key}=${it.value}" }

    @TypeConverter
    fun toSharesMap(raw: String): Map<String, Long> {
        if (raw.isBlank()) return emptyMap()
        val result = LinkedHashMap<String, Long>()
        raw.split(";").forEach { entry ->
            val idx = entry.indexOf('=')
            if (idx > 0) {
                val key = entry.substring(0, idx)
                val value = entry.substring(idx + 1).toLongOrNull()
                if (key.isNotBlank() && value != null) {
                    result[key] = value
                }
            }
        }
        return result
    }
}

fun HouseholdEntity.toDomain(members: List<MemberAccountEntity>): Household = Household(
    id = id,
    name = name,
    currencyCode = currencyCode,
    currencySymbol = currencySymbol,
    inviteCode = inviteCode,
    adminUids = members.filter { it.role.equals("ADMIN", ignoreCase = true) }.map { it.id },
    memberUids = members.map { it.id },
    createdByUid = createdByMemberId,
    createdAtMillis = createdAtMillis,
    updatedAtMillis = updatedAtMillis
)

fun MemberAccountEntity.toDomain(allMemberIds: List<String>): HouseholdMember = HouseholdMember(
    id = id,
    householdId = householdId,
    memberUids = allMemberIds,
    fullName = fullName,
    email = email,
    role = role,
    active = active,
    mustChangePassword = mustChangePassword,
    joiningDate = joiningDate,
    deactivatedDate = deactivatedDate,
    linkedUid = id,
    avatarColorIndex = avatarColorIndex,
    createdAtMillis = createdAtMillis,
    updatedAtMillis = updatedAtMillis
)

fun TransactionEntity.toDomain(allMemberIds: List<String>): LedgerTransaction = LedgerTransaction(
    id = id,
    householdId = householdId,
    memberUids = allMemberIds,
    type = type,
    status = status,
    title = title,
    description = description,
    amountPaisa = amountPaisa,
    effectiveDate = effectiveDate,
    targetMemberId = targetMemberId,
    targetMemberName = targetMemberName,
    paidByMemberId = paidByMemberId,
    paidByMemberName = paidByMemberName,
    createdByUid = createdByMemberId,
    createdByMemberId = createdByMemberId,
    createdByName = createdByName,
    eligibleMemberIds = eligibleMemberIds,
    sharesPaisa = sharesPaisa,
    revisionCount = revisionCount,
    lastRequestId = lastRequestId,
    createdAtMillis = createdAtMillis,
    updatedAtMillis = updatedAtMillis
)

fun RequestEntity.toDomain(allMemberIds: List<String>): TransactionRequest = TransactionRequest(
    id = id,
    householdId = householdId,
    memberUids = allMemberIds,
    transactionId = transactionId,
    requestType = requestType,
    status = status,
    reason = reason,
    requesterUid = requesterMemberId,
    requesterMemberId = requesterMemberId,
    requesterName = requesterName,
    originalCreatorUid = originalCreatorMemberId,
    originalCreatorName = originalCreatorName,
    originalTitle = originalTitle,
    originalAmountPaisa = originalAmountPaisa,
    originalEffectiveDate = originalEffectiveDate,
    originalPaidByMemberId = originalPaidByMemberId,
    originalPaidByMemberName = originalPaidByMemberName,
    originalDescription = originalDescription,
    originalType = originalType,
    proposedTitle = proposedTitle,
    proposedAmountPaisa = proposedAmountPaisa,
    proposedEffectiveDate = proposedEffectiveDate,
    proposedPaidByMemberId = proposedPaidByMemberId,
    proposedPaidByMemberName = proposedPaidByMemberName,
    proposedDescription = proposedDescription,
    approverUid = approverMemberId,
    approverMemberId = approverMemberId,
    approverName = approverName,
    decisionNote = decisionNote,
    decidedAtMillis = decidedAtMillis,
    createdAtMillis = createdAtMillis,
    updatedAtMillis = updatedAtMillis
)

fun NotificationEntity.toDomain(allMemberIds: List<String>): HouseholdNotification = HouseholdNotification(
    id = id,
    householdId = householdId,
    memberUids = allMemberIds,
    type = type,
    title = title,
    message = message,
    actorUid = actorMemberId,
    actorName = actorName,
    referenceId = referenceId,
    readByUids = readByMemberIds,
    createdAtMillis = createdAtMillis,
    updatedAtMillis = updatedAtMillis
)

fun AuditLogEntity.toDomain(allMemberIds: List<String>): AuditLog = AuditLog(
    id = id,
    householdId = householdId,
    memberUids = allMemberIds,
    action = action,
    actorUid = actorMemberId,
    actorName = actorName,
    targetId = targetId,
    summary = summary,
    details = details,
    createdAtMillis = createdAtMillis
)
