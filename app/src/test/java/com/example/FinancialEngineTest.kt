package com.example

import com.example.data.model.HouseholdMember
import com.example.data.model.LedgerTransaction
import com.example.data.model.MemberRole
import com.example.data.model.RequestStatus
import com.example.data.model.RequestType
import com.example.data.model.TransactionRequest
import com.example.data.model.TransactionStatus
import com.example.data.model.TransactionType
import com.example.domain.ApprovalEligibility
import com.example.domain.FinancialEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FinancialEngineTest {

    private val memberA = HouseholdMember(
        id = "m_a",
        householdId = "hh_1",
        fullName = "Arif",
        role = MemberRole.ADMIN.name,
        active = true,
        joiningDate = "2026-01-01",
        linkedUid = "uid_a"
    )
    private val memberB = HouseholdMember(
        id = "m_b",
        householdId = "hh_1",
        fullName = "Rahim",
        role = MemberRole.MEMBER.name,
        active = true,
        joiningDate = "2026-01-01",
        linkedUid = "uid_b"
    )
    private val memberC = HouseholdMember(
        id = "m_c",
        householdId = "hh_1",
        fullName = "Karim",
        role = MemberRole.MEMBER.name,
        active = true,
        joiningDate = "2026-01-01",
        linkedUid = "uid_c"
    )

    @Test
    fun equalExpenseSplitting_threeMembersDepositAndSharedExpense() {
        val members = listOf(memberA, memberB, memberC)
        val deposits = members.mapIndexed { idx, m ->
            LedgerTransaction(
                id = "dep_$idx",
                householdId = "hh_1",
                type = TransactionType.DEPOSIT.name,
                status = TransactionStatus.ACTIVE.name,
                title = "Monthly Deposit",
                amountPaisa = 1_000_000L, // ৳10,000
                effectiveDate = "2026-01-05",
                targetMemberId = m.id,
                targetMemberName = m.fullName,
                createdByUid = "uid_a",
                createdByMemberId = "m_a",
                createdByName = "Arif"
            )
        }
        val shares = FinancialEngine.calculateEqualShares(300_000L, members.map { it.id }) // ৳3,000
        val expense = LedgerTransaction(
            id = "exp_1",
            householdId = "hh_1",
            type = TransactionType.EXPENSE.name,
            status = TransactionStatus.ACTIVE.name,
            title = "Weekly Groceries",
            amountPaisa = 300_000L,
            effectiveDate = "2026-01-10",
            paidByMemberId = "m_b", // Paid by Rahim
            paidByMemberName = "Rahim",
            createdByUid = "uid_c", // Added by Karim (Paid By != Created By)
            createdByMemberId = "m_c",
            createdByName = "Karim",
            eligibleMemberIds = members.map { it.id },
            sharesPaisa = shares
        )

        val summary = FinancialEngine.computeHouseholdSummary(members, deposits + expense)
        assertEquals(2_700_000L, summary.totalHouseholdBalancePaisa) // ৳27,000
        assertEquals(3_000_000L, summary.totalDepositsPaisa) // ৳30,000
        assertEquals(300_000L, summary.totalExpensesPaisa) // ৳3,000
        summary.memberSummaries.forEach { ms ->
            // Paid By receives zero reimbursement credit; every member has identical balance ৳9,000
            assertEquals(1_000_000L, ms.totalDepositsPaisa)
            assertEquals(100_000L, ms.totalExpenseSharePaisa)
            assertEquals(900_000L, ms.currentBalancePaisa)
        }
    }

    @Test
    fun negativeBalanceAndRecovery_allowedWithoutRestriction() {
        val members = listOf(memberA)
        val depositSmall = LedgerTransaction(
            id = "dep_1",
            type = TransactionType.DEPOSIT.name,
            status = TransactionStatus.ACTIVE.name,
            title = "Initial",
            amountPaisa = 50_000L, // ৳500
            effectiveDate = "2026-01-02",
            targetMemberId = memberA.id
        )
        val expense = LedgerTransaction(
            id = "exp_1",
            type = TransactionType.EXPENSE.name,
            status = TransactionStatus.ACTIVE.name,
            title = "Internet Bill",
            amountPaisa = 100_000L, // ৳1,000
            effectiveDate = "2026-01-03",
            paidByMemberId = memberA.id,
            eligibleMemberIds = listOf(memberA.id),
            sharesPaisa = mapOf(memberA.id to 100_000L)
        )

        val deficitSummary = FinancialEngine.computeHouseholdSummary(members, listOf(depositSmall, expense))
        assertEquals(-50_000L, deficitSummary.totalHouseholdBalancePaisa) // -৳500
        assertEquals("-৳500", FinancialEngine.formatBdt(-50_000L))

        val recoveryDeposit = LedgerTransaction(
            id = "dep_2",
            type = TransactionType.DEPOSIT.name,
            status = TransactionStatus.ACTIVE.name,
            title = "Top-up",
            amountPaisa = 200_000L, // ৳2,000
            effectiveDate = "2026-01-10",
            targetMemberId = memberA.id
        )
        val recoveredSummary = FinancialEngine.computeHouseholdSummary(members, listOf(depositSmall, expense, recoveryDeposit))
        assertEquals(150_000L, recoveredSummary.totalHouseholdBalancePaisa) // ৳1,500
    }

    @Test
    fun joiningDateAndDeactivation_preserveHistoricalExpenses() {
        val midMonthJoiner = HouseholdMember(
            id = "m_d",
            householdId = "hh_1",
            fullName = "Nadia",
            active = true,
            joiningDate = "2026-02-15"
        )
        val deactivatedMember = HouseholdMember(
            id = "m_e",
            householdId = "hh_1",
            fullName = "Sajib",
            active = false,
            joiningDate = "2026-01-01",
            deactivatedDate = "2026-02-10"
        )
        val allMembers = listOf(memberA, memberB, midMonthJoiner, deactivatedMember)

        // Expense on 2026-02-05: Nadia hasn't joined yet; Sajib is still active
        val eligibleEarly = FinancialEngine.eligibleMembersForDate(allMembers, "2026-02-05").map { it.id }
        assertEquals(listOf("m_a", "m_b", "m_e"), eligibleEarly)

        // Expense on 2026-02-15: Nadia joined today; Sajib deactivated on 2026-02-10
        val eligibleMid = FinancialEngine.eligibleMembersForDate(allMembers, "2026-02-15").map { it.id }
        assertEquals(listOf("m_a", "m_b", "m_d"), eligibleMid)
    }

    @Test
    fun unevenPaisaDivision_conservesTotalExactly() {
        val shares3 = FinancialEngine.calculateEqualShares(10_000L, listOf("m_c", "m_a", "m_b"))
        assertEquals(10_000L, shares3.values.sum())
        assertEquals(3334L, shares3["m_a"])
        assertEquals(3333L, shares3["m_b"])
        assertEquals(3333L, shares3["m_c"])

        val shares5 = FinancialEngine.calculateEqualShares(10_003L, listOf("m1", "m2", "m3", "m4", "m5"))
        assertEquals(10_003L, shares5.values.sum())
    }

    @Test
    fun monthlyCarryForward_closingJanuaryEqualsOpeningFebruary() {
        val members = listOf(memberA, memberB)
        val txs = listOf(
            LedgerTransaction(
                id = "dep_jan",
                type = TransactionType.DEPOSIT.name,
                status = TransactionStatus.ACTIVE.name,
                title = "Jan Deposit",
                amountPaisa = 500_000L,
                effectiveDate = "2026-01-05",
                targetMemberId = memberA.id
            ),
            LedgerTransaction(
                id = "exp_jan",
                type = TransactionType.EXPENSE.name,
                status = TransactionStatus.ACTIVE.name,
                title = "Jan Gas",
                amountPaisa = 200_000L,
                effectiveDate = "2026-01-20",
                paidByMemberId = memberA.id,
                eligibleMemberIds = listOf(memberA.id, memberB.id),
                sharesPaisa = mapOf(memberA.id to 100_000L, memberB.id to 100_000L)
            ),
            LedgerTransaction(
                id = "exp_feb",
                type = TransactionType.EXPENSE.name,
                status = TransactionStatus.ACTIVE.name,
                title = "Feb Groceries",
                amountPaisa = 100_000L,
                effectiveDate = "2026-02-04",
                paidByMemberId = memberB.id,
                eligibleMemberIds = listOf(memberA.id, memberB.id),
                sharesPaisa = mapOf(memberA.id to 50_000L, memberB.id to 50_000L)
            )
        )

        val janReport = FinancialEngine.computeMonthlyReport("2026-01", members, txs)
        val febReport = FinancialEngine.computeMonthlyReport("2026-02", members, txs)

        assertEquals(0L, janReport.openingBalancePaisa)
        assertEquals(300_000L, janReport.closingBalancePaisa)
        assertEquals(janReport.closingBalancePaisa, febReport.openingBalancePaisa)
        assertEquals(200_000L, febReport.closingBalancePaisa)

        // Member B went negative in Jan (-৳1,000) and carries -৳1,000 into Feb -> -৳1,500
        val memberBJan = janReport.memberStatements.first { it.member.id == memberB.id }
        val memberBFeb = febReport.memberStatements.first { it.member.id == memberB.id }
        assertEquals(-100_000L, memberBJan.closingBalancePaisa)
        assertEquals(-100_000L, memberBFeb.openingBalancePaisa)
        assertEquals(-150_000L, memberBFeb.closingBalancePaisa)
    }

    @Test
    fun approvalEligibility_blocksRequesterAndOriginalCreatorAllowsOtherPeers() {
        val req = TransactionRequest(
            id = "req_1",
            requestType = RequestType.EDIT.name,
            status = RequestStatus.PENDING.name,
            requesterUid = "uid_b",
            originalCreatorUid = "uid_a"
        )

        assertTrue(FinancialEngine.evaluateApprovalEligibility(req, "uid_b") is ApprovalEligibility.Ineligible)
        assertTrue(FinancialEngine.evaluateApprovalEligibility(req, "uid_a") is ApprovalEligibility.Ineligible)
        assertTrue(FinancialEngine.evaluateApprovalEligibility(req, "uid_c") is ApprovalEligibility.Eligible)

        val resolved = req.copy(status = RequestStatus.APPROVED.name)
        assertTrue(FinancialEngine.evaluateApprovalEligibility(resolved, "uid_c") is ApprovalEligibility.Ineligible)
    }
}
