package com.example.ui.viewmodel

import com.example.data.model.HouseholdMember
import com.example.data.model.LedgerTransaction
import com.example.data.model.MemberRole
import com.example.data.model.TransactionRequest
import com.example.domain.FinancialEngine

interface HouseholdActions {
    fun shiftSelectedMonth(delta: Int)

    fun addExpense(
        title: String,
        amountPaisa: Long,
        effectiveDate: String,
        description: String,
        paidByMember: HouseholdMember,
        onSuccess: () -> Unit
    )

    fun addDeposit(
        targetMember: HouseholdMember,
        amountPaisa: Long,
        effectiveDate: String,
        description: String,
        onSuccess: () -> Unit
    )

    fun addMember(
        fullName: String,
        email: String,
        initialPassword: String,
        role: MemberRole,
        joiningDate: String,
        avatarColorIndex: Long,
        onSuccess: () -> Unit
    )

    fun updateMember(
        member: HouseholdMember,
        fullName: String,
        email: String,
        role: MemberRole,
        joiningDate: String,
        avatarColorIndex: Long,
        onSuccess: () -> Unit
    )

    fun resetMemberPassword(
        member: HouseholdMember,
        temporaryPassword: String,
        onSuccess: () -> Unit = {}
    )

    fun setMemberActiveStatus(
        member: HouseholdMember,
        active: Boolean,
        effectiveDate: String = FinancialEngine.todayIsoDate()
    )

    fun updateOwnProfile(
        fullName: String,
        email: String,
        avatarColorIndex: Long,
        onSuccess: () -> Unit
    )

    fun changeOwnPassword(
        currentPassword: String,
        newPassword: String,
        onSuccess: () -> Unit = {}
    )

    fun updateHouseholdSettings(
        newName: String,
        onSuccess: () -> Unit = {}
    )

    fun submitEditRequest(
        transaction: LedgerTransaction,
        proposedTitle: String,
        proposedAmountPaisa: Long,
        proposedEffectiveDate: String,
        proposedPaidBy: HouseholdMember?,
        proposedDescription: String,
        reason: String,
        onSuccess: () -> Unit
    )

    fun submitDeleteRequest(
        transaction: LedgerTransaction,
        reason: String,
        onSuccess: () -> Unit
    )

    fun approveRequest(
        request: TransactionRequest,
        decisionNote: String,
        onSuccess: () -> Unit = {}
    )

    fun rejectRequest(
        request: TransactionRequest,
        decisionNote: String,
        onSuccess: () -> Unit = {}
    )

    fun markNotificationRead(notificationId: String)

    fun markAllNotificationsRead()
}
