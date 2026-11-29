package com.example.domain

import com.example.data.model.HouseholdMember
import com.example.data.model.LedgerTransaction
import com.example.data.model.RequestStatus
import com.example.data.model.TransactionRequest
import com.example.data.model.TransactionStatus
import com.example.data.model.TransactionType
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.roundToLong

data class MemberFinancialSummary(
    val member: HouseholdMember,
    val totalDepositsPaisa: Long,
    val totalExpenseSharePaisa: Long,
    val currentBalancePaisa: Long
)

data class HouseholdFinancialSummary(
    val totalHouseholdBalancePaisa: Long,
    val totalDepositsPaisa: Long,
    val totalExpensesPaisa: Long,
    val activeMembersCount: Int,
    val totalMembersCount: Int,
    val memberSummaries: List<MemberFinancialSummary>
)

data class MonthlyMemberStatement(
    val member: HouseholdMember,
    val openingBalancePaisa: Long,
    val monthlyDepositsPaisa: Long,
    val monthlyExpenseSharePaisa: Long,
    val closingBalancePaisa: Long
)

data class MonthlyHouseholdReport(
    val yearMonth: String,
    val openingBalancePaisa: Long,
    val monthlyDepositsPaisa: Long,
    val monthlyExpensesPaisa: Long,
    val closingBalancePaisa: Long,
    val depositCount: Int,
    val expenseCount: Int,
    val memberStatements: List<MonthlyMemberStatement>
)

data class MonthlyTrendPoint(
    val yearMonth: String,
    val shortLabel: String,
    val totalExpensesPaisa: Long,
    val totalDepositsPaisa: Long
)

sealed interface ApprovalEligibility {
    data object Eligible : ApprovalEligibility
    data class Ineligible(val reason: String) : ApprovalEligibility
}

object FinancialEngine {

    /**
     * Returns members eligible to share an expense on [effectiveDate] (YYYY-MM-DD).
     *
     * Rules:
     * - Member must have joined on or before [effectiveDate]: joiningDate <= effectiveDate.
     * - Member must not be deactivated on or before [effectiveDate]:
     *   if deactivatedDate is non-empty, effectiveDate < deactivatedDate.
     * - If active == false and deactivatedDate is blank, member is excluded.
     * - Historical transactions never call this again — they preserve immutable snapshots.
     */
    fun eligibleMembersForDate(
        members: List<HouseholdMember>,
        effectiveDate: String
    ): List<HouseholdMember> {
        return members
            .filter { m ->
                val joinedInTime = m.joiningDate.isNotBlank() && m.joiningDate <= effectiveDate
                val notDeactivated = when {
                    m.deactivatedDate.isNotBlank() -> effectiveDate < m.deactivatedDate
                    else -> m.active
                }
                joinedInTime && notDeactivated
            }
            .sortedBy { it.id }
    }

    /**
     * Distributes [amountPaisa] equally across [eligibleMemberIds] in integer paisa.
     * Any sub-taka remainder paisa is distributed deterministically (1 paisa each to the first N
     * sorted members) so sum(shares.values) == amountPaisa always holds without rounding drift.
     *
     * NOTE: Paid By is strictly informational and NEVER receives extra credit or full deduction.
     */
    fun calculateEqualShares(
        amountPaisa: Long,
        eligibleMemberIds: List<String>
    ): Map<String, Long> {
        require(amountPaisa > 0L) { "Amount must be positive." }
        val sortedIds = eligibleMemberIds.distinct().sorted()
        require(sortedIds.isNotEmpty()) { "At least one eligible active member is required." }

        val count = sortedIds.size.toLong()
        val baseShare = amountPaisa / count
        val remainder = (amountPaisa % count).toInt()

        val result = LinkedHashMap<String, Long>(sortedIds.size)
        sortedIds.forEachIndexed { index, memberId ->
            result[memberId] = baseShare + if (index < remainder) 1L else 0L
        }
        return result
    }

    /**
     * Computes exact member and total household balances from the active financial ledger.
     * Formula:
     * - Current Balance = Total Deposits - Total Expense Share
     * - Total Household Balance = Sum of All Individual Member Balances
     * Negative balances are fully supported with zero restrictions.
     */
    fun computeHouseholdSummary(
        members: List<HouseholdMember>,
        transactions: List<LedgerTransaction>
    ): HouseholdFinancialSummary {
        val activeTransactions = transactions.filter { it.parsedStatus == TransactionStatus.ACTIVE }

        val depositsByMember = mutableMapOf<String, Long>()
        val expenseSharesByMember = mutableMapOf<String, Long>()
        var totalDeposits = 0L
        var totalExpenses = 0L

        for (tx in activeTransactions) {
            when (tx.parsedType) {
                TransactionType.DEPOSIT -> {
                    totalDeposits += tx.amountPaisa
                    if (tx.targetMemberId.isNotBlank()) {
                        depositsByMember[tx.targetMemberId] =
                            (depositsByMember[tx.targetMemberId] ?: 0L) + tx.amountPaisa
                    }
                }
                TransactionType.EXPENSE -> {
                    totalExpenses += tx.amountPaisa
                    for ((memberId, sharePaisa) in tx.sharesPaisa) {
                        expenseSharesByMember[memberId] =
                            (expenseSharesByMember[memberId] ?: 0L) + sharePaisa
                    }
                }
            }
        }

        val memberSummaries = members
            .sortedWith(compareByDescending<HouseholdMember> { it.active }.thenBy { it.fullName.lowercase(Locale.US) })
            .map { member ->
                val dep = depositsByMember[member.id] ?: 0L
                val exp = expenseSharesByMember[member.id] ?: 0L
                MemberFinancialSummary(
                    member = member,
                    totalDepositsPaisa = dep,
                    totalExpenseSharePaisa = exp,
                    currentBalancePaisa = dep - exp
                )
            }

        val totalHouseholdBalance = memberSummaries.sumOf { it.currentBalancePaisa }

        return HouseholdFinancialSummary(
            totalHouseholdBalancePaisa = totalHouseholdBalance,
            totalDepositsPaisa = totalDeposits,
            totalExpensesPaisa = totalExpenses,
            activeMembersCount = members.count { it.active },
            totalMembersCount = members.size,
            memberSummaries = memberSummaries
        )
    }

    /**
     * Computes monthly carry-forward financial report for [yearMonth] ("YYYY-MM").
     * Balances NEVER reset between months:
     * Opening Balance (YYYY-MM) == Closing Balance of all transactions strictly before YYYY-MM-01.
     */
    fun computeMonthlyReport(
        yearMonth: String,
        members: List<HouseholdMember>,
        transactions: List<LedgerTransaction>
    ): MonthlyHouseholdReport {
        val monthStart = "$yearMonth-01"
        val activeTx = transactions.filter { it.parsedStatus == TransactionStatus.ACTIVE }

        val priorTx = activeTx.filter { it.effectiveDate < monthStart }
        val monthTx = activeTx.filter { it.yearMonth == yearMonth }

        val openingByMember = mutableMapOf<String, Long>()
        for (tx in priorTx) {
            when (tx.parsedType) {
                TransactionType.DEPOSIT -> {
                    if (tx.targetMemberId.isNotBlank()) {
                        openingByMember[tx.targetMemberId] =
                            (openingByMember[tx.targetMemberId] ?: 0L) + tx.amountPaisa
                    }
                }
                TransactionType.EXPENSE -> {
                    for ((memberId, share) in tx.sharesPaisa) {
                        openingByMember[memberId] = (openingByMember[memberId] ?: 0L) - share
                    }
                }
            }
        }

        val monthDepositsByMember = mutableMapOf<String, Long>()
        val monthExpensesByMember = mutableMapOf<String, Long>()
        var monthlyDepositsTotal = 0L
        var monthlyExpensesTotal = 0L
        var depositCount = 0
        var expenseCount = 0

        for (tx in monthTx) {
            when (tx.parsedType) {
                TransactionType.DEPOSIT -> {
                    depositCount++
                    monthlyDepositsTotal += tx.amountPaisa
                    if (tx.targetMemberId.isNotBlank()) {
                        monthDepositsByMember[tx.targetMemberId] =
                            (monthDepositsByMember[tx.targetMemberId] ?: 0L) + tx.amountPaisa
                    }
                }
                TransactionType.EXPENSE -> {
                    expenseCount++
                    monthlyExpensesTotal += tx.amountPaisa
                    for ((memberId, share) in tx.sharesPaisa) {
                        monthExpensesByMember[memberId] =
                            (monthExpensesByMember[memberId] ?: 0L) + share
                    }
                }
            }
        }

        val statements = members
            .sortedBy { it.fullName.lowercase(Locale.US) }
            .map { member ->
                val open = openingByMember[member.id] ?: 0L
                val dep = monthDepositsByMember[member.id] ?: 0L
                val exp = monthExpensesByMember[member.id] ?: 0L
                MonthlyMemberStatement(
                    member = member,
                    openingBalancePaisa = open,
                    monthlyDepositsPaisa = dep,
                    monthlyExpenseSharePaisa = exp,
                    closingBalancePaisa = open + dep - exp
                )
            }

        val householdOpening = statements.sumOf { it.openingBalancePaisa }
        val householdClosing = householdOpening + monthlyDepositsTotal - monthlyExpensesTotal

        return MonthlyHouseholdReport(
            yearMonth = yearMonth,
            openingBalancePaisa = householdOpening,
            monthlyDepositsPaisa = monthlyDepositsTotal,
            monthlyExpensesPaisa = monthlyExpensesTotal,
            closingBalancePaisa = householdClosing,
            depositCount = depositCount,
            expenseCount = expenseCount,
            memberStatements = statements
        )
    }

    /**
     * Computes a 6-month trend series ending at [endYearMonth] (or current month).
     */
    fun computeMonthlyTrends(
        transactions: List<LedgerTransaction>,
        endYearMonth: String = currentYearMonth(),
        monthCount: Int = 6
    ): List<MonthlyTrendPoint> {
        val months = trailingMonths(endYearMonth, monthCount)
        val activeTx = transactions.filter { it.parsedStatus == TransactionStatus.ACTIVE }
        return months.map { ym ->
            val monthTx = activeTx.filter { it.yearMonth == ym }
            val exp = monthTx.filter { it.parsedType == TransactionType.EXPENSE }.sumOf { it.amountPaisa }
            val dep = monthTx.filter { it.parsedType == TransactionType.DEPOSIT }.sumOf { it.amountPaisa }
            MonthlyTrendPoint(
                yearMonth = ym,
                shortLabel = formatShortMonth(ym),
                totalExpensesPaisa = exp,
                totalDepositsPaisa = dep
            )
        }
    }

    /**
     * Evaluates whether [currentUid] is permitted to approve or reject [request].
     *
     * Rules:
     * 1. Request must be PENDING.
     * 2. Requester CANNOT approve/reject their own request.
     * 3. Original transaction creator CANNOT approve/reject a request on their own transaction.
     * 4. ANY other household member (Admin or Member, regardless of balance) IS eligible.
     */
    fun evaluateApprovalEligibility(
        request: TransactionRequest,
        currentUid: String
    ): ApprovalEligibility {
        if (request.parsedStatus != RequestStatus.PENDING) {
            return ApprovalEligibility.Ineligible("This request has already been ${request.status.lowercase(Locale.US)}.")
        }
        if (currentUid == request.requesterUid) {
            return ApprovalEligibility.Ineligible("You cannot approve or reject your own request. Another household member must review it.")
        }
        if (currentUid == request.originalCreatorUid) {
            return ApprovalEligibility.Ineligible("Original transaction creators cannot approve changes to their own transactions.")
        }
        return ApprovalEligibility.Eligible
    }

    /**
     * Parses a user-entered BDT decimal string (e.g. "3000", "1250.50") to integer paisa.
     */
    fun parseBdtToPaisa(raw: String): Long? {
        val cleaned = raw.trim().replace(",", "").replace("৳", "")
        if (cleaned.isEmpty()) return null
        val value = cleaned.toDoubleOrNull() ?: return null
        if (!value.isFinite() || value <= 0.0) return null
        val paisa = (value * 100.0).roundToLong()
        return if (paisa in 1L..100_000_000_000L) paisa else null
    }

    /**
     * Formats integer paisa as crisp BDT currency with tabular formatting.
     * Examples: 900000 -> "৳9,000", -50000 -> "-৳500", 125050 -> "৳1,250.50"
     */
    fun formatBdt(paisa: Long, symbol: String = "৳", showPlus: Boolean = false): String {
        val isNegative = paisa < 0L
        val absPaisa = abs(paisa)
        val whole = absPaisa / 100L
        val frac = absPaisa % 100L
        val symbols = DecimalFormatSymbols(Locale.US)
        val wholeFormatted = DecimalFormat("#,##0", symbols).format(whole)
        val numeric = if (frac == 0L) {
            wholeFormatted
        } else {
            "$wholeFormatted.${frac.toString().padStart(2, '0')}"
        }
        val sign = when {
            isNegative -> "-"
            showPlus && paisa > 0L -> "+"
            else -> ""
        }
        return "$sign$symbol$numeric"
    }

    fun formatPaisaInput(paisa: Long): String {
        val whole = paisa / 100L
        val frac = paisa % 100L
        return if (frac == 0L) whole.toString() else "$whole.${frac.toString().padStart(2, '0')}"
    }

    fun todayIsoDate(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return sdf.format(Date())
    }

    fun currentYearMonth(): String {
        val sdf = SimpleDateFormat("yyyy-MM", Locale.US)
        return sdf.format(Date())
    }

    fun millisToIsoDate(utcMillis: Long): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        return sdf.format(Date(utcMillis))
    }

    fun isoDateToUtcMillis(isoDate: String): Long {
        return try {
            val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("UTC")
            }
            sdf.parse(isoDate)?.time ?: System.currentTimeMillis()
        } catch (_: Exception) {
            System.currentTimeMillis()
        }
    }

    fun formatDisplayDate(isoDate: String): String {
        return try {
            val inFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            val outFmt = SimpleDateFormat("dd MMM yyyy", Locale.US)
            val parsed = inFmt.parse(isoDate)
            if (parsed != null) outFmt.format(parsed) else isoDate
        } catch (_: Exception) {
            isoDate
        }
    }

    fun formatMonthLabel(yearMonth: String): String {
        return try {
            val inFmt = SimpleDateFormat("yyyy-MM", Locale.US)
            val outFmt = SimpleDateFormat("MMMM yyyy", Locale.US)
            val parsed = inFmt.parse(yearMonth)
            if (parsed != null) outFmt.format(parsed) else yearMonth
        } catch (_: Exception) {
            yearMonth
        }
    }

    fun formatShortMonth(yearMonth: String): String {
        return try {
            val inFmt = SimpleDateFormat("yyyy-MM", Locale.US)
            val outFmt = SimpleDateFormat("MMM", Locale.US)
            val parsed = inFmt.parse(yearMonth)
            if (parsed != null) outFmt.format(parsed) else yearMonth
        } catch (_: Exception) {
            yearMonth
        }
    }

    fun trailingMonths(endYearMonth: String, count: Int): List<String> {
        val parts = endYearMonth.split("-")
        val year = parts.getOrNull(0)?.toIntOrNull() ?: Calendar.getInstance().get(Calendar.YEAR)
        val month = (parts.getOrNull(1)?.toIntOrNull() ?: (Calendar.getInstance().get(Calendar.MONTH) + 1)) - 1
        val cal = Calendar.getInstance().apply {
            set(Calendar.YEAR, year)
            set(Calendar.MONTH, month)
            set(Calendar.DAY_OF_MONTH, 1)
        }
        val sdf = SimpleDateFormat("yyyy-MM", Locale.US)
        val result = mutableListOf<String>()
        cal.add(Calendar.MONTH, -(count - 1))
        repeat(count) {
            result.add(sdf.format(cal.time))
            cal.add(Calendar.MONTH, 1)
        }
        return result
    }

    fun shiftMonth(yearMonth: String, deltaMonths: Int): String {
        val parts = yearMonth.split("-")
        val year = parts.getOrNull(0)?.toIntOrNull() ?: Calendar.getInstance().get(Calendar.YEAR)
        val month = (parts.getOrNull(1)?.toIntOrNull() ?: (Calendar.getInstance().get(Calendar.MONTH) + 1)) - 1
        val cal = Calendar.getInstance().apply {
            set(Calendar.YEAR, year)
            set(Calendar.MONTH, month)
            set(Calendar.DAY_OF_MONTH, 1)
            add(Calendar.MONTH, deltaMonths)
        }
        return SimpleDateFormat("yyyy-MM", Locale.US).format(cal.time)
    }

    fun generateInviteCode(): String {
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        return (1..8).map { chars.random() }.joinToString("")
    }
}
