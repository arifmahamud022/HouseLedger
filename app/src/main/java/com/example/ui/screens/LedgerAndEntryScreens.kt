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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.FilterList
import androidx.compose.material.icons.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.model.HouseholdMember
import com.example.data.model.RequestStatus
import com.example.data.model.TransactionStatus
import com.example.data.model.TransactionType
import com.example.domain.FinancialEngine
import com.example.ui.components.BalanceText
import com.example.ui.components.DatePickerField
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.ErrorBannerCard
import com.example.ui.components.LabeledInputField
import com.example.ui.components.MemberAvatar
import com.example.ui.components.MemberSelectorDropdown
import com.example.ui.components.StatusPill
import com.example.ui.components.SurfaceGroup
import com.example.ui.components.TransactionRow
import com.example.ui.theme.LedgerTheme
import com.example.ui.theme.TabularBodyAmount
import com.example.ui.theme.TabularDisplayAmount
import com.example.ui.theme.TabularSmallAmount
import com.example.ui.theme.TabularTitleAmount
import com.example.ui.viewmodel.HouseholdScreenState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddExpenseScreen(
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onSubmitExpense: (
        title: String,
        amountPaisa: Long,
        effectiveDate: String,
        description: String,
        paidByMember: HouseholdMember
    ) -> Unit
) {
    val currency = state.activeHousehold.currencySymbol
    var title by remember { mutableStateOf("") }
    var amountInput by remember { mutableStateOf("") }
    var effectiveDate by remember { mutableStateOf(FinancialEngine.todayIsoDate()) }
    var description by remember { mutableStateOf("") }
    var paidByMember by remember(state.currentMember) { mutableStateOf(state.currentMember) }
    var validationError by remember { mutableStateOf<String?>(null) }

    val parsedAmountPaisa = remember(amountInput) { FinancialEngine.parseBdtToPaisa(amountInput) }
    val eligibleMembers = remember(state.members, effectiveDate) {
        FinancialEngine.eligibleMembersForDate(state.members, effectiveDate)
    }
    val previewShares = remember(parsedAmountPaisa, eligibleMembers) {
        if (parsedAmountPaisa != null && eligibleMembers.isNotEmpty()) {
            FinancialEngine.calculateEqualShares(parsedAmountPaisa, eligibleMembers.map { it.id })
        } else emptyMap()
    }
    val memberBalances = remember(state.financialSummary) {
        state.financialSummary.memberSummaries.associate { it.member.id to it.currentBalancePaisa }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Add Shared Expense") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            if (validationError != null) {
                ErrorBannerCard(message = validationError!!)
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Text(
                    text = "Expense Details",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Enter a free-text title. Expenses are divided equally among eligible active members.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(14.dp))

                LabeledInputField(
                    label = "Expense Title",
                    value = title,
                    onValueChange = { title = it; validationError = null },
                    placeholder = "e.g., Weekly Groceries, Electricity Bill",
                    testTag = "expense_title_input"
                )

                Spacer(Modifier.height(14.dp))

                Text(
                    text = "Amount (${state.activeHousehold.currencyCode})",
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = amountInput,
                    onValueChange = { raw ->
                        if (raw.isEmpty() || raw.matches(Regex("^\\d*\\.?\\d{0,2}$"))) {
                            amountInput = raw
                            validationError = null
                        }
                    },
                    placeholder = { Text("0.00", color = LedgerTheme.colors.mutedText) },
                    prefix = {
                        Text(
                            text = "$currency ",
                            style = TabularTitleAmount,
                            color = MaterialTheme.colorScheme.primary
                        )
                    },
                    textStyle = TabularTitleAmount,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("expense_amount_input")
                )

                Spacer(Modifier.height(14.dp))

                DatePickerField(
                    label = "Expense Date",
                    isoDate = effectiveDate,
                    onDateSelected = { effectiveDate = it; validationError = null }
                )

                Spacer(Modifier.height(14.dp))

                MemberSelectorDropdown(
                    label = "Paid By",
                    members = state.members,
                    selectedMember = paidByMember,
                    onMemberSelected = { paidByMember = it },
                    helperText = "Informational only — records who physically paid. Does not create reimbursement or extra credit.",
                    memberBalances = memberBalances,
                    currencySymbol = currency
                )

                Spacer(Modifier.height(14.dp))

                LabeledInputField(
                    label = "Created By (Logged-In User)",
                    value = state.currentMember.fullName,
                    onValueChange = {},
                    placeholder = "",
                    readOnly = true,
                    helperText = "Recorded separately from Paid By for complete audit transparency."
                )

                Spacer(Modifier.height(14.dp))

                LabeledInputField(
                    label = "Description / Notes (Optional)",
                    value = description,
                    onValueChange = { description = it },
                    placeholder = "Add receipt reference, shop name, or notes",
                    singleLine = false,
                    minLines = 2,
                    testTag = "expense_description_input"
                )
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Equal Split Preview",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    StatusPill(
                        text = "${eligibleMembers.size} Eligible",
                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                        contentColor = MaterialTheme.colorScheme.primary
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "Only active members whose joining date is on or before ${FinancialEngine.formatDisplayDate(effectiveDate)} share this expense.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(12.dp))

                if (eligibleMembers.isEmpty()) {
                    ErrorBannerCard(
                        message = "No active members were eligible on ${FinancialEngine.formatDisplayDate(effectiveDate)}. Choose a later date or check member joining dates."
                    )
                } else {
                    eligibleMembers.forEachIndexed { idx, member ->
                        val share = previewShares[member.id] ?: 0L
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                MemberAvatar(member.fullName, member.avatarColorIndex, size = 30.dp)
                                Spacer(Modifier.width(10.dp))
                                Column {
                                    Text(
                                        text = member.fullName,
                                        style = MaterialTheme.typography.bodyMedium,
                                        fontWeight = FontWeight.Medium
                                    )
                                    Text(
                                        text = "Joined ${FinancialEngine.formatDisplayDate(member.joiningDate)}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = LedgerTheme.colors.mutedText
                                    )
                                }
                            }
                            Text(
                                text = if (parsedAmountPaisa != null) {
                                    "-${FinancialEngine.formatBdt(share, currency)}"
                                } else {
                                    "Equal share"
                                },
                                style = TabularBodyAmount,
                                color = if (parsedAmountPaisa != null) MaterialTheme.colorScheme.primary else LedgerTheme.colors.mutedText
                            )
                        }
                        if (idx < eligibleMembers.lastIndex) {
                            HorizontalDivider(color = LedgerTheme.colors.hairlineBorder)
                        }
                    }
                }
            }

            Button(
                onClick = {
                    val cleanedTitle = title.trim()
                    if (cleanedTitle.isEmpty()) {
                        validationError = "Please enter an expense title."
                        return@Button
                    }
                    val paisa = parsedAmountPaisa
                    if (paisa == null) {
                        validationError = "Enter a valid positive amount in BDT."
                        return@Button
                    }
                    if (eligibleMembers.isEmpty()) {
                        validationError = "No active members are eligible on the selected date."
                        return@Button
                    }
                    onSubmitExpense(cleanedTitle, paisa, effectiveDate, description.trim(), paidByMember)
                },
                enabled = !isBusy && eligibleMembers.isNotEmpty(),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("submit_expense_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        strokeWidth = 2.dp,
                        color = Color.White
                    )
                } else {
                    Text("Save Shared Expense", style = MaterialTheme.typography.labelLarge)
                }
            }

            Spacer(Modifier.height(16.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddBalanceScreen(
    state: HouseholdScreenState.Ready,
    preselectedMemberId: String?,
    isBusy: Boolean,
    onBack: () -> Unit,
    onSubmitDeposit: (
        targetMember: HouseholdMember,
        amountPaisa: Long,
        effectiveDate: String,
        description: String
    ) -> Unit
) {
    val currency = state.activeHousehold.currencySymbol
    val initialMember = remember(state.members, preselectedMemberId) {
        state.members.firstOrNull { it.id == preselectedMemberId }
            ?: state.members.firstOrNull { it.active }
            ?: state.members.firstOrNull()
    }
    var selectedMember by remember(initialMember) { mutableStateOf(initialMember) }
    var amountInput by remember { mutableStateOf("") }
    var effectiveDate by remember { mutableStateOf(FinancialEngine.todayIsoDate()) }
    var description by remember { mutableStateOf("") }
    var validationError by remember { mutableStateOf<String?>(null) }

    val parsedAmountPaisa = remember(amountInput) { FinancialEngine.parseBdtToPaisa(amountInput) }
    val memberBalances = remember(state.financialSummary) {
        state.financialSummary.memberSummaries.associate { it.member.id to it.currentBalancePaisa }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Add Member Deposit") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (!state.isAdmin) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .padding(16.dp),
                contentAlignment = Alignment.Center
            ) {
                EmptyStateCard(
                    title = "Admin Permission Required",
                    subtitle = "Only the household Admin can add direct deposits to member balances.",
                    icon = Icons.Rounded.AccountBalanceWallet
                )
            }
            return@Scaffold
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            if (validationError != null) {
                ErrorBannerCard(message = validationError!!)
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Text(
                    text = "Direct Deposit Entry",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Credits the chosen member's balance and increases the Total Household Balance immediately.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(14.dp))

                MemberSelectorDropdown(
                    label = "Target Member",
                    members = state.members,
                    selectedMember = selectedMember,
                    onMemberSelected = { selectedMember = it; validationError = null },
                    memberBalances = memberBalances,
                    currencySymbol = currency
                )

                Spacer(Modifier.height(14.dp))

                Text(
                    text = "Deposit Amount (${state.activeHousehold.currencyCode})",
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = amountInput,
                    onValueChange = { raw ->
                        if (raw.isEmpty() || raw.matches(Regex("^\\d*\\.?\\d{0,2}$"))) {
                            amountInput = raw
                            validationError = null
                        }
                    },
                    placeholder = { Text("0.00", color = LedgerTheme.colors.mutedText) },
                    prefix = {
                        Text(
                            text = "$currency ",
                            style = TabularTitleAmount,
                            color = LedgerTheme.colors.positiveText
                        )
                    },
                    textStyle = TabularTitleAmount,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    shape = RoundedCornerShape(10.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("deposit_amount_input")
                )

                Spacer(Modifier.height(14.dp))

                DatePickerField(
                    label = "Deposit Date",
                    isoDate = effectiveDate,
                    onDateSelected = { effectiveDate = it }
                )

                Spacer(Modifier.height(14.dp))

                LabeledInputField(
                    label = "Recorded By (Admin)",
                    value = state.currentMember.fullName,
                    onValueChange = {},
                    placeholder = "",
                    readOnly = true
                )

                Spacer(Modifier.height(14.dp))

                LabeledInputField(
                    label = "Notes / Reference (Optional)",
                    value = description,
                    onValueChange = { description = it },
                    placeholder = "e.g., Monthly contribution, bKash transfer",
                    singleLine = false,
                    minLines = 2,
                    testTag = "deposit_description_input"
                )
            }

            if (selectedMember != null) {
                val currentBal = memberBalances[selectedMember!!.id] ?: 0L
                val projectedBal = currentBal + (parsedAmountPaisa ?: 0L)
                SurfaceGroup(contentPadding = 16.dp) {
                    Text(
                        text = "Balance Impact Preview",
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(Modifier.height(12.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column {
                            Text("Current Balance", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.height(2.dp))
                            BalanceText(amountPaisa = currentBal, currencySymbol = currency, style = TabularTitleAmount)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text("After Deposit", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Spacer(Modifier.height(2.dp))
                            BalanceText(amountPaisa = projectedBal, currencySymbol = currency, style = TabularTitleAmount)
                        }
                    }
                }
            }

            Button(
                onClick = {
                    val target = selectedMember
                    if (target == null) {
                        validationError = "Select a household member."
                        return@Button
                    }
                    val paisa = parsedAmountPaisa
                    if (paisa == null) {
                        validationError = "Enter a valid positive deposit amount."
                        return@Button
                    }
                    onSubmitDeposit(target, paisa, effectiveDate, description.trim())
                },
                enabled = !isBusy && selectedMember != null,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("submit_deposit_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        strokeWidth = 2.dp,
                        color = Color.White
                    )
                } else {
                    Text("Confirm & Add Deposit", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TransactionHistoryScreen(
    state: HouseholdScreenState.Ready,
    onOpenTransactionDetail: (String) -> Unit,
    onOpenAddExpense: () -> Unit,
    modifier: Modifier = Modifier
) {
    val currency = state.activeHousehold.currencySymbol
    var searchQuery by remember { mutableStateOf("") }
    var typeFilter by remember { mutableIntStateOf(0) } // 0=All, 1=Expense, 2=Deposit
    var selectedMemberFilterId by remember { mutableStateOf<String?>(null) }
    var selectedMonthFilter by remember { mutableStateOf<String?>(null) }
    var newestFirst by remember { mutableStateOf(true) }
    var showMemberMenu by remember { mutableStateOf(false) }
    var showMonthMenu by remember { mutableStateOf(false) }

    val availableMonths = remember(state.transactions) {
        state.transactions.map { it.yearMonth }.filter { it.isNotBlank() }.distinct().sortedDescending()
    }

    val filtered = remember(
        state.transactions,
        searchQuery,
        typeFilter,
        selectedMemberFilterId,
        selectedMonthFilter,
        newestFirst
    ) {
        val base = state.transactions.filter { tx ->
            val matchesQuery = searchQuery.isBlank() ||
                tx.title.contains(searchQuery.trim(), ignoreCase = true) ||
                tx.description.contains(searchQuery.trim(), ignoreCase = true) ||
                tx.paidByMemberName.contains(searchQuery.trim(), ignoreCase = true) ||
                tx.targetMemberName.contains(searchQuery.trim(), ignoreCase = true)
            val matchesType = when (typeFilter) {
                1 -> tx.parsedType == TransactionType.EXPENSE
                2 -> tx.parsedType == TransactionType.DEPOSIT
                else -> true
            }
            val matchesMember = selectedMemberFilterId == null ||
                tx.targetMemberId == selectedMemberFilterId ||
                tx.paidByMemberId == selectedMemberFilterId ||
                tx.createdByMemberId == selectedMemberFilterId ||
                tx.sharesPaisa.containsKey(selectedMemberFilterId)
            val matchesMonth = selectedMonthFilter == null || tx.yearMonth == selectedMonthFilter
            matchesQuery && matchesType && matchesMember && matchesMonth
        }
        if (newestFirst) base else base.reversed()
    }

    val activeFilterMemberName = state.members.firstOrNull { it.id == selectedMemberFilterId }?.fullName

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        TopAppBar(
            title = {
                Column {
                    Text("Transaction History", style = MaterialTheme.typography.titleLarge)
                    Text(
                        text = "${filtered.size} record${if (filtered.size == 1) "" else "s"} · ${state.activeHousehold.name}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            actions = {
                IconButton(
                    onClick = { newestFirst = !newestFirst },
                    modifier = Modifier.testTag("toggle_sort_button")
                ) {
                    Icon(
                        imageVector = Icons.Rounded.SwapVert,
                        contentDescription = if (newestFirst) "Sorted newest first" else "Sorted oldest first"
                    )
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
        )

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = { Text("Search title, notes, or member") },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("ledger_search_input")
                )
            }

            item {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    listOf("All", "Expenses", "Deposits").forEachIndexed { idx, label ->
                        FilterChip(
                            selected = typeFilter == idx,
                            onClick = { typeFilter = idx },
                            label = { Text(label) }
                        )
                    }

                    Box {
                        FilterChip(
                            selected = selectedMemberFilterId != null,
                            onClick = { showMemberMenu = true },
                            label = { Text(activeFilterMemberName ?: "Member") },
                            leadingIcon = { Icon(Icons.Rounded.FilterList, contentDescription = null, modifier = Modifier.size(16.dp)) }
                        )
                        DropdownMenu(expanded = showMemberMenu, onDismissRequest = { showMemberMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("All Members") },
                                onClick = { selectedMemberFilterId = null; showMemberMenu = false }
                            )
                            state.members.forEach { member ->
                                DropdownMenuItem(
                                    text = { Text(member.fullName) },
                                    onClick = { selectedMemberFilterId = member.id; showMemberMenu = false }
                                )
                            }
                        }
                    }

                    Box {
                        FilterChip(
                            selected = selectedMonthFilter != null,
                            onClick = { showMonthMenu = true },
                            label = {
                                Text(selectedMonthFilter?.let { FinancialEngine.formatMonthLabel(it) } ?: "Month")
                            }
                        )
                        DropdownMenu(expanded = showMonthMenu, onDismissRequest = { showMonthMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("All Months") },
                                onClick = { selectedMonthFilter = null; showMonthMenu = false }
                            )
                            availableMonths.forEach { ym ->
                                DropdownMenuItem(
                                    text = { Text(FinancialEngine.formatMonthLabel(ym)) },
                                    onClick = { selectedMonthFilter = ym; showMonthMenu = false }
                                )
                            }
                        }
                    }
                }
            }

            if (filtered.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = "No matching transactions",
                        subtitle = if (state.transactions.isEmpty()) {
                            "Record an expense or deposit to begin tracking your household ledger."
                        } else {
                            "Try adjusting your search or filter selections."
                        },
                        icon = Icons.Rounded.ReceiptLong,
                        actionLabel = if (state.transactions.isEmpty()) "Add Expense" else "Reset Filters",
                        onAction = {
                            if (state.transactions.isEmpty()) {
                                onOpenAddExpense()
                            } else {
                                searchQuery = ""
                                typeFilter = 0
                                selectedMemberFilterId = null
                                selectedMonthFilter = null
                            }
                        }
                    )
                }
            } else {
                item {
                    SurfaceGroup {
                        filtered.forEachIndexed { idx, tx ->
                            TransactionRow(
                                transaction = tx,
                                currencySymbol = currency,
                                onClick = { onOpenTransactionDetail(tx.id) },
                                modifier = Modifier.testTag("transaction_row_${tx.id}")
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
fun TransactionDetailScreen(
    transactionId: String,
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenEditRequest: (String) -> Unit,
    onOpenDeleteRequest: (String) -> Unit,
    onOpenRequestDetail: (String) -> Unit
) {
    val tx = state.transactions.firstOrNull { it.id == transactionId }
    val currency = state.activeHousehold.currencySymbol
    val relatedRequests = remember(state.requests, transactionId) {
        state.requests.filter { it.transactionId == transactionId }
    }
    val hasPendingRequest = relatedRequests.any { it.parsedStatus == RequestStatus.PENDING }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Transaction Details") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (tx == null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .padding(16.dp),
                contentAlignment = Alignment.Center
            ) {
                EmptyStateCard(
                    title = "Transaction not found",
                    subtitle = "This record could not be loaded."
                )
            }
            return@Scaffold
        }

        val isDeposit = tx.parsedType == TransactionType.DEPOSIT
        val isReversed = tx.parsedStatus == TransactionStatus.REVERSED
        val semantic = LedgerTheme.colors
        val memberLookup = remember(state.members) { state.members.associateBy { it.id } }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            SurfaceGroup(contentPadding = 18.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    StatusPill(
                        text = if (isDeposit) "DEPOSIT" else "SHARED EXPENSE",
                        containerColor = if (isDeposit) semantic.positiveContainer else MaterialTheme.colorScheme.primaryContainer,
                        contentColor = if (isDeposit) semantic.positiveText else MaterialTheme.colorScheme.primary
                    )
                    StatusPill(
                        text = if (isReversed) "REVERSED" else if (tx.revisionCount > 0L) "ACTIVE · EDITED" else "ACTIVE",
                        containerColor = if (isReversed) semantic.negativeContainer else semantic.positiveContainer,
                        contentColor = if (isReversed) semantic.negativeText else semantic.positiveText
                    )
                }

                Spacer(Modifier.height(14.dp))

                Text(
                    text = tx.title,
                    style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )

                Spacer(Modifier.height(6.dp))

                Text(
                    text = FinancialEngine.formatBdt(
                        if (isDeposit) tx.amountPaisa else -tx.amountPaisa,
                        currency,
                        showPlus = isDeposit
                    ),
                    style = TabularDisplayAmount,
                    color = when {
                        isReversed -> semantic.mutedText
                        isDeposit -> semantic.positiveText
                        else -> MaterialTheme.colorScheme.onSurface
                    }
                )

                Spacer(Modifier.height(16.dp))
                HorizontalDivider(color = semantic.hairlineBorder)
                Spacer(Modifier.height(12.dp))

                DetailKeyValue("Effective Date", FinancialEngine.formatDisplayDate(tx.effectiveDate))
                if (isDeposit) {
                    DetailKeyValue("Credited Member", tx.targetMemberName)
                } else {
                    DetailKeyValue("Paid By (Physical Payer)", tx.paidByMemberName)
                }
                DetailKeyValue("Created By (Author)", tx.createdByName)
                if (tx.revisionCount > 0L) {
                    DetailKeyValue("Revisions", "${tx.revisionCount} approved edit(s)")
                }
                if (tx.description.isNotBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = "Notes",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = tx.description,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }
            }

            if (!isDeposit && tx.sharesPaisa.isNotEmpty()) {
                SurfaceGroup(contentPadding = 16.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Individual Expense Shares",
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            text = "${tx.sharesPaisa.size} members",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Outlined.Info,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "Immutable snapshot at transaction date. Paid By (${tx.paidByMemberName}) receives no extra credit.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Spacer(Modifier.height(12.dp))

                    val entries = tx.sharesPaisa.entries.toList()
                    entries.forEachIndexed { idx, (memberId, sharePaisa) ->
                        val member = memberLookup[memberId]
                        val displayName = member?.fullName ?: "Member"
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                MemberAvatar(displayName, member?.avatarColorIndex ?: idx.toLong(), size = 30.dp)
                                Spacer(Modifier.width(10.dp))
                                Text(
                                    text = displayName,
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Medium
                                )
                            }
                            Text(
                                text = "-${FinancialEngine.formatBdt(sharePaisa, currency)}",
                                style = TabularBodyAmount,
                                color = if (isReversed) semantic.mutedText else MaterialTheme.colorScheme.onSurface
                            )
                        }
                        if (idx < entries.lastIndex) {
                            HorizontalDivider(color = semantic.hairlineBorder)
                        }
                    }
                }
            }

            if (relatedRequests.isNotEmpty()) {
                SurfaceGroup(contentPadding = 16.dp) {
                    Text(
                        text = "Change Requests",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(Modifier.height(10.dp))
                    relatedRequests.forEachIndexed { idx, req ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onOpenRequestDetail(req.id) }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "${req.requestType} Request by ${req.requesterName}",
                                    style = MaterialTheme.typography.titleSmall
                                )
                                Text(
                                    text = req.reason,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1
                                )
                            }
                            Spacer(Modifier.width(8.dp))
                            RequestStatusBadge(req.parsedStatus)
                        }
                        if (idx < relatedRequests.lastIndex) {
                            HorizontalDivider(color = semantic.hairlineBorder)
                        }
                    }
                }
            }

            if (!isReversed) {
                SurfaceGroup(contentPadding = 16.dp) {
                    Text(
                        text = "Transaction Governance",
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Edits and deletions require peer approval from another household member (never the requester or original creator).",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(14.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        OutlinedButton(
                            onClick = { onOpenEditRequest(tx.id) },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("request_edit_button")
                        ) {
                            Icon(Icons.Outlined.Edit, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Request Edit")
                        }
                        OutlinedButton(
                            onClick = { onOpenDeleteRequest(tx.id) },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.outlinedButtonColors(
                                contentColor = semantic.negativeText
                            ),
                            border = BorderStroke(1.dp, semantic.negativeText.copy(alpha = 0.4f)),
                            modifier = Modifier
                                .weight(1f)
                                .height(48.dp)
                                .testTag("request_delete_button")
                        ) {
                            Icon(Icons.Outlined.DeleteOutline, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Request Delete")
                        }
                    }
                    if (hasPendingRequest) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            text = "Note: There is already a pending request on this transaction.",
                            style = MaterialTheme.typography.labelSmall,
                            color = semantic.pendingText
                        )
                    }
                }
            }
        }
    }
}
