package com.example.data.local

import android.content.Context
import androidx.core.content.edit
import androidx.room.withTransaction
import com.example.data.model.HouseholdMember
import com.example.data.model.LedgerTransaction
import com.example.data.model.MemberRole
import com.example.data.model.NotificationType
import com.example.data.model.RequestStatus
import com.example.data.model.RequestType
import com.example.data.model.TransactionRequest
import com.example.data.model.TransactionStatus
import com.example.data.model.TransactionType
import com.example.domain.ApprovalEligibility
import com.example.domain.FinancialEngine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID

class LocalHouseholdRepository(
    context: Context,
    private val database: HouseLedgerDatabase = HouseLedgerDatabase.getInstance(context)
) {
    private val dao = database.dao()
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _sessionMemberId = MutableStateFlow(prefs.getString(KEY_SESSION_MEMBER_ID, null))
    val sessionMemberId: StateFlow<String?> = _sessionMemberId.asStateFlow()

    val accountCountFlow: Flow<Int> = dao.observeAccountCount()

    fun observeMember(memberId: String): Flow<MemberAccountEntity?> = dao.observeMemberById(memberId)
    fun observeHouseholds(): Flow<List<HouseholdEntity>> = dao.observeHouseholds()
    fun observeMembers(householdId: String): Flow<List<MemberAccountEntity>> = dao.observeMembers(householdId)
    fun observeTransactions(householdId: String): Flow<List<TransactionEntity>> = dao.observeTransactions(householdId)
    fun observeRequests(householdId: String): Flow<List<RequestEntity>> = dao.observeRequests(householdId)
    fun observeNotifications(householdId: String): Flow<List<NotificationEntity>> = dao.observeNotifications(householdId)
    fun observeAuditLogs(householdId: String): Flow<List<AuditLogEntity>> = dao.observeAuditLogs(householdId)

    private fun saveSession(memberId: String?) {
        prefs.edit {
            if (memberId == null) remove(KEY_SESSION_MEMBER_ID) else putString(KEY_SESSION_MEMBER_ID, memberId)
        }
        _sessionMemberId.value = memberId
    }

    fun signOut() {
        saveSession(null)
    }

    suspend fun setupInitialAdmin(
        householdName: String,
        adminName: String,
        email: String,
        password: String
    ): Result<MemberAccountEntity> = runCatching {
        val cleanHousehold = householdName.trim()
        val cleanName = adminName.trim()
        val cleanEmail = email.trim()
        val normalizedEmail = cleanEmail.lowercase(Locale.US)

        require(cleanHousehold.length >= 2) { "Enter a household name (at least 2 characters)." }
        require(cleanName.length >= 2) { "Enter the Admin's full name (at least 2 characters)." }
        require(isValidEmail(cleanEmail)) { "Enter a valid email address." }
        PasswordHasher.validatePasswordPolicy(password)?.let { throw IllegalArgumentException(it) }

        val existingCount = dao.getAccountCount()
        require(existingCount == 0) {
            "Initial Admin setup is already completed. Please sign in with your email and password."
        }

        val passwordHash = withContext(Dispatchers.Default) { PasswordHasher.hash(password) }
        val now = System.currentTimeMillis()
        val householdId = "hh_${UUID.randomUUID().toString().take(8)}"
        val adminId = "mem_${UUID.randomUUID().toString().take(8)}"

        val household = HouseholdEntity(
            id = householdId,
            name = cleanHousehold,
            currencyCode = "BDT",
            currencySymbol = "৳",
            inviteCode = FinancialEngine.generateInviteCode(),
            createdByMemberId = adminId,
            createdAtMillis = now,
            updatedAtMillis = now
        )
        val admin = MemberAccountEntity(
            id = adminId,
            householdId = householdId,
            fullName = cleanName,
            email = cleanEmail,
            emailNormalized = normalizedEmail,
            passwordHash = passwordHash,
            mustChangePassword = false,
            role = MemberRole.ADMIN.name,
            active = true,
            joiningDate = FinancialEngine.todayIsoDate(),
            deactivatedDate = "",
            avatarColorIndex = 0L,
            createdAtMillis = now,
            updatedAtMillis = now
        )
        val audit = AuditLogEntity(
            id = "aud_${UUID.randomUUID().toString().take(8)}",
            householdId = householdId,
            action = "HOUSEHOLD_BOOTSTRAPPED",
            actorMemberId = adminId,
            actorName = cleanName,
            targetId = householdId,
            summary = "Created household '$cleanHousehold' & initial Admin account",
            details = "Admin-managed authentication initialized.",
            createdAtMillis = now
        )

        database.withTransaction {
            dao.insertHousehold(household)
            dao.insertMember(admin)
            dao.insertAuditLog(audit)
        }
        saveSession(adminId)
        admin
    }

    suspend fun login(email: String, password: String): Result<MemberAccountEntity> = runCatching {
        val normalizedEmail = email.trim().lowercase(Locale.US)
        require(normalizedEmail.isNotBlank() && password.isNotEmpty()) {
            "Enter both your email and password."
        }

        val member = dao.getMemberByEmail(normalizedEmail)
            ?: throw IllegalArgumentException("Invalid email or password.")

        val valid = withContext(Dispatchers.Default) {
            PasswordHasher.verify(password, member.passwordHash)
        }
        if (!valid) {
            throw IllegalArgumentException("Invalid email or password.")
        }
        if (!member.active) {
            throw IllegalStateException("Your account has been deactivated by the household Admin.")
        }

        saveSession(member.id)
        member
    }

    suspend fun changeOwnPassword(
        memberId: String,
        currentPassword: String,
        newPassword: String
    ): Result<Unit> = runCatching {
        val member = dao.getMemberById(memberId)
            ?: throw IllegalStateException("Account not found. Please sign in again.")
        require(member.active) { "Your account is inactive." }
        require(currentPassword.isNotEmpty()) { "Enter your current password." }

        val currentMatches = withContext(Dispatchers.Default) {
            PasswordHasher.verify(currentPassword, member.passwordHash)
        }
        require(currentMatches) { "Current password is incorrect." }
        require(newPassword != currentPassword) {
            "New password must be different from your current password."
        }
        PasswordHasher.validatePasswordPolicy(newPassword)?.let { throw IllegalArgumentException(it) }

        val newHash = withContext(Dispatchers.Default) { PasswordHasher.hash(newPassword) }
        val now = System.currentTimeMillis()
        val wasFirstLogin = member.mustChangePassword

        database.withTransaction {
            dao.updateMember(
                member.copy(
                    passwordHash = newHash,
                    mustChangePassword = false,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = member.householdId,
                    action = if (wasFirstLogin) "FIRST_LOGIN_PASSWORD_CHANGED" else "PASSWORD_CHANGED",
                    actorMemberId = member.id,
                    actorName = member.fullName,
                    targetId = member.id,
                    summary = "${member.fullName} updated their password",
                    details = if (wasFirstLogin) "Completed mandatory first-login password change." else "Voluntary password update from Profile.",
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun adminCreateMember(
        actorMemberId: String,
        fullName: String,
        email: String,
        initialPassword: String,
        role: MemberRole,
        joiningDate: String,
        avatarColorIndex: Long
    ): Result<MemberAccountEntity> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = true)
        val cleanName = fullName.trim()
        val cleanEmail = email.trim()
        val normalizedEmail = cleanEmail.lowercase(Locale.US)

        require(cleanName.length >= 2) { "Enter a valid name (at least 2 characters)." }
        require(isValidEmail(cleanEmail)) { "Enter a valid login email address for this user." }
        PasswordHasher.validatePasswordPolicy(initialPassword)?.let { throw IllegalArgumentException(it) }

        val duplicate = dao.getMemberByEmail(normalizedEmail)
        require(duplicate == null) { "An account with email '$cleanEmail' already exists." }

        val passwordHash = withContext(Dispatchers.Default) { PasswordHasher.hash(initialPassword) }
        val now = System.currentTimeMillis()
        val newId = "mem_${UUID.randomUUID().toString().take(8)}"

        val newMember = MemberAccountEntity(
            id = newId,
            householdId = actor.householdId,
            fullName = cleanName,
            email = cleanEmail,
            emailNormalized = normalizedEmail,
            passwordHash = passwordHash,
            mustChangePassword = true,
            role = role.name,
            active = true,
            joiningDate = joiningDate.ifBlank { FinancialEngine.todayIsoDate() },
            deactivatedDate = "",
            avatarColorIndex = avatarColorIndex,
            createdAtMillis = now,
            updatedAtMillis = now
        )

        database.withTransaction {
            dao.insertMember(newMember)
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.MEMBER_ADDED.name,
                    title = "New User Account Created",
                    message = "${actor.fullName} created ${role.name.lowercase()} account for $cleanName ($cleanEmail).",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = newId,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "MEMBER_CREATED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = newId,
                    summary = "Created user '$cleanName' (${role.name})",
                    details = "Email: $cleanEmail · Joining date: ${newMember.joiningDate} · Mandatory password change enabled.",
                    createdAtMillis = now
                )
            )
        }
        newMember
    }

    suspend fun adminResetMemberPassword(
        actorMemberId: String,
        targetMemberId: String,
        temporaryPassword: String
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = true)
        val target = dao.getMemberById(targetMemberId)
            ?: throw IllegalArgumentException("Member account not found.")
        require(target.householdId == actor.householdId) { "Member does not belong to your household." }
        PasswordHasher.validatePasswordPolicy(temporaryPassword)?.let { throw IllegalArgumentException(it) }

        val newHash = withContext(Dispatchers.Default) { PasswordHasher.hash(temporaryPassword) }
        val now = System.currentTimeMillis()

        database.withTransaction {
            dao.updateMember(
                target.copy(
                    passwordHash = newHash,
                    mustChangePassword = true,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "MEMBER_PASSWORD_RESET",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = target.id,
                    summary = "Reset password for ${target.fullName}",
                    details = "Temporary password issued; member must change password at next login.",
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun updateMember(
        actorMemberId: String,
        targetMemberId: String,
        fullName: String,
        email: String,
        role: MemberRole,
        joiningDate: String,
        avatarColorIndex: Long
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = true)
        val target = dao.getMemberById(targetMemberId)
            ?: throw IllegalArgumentException("Member not found.")
        require(target.householdId == actor.householdId) { "Cross-household edit denied." }

        val cleanName = fullName.trim()
        val cleanEmail = email.trim()
        val normalizedEmail = cleanEmail.lowercase(Locale.US)
        require(cleanName.length >= 2) { "Enter a valid name (at least 2 characters)." }
        require(isValidEmail(cleanEmail)) { "Enter a valid email address." }

        val duplicate = dao.getMemberByEmail(normalizedEmail)
        require(duplicate == null || duplicate.id == target.id) {
            "Another account already uses '$cleanEmail'."
        }

        val now = System.currentTimeMillis()
        database.withTransaction {
            dao.updateMember(
                target.copy(
                    fullName = cleanName,
                    email = cleanEmail,
                    emailNormalized = normalizedEmail,
                    role = role.name,
                    joiningDate = joiningDate,
                    avatarColorIndex = avatarColorIndex,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "MEMBER_UPDATED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = target.id,
                    summary = "Updated member '$cleanName'",
                    details = "Role: ${role.name}, Joining date: $joiningDate",
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun setMemberActiveStatus(
        actorMemberId: String,
        targetMemberId: String,
        active: Boolean,
        effectiveDate: String
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = true)
        require(actor.id != targetMemberId || active) { "You cannot deactivate your own Admin account." }
        val target = dao.getMemberById(targetMemberId)
            ?: throw IllegalArgumentException("Member not found.")
        require(target.householdId == actor.householdId) { "Cross-household update denied." }

        val now = System.currentTimeMillis()
        database.withTransaction {
            dao.updateMember(
                target.copy(
                    active = active,
                    deactivatedDate = if (active) "" else effectiveDate,
                    updatedAtMillis = now
                )
            )
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.MEMBER_STATUS.name,
                    title = if (active) "Member Reactivated" else "Member Deactivated",
                    message = "${target.fullName} was ${if (active) "reactivated" else "deactivated"} by ${actor.fullName}.",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = target.id,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = if (active) "MEMBER_REACTIVATED" else "MEMBER_DEACTIVATED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = target.id,
                    summary = "${if (active) "Reactivated" else "Deactivated"} ${target.fullName}",
                    details = if (active) "Included in future expense splits." else "Excluded from expenses starting $effectiveDate; history preserved.",
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun updateOwnProfile(
        actorMemberId: String,
        fullName: String,
        email: String,
        avatarColorIndex: Long
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = false)
        val cleanName = fullName.trim()
        val cleanEmail = email.trim()
        val normalizedEmail = cleanEmail.lowercase(Locale.US)
        require(cleanName.length >= 2) { "Enter at least 2 characters for your name." }
        require(isValidEmail(cleanEmail)) { "Enter a valid email address." }

        val duplicate = dao.getMemberByEmail(normalizedEmail)
        require(duplicate == null || duplicate.id == actor.id) {
            "Another account already uses '$cleanEmail'."
        }

        dao.updateMember(
            actor.copy(
                fullName = cleanName,
                email = cleanEmail,
                emailNormalized = normalizedEmail,
                avatarColorIndex = avatarColorIndex,
                updatedAtMillis = System.currentTimeMillis()
            )
        )
    }

    suspend fun updateHouseholdSettings(
        actorMemberId: String,
        newName: String
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = true)
        val household = dao.getHouseholdById(actor.householdId)
            ?: throw IllegalStateException("Household not found.")
        val cleanName = newName.trim()
        require(cleanName.length >= 2) { "Household name must be at least 2 characters." }

        val now = System.currentTimeMillis()
        database.withTransaction {
            dao.updateHousehold(household.copy(name = cleanName, updatedAtMillis = now))
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.SETTINGS_UPDATED.name,
                    title = "Household Renamed",
                    message = "${actor.fullName} updated household name to '$cleanName'.",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = household.id,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "HOUSEHOLD_SETTINGS_UPDATED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = household.id,
                    summary = "Updated household name to '$cleanName'",
                    details = "",
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun addExpense(
        actorMemberId: String,
        title: String,
        amountPaisa: Long,
        effectiveDate: String,
        description: String,
        paidByMember: HouseholdMember
    ): Result<String> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = false)
        val cleanTitle = title.trim()
        require(cleanTitle.isNotBlank()) { "Enter an expense title." }
        require(amountPaisa > 0L) { "Amount must be greater than zero." }

        val memberEntities = dao.getMembersOnce(actor.householdId)
        val allIds = memberEntities.map { it.id }
        val domainMembers = memberEntities.map { it.toDomain(allIds) }
        val eligible = FinancialEngine.eligibleMembersForDate(domainMembers, effectiveDate)
        require(eligible.isNotEmpty()) {
            "No active members were joined on or before $effectiveDate."
        }

        val eligibleIds = eligible.map { it.id }
        val shares = FinancialEngine.calculateEqualShares(amountPaisa, eligibleIds)
        val now = System.currentTimeMillis()
        val txId = "tx_${UUID.randomUUID().toString().take(8)}"

        val entity = TransactionEntity(
            id = txId,
            householdId = actor.householdId,
            type = TransactionType.EXPENSE.name,
            status = TransactionStatus.ACTIVE.name,
            title = cleanTitle,
            description = description.trim(),
            amountPaisa = amountPaisa,
            effectiveDate = effectiveDate,
            targetMemberId = "",
            targetMemberName = "",
            paidByMemberId = paidByMember.id,
            paidByMemberName = paidByMember.fullName,
            createdByMemberId = actor.id,
            createdByName = actor.fullName,
            eligibleMemberIds = eligibleIds,
            sharesPaisa = shares,
            revisionCount = 0L,
            lastRequestId = "",
            createdAtMillis = now,
            updatedAtMillis = now
        )

        val fmtAmount = FinancialEngine.formatBdt(amountPaisa)
        val perShare = FinancialEngine.formatBdt(amountPaisa / eligibleIds.size)

        database.withTransaction {
            dao.insertTransaction(entity)
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.EXPENSE.name,
                    title = "New Expense: $cleanTitle",
                    message = "${actor.fullName} added $fmtAmount ($perShare each across ${eligibleIds.size} members).",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = txId,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "EXPENSE_CREATED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = txId,
                    summary = "Added expense '$cleanTitle' ($fmtAmount)",
                    details = "Split equally across ${eligibleIds.size} members ($perShare/member); Paid by ${paidByMember.fullName}.",
                    createdAtMillis = now
                )
            )
        }
        "Expense added · $perShare / member"
    }

    suspend fun addDeposit(
        actorMemberId: String,
        targetMember: HouseholdMember,
        amountPaisa: Long,
        effectiveDate: String,
        description: String
    ): Result<String> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = true)
        require(amountPaisa > 0L) { "Deposit amount must be greater than zero." }
        val targetEntity = dao.getMemberById(targetMember.id)
            ?: throw IllegalArgumentException("Selected member not found.")
        require(targetEntity.householdId == actor.householdId) { "Cross-household deposit denied." }

        val now = System.currentTimeMillis()
        val txId = "tx_${UUID.randomUUID().toString().take(8)}"
        val fmtAmount = FinancialEngine.formatBdt(amountPaisa)

        val entity = TransactionEntity(
            id = txId,
            householdId = actor.householdId,
            type = TransactionType.DEPOSIT.name,
            status = TransactionStatus.ACTIVE.name,
            title = "Balance Deposit — ${targetEntity.fullName}",
            description = description.trim(),
            amountPaisa = amountPaisa,
            effectiveDate = effectiveDate,
            targetMemberId = targetEntity.id,
            targetMemberName = targetEntity.fullName,
            paidByMemberId = "",
            paidByMemberName = "",
            createdByMemberId = actor.id,
            createdByName = actor.fullName,
            eligibleMemberIds = emptyList(),
            sharesPaisa = emptyMap(),
            revisionCount = 0L,
            lastRequestId = "",
            createdAtMillis = now,
            updatedAtMillis = now
        )

        database.withTransaction {
            dao.insertTransaction(entity)
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.DEPOSIT.name,
                    title = "Balance Added: $fmtAmount",
                    message = "${actor.fullName} added $fmtAmount to ${targetEntity.fullName}'s balance.",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = txId,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "DEPOSIT_CREATED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = txId,
                    summary = "Deposited $fmtAmount for ${targetEntity.fullName}",
                    details = description.ifBlank { "Recorded on $effectiveDate" },
                    createdAtMillis = now
                )
            )
        }
        "Added $fmtAmount to ${targetEntity.fullName}'s balance."
    }

    suspend fun submitTransactionRequest(
        actorMemberId: String,
        transaction: LedgerTransaction,
        requestType: RequestType,
        reason: String,
        proposedTitle: String = transaction.title,
        proposedAmountPaisa: Long = transaction.amountPaisa,
        proposedEffectiveDate: String = transaction.effectiveDate,
        proposedPaidByMemberId: String = transaction.paidByMemberId,
        proposedPaidByMemberName: String = transaction.paidByMemberName,
        proposedDescription: String = transaction.description
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = false)
        require(transaction.householdId == actor.householdId) { "Cross-household request denied." }
        require(reason.trim().length >= 3) { "Please provide a brief reason for this request." }

        val now = System.currentTimeMillis()
        val reqId = "req_${UUID.randomUUID().toString().take(8)}"

        val entity = RequestEntity(
            id = reqId,
            householdId = actor.householdId,
            transactionId = transaction.id,
            requestType = requestType.name,
            status = RequestStatus.PENDING.name,
            reason = reason.trim(),
            requesterMemberId = actor.id,
            requesterName = actor.fullName,
            originalCreatorMemberId = transaction.createdByMemberId,
            originalCreatorName = transaction.createdByName,
            originalTitle = transaction.title,
            originalAmountPaisa = transaction.amountPaisa,
            originalEffectiveDate = transaction.effectiveDate,
            originalPaidByMemberId = transaction.paidByMemberId,
            originalPaidByMemberName = transaction.paidByMemberName,
            originalDescription = transaction.description,
            originalType = transaction.type,
            proposedTitle = proposedTitle.trim(),
            proposedAmountPaisa = proposedAmountPaisa,
            proposedEffectiveDate = proposedEffectiveDate,
            proposedPaidByMemberId = proposedPaidByMemberId,
            proposedPaidByMemberName = proposedPaidByMemberName,
            proposedDescription = proposedDescription.trim(),
            approverMemberId = "",
            approverName = "",
            decisionNote = "",
            decidedAtMillis = 0L,
            createdAtMillis = now,
            updatedAtMillis = now
        )

        database.withTransaction {
            dao.insertRequest(entity)
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.REQUEST_SUBMITTED.name,
                    title = "${requestType.name.lowercase().replaceFirstChar { it.uppercase() }} Request Pending",
                    message = "${actor.fullName} requested to ${requestType.name.lowercase()} '${transaction.title}'.",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = reqId,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "REQUEST_SUBMITTED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = reqId,
                    summary = "Submitted ${requestType.name} request for '${transaction.title}'",
                    details = reason.trim(),
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun approveRequest(
        actorMemberId: String,
        request: TransactionRequest,
        decisionNote: String
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = false)
        val reqEntity = dao.getRequestById(request.id)
            ?: throw IllegalArgumentException("Approval request not found.")
        require(reqEntity.householdId == actor.householdId) { "Cross-household approval denied." }

        val domainReq = reqEntity.toDomain(emptyList())
        when (val eligibility = FinancialEngine.evaluateApprovalEligibility(domainReq, actor.id)) {
            is ApprovalEligibility.Ineligible -> throw IllegalStateException(eligibility.reason)
            ApprovalEligibility.Eligible -> Unit
        }

        val txEntity = dao.getTransactionById(reqEntity.transactionId)
            ?: throw IllegalArgumentException("Target transaction not found.")
        val memberEntities = dao.getMembersOnce(actor.householdId)
        val domainMembers = memberEntities.map { it.toDomain(emptyList()) }

        val now = System.currentTimeMillis()
        val updatedTx = when (RequestType.fromRaw(reqEntity.requestType)) {
            RequestType.DELETE -> txEntity.copy(
                status = TransactionStatus.REVERSED.name,
                revisionCount = txEntity.revisionCount + 1,
                lastRequestId = reqEntity.id,
                updatedAtMillis = now
            )
            RequestType.EDIT -> {
                val newAmount = if (reqEntity.proposedAmountPaisa > 0L) reqEntity.proposedAmountPaisa else txEntity.amountPaisa
                val newDate = reqEntity.proposedEffectiveDate.ifBlank { txEntity.effectiveDate }
                if (TransactionType.fromRaw(txEntity.type) == TransactionType.EXPENSE) {
                    val eligibleIds = FinancialEngine.eligibleMembersForDate(domainMembers, newDate)
                        .map { it.id }
                        .ifEmpty { txEntity.eligibleMemberIds }
                    val newShares = FinancialEngine.calculateEqualShares(newAmount, eligibleIds)
                    txEntity.copy(
                        title = reqEntity.proposedTitle.ifBlank { txEntity.title },
                        amountPaisa = newAmount,
                        effectiveDate = newDate,
                        paidByMemberId = reqEntity.proposedPaidByMemberId.ifBlank { txEntity.paidByMemberId },
                        paidByMemberName = reqEntity.proposedPaidByMemberName.ifBlank { txEntity.paidByMemberName },
                        description = reqEntity.proposedDescription,
                        eligibleMemberIds = eligibleIds,
                        sharesPaisa = newShares,
                        revisionCount = txEntity.revisionCount + 1,
                        lastRequestId = reqEntity.id,
                        updatedAtMillis = now
                    )
                } else {
                    txEntity.copy(
                        title = reqEntity.proposedTitle.ifBlank { txEntity.title },
                        amountPaisa = newAmount,
                        effectiveDate = newDate,
                        description = reqEntity.proposedDescription,
                        revisionCount = txEntity.revisionCount + 1,
                        lastRequestId = reqEntity.id,
                        updatedAtMillis = now
                    )
                }
            }
        }

        database.withTransaction {
            dao.updateTransaction(updatedTx)
            dao.updateRequest(
                reqEntity.copy(
                    status = RequestStatus.APPROVED.name,
                    approverMemberId = actor.id,
                    approverName = actor.fullName,
                    decisionNote = decisionNote.trim(),
                    decidedAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.REQUEST_APPROVED.name,
                    title = "Request Approved",
                    message = "${actor.fullName} approved the ${reqEntity.requestType.lowercase()} request for '${reqEntity.originalTitle}'.",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = reqEntity.id,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "REQUEST_APPROVED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = reqEntity.id,
                    summary = "Approved ${reqEntity.requestType} on '${reqEntity.originalTitle}'",
                    details = decisionNote.ifBlank { "Transaction updated and balances recalculated." },
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun rejectRequest(
        actorMemberId: String,
        request: TransactionRequest,
        decisionNote: String
    ): Result<Unit> = runCatching {
        val actor = requireActiveMember(actorMemberId, requireAdmin = false)
        val reqEntity = dao.getRequestById(request.id)
            ?: throw IllegalArgumentException("Approval request not found.")
        require(reqEntity.householdId == actor.householdId) { "Cross-household action denied." }

        val domainReq = reqEntity.toDomain(emptyList())
        when (val eligibility = FinancialEngine.evaluateApprovalEligibility(domainReq, actor.id)) {
            is ApprovalEligibility.Ineligible -> throw IllegalStateException(eligibility.reason)
            ApprovalEligibility.Eligible -> Unit
        }

        val now = System.currentTimeMillis()
        database.withTransaction {
            dao.updateRequest(
                reqEntity.copy(
                    status = RequestStatus.REJECTED.name,
                    approverMemberId = actor.id,
                    approverName = actor.fullName,
                    decisionNote = decisionNote.trim(),
                    decidedAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertNotification(
                NotificationEntity(
                    id = "not_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    type = NotificationType.REQUEST_REJECTED.name,
                    title = "Request Rejected",
                    message = "${actor.fullName} rejected the ${reqEntity.requestType.lowercase()} request for '${reqEntity.originalTitle}'.",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    referenceId = reqEntity.id,
                    readByMemberIds = listOf(actor.id),
                    createdAtMillis = now,
                    updatedAtMillis = now
                )
            )
            dao.insertAuditLog(
                AuditLogEntity(
                    id = "aud_${UUID.randomUUID().toString().take(8)}",
                    householdId = actor.householdId,
                    action = "REQUEST_REJECTED",
                    actorMemberId = actor.id,
                    actorName = actor.fullName,
                    targetId = reqEntity.id,
                    summary = "Rejected ${reqEntity.requestType} on '${reqEntity.originalTitle}'",
                    details = decisionNote.ifBlank { "Original transaction unchanged." },
                    createdAtMillis = now
                )
            )
        }
    }

    suspend fun markNotificationRead(actorMemberId: String, notificationId: String) {
        val notif = dao.getNotificationById(notificationId) ?: return
        if (actorMemberId !in notif.readByMemberIds) {
            dao.updateNotification(
                notif.copy(
                    readByMemberIds = notif.readByMemberIds + actorMemberId,
                    updatedAtMillis = System.currentTimeMillis()
                )
            )
        }
    }

    suspend fun markAllNotificationsRead(actorMemberId: String, householdId: String): Result<Unit> = runCatching {
        val all = dao.getNotificationsOnce(householdId)
        val now = System.currentTimeMillis()
        database.withTransaction {
            all.forEach { n ->
                if (actorMemberId !in n.readByMemberIds) {
                    dao.updateNotification(
                        n.copy(readByMemberIds = n.readByMemberIds + actorMemberId, updatedAtMillis = now)
                    )
                }
            }
        }
    }

    private suspend fun requireActiveMember(
        memberId: String,
        requireAdmin: Boolean
    ): MemberAccountEntity {
        val member = dao.getMemberById(memberId)
            ?: throw IllegalStateException("Session expired. Please sign in again.")
        require(member.active) { "Your account has been deactivated." }
        require(!member.mustChangePassword) {
            "You must change your temporary password before performing this action."
        }
        if (requireAdmin) {
            require(MemberRole.fromRaw(member.role) == MemberRole.ADMIN) {
                "Only the household Admin can perform this action."
            }
        }
        return member
    }

    private fun isValidEmail(email: String): Boolean {
        val trimmed = email.trim()
        val at = trimmed.indexOf('@')
        val dot = trimmed.lastIndexOf('.')
        return at > 0 && dot > at + 1 && dot < trimmed.length - 1 && !trimmed.contains(' ')
    }

    companion object {
        private const val PREFS_NAME = "houseledger_session_prefs"
        private const val KEY_SESSION_MEMBER_ID = "active_member_id"
    }
}
