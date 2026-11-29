package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.model.MemberRole
import com.example.data.model.TransactionStatus
import com.example.data.model.TransactionType
import com.example.domain.FinancialEngine
import com.example.ui.components.BalanceText
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.HeroBalanceCard
import com.example.ui.components.MemberAvatar
import com.example.ui.components.MemberBalanceRow
import com.example.ui.components.MetricMiniTile
import com.example.ui.components.MonthlyExpenseTrendChart
import com.example.ui.components.SectionHeader
import com.example.ui.components.StatusPill
import com.example.ui.components.SurfaceGroup
import com.example.ui.components.TransactionRow
import com.example.ui.theme.LedgerTheme
import com.example.ui.theme.TabularBodyAmount
import com.example.ui.theme.TabularDisplayAmount
import com.example.ui.viewmodel.HouseholdScreenState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainHouseholdDashboardScreen(
    state: HouseholdScreenState.Ready,
    onOpenMemberDashboard: (String) -> Unit,
    onOpenAllMembers: () -> Unit,
    onOpenTransactionDetail: (String) -> Unit,
    onOpenTransactionHistory: () -> Unit,
    onOpenAddExpense: () -> Unit,
    onOpenAddBalance: () -> Unit,
    onOpenPendingRequests: () -> Unit,
    onOpenMonthlyReports: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenProfile: () -> Unit,
    modifier: Modifier = Modifier
) {
    val currency = state.activeHousehold.currencySymbol
    val recentTransactions = remember(state.transactions) { state.transactions.take(5) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        TopAppBar(
            title = {
                Column {
                    Text(
                        text = state.activeHousehold.name,
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(7.dp)
                                .clip(CircleShape)
                                .background(LedgerTheme.colors.positiveText)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "Live · ${state.financialSummary.activeMembersCount} active members",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            },
            actions = {
                IconButton(
                    onClick = onOpenNotifications,
                    modifier = Modifier.testTag("notifications_bell_button")
                ) {
                    BadgedBox(
                        badge = {
                            if (state.unreadNotificationsCount > 0) {
                                Badge {
                                    Text(state.unreadNotificationsCount.coerceAtMost(99).toString())
                                }
                            }
                        }
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Notifications,
                            contentDescription = "Notifications"
                        )
                    }
                }
                IconButton(
                    onClick = onOpenProfile,
                    modifier = Modifier.testTag("profile_avatar_button")
                ) {
                    MemberAvatar(
                        fullName = state.currentMember.fullName,
                        colorIndex = state.currentMember.avatarColorIndex,
                        size = 34.dp
                    )
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(
                containerColor = MaterialTheme.colorScheme.background
            )
        )

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            item {
                HeroBalanceCard(
                    totalBalancePaisa = state.financialSummary.totalHouseholdBalancePaisa,
                    totalDepositsPaisa = state.financialSummary.totalDepositsPaisa,
                    totalExpensesPaisa = state.financialSummary.totalExpensesPaisa,
                    activeMembersCount = state.financialSummary.activeMembersCount,
                    currencySymbol = currency
                )
            }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onOpenAddExpense,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("quick_add_expense_button")
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Expense", style = MaterialTheme.typography.labelLarge)
                    }

                    if (state.isAdmin) {
                        Button(
                            onClick = onOpenAddBalance,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.secondary,
                                contentColor = MaterialTheme.colorScheme.onSecondary
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("quick_add_balance_button")
                        ) {
                            Icon(Icons.Rounded.AccountBalanceWallet, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Deposit", style = MaterialTheme.typography.labelLarge)
                        }
                    }

                    OutlinedButton(
                        onClick = onOpenMonthlyReports,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .height(48.dp)
                            .testTag("quick_reports_button")
                    ) {
                        Icon(Icons.Rounded.BarChart, contentDescription = "Monthly Summary", modifier = Modifier.size(18.dp))
                        if (!state.isAdmin) {
                            Spacer(Modifier.width(6.dp))
                            Text("Reports")
                        }
                    }
                }
            }

            if (state.pendingRequestsCount > 0) {
                item {
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .clickable(onClick = onOpenPendingRequests)
                            .testTag("pending_requests_banner"),
                        shape = RoundedCornerShape(14.dp),
                        color = LedgerTheme.colors.pendingContainer,
                        border = BorderStroke(1.dp, LedgerTheme.colors.pendingText.copy(alpha = 0.30f))
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.FactCheck,
                                contentDescription = null,
                                tint = LedgerTheme.colors.pendingText,
                                modifier = Modifier.size(22.dp)
                            )
                            Spacer(Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "${state.pendingRequestsCount} Pending Approval Request${if (state.pendingRequestsCount > 1) "s" else ""}",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = LedgerTheme.colors.pendingText
                                )
                                Text(
                                    text = "Tap to review members' edit & delete requests",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                                contentDescription = "Open pending requests",
                                tint = LedgerTheme.colors.pendingText
                            )
                        }
                    }
                }
            }

            item {
                Column {
                    SectionHeader(
                        title = "Monthly Expense Trends",
                        actionLabel = "Full Report",
                        onActionClick = onOpenMonthlyReports
                    )
                    Spacer(Modifier.height(8.dp))
                    SurfaceGroup(contentPadding = 16.dp) {
                        MonthlyExpenseTrendChart(
                            trends = state.monthlyTrends,
                            currencySymbol = currency
                        )
                    }
                }
            }

            item {
                Column {
                    SectionHeader(
                        title = "Member Balances",
                        actionLabel = "All (${state.members.size})",
                        onActionClick = onOpenAllMembers
                    )
                    Spacer(Modifier.height(8.dp))
                    SurfaceGroup {
                        state.financialSummary.memberSummaries.forEachIndexed { idx, summary ->
                            MemberBalanceRow(
                                summary = summary,
                                currencySymbol = currency,
                                onClick = { onOpenMemberDashboard(summary.member.id) },
                                modifier = Modifier.testTag("member_balance_row_${summary.member.id}")
                            )
                            if (idx < state.financialSummary.memberSummaries.lastIndex) {
                                HorizontalDivider(
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                    color = LedgerTheme.colors.hairlineBorder
                                )
                            }
                        }
                    }
                }
            }

            item {
                Column {
                    SectionHeader(
                        title = "Recent Transactions",
                        actionLabel = "See All",
                        onActionClick = onOpenTransactionHistory
                    )
                    Spacer(Modifier.height(8.dp))
                    if (recentTransactions.isEmpty()) {
                        EmptyStateCard(
                            title = "No transactions yet",
                            subtitle = "Add your first shared household expense or deposit to see live balances.",
                            icon = Icons.Rounded.ReceiptLong,
                            actionLabel = "Add Expense",
                            onAction = onOpenAddExpense
                        )
                    } else {
                        SurfaceGroup {
                            recentTransactions.forEachIndexed { idx, tx ->
                                TransactionRow(
                                    transaction = tx,
                                    currencySymbol = currency,
                                    onClick = { onOpenTransactionDetail(tx.id) }
                                )
                                if (idx < recentTransactions.lastIndex) {
                                    HorizontalDivider(
                                        modifier = Modifier.padding(horizontal = 16.dp),
                                        color = LedgerTheme.colors.hairlineBorder
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AllMembersScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenMemberDashboard: (String) -> Unit,
    onOpenAddMember: (() -> Unit)? = null
) {
    var query by remember { mutableStateOf("") }
    var statusFilter by remember { mutableIntStateOf(0) } // 0=All, 1=Active, 2=Inactive
    val filtered = remember(state.financialSummary.memberSummaries, query, statusFilter) {
        state.financialSummary.memberSummaries.filter { s ->
            val matchesName = query.isBlank() || s.member.fullName.contains(query.trim(), ignoreCase = true)
            val matchesStatus = when (statusFilter) {
                1 -> s.member.active
                2 -> !s.member.active
                else -> true
            }
            matchesName && matchesStatus
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("All Household Members") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    if (state.isAdmin && onOpenAddMember != null) {
                        TextButton(onClick = onOpenAddMember) {
                            Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Add")
                        }
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Search member by name") },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("All (${state.members.size})", "Active (${state.financialSummary.activeMembersCount})", "Inactive").forEachIndexed { idx, label ->
                        FilterChip(
                            selected = statusFilter == idx,
                            onClick = { statusFilter = idx },
                            label = { Text(label) }
                        )
                    }
                }
            }
            item {
                if (filtered.isEmpty()) {
                    EmptyStateCard(
                        title = "No matching members",
                        subtitle = "Try clearing your search or status filter."
                    )
                } else {
                    SurfaceGroup {
                        filtered.forEachIndexed { idx, summary ->
                            MemberBalanceRow(
                                summary = summary,
                                currencySymbol = state.activeHousehold.currencySymbol,
                                onClick = { onOpenMemberDashboard(summary.member.id) }
                            )
                            if (idx < filtered.lastIndex) {
                                HorizontalDivider(
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                    color = LedgerTheme.colors.hairlineBorder
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IndividualMemberDashboardScreen(
    memberId: String,
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenMemberDetails: (String) -> Unit,
    onOpenTransactionDetail: (String) -> Unit,
    onOpenAddBalanceForMember: (String) -> Unit
) {
    val summary = state.financialSummary.memberSummaries.firstOrNull { it.member.id == memberId }
    if (summary == null) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("Member Dashboard") },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                        }
                    }
                )
            }
        ) { padding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .padding(16.dp),
                contentAlignment = Alignment.Center
            ) {
                EmptyStateCard(
                    title = "Member not found",
                    subtitle = "This member record could not be loaded."
                )
            }
        }
        return
    }

    val member = summary.member
    val currency = state.activeHousehold.currencySymbol
    var selectedMonth by remember { mutableStateOf(FinancialEngine.currentYearMonth()) }
    var filterTab by remember { mutableIntStateOf(0) } // 0=All, 1=Deposits, 2=Expense Shares, 3=Paid By

    val monthlyStatement = remember(selectedMonth, state.members, state.transactions, member.id) {
        val report = FinancialEngine.computeMonthlyReport(selectedMonth, state.members, state.transactions)
        report.memberStatements.firstOrNull { it.member.id == member.id }
    }

    val memberTransactions = remember(state.transactions, member.id, filterTab) {
        state.transactions.filter { tx ->
            val involvesMember = when (tx.parsedType) {
                TransactionType.DEPOSIT -> tx.targetMemberId == member.id
                TransactionType.EXPENSE -> tx.sharesPaisa.containsKey(member.id) || tx.paidByMemberId == member.id
            }
            if (!involvesMember) return@filter false
            when (filterTab) {
                1 -> tx.parsedType == TransactionType.DEPOSIT && tx.targetMemberId == member.id
                2 -> tx.parsedType == TransactionType.EXPENSE && tx.sharesPaisa.containsKey(member.id)
                3 -> tx.parsedType == TransactionType.EXPENSE && tx.paidByMemberId == member.id
                else -> true
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = if (member.linkedUid == state.currentUserId) "My Dashboard" else "${member.fullName}'s Dashboard",
                        maxLines = 1
                    )
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    if (state.isAdmin) {
                        TextButton(
                            onClick = { onOpenAddBalanceForMember(member.id) },
                            modifier = Modifier.testTag("member_add_deposit_button")
                        ) {
                            Text("+ Deposit")
                        }
                    }
                    IconButton(onClick = { onOpenMemberDetails(member.id) }) {
                        Icon(Icons.Outlined.Info, contentDescription = "Member Details")
                    }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            item {
                SurfaceGroup(contentPadding = 18.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        MemberAvatar(member.fullName, member.avatarColorIndex, size = 48.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = member.fullName,
                                    style = MaterialTheme.typography.titleLarge,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                StatusPill(
                                    text = member.role,
                                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                                    contentColor = MaterialTheme.colorScheme.primary
                                )
                            }
                            Spacer(Modifier.height(2.dp))
                            val statusText = if (member.active) {
                                "Active · Joined ${FinancialEngine.formatDisplayDate(member.joiningDate)}"
                            } else {
                                "Inactive since ${FinancialEngine.formatDisplayDate(member.deactivatedDate)}"
                            }
                            Text(
                                text = statusText,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    Spacer(Modifier.height(16.dp))
                    HorizontalDivider(color = LedgerTheme.colors.hairlineBorder)
                    Spacer(Modifier.height(14.dp))

                    Text(
                        text = "Current Balance",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(4.dp))
                    BalanceText(
                        amountPaisa = summary.currentBalancePaisa,
                        currencySymbol = currency,
                        style = TabularDisplayAmount,
                        modifier = Modifier.testTag("individual_current_balance")
                    )

                    if (summary.currentBalancePaisa < 0L) {
                        Spacer(Modifier.height(8.dp))
                        StatusPill(
                            text = "Deficit balance · All member features remain active",
                            containerColor = LedgerTheme.colors.negativeContainer,
                            contentColor = LedgerTheme.colors.negativeText
                        )
                    }

                    Spacer(Modifier.height(16.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        MetricMiniTile(
                            label = "Total Deposits",
                            amountPaisa = summary.totalDepositsPaisa,
                            currencySymbol = currency,
                            semanticColor = LedgerTheme.colors.positiveText,
                            modifier = Modifier.weight(1f)
                        )
                        MetricMiniTile(
                            label = "Total Expense Share",
                            amountPaisa = summary.totalExpenseSharePaisa,
                            currencySymbol = currency,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            if (monthlyStatement != null) {
                item {
                    SurfaceGroup(contentPadding = 16.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Monthly Summary",
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(
                                    onClick = { selectedMonth = FinancialEngine.shiftMonth(selectedMonth, -1) },
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Icon(Icons.Rounded.ChevronLeft, contentDescription = "Previous month")
                                }
                                Text(
                                    text = FinancialEngine.formatMonthLabel(selectedMonth),
                                    style = MaterialTheme.typography.labelLarge
                                )
                                val canAdvance = selectedMonth < FinancialEngine.currentYearMonth()
                                IconButton(
                                    onClick = {
                                        if (canAdvance) selectedMonth = FinancialEngine.shiftMonth(selectedMonth, 1)
                                    },
                                    enabled = canAdvance,
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Icon(Icons.Rounded.ChevronRight, contentDescription = "Next month")
                                }
                            }
                        }

                        Spacer(Modifier.height(12.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            MetricMiniTile(
                                label = "Opening (Carried)",
                                amountPaisa = monthlyStatement.openingBalancePaisa,
                                currencySymbol = currency,
                                modifier = Modifier.weight(1f)
                            )
                            MetricMiniTile(
                                label = "Monthly Deposits",
                                amountPaisa = monthlyStatement.monthlyDepositsPaisa,
                                currencySymbol = currency,
                                semanticColor = LedgerTheme.colors.positiveText,
                                modifier = Modifier.weight(1f)
                            )
                        }
                        Spacer(Modifier.height(10.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            MetricMiniTile(
                                label = "Monthly Share",
                                amountPaisa = monthlyStatement.monthlyExpenseSharePaisa,
                                currencySymbol = currency,
                                modifier = Modifier.weight(1f)
                            )
                            MetricMiniTile(
                                label = "Closing Balance",
                                amountPaisa = monthlyStatement.closingBalancePaisa,
                                currencySymbol = currency,
                                semanticColor = if (monthlyStatement.closingBalancePaisa < 0L) LedgerTheme.colors.negativeText else LedgerTheme.colors.positiveText,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }

            item {
                Column {
                    Text(
                        text = "Transaction History",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        val firstName = member.fullName.substringBefore(" ")
                        listOf("All Activity", "Deposits", "Expense Shares", "Paid by $firstName").forEachIndexed { idx, label ->
                            FilterChip(
                                selected = filterTab == idx,
                                onClick = { filterTab = idx },
                                label = { Text(label) }
                            )
                        }
                    }
                    if (filterTab == 3) {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = "Paid By identifies who physically made the purchase. Shared expenses are always divided equally.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            if (memberTransactions.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = "No matching activity",
                        subtitle = "Expenses from ${FinancialEngine.formatDisplayDate(member.joiningDate)} onward and deposits will appear here."
                    )
                }
            } else {
                item {
                    SurfaceGroup {
                        memberTransactions.forEachIndexed { idx, tx ->
                            val shareOverride = if (tx.parsedType == TransactionType.EXPENSE && tx.sharesPaisa.containsKey(member.id)) {
                                tx.sharesPaisa[member.id]
                            } else null
                            TransactionRow(
                                transaction = tx,
                                currencySymbol = currency,
                                memberShareOverridePaisa = shareOverride,
                                onClick = { onOpenTransactionDetail(tx.id) }
                            )
                            if (idx < memberTransactions.lastIndex) {
                                HorizontalDivider(
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                    color = LedgerTheme.colors.hairlineBorder
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MemberDetailsScreen(
    memberId: String,
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenEditMember: (String) -> Unit,
    onOpenAddBalanceForMember: (String) -> Unit
) {
    val summary = state.financialSummary.memberSummaries.firstOrNull { it.member.id == memberId }
    val member = summary?.member
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Member Details") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (member == null || summary == null) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Text("Member not found")
            }
            return@Scaffold
        }
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            SurfaceGroup(contentPadding = 18.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    MemberAvatar(member.fullName, member.avatarColorIndex, size = 54.dp)
                    Spacer(Modifier.width(14.dp))
                    Column {
                        Text(member.fullName, style = MaterialTheme.typography.titleLarge)
                        Text(
                            text = member.email.ifBlank { "No email assigned yet" },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Spacer(Modifier.height(16.dp))
                HorizontalDivider(color = LedgerTheme.colors.hairlineBorder)
                Spacer(Modifier.height(12.dp))
                DetailKeyValue("Role", member.role)
                DetailKeyValue("Account Status", if (member.active) "Active" else "Inactive")
                DetailKeyValue("Joining Date", FinancialEngine.formatDisplayDate(member.joiningDate))
                if (member.deactivatedDate.isNotBlank()) {
                    DetailKeyValue("Deactivated Date", FinancialEngine.formatDisplayDate(member.deactivatedDate))
                }
                DetailKeyValue("Current Balance", FinancialEngine.formatBdt(summary.currentBalancePaisa, state.activeHousehold.currencySymbol))
                DetailKeyValue("Total Deposits", FinancialEngine.formatBdt(summary.totalDepositsPaisa, state.activeHousehold.currencySymbol))
                DetailKeyValue("Total Expense Share", FinancialEngine.formatBdt(summary.totalExpenseSharePaisa, state.activeHousehold.currencySymbol))
            }

            if (state.isAdmin) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = { onOpenAddBalanceForMember(member.id) },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f).height(48.dp)
                    ) {
                        Text("Add Deposit")
                    }
                    OutlinedButton(
                        onClick = { onOpenEditMember(member.id) },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f).height(48.dp)
                    ) {
                        Text("Edit Member")
                    }
                }
            }
        }
    }
}

@Composable
fun DetailKeyValue(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = TabularBodyAmount,
            color = MaterialTheme.colorScheme.onSurface,
            fontWeight = FontWeight.Medium
        )
    }
}
