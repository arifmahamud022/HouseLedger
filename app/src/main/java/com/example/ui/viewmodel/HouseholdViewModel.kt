package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.local.LocalHouseholdRepository
import com.example.data.local.toDomain
import com.example.data.model.AuditLog
import com.example.data.model.Household
import com.example.data.model.HouseholdMember
import com.example.data.model.HouseholdNotification
import com.example.data.model.LedgerTransaction
import com.example.data.model.MemberRole
import com.example.data.model.RequestStatus
import com.example.data.model.RequestType
import com.example.data.model.TransactionRequest
import com.example.data.model.UserProfile
import com.example.domain.FinancialEngine
import com.example.domain.HouseholdFinancialSummary
import com.example.domain.MonthlyHouseholdReport
import com.example.domain.MonthlyTrendPoint
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

sealed interface HouseholdScreenState {
    data object Loading : HouseholdScreenState
    data object NeedsInitialAdminSetup : HouseholdScreenState
    data object Unauthenticated : HouseholdScreenState
    data class MustChangePassword(
        val member: HouseholdMember,
        val householdName: String
    ) : HouseholdScreenState
    data class Error(val message: String) : HouseholdScreenState
    data class Ready(
        val currentUserId: String,
        val userProfile: UserProfile?,
        val households: List<Household>,
        val activeHousehold: Household,
        val members: List<HouseholdMember>,
        val currentMember: HouseholdMember,
        val isAdmin: Boolean,
        val transactions: List<LedgerTransaction>,
        val requests: List<TransactionRequest>,
        val notifications: List<HouseholdNotification>,
        val auditLogs: List<AuditLog>,
        val financialSummary: HouseholdFinancialSummary,
        val selectedMonth: String,
        val monthlyReport: MonthlyHouseholdReport,
        val monthlyTrends: List<MonthlyTrendPoint>,
        val pendingRequestsCount: Int,
        val unreadNotificationsCount: Int
    ) : HouseholdScreenState
}

@OptIn(ExperimentalCoroutinesApi::class)
class HouseholdViewModel(
    private val repository: LocalHouseholdRepository
) : ViewModel(), HouseholdActions {

    private val _selectedMonth = MutableStateFlow(FinancialEngine.currentYearMonth())
    val selectedMonth: StateFlow<String> = _selectedMonth.asStateFlow()

    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy.asStateFlow()

    private val _authError = MutableStateFlow<String?>(null)
    val authError: StateFlow<String?> = _authError.asStateFlow()

    private val _feedbackMessage = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val feedbackMessage = _feedbackMessage.asSharedFlow()

    val uiState: StateFlow<HouseholdScreenState> = combine(
        repository.accountCountFlow,
        repository.sessionMemberId
    ) { accountCount, sessionMemberId ->
        Pair(accountCount, sessionMemberId)
    }.flatMapLatest { (accountCount, sessionMemberId) ->
        if (accountCount == 0) {
            return@flatMapLatest flowOf<HouseholdScreenState>(HouseholdScreenState.NeedsInitialAdminSetup)
        }
        if (sessionMemberId.isNullOrBlank()) {
            return@flatMapLatest flowOf<HouseholdScreenState>(HouseholdScreenState.Unauthenticated)
        }

        repository.observeMember(sessionMemberId).flatMapLatest { activeEntity ->
            if (activeEntity == null || !activeEntity.active) {
                repository.signOut()
                return@flatMapLatest flowOf<HouseholdScreenState>(HouseholdScreenState.Unauthenticated)
            }

            val householdId = activeEntity.householdId
            combine(
                repository.observeHouseholds(),
                repository.observeMembers(householdId),
                repository.observeTransactions(householdId),
                repository.observeRequests(householdId),
                repository.observeNotifications(householdId)
            ) { households, members, txs, reqs, notifs ->
                Tuple5(households, members, txs, reqs, notifs)
            }.combine(
                combine(repository.observeAuditLogs(householdId), _selectedMonth) { logs, month ->
                    Pair(logs, month)
                }
            ) { tuple, (auditLogs, month) ->
                val allMemberIds = tuple.members.map { it.id }
                val activeHouseholdEntity = tuple.households.firstOrNull { it.id == householdId }
                    ?: tuple.households.firstOrNull()
                    ?: return@combine HouseholdScreenState.Error("Household record missing.")

                val currentMember = activeEntity.toDomain(allMemberIds)
                if (activeEntity.mustChangePassword) {
                    return@combine HouseholdScreenState.MustChangePassword(
                        member = currentMember,
                        householdName = activeHouseholdEntity.name
                    )
                }

                val domainHousehold = activeHouseholdEntity.toDomain(tuple.members)
                val domainMembers = tuple.members.map { it.toDomain(allMemberIds) }
                val domainTransactions = tuple.transactions.map { it.toDomain(allMemberIds) }
                val domainRequests = tuple.requests.map { it.toDomain(allMemberIds) }
                val domainNotifications = tuple.notifications.map { it.toDomain(allMemberIds) }
                val domainAuditLogs = auditLogs.map { it.toDomain(allMemberIds) }

                val financialSummary = FinancialEngine.computeHouseholdSummary(domainMembers, domainTransactions)
                val monthlyReport = FinancialEngine.computeMonthlyReport(month, domainMembers, domainTransactions)
                val monthlyTrends = FinancialEngine.computeMonthlyTrends(domainTransactions)
                val pendingCount = domainRequests.count { it.parsedStatus == RequestStatus.PENDING }
                val unreadCount = domainNotifications.count { activeEntity.id !in it.readByUids }

                val profile = UserProfile(
                    id = activeEntity.id,
                    userId = activeEntity.id,
                    displayName = activeEntity.fullName,
                    email = activeEntity.email,
                    activeHouseholdId = domainHousehold.id,
                    householdIds = listOf(domainHousehold.id),
                    createdAtMillis = activeEntity.createdAtMillis,
                    updatedAtMillis = activeEntity.updatedAtMillis
                )

                HouseholdScreenState.Ready(
                    currentUserId = activeEntity.id,
                    userProfile = profile,
                    households = listOf(domainHousehold),
                    activeHousehold = domainHousehold,
                    members = domainMembers,
                    currentMember = currentMember,
                    isAdmin = currentMember.parsedRole == MemberRole.ADMIN,
                    transactions = domainTransactions,
                    requests = domainRequests,
                    notifications = domainNotifications,
                    auditLogs = domainAuditLogs,
                    financialSummary = financialSummary,
                    selectedMonth = month,
                    monthlyReport = monthlyReport,
                    monthlyTrends = monthlyTrends,
                    pendingRequestsCount = pendingCount,
                    unreadNotificationsCount = unreadCount
                ) as HouseholdScreenState
            }
        }
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000L),
        initialValue = HouseholdScreenState.Loading
    )

    fun clearAuthError() {
        _authError.value = null
    }

    fun setupInitialAdmin(
        householdName: String,
        adminName: String,
        email: String,
        password: String
    ) {
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            _authError.value = null
            try {
                repository.setupInitialAdmin(householdName, adminName, email, password)
                    .onSuccess {
                        _feedbackMessage.tryEmit("Household & Admin account created.")
                    }
                    .onFailure { err ->
                        _authError.value = err.localizedMessage ?: "Setup failed. Please check your details."
                    }
            } finally {
                _isBusy.value = false
            }
        }
    }

    fun login(email: String, password: String) {
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            _authError.value = null
            try {
                repository.login(email, password)
                    .onSuccess { member ->
                        if (member.mustChangePassword) {
                            _feedbackMessage.tryEmit("Please set a new personal password to continue.")
                        }
                    }
                    .onFailure { err ->
                        _authError.value = err.localizedMessage ?: "Invalid email or password."
                    }
            } finally {
                _isBusy.value = false
            }
        }
    }

    fun signOut() {
        _authError.value = null
        repository.signOut()
    }

    override fun shiftSelectedMonth(delta: Int) {
        val next = FinancialEngine.shiftMonth(_selectedMonth.value, delta)
        if (next <= FinancialEngine.currentYearMonth()) {
            _selectedMonth.value = next
        }
    }

    private fun runMutation(
        successMessage: String? = null,
        onSuccess: () -> Unit = {},
        block: suspend () -> Result<Any>
    ) {
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            try {
                block()
                    .onSuccess { value ->
                        val msg = (value as? String) ?: successMessage
                        if (msg != null) _feedbackMessage.tryEmit(msg)
                        onSuccess()
                    }
                    .onFailure { err ->
                        _feedbackMessage.tryEmit(err.localizedMessage ?: "Operation failed. Please try again.")
                    }
            } finally {
                _isBusy.value = false
            }
        }
    }

    override fun addExpense(
        title: String,
        amountPaisa: Long,
        effectiveDate: String,
        description: String,
        paidByMember: HouseholdMember,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation(onSuccess = onSuccess) {
            repository.addExpense(
                actorMemberId = actorId,
                title = title,
                amountPaisa = amountPaisa,
                effectiveDate = effectiveDate,
                description = description,
                paidByMember = paidByMember
            )
        }
    }

    override fun addDeposit(
        targetMember: HouseholdMember,
        amountPaisa: Long,
        effectiveDate: String,
        description: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation(onSuccess = onSuccess) {
            repository.addDeposit(
                actorMemberId = actorId,
                targetMember = targetMember,
                amountPaisa = amountPaisa,
                effectiveDate = effectiveDate,
                description = description
            )
        }
    }

    override fun addMember(
        fullName: String,
        email: String,
        initialPassword: String,
        role: MemberRole,
        joiningDate: String,
        avatarColorIndex: Long,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("User account created for ${fullName.trim()}.", onSuccess) {
            repository.adminCreateMember(
                actorMemberId = actorId,
                fullName = fullName,
                email = email,
                initialPassword = initialPassword,
                role = role,
                joiningDate = joiningDate,
                avatarColorIndex = avatarColorIndex
            )
        }
    }

    override fun updateMember(
        member: HouseholdMember,
        fullName: String,
        email: String,
        role: MemberRole,
        joiningDate: String,
        avatarColorIndex: Long,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Updated ${fullName.trim()}.", onSuccess) {
            repository.updateMember(
                actorMemberId = actorId,
                targetMemberId = member.id,
                fullName = fullName,
                email = email,
                role = role,
                joiningDate = joiningDate,
                avatarColorIndex = avatarColorIndex
            )
        }
    }

    override fun resetMemberPassword(
        member: HouseholdMember,
        temporaryPassword: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Temporary password set for ${member.fullName}.", onSuccess) {
            repository.adminResetMemberPassword(
                actorMemberId = actorId,
                targetMemberId = member.id,
                temporaryPassword = temporaryPassword
            )
        }
    }

    override fun setMemberActiveStatus(
        member: HouseholdMember,
        active: Boolean,
        effectiveDate: String
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        val label = if (active) "${member.fullName} reactivated." else "${member.fullName} deactivated."
        runMutation(label) {
            repository.setMemberActiveStatus(
                actorMemberId = actorId,
                targetMemberId = member.id,
                active = active,
                effectiveDate = effectiveDate
            )
        }
    }

    override fun updateOwnProfile(
        fullName: String,
        email: String,
        avatarColorIndex: Long,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Profile updated.", onSuccess) {
            repository.updateOwnProfile(
                actorMemberId = actorId,
                fullName = fullName,
                email = email,
                avatarColorIndex = avatarColorIndex
            )
        }
    }

    override fun changeOwnPassword(
        currentPassword: String,
        newPassword: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            _authError.value = null
            try {
                repository.changeOwnPassword(actorId, currentPassword, newPassword)
                    .onSuccess {
                        _feedbackMessage.tryEmit("Password updated successfully.")
                        onSuccess()
                    }
                    .onFailure { err ->
                        val msg = err.localizedMessage ?: "Unable to update password."
                        _authError.value = msg
                        _feedbackMessage.tryEmit(msg)
                    }
            } finally {
                _isBusy.value = false
            }
        }
    }

    override fun updateHouseholdSettings(newName: String, onSuccess: () -> Unit) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Household settings saved.", onSuccess) {
            repository.updateHouseholdSettings(actorId, newName)
        }
    }

    override fun submitEditRequest(
        transaction: LedgerTransaction,
        proposedTitle: String,
        proposedAmountPaisa: Long,
        proposedEffectiveDate: String,
        proposedPaidBy: HouseholdMember?,
        proposedDescription: String,
        reason: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Edit request submitted for peer review.", onSuccess) {
            repository.submitTransactionRequest(
                actorMemberId = actorId,
                transaction = transaction,
                requestType = RequestType.EDIT,
                reason = reason,
                proposedTitle = proposedTitle,
                proposedAmountPaisa = proposedAmountPaisa,
                proposedEffectiveDate = proposedEffectiveDate,
                proposedPaidByMemberId = proposedPaidBy?.id ?: transaction.paidByMemberId,
                proposedPaidByMemberName = proposedPaidBy?.fullName ?: transaction.paidByMemberName,
                proposedDescription = proposedDescription
            )
        }
    }

    override fun submitDeleteRequest(
        transaction: LedgerTransaction,
        reason: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Delete request submitted for peer review.", onSuccess) {
            repository.submitTransactionRequest(
                actorMemberId = actorId,
                transaction = transaction,
                requestType = RequestType.DELETE,
                reason = reason
            )
        }
    }

    override fun approveRequest(
        request: TransactionRequest,
        decisionNote: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Request approved and balances recalculated.", onSuccess) {
            repository.approveRequest(actorId, request, decisionNote)
        }
    }

    override fun rejectRequest(
        request: TransactionRequest,
        decisionNote: String,
        onSuccess: () -> Unit
    ) {
        val actorId = repository.sessionMemberId.value ?: return
        runMutation("Request rejected.", onSuccess) {
            repository.rejectRequest(actorId, request, decisionNote)
        }
    }

    override fun markNotificationRead(notificationId: String) {
        val actorId = repository.sessionMemberId.value ?: return
        viewModelScope.launch {
            repository.markNotificationRead(actorId, notificationId)
        }
    }

    override fun markAllNotificationsRead() {
        val actorId = repository.sessionMemberId.value ?: return
        val ready = uiState.value as? HouseholdScreenState.Ready ?: return
        runMutation("All notifications marked as read.") {
            repository.markAllNotificationsRead(actorId, ready.activeHousehold.id)
        }
    }

    private data class Tuple5<A, B, C, D, E>(
        val households: A,
        val members: B,
        val transactions: C,
        val requests: D,
        val notifications: E
    )
}
