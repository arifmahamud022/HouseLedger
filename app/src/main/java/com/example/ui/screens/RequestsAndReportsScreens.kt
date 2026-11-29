package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import com.example.data.model.LedgerTransaction
import com.example.data.model.RequestStatus
import com.example.data.model.RequestType
import com.example.data.model.TransactionRequest
import com.example.data.model.TransactionType
import com.example.domain.ApprovalEligibility
import com.example.domain.FinancialEngine
import com.example.ui.components.BalanceText
import com.example.ui.components.DatePickerField
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.ErrorBannerCard
import com.example.ui.components.LabeledInputField
import com.example.ui.components.MemberAvatar
import com.example.ui.components.MemberSelectorDropdown
import com.example.ui.components.MetricMiniTile
import com.example.ui.components.MonthlyExpenseTrendChart
import com.example.ui.components.StatusPill
import com.example.ui.components.SurfaceGroup
import com.example.ui.theme.LedgerTheme
import com.example.ui.theme.TabularBodyAmount
import com.example.ui.theme.TabularSmallAmount
import com.example.ui.theme.TabularTitleAmount
import com.example.ui.viewmodel.HouseholdScreenState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun RequestStatusBadge(status: RequestStatus) {
    val semantic = LedgerTheme.colors
    val (bg, fg) = when (status) {
        RequestStatus.PENDING -> semantic.pendingContainer to semantic.pendingText
        RequestStatus.APPROVED -> semantic.positiveContainer to semantic.positiveText
        RequestStatus.REJECTED -> semantic.negativeContainer to semantic.negativeText
    }
    StatusPill(text = status.name, containerColor = bg, contentColor = fg)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PendingRequestsScreen(
    state: HouseholdScreenState.Ready,
    onOpenRequestDetail: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var tabIndex by remember { mutableIntStateOf(0) } // 0 = Pending, 1 = History
    val pending = remember(state.requests) { state.requests.filter { it.parsedStatus == RequestStatus.PENDING } }
    val history = remember(state.requests) { state.requests.filter { it.parsedStatus != RequestStatus.PENDING } }
    val visible = if (tabIndex == 0) pending else history
    val currency = state.activeHousehold.currencySymbol

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        TopAppBar(
            title = {
                Column {
                    Text("Approval Requests", style = MaterialTheme.typography.titleLarge)
                    Text(
                        text = "Shared peer governance · Any other member can review",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
        )

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    SegmentedButton(
                        selected = tabIndex == 0,
                        onClick = { tabIndex = 0 },
                        shape = SegmentedButtonDefaults.itemShape(0, 2)
                    ) {
                        Text("Pending (${pending.size})")
                    }
                    SegmentedButton(
                        selected = tabIndex == 1,
                        onClick = { tabIndex = 1 },
                        shape = SegmentedButtonDefaults.itemShape(1, 2)
                    ) {
                        Text("History (${history.size})")
                    }
                }
            }

            if (visible.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = if (tabIndex == 0) "No pending approvals" else "No resolved requests yet",
                        subtitle = if (tabIndex == 0) {
                            "All household edit and delete requests have been reviewed."
                        } else {
                            "Approved and rejected transaction requests will appear here with full audit history."
                        },
                        icon = Icons.Rounded.FactCheck
                    )
                }
            } else {
                item {
                    SurfaceGroup {
                        visible.forEachIndexed { idx, req ->
                            val eligibility = FinancialEngine.evaluateApprovalEligibility(req, state.currentUserId)
                            RequestListRow(
                                request = req,
                                currencySymbol = currency,
                                isEligibleToReview = eligibility is ApprovalEligibility.Eligible,
                                onClick = { onOpenRequestDetail(req.id) }
                            )
                            if (idx < visible.lastIndex) {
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

@Composable
private fun RequestListRow(
    request: TransactionRequest,
    currencySymbol: String,
    isEligibleToReview: Boolean,
    onClick: () -> Unit
) {
    val semantic = LedgerTheme.colors
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(16.dp)
            .testTag("request_row_${request.id}")
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                StatusPill(
                    text = request.requestType,
                    containerColor = if (request.parsedRequestType == RequestType.DELETE) {
                        semantic.negativeContainer
                    } else {
                        MaterialTheme.colorScheme.primaryContainer
                    },
                    contentColor = if (request.parsedRequestType == RequestType.DELETE) {
                        semantic.negativeText
                    } else {
                        MaterialTheme.colorScheme.primary
                    }
                )
                RequestStatusBadge(request.parsedStatus)
            }
            Text(
                text = FinancialEngine.formatBdt(request.originalAmountPaisa, currencySymbol),
                style = TabularBodyAmount,
                color = MaterialTheme.colorScheme.onSurface
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(
            text = request.originalTitle,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(Modifier.height(2.dp))
        Text(
            text = "Requested by ${request.requesterName} · Original creator: ${request.originalCreatorName}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = "Reason: ${request.reason}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurface
        )
        if (request.parsedStatus == RequestStatus.PENDING) {
            Spacer(Modifier.height(8.dp))
            Text(
                text = if (isEligibleToReview) {
                    "You are eligible to approve or reject this request"
                } else {
                    "Awaiting review by another eligible household member"
                },
                style = MaterialTheme.typography.labelSmall,
                color = if (isEligibleToReview) MaterialTheme.colorScheme.primary else semantic.mutedText
            )
        } else if (request.approverName.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = "${request.status.lowercase(Locale.US).replaceFirstChar { it.uppercase() }} by ${request.approverName}",
                style = MaterialTheme.typography.labelSmall,
                color = semantic.mutedText
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RequestDetailScreen(
    requestId: String,
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onApprove: (TransactionRequest, String) -> Unit,
    onReject: (TransactionRequest, String) -> Unit
) {
    val request = state.requests.firstOrNull { it.id == requestId }
    val currency = state.activeHousehold.currencySymbol
    var decisionNote by remember { mutableStateOf("") }
    var confirmAction by remember { mutableStateOf<String?>(null) } // "APPROVE" or "REJECT"

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Request Details") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (request == null) {
            Box(Modifier.fillMaxSize().padding(padding).padding(16.dp), contentAlignment = Alignment.Center) {
                EmptyStateCard(title = "Request not found", subtitle = "This request record could not be loaded.")
            }
            return@Scaffold
        }

        val eligibility = FinancialEngine.evaluateApprovalEligibility(request, state.currentUserId)
        val semantic = LedgerTheme.colors
        val isEdit = request.parsedRequestType == RequestType.EDIT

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
                        text = "${request.requestType} REQUEST",
                        containerColor = if (isEdit) MaterialTheme.colorScheme.primaryContainer else semantic.negativeContainer,
                        contentColor = if (isEdit) MaterialTheme.colorScheme.primary else semantic.negativeText
                    )
                    RequestStatusBadge(request.parsedStatus)
                }
                Spacer(Modifier.height(14.dp))
                Text(
                    text = request.originalTitle,
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(12.dp))
                DetailKeyValue("Requester", request.requesterName)
                DetailKeyValue("Original Creator", request.originalCreatorName)
                DetailKeyValue("Transaction Type", request.originalType)
                if (request.approverName.isNotBlank()) {
                    DetailKeyValue("Reviewed By", request.approverName)
                }
                if (request.decidedAtMillis > 0L) {
                    val fmt = remember(request.decidedAtMillis) {
                        SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.US).format(Date(request.decidedAtMillis))
                    }
                    DetailKeyValue("Decision Time", fmt)
                }
                Spacer(Modifier.height(10.dp))
                Text(
                    text = "Requester's Reason",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = request.reason,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                if (request.decisionNote.isNotBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = "Reviewer Note",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = request.decisionNote,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Text(
                    text = if (isEdit) "Original vs Proposed Changes" else "Transaction to Reverse",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(12.dp))
                if (isEdit) {
                    DiffRow("Title", request.originalTitle, request.proposedTitle)
                    HorizontalDivider(color = semantic.hairlineBorder)
                    DiffRow(
                        "Amount",
                        FinancialEngine.formatBdt(request.originalAmountPaisa, currency),
                        FinancialEngine.formatBdt(request.proposedAmountPaisa, currency)
                    )
                    HorizontalDivider(color = semantic.hairlineBorder)
                    DiffRow(
                        "Date",
                        FinancialEngine.formatDisplayDate(request.originalEffectiveDate),
                        FinancialEngine.formatDisplayDate(request.proposedEffectiveDate)
                    )
                    if (request.parsedOriginalType == TransactionType.EXPENSE) {
                        HorizontalDivider(color = semantic.hairlineBorder)
                        DiffRow("Paid By", request.originalPaidByMemberName, request.proposedPaidByMemberName)
                    }
                    if (request.originalDescription != request.proposedDescription) {
                        HorizontalDivider(color = semantic.hairlineBorder)
                        DiffRow(
                            "Notes",
                            request.originalDescription.ifBlank { "—" },
                            request.proposedDescription.ifBlank { "—" }
                        )
                    }
                } else {
                    DetailKeyValue("Amount to Reverse", FinancialEngine.formatBdt(request.originalAmountPaisa, currency))
                    DetailKeyValue("Date", FinancialEngine.formatDisplayDate(request.originalEffectiveDate))
                    if (request.parsedOriginalType == TransactionType.EXPENSE) {
                        DetailKeyValue("Paid By", request.originalPaidByMemberName)
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "Approving this delete request marks the transaction REVERSED (preserving full audit history) and immediately recalculates all member balances.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            when (eligibility) {
                is ApprovalEligibility.Eligible -> {
                    SurfaceGroup(contentPadding = 16.dp) {
                        Text(
                            text = "Peer Review Decision",
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = "As an independent household member, you can approve or reject this request.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Spacer(Modifier.height(12.dp))
                        LabeledInputField(
                            label = "Decision Note (Optional)",
                            value = decisionNote,
                            onValueChange = { decisionNote = it },
                            placeholder = "Add a brief note for the audit log",
                            singleLine = false,
                            minLines = 2
                        )
                        Spacer(Modifier.height(16.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            OutlinedButton(
                                onClick = { confirmAction = "REJECT" },
                                enabled = !isBusy,
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = semantic.negativeText),
                                border = BorderStroke(1.dp, semantic.negativeText.copy(alpha = 0.4f)),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(48.dp)
                                    .testTag("reject_request_button")
                            ) {
                                Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Reject")
                            }
                            Button(
                                onClick = { confirmAction = "APPROVE" },
                                enabled = !isBusy,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(48.dp)
                                    .testTag("approve_request_button")
                            ) {
                                Icon(Icons.Rounded.CheckCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Approve")
                            }
                        }
                    }
                }
                is ApprovalEligibility.Ineligible -> {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = semantic.pendingContainer,
                        border = BorderStroke(1.dp, semantic.pendingText.copy(alpha = 0.3f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Info,
                                contentDescription = null,
                                tint = semantic.pendingText,
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(
                                text = eligibility.reason,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                    }
                }
            }
        }

        if (confirmAction != null) {
            val approving = confirmAction == "APPROVE"
            AlertDialog(
                onDismissRequest = { confirmAction = null },
                title = { Text(if (approving) "Approve Request?" else "Reject Request?") },
                text = {
                    Text(
                        if (approving) {
                            "Approving will atomically apply this ${request.requestType.lowercase(Locale.US)} and recalculate all affected member balances."
                        } else {
                            "Rejecting will leave the original transaction unchanged."
                        }
                    )
                },
                confirmButton = {
                    Button(
                        onClick = {
                            confirmAction = null
                            if (approving) {
                                onApprove(request, decisionNote.trim())
                            } else {
                                onReject(request, decisionNote.trim())
                            }
                        },
                        colors = if (approving) ButtonDefaults.buttonColors() else ButtonDefaults.buttonColors(
                            containerColor = semantic.negativeText,
                            contentColor = Color.White
                        )
                    ) {
                        Text(if (approving) "Confirm Approve" else "Confirm Reject")
                    }
                },
                dismissButton = {
                    TextButton(onClick = { confirmAction = null }) { Text("Cancel") }
                }
            )
        }
    }
}

@Composable
private fun DiffRow(label: String, oldVal: String, newVal: String) {
    val changed = oldVal != newVal
    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = oldVal,
                style = MaterialTheme.typography.bodyMedium,
                color = if (changed) LedgerTheme.colors.mutedText else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f)
            )
            if (changed) {
                Text(
                    text = "  →  ",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    text = newVal,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.weight(1f)
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditTransactionRequestScreen(
    transactionId: String,
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onSubmitEditRequest: (
        transaction: LedgerTransaction,
        proposedTitle: String,
        proposedAmountPaisa: Long,
        proposedEffectiveDate: String,
        proposedPaidBy: HouseholdMember?,
        proposedDescription: String,
        reason: String
    ) -> Unit
) {
    val tx = state.transactions.firstOrNull { it.id == transactionId }
    val currency = state.activeHousehold.currencySymbol

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Request Transaction Edit") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (tx == null) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Text("Transaction not found")
            }
            return@Scaffold
        }

        var proposedTitle by remember(tx.id) { mutableStateOf(tx.title) }
        var proposedAmount by remember(tx.id) { mutableStateOf(FinancialEngine.formatPaisaInput(tx.amountPaisa)) }
        var proposedDate by remember(tx.id) { mutableStateOf(tx.effectiveDate) }
        var proposedPaidBy by remember(tx.id) {
            mutableStateOf(state.members.firstOrNull { it.id == tx.paidByMemberId })
        }
        var proposedDescription by remember(tx.id) { mutableStateOf(tx.description) }
        var reason by remember { mutableStateOf("") }
        var validationError by remember { mutableStateOf<String?>(null) }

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
                    text = "Proposed Changes",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Original transaction stays active until another eligible household member approves.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(14.dp))

                LabeledInputField(
                    label = "Title",
                    value = proposedTitle,
                    onValueChange = { proposedTitle = it; validationError = null },
                    placeholder = "Expense or deposit title"
                )
                Spacer(Modifier.height(14.dp))

                Text("Amount (${state.activeHousehold.currencyCode})", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(
                    value = proposedAmount,
                    onValueChange = { raw ->
                        if (raw.isEmpty() || raw.matches(Regex("^\\d*\\.?\\d{0,2}$"))) {
                            proposedAmount = raw
                            validationError = null
                        }
                    },
                    prefix = { Text("$currency ", style = TabularTitleAmount, color = MaterialTheme.colorScheme.primary) },
                    textStyle = TabularTitleAmount,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(14.dp))

                DatePickerField(
                    label = "Effective Date",
                    isoDate = proposedDate,
                    onDateSelected = { proposedDate = it }
                )

                if (tx.parsedType == TransactionType.EXPENSE) {
                    Spacer(Modifier.height(14.dp))
                    MemberSelectorDropdown(
                        label = "Paid By",
                        members = state.members,
                        selectedMember = proposedPaidBy,
                        onMemberSelected = { proposedPaidBy = it }
                    )
                }

                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Notes (Optional)",
                    value = proposedDescription,
                    onValueChange = { proposedDescription = it },
                    placeholder = "Updated notes",
                    singleLine = false,
                    minLines = 2
                )

                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Reason for Edit Request",
                    value = reason,
                    onValueChange = { reason = it; validationError = null },
                    placeholder = "Explain why this transaction needs to be edited",
                    singleLine = false,
                    minLines = 2,
                    testTag = "edit_request_reason_input"
                )
            }

            Button(
                onClick = {
                    val cleanTitle = proposedTitle.trim()
                    val paisa = FinancialEngine.parseBdtToPaisa(proposedAmount)
                    if (cleanTitle.isEmpty()) {
                        validationError = "Title cannot be empty."
                        return@Button
                    }
                    if (paisa == null) {
                        validationError = "Enter a valid positive amount."
                        return@Button
                    }
                    if (reason.trim().length < 3) {
                        validationError = "Please enter a brief reason for your edit request."
                        return@Button
                    }
                    onSubmitEditRequest(
                        tx,
                        cleanTitle,
                        paisa,
                        proposedDate,
                        proposedPaidBy,
                        proposedDescription.trim(),
                        reason.trim()
                    )
                },
                enabled = !isBusy,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("submit_edit_request_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                } else {
                    Text("Submit Edit Request", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeleteTransactionRequestScreen(
    transactionId: String,
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onSubmitDeleteRequest: (LedgerTransaction, String) -> Unit
) {
    val tx = state.transactions.firstOrNull { it.id == transactionId }
    val currency = state.activeHousehold.currencySymbol
    var reason by remember { mutableStateOf("") }
    var validationError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Request Transaction Delete") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (tx == null) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Text("Transaction not found")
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

            Surface(
                shape = RoundedCornerShape(14.dp),
                color = LedgerTheme.colors.negativeContainer,
                border = BorderStroke(1.dp, LedgerTheme.colors.negativeText.copy(alpha = 0.25f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(modifier = Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.WarningAmber,
                        contentDescription = null,
                        tint = LedgerTheme.colors.negativeText
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(
                        text = "No silent deletion: Once approved by another household member, this record will be marked REVERSED and balances will recalculate automatically.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Text(tx.title, style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(8.dp))
                DetailKeyValue("Type", tx.type)
                DetailKeyValue("Amount", FinancialEngine.formatBdt(tx.amountPaisa, currency))
                DetailKeyValue("Date", FinancialEngine.formatDisplayDate(tx.effectiveDate))
                DetailKeyValue("Created By", tx.createdByName)
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Reason for Deletion",
                    value = reason,
                    onValueChange = { reason = it; validationError = null },
                    placeholder = "e.g., Duplicate entry, wrong receipt",
                    singleLine = false,
                    minLines = 3,
                    testTag = "delete_request_reason_input"
                )
            }

            Button(
                onClick = {
                    if (reason.trim().length < 3) {
                        validationError = "Please explain why this transaction should be reversed."
                        return@Button
                    }
                    onSubmitDeleteRequest(tx, reason.trim())
                },
                enabled = !isBusy,
                colors = ButtonDefaults.buttonColors(
                    containerColor = LedgerTheme.colors.negativeText,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("submit_delete_request_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                } else {
                    Text("Submit Delete Request", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MonthlyReportsScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onShiftMonth: (Int) -> Unit,
    onOpenMemberDashboard: (String) -> Unit
) {
    val report = state.monthlyReport
    val currency = state.activeHousehold.currencySymbol
    val canAdvance = state.selectedMonth < FinancialEngine.currentYearMonth()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Monthly Financial Summary") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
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
                SurfaceGroup(contentPadding = 12.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(
                            onClick = { onShiftMonth(-1) },
                            modifier = Modifier.testTag("prev_month_button")
                        ) {
                            Icon(Icons.Rounded.ChevronLeft, contentDescription = "Previous month")
                        }
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = FinancialEngine.formatMonthLabel(report.yearMonth),
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                            Text(
                                text = "${report.depositCount} deposits · ${report.expenseCount} expenses",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        IconButton(
                            onClick = { onShiftMonth(1) },
                            enabled = canAdvance,
                            modifier = Modifier.testTag("next_month_button")
                        ) {
                            Icon(Icons.Rounded.ChevronRight, contentDescription = "Next month")
                        }
                    }
                }
            }

            item {
                SurfaceGroup(contentPadding = 16.dp) {
                    Text(
                        text = "Household Carry-Forward Statement",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Balances carry forward seamlessly between months without resetting.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(14.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        MetricMiniTile(
                            label = "Opening Balance",
                            amountPaisa = report.openingBalancePaisa,
                            currencySymbol = currency,
                            modifier = Modifier.weight(1f)
                        )
                        MetricMiniTile(
                            label = "+ Deposits",
                            amountPaisa = report.monthlyDepositsPaisa,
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
                            label = "− Expenses",
                            amountPaisa = report.monthlyExpensesPaisa,
                            currencySymbol = currency,
                            modifier = Modifier.weight(1f)
                        )
                        MetricMiniTile(
                            label = "Closing Balance",
                            amountPaisa = report.closingBalancePaisa,
                            currencySymbol = currency,
                            semanticColor = if (report.closingBalancePaisa < 0L) LedgerTheme.colors.negativeText else LedgerTheme.colors.positiveText,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            item {
                SurfaceGroup(contentPadding = 16.dp) {
                    Text(
                        text = "6-Month Expense Trend",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(Modifier.height(12.dp))
                    MonthlyExpenseTrendChart(
                        trends = state.monthlyTrends,
                        currencySymbol = currency
                    )
                }
            }

            item {
                SurfaceGroup(contentPadding = 16.dp) {
                    Text(
                        text = "Member Monthly Breakdown",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Spacer(Modifier.height(10.dp))
                    report.memberStatements.forEachIndexed { idx, stmt ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onOpenMemberDashboard(stmt.member.id) }
                                .padding(vertical = 10.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    MemberAvatar(stmt.member.fullName, stmt.member.avatarColorIndex, size = 32.dp)
                                    Spacer(Modifier.width(10.dp))
                                    Text(
                                        text = stmt.member.fullName,
                                        style = MaterialTheme.typography.titleSmall,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                                BalanceText(
                                    amountPaisa = stmt.closingBalancePaisa,
                                    currencySymbol = currency,
                                    style = TabularBodyAmount
                                )
                            }
                            Spacer(Modifier.height(6.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = "Open: ${FinancialEngine.formatBdt(stmt.openingBalancePaisa, currency)}",
                                    style = TabularSmallAmount,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Text(
                                    text = "+${FinancialEngine.formatBdt(stmt.monthlyDepositsPaisa, currency)}",
                                    style = TabularSmallAmount,
                                    color = LedgerTheme.colors.positiveText
                                )
                                Text(
                                    text = "-${FinancialEngine.formatBdt(stmt.monthlyExpenseSharePaisa, currency)}",
                                    style = TabularSmallAmount,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        if (idx < report.memberStatements.lastIndex) {
                            HorizontalDivider(color = LedgerTheme.colors.hairlineBorder)
                        }
                    }
                }
            }
        }
    }
}
