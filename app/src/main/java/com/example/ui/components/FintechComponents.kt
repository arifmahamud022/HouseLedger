package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.ReceiptLong
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.example.data.model.HouseholdMember
import com.example.data.model.LedgerTransaction
import com.example.data.model.MemberRole
import com.example.data.model.TransactionStatus
import com.example.data.model.TransactionType
import com.example.domain.FinancialEngine
import com.example.domain.MemberFinancialSummary
import com.example.domain.MonthlyTrendPoint
import com.example.ui.theme.AvatarPalette
import com.example.ui.theme.LedgerTheme
import com.example.ui.theme.TabularBodyAmount
import com.example.ui.theme.TabularDisplayAmount
import com.example.ui.theme.TabularSmallAmount
import com.example.ui.theme.TabularTitleAmount
import java.util.Locale

@Composable
fun SurfaceGroup(
    modifier: Modifier = Modifier,
    contentPadding: Dp = 0.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, LedgerTheme.colors.hairlineBorder),
        tonalElevation = 0.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(contentPadding),
            content = content
        )
    }
}

@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onActionClick: (() -> Unit)? = null
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onBackground
        )
        if (actionLabel != null && onActionClick != null) {
            TextButton(onClick = onActionClick) {
                Text(
                    text = actionLabel,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }
    }
}

@Composable
fun MemberAvatar(
    fullName: String,
    colorIndex: Long,
    size: Dp = 40.dp,
    modifier: Modifier = Modifier
) {
    val initials = remember(fullName) {
        val parts = fullName.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
        when {
            parts.size >= 2 -> "${parts[0].first()}${parts[1].first()}"
            parts.size == 1 -> parts[0].take(2)
            else -> "HM"
        }.uppercase(Locale.US)
    }
    val bgColor = AvatarPalette[(colorIndex.toInt().coerceAtLeast(0)) % AvatarPalette.size]
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(bgColor),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = initials,
            style = if (size >= 44.dp) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelMedium,
            color = Color.White,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
fun StatusPill(
    text: String,
    containerColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(999.dp))
            .background(containerColor)
            .padding(horizontal = 8.dp, vertical = 3.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelSmall,
            color = contentColor,
            maxLines = 1
        )
    }
}

@Composable
fun BalanceText(
    amountPaisa: Long,
    currencySymbol: String = "৳",
    style: TextStyle = TabularBodyAmount,
    showPlus: Boolean = false,
    neutralIfPositive: Boolean = false,
    modifier: Modifier = Modifier
) {
    val color = when {
        amountPaisa < 0L -> LedgerTheme.colors.negativeText
        amountPaisa > 0L && !neutralIfPositive -> LedgerTheme.colors.positiveText
        else -> MaterialTheme.colorScheme.onSurface
    }
    Text(
        text = FinancialEngine.formatBdt(amountPaisa, currencySymbol, showPlus),
        style = style,
        color = color,
        maxLines = 1,
        softWrap = false,
        modifier = modifier
    )
}

@Composable
fun HeroBalanceCard(
    totalBalancePaisa: Long,
    totalDepositsPaisa: Long,
    totalExpensesPaisa: Long,
    activeMembersCount: Int,
    currencySymbol: String,
    modifier: Modifier = Modifier
) {
    val semantic = LedgerTheme.colors
    val gradient = Brush.linearGradient(
        colors = listOf(semantic.heroStart, semantic.heroEnd)
    )
    Box(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(gradient)
    ) {
        Canvas(modifier = Modifier.matchParentSize()) {
            drawCircle(
                color = Color.White.copy(alpha = 0.05f),
                radius = size.height * 0.85f,
                center = Offset(size.width * 0.92f, size.height * 0.12f)
            )
            drawCircle(
                color = semantic.heroAccent.copy(alpha = 0.10f),
                radius = size.height * 0.45f,
                center = Offset(size.width * 0.85f, size.height * 0.88f)
            )
        }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(semantic.heroAccent)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "Total Household Balance",
                        style = MaterialTheme.typography.labelLarge,
                        color = Color.White.copy(alpha = 0.80f)
                    )
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(Color.White.copy(alpha = 0.12f))
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text(
                        text = "$activeMembersCount Active",
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White
                    )
                }
            }

            Spacer(Modifier.height(10.dp))

            Text(
                text = FinancialEngine.formatBdt(totalBalancePaisa, currencySymbol),
                style = TabularDisplayAmount,
                color = if (totalBalancePaisa < 0L) Color(0xFFFCA5A5) else Color.White,
                modifier = Modifier.testTag("hero_total_balance")
            )

            Spacer(Modifier.height(18.dp))
            HorizontalDivider(color = Color.White.copy(alpha = 0.14f))
            Spacer(Modifier.height(14.dp))

            Row(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Total Deposits",
                        style = MaterialTheme.typography.labelMedium,
                        color = Color.White.copy(alpha = 0.68f)
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = FinancialEngine.formatBdt(totalDepositsPaisa, currencySymbol),
                        style = TabularTitleAmount,
                        color = Color(0xFF6EE7B7)
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Total Expenses",
                        style = MaterialTheme.typography.labelMedium,
                        color = Color.White.copy(alpha = 0.68f)
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = FinancialEngine.formatBdt(totalExpensesPaisa, currencySymbol),
                        style = TabularTitleAmount,
                        color = Color.White
                    )
                }
            }
        }
    }
}

@Composable
fun MemberBalanceRow(
    summary: MemberFinancialSummary,
    currencySymbol: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val member = summary.member
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        MemberAvatar(fullName = member.fullName, colorIndex = member.avatarColorIndex, size = 40.dp)
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = member.fullName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                if (member.parsedRole == MemberRole.ADMIN) {
                    StatusPill(
                        text = "ADMIN",
                        containerColor = MaterialTheme.colorScheme.primaryContainer,
                        contentColor = MaterialTheme.colorScheme.primary
                    )
                }
                if (!member.active) {
                    StatusPill(
                        text = "INACTIVE",
                        containerColor = MaterialTheme.colorScheme.surfaceVariant,
                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            Spacer(Modifier.height(2.dp))
            Text(
                text = "Joined ${FinancialEngine.formatDisplayDate(member.joiningDate)}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            BalanceText(
                amountPaisa = summary.currentBalancePaisa,
                currencySymbol = currencySymbol,
                style = TabularBodyAmount
            )
            if (summary.currentBalancePaisa < 0L) {
                Text(
                    text = "Deficit",
                    style = MaterialTheme.typography.labelSmall,
                    color = LedgerTheme.colors.negativeText
                )
            }
        }
        Spacer(Modifier.width(4.dp))
        Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
            contentDescription = "Open ${member.fullName}'s dashboard",
            tint = LedgerTheme.colors.mutedText,
            modifier = Modifier.size(20.dp)
        )
    }
}

@Composable
fun TransactionRow(
    transaction: LedgerTransaction,
    currencySymbol: String,
    memberShareOverridePaisa: Long? = null,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val isDeposit = transaction.parsedType == TransactionType.DEPOSIT
    val isReversed = transaction.parsedStatus == TransactionStatus.REVERSED
    val semantic = LedgerTheme.colors

    val iconBg = when {
        isReversed -> MaterialTheme.colorScheme.surfaceVariant
        isDeposit -> semantic.positiveContainer
        else -> MaterialTheme.colorScheme.surfaceVariant
    }
    val iconTint = when {
        isReversed -> semantic.mutedText
        isDeposit -> semantic.positiveText
        else -> MaterialTheme.colorScheme.onSurface
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(iconBg),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = if (isDeposit) Icons.Rounded.ArrowDownward else Icons.Rounded.ReceiptLong,
                contentDescription = if (isDeposit) "Deposit" else "Expense",
                tint = iconTint,
                modifier = Modifier.size(20.dp)
            )
        }

        Spacer(Modifier.width(12.dp))

        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = transaction.title,
                    style = MaterialTheme.typography.titleMedium.copy(
                        textDecoration = if (isReversed) TextDecoration.LineThrough else TextDecoration.None
                    ),
                    color = if (isReversed) semantic.mutedText else MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                if (isReversed) {
                    StatusPill(
                        text = "REVERSED",
                        containerColor = MaterialTheme.colorScheme.surfaceVariant,
                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else if (transaction.revisionCount > 0L) {
                    StatusPill(
                        text = "EDITED",
                        containerColor = semantic.pendingContainer,
                        contentColor = semantic.pendingText
                    )
                }
            }
            Spacer(Modifier.height(2.dp))
            val subtitle = if (isDeposit) {
                "To ${transaction.targetMemberName} · By ${transaction.createdByName}"
            } else {
                "Paid by ${transaction.paidByMemberName} · Added by ${transaction.createdByName}"
            }
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (!isDeposit && transaction.sharesPaisa.isNotEmpty()) {
                val perMember = transaction.sharesPaisa.values.firstOrNull() ?: 0L
                Spacer(Modifier.height(2.dp))
                Text(
                    text = "${FinancialEngine.formatBdt(perMember, currencySymbol)} / member · ${transaction.sharesPaisa.size} split",
                    style = TabularSmallAmount,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        }

        Spacer(Modifier.width(10.dp))

        Column(horizontalAlignment = Alignment.End) {
            val displayAmount = when {
                isDeposit -> transaction.amountPaisa
                memberShareOverridePaisa != null -> -memberShareOverridePaisa
                else -> -transaction.amountPaisa
            }
            val amountColor = when {
                isReversed -> semantic.mutedText
                isDeposit -> semantic.positiveText
                else -> MaterialTheme.colorScheme.onSurface
            }
            Text(
                text = FinancialEngine.formatBdt(displayAmount, currencySymbol, showPlus = isDeposit),
                style = TabularBodyAmount.copy(
                    textDecoration = if (isReversed) TextDecoration.LineThrough else TextDecoration.None
                ),
                color = amountColor,
                maxLines = 1
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = if (memberShareOverridePaisa != null && !isDeposit) {
                    "Share · ${FinancialEngine.formatDisplayDate(transaction.effectiveDate).take(6)}"
                } else {
                    FinancialEngine.formatDisplayDate(transaction.effectiveDate).take(6)
                },
                style = MaterialTheme.typography.labelSmall,
                color = semantic.mutedText
            )
        }
    }
}

@Composable
fun MonthlyExpenseTrendChart(
    trends: List<MonthlyTrendPoint>,
    currencySymbol: String,
    modifier: Modifier = Modifier
) {
    if (trends.isEmpty()) return
    var selectedIdx by remember(trends) { mutableIntStateOf(trends.lastIndex.coerceAtLeast(0)) }
    val selected = trends.getOrNull(selectedIdx) ?: trends.last()
    val maxVal = (trends.maxOfOrNull { it.totalExpensesPaisa } ?: 0L).coerceAtLeast(100L)
    val primaryColor = MaterialTheme.colorScheme.primary
    val mutedBar = MaterialTheme.colorScheme.surfaceVariant
    val gridColor = LedgerTheme.colors.hairlineBorder

    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Bottom
        ) {
            Column {
                Text(
                    text = FinancialEngine.formatMonthLabel(selected.yearMonth),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = FinancialEngine.formatBdt(selected.totalExpensesPaisa, currencySymbol),
                    style = TabularTitleAmount,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = "Deposits",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = FinancialEngine.formatBdt(selected.totalDepositsPaisa, currencySymbol),
                    style = TabularBodyAmount,
                    color = LedgerTheme.colors.positiveText
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(120.dp)
        ) {
            val dashEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 8f), 0f)
            val lines = 3
            for (i in 0..lines) {
                val y = size.height * (i.toFloat() / lines)
                drawLine(
                    color = gridColor,
                    start = Offset(0f, y),
                    end = Offset(size.width, y),
                    strokeWidth = 1.dp.toPx(),
                    pathEffect = if (i < lines) dashEffect else null
                )
            }

            val slotWidth = size.width / trends.size
            val barWidth = (slotWidth * 0.48f).coerceAtMost(36.dp.toPx())
            trends.forEachIndexed { idx, point ->
                val ratio = (point.totalExpensesPaisa.toFloat() / maxVal.toFloat()).coerceIn(0f, 1f)
                val barHeight = (size.height * ratio).coerceAtLeast(if (point.totalExpensesPaisa > 0) 8.dp.toPx() else 3.dp.toPx())
                val left = idx * slotWidth + (slotWidth - barWidth) / 2f
                val top = size.height - barHeight
                drawRoundRect(
                    color = if (idx == selectedIdx) primaryColor else mutedBar,
                    topLeft = Offset(left, top),
                    size = Size(barWidth, barHeight),
                    cornerRadius = CornerRadius(6.dp.toPx(), 6.dp.toPx())
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        Row(modifier = Modifier.fillMaxWidth()) {
            trends.forEachIndexed { idx, point ->
                val isSelected = idx == selectedIdx
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { selectedIdx = idx }
                        .padding(vertical = 6.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = point.shortLabel,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                        color = if (isSelected) primaryColor else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DatePickerField(
    label: String,
    isoDate: String,
    onDateSelected: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var showPicker by remember { mutableStateOf(false) }

    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = label,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(Modifier.height(6.dp))
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
                .clip(RoundedCornerShape(10.dp))
                .clickable { showPicker = true },
            shape = RoundedCornerShape(10.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = FinancialEngine.formatDisplayDate(isoDate),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Icon(
                    imageVector = Icons.Outlined.CalendarToday,
                    contentDescription = "Select date",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(20.dp)
                )
            }
        }
    }

    if (showPicker) {
        val state = rememberDatePickerState(
            initialSelectedDateMillis = FinancialEngine.isoDateToUtcMillis(isoDate)
        )
        DatePickerDialog(
            onDismissRequest = { showPicker = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        state.selectedDateMillis?.let { millis ->
                            onDateSelected(FinancialEngine.millisToIsoDate(millis))
                        }
                        showPicker = false
                    }
                ) { Text("Select") }
            },
            dismissButton = {
                TextButton(onClick = { showPicker = false }) { Text("Cancel") }
            }
        ) {
            DatePicker(state = state)
        }
    }
}

@Composable
fun MemberSelectorDropdown(
    label: String,
    members: List<HouseholdMember>,
    selectedMember: HouseholdMember?,
    onMemberSelected: (HouseholdMember) -> Unit,
    helperText: String? = null,
    memberBalances: Map<String, Long> = emptyMap(),
    currencySymbol: String = "৳",
    modifier: Modifier = Modifier
) {
    var expanded by remember { mutableStateOf(false) }

    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = label,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(Modifier.height(6.dp))
        Box(modifier = Modifier.fillMaxWidth()) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { expanded = true },
                shape = RoundedCornerShape(10.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (selectedMember != null) {
                        MemberAvatar(
                            fullName = selectedMember.fullName,
                            colorIndex = selectedMember.avatarColorIndex,
                            size = 26.dp
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = selectedMember.fullName,
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.weight(1f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    } else {
                        Text(
                            text = "Select member",
                            style = MaterialTheme.typography.bodyLarge,
                            color = LedgerTheme.colors.mutedText,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    Icon(
                        imageVector = Icons.Rounded.KeyboardArrowDown,
                        contentDescription = "Choose member",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                modifier = Modifier.fillMaxWidth(0.88f)
            ) {
                members.forEach { member ->
                    val bal = memberBalances[member.id]
                    DropdownMenuItem(
                        text = {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    MemberAvatar(member.fullName, member.avatarColorIndex, size = 28.dp)
                                    Spacer(Modifier.width(10.dp))
                                    Column {
                                        Text(
                                            text = member.fullName,
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = FontWeight.Medium
                                        )
                                        if (!member.active) {
                                            Text(
                                                text = "Inactive",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = LedgerTheme.colors.mutedText
                                            )
                                        }
                                    }
                                }
                                if (bal != null) {
                                    BalanceText(
                                        amountPaisa = bal,
                                        currencySymbol = currencySymbol,
                                        style = TabularSmallAmount
                                    )
                                }
                            }
                        },
                        onClick = {
                            onMemberSelected(member)
                            expanded = false
                        }
                    )
                }
            }
        }
        if (helperText != null) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = helperText,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
fun LabeledInputField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    prefix: String? = null,
    singleLine: Boolean = true,
    minLines: Int = 1,
    readOnly: Boolean = false,
    errorText: String? = null,
    helperText: String? = null,
    keyboardType: KeyboardType = KeyboardType.Text,
    testTag: String? = null
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = label,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            placeholder = {
                Text(
                    text = placeholder,
                    style = MaterialTheme.typography.bodyLarge,
                    color = LedgerTheme.colors.mutedText
                )
            },
            prefix = if (prefix != null) {
                {
                    Text(
                        text = "$prefix ",
                        style = TabularTitleAmount,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            } else null,
            singleLine = singleLine,
            minLines = minLines,
            readOnly = readOnly,
            isError = errorText != null,
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
            shape = RoundedCornerShape(10.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = if (readOnly) MaterialTheme.colorScheme.surfaceVariant else MaterialTheme.colorScheme.surface,
                unfocusedContainerColor = if (readOnly) MaterialTheme.colorScheme.surfaceVariant else MaterialTheme.colorScheme.surface,
                focusedBorderColor = MaterialTheme.colorScheme.primary,
                unfocusedBorderColor = MaterialTheme.colorScheme.outline
            ),
            modifier = Modifier
                .fillMaxWidth()
                .then(if (testTag != null) Modifier.testTag(testTag) else Modifier)
        )
        if (errorText != null) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = errorText,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error
            )
        } else if (helperText != null) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = helperText,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
fun EmptyStateCard(
    title: String,
    subtitle: String,
    icon: ImageVector = Icons.Rounded.Inbox,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    SurfaceGroup(modifier = modifier, contentPadding = 24.dp) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(52.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(26.dp)
                )
            }
            Spacer(Modifier.height(12.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.height(14.dp))
                TextButton(onClick = onAction) {
                    Text(text = actionLabel, style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
fun ErrorBannerCard(
    message: String,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(LedgerTheme.colors.negativeContainer)
            .border(1.dp, LedgerTheme.colors.negativeText.copy(alpha = 0.25f), RoundedCornerShape(12.dp))
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = Icons.Rounded.ErrorOutline,
            contentDescription = "Error",
            tint = LedgerTheme.colors.negativeText,
            modifier = Modifier.size(20.dp)
        )
        Spacer(Modifier.width(10.dp))
        Text(
            text = message,
            style = MaterialTheme.typography.bodySmall,
            color = LedgerTheme.colors.negativeText
        )
    }
}

@Composable
fun MetricMiniTile(
    label: String,
    amountPaisa: Long,
    currencySymbol: String,
    semanticColor: Color? = null,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f))
            .padding(12.dp)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1
        )
        Spacer(Modifier.height(4.dp))
        Text(
            text = FinancialEngine.formatBdt(amountPaisa, currencySymbol),
            style = TabularBodyAmount,
            color = semanticColor ?: when {
                amountPaisa < 0L -> LedgerTheme.colors.negativeText
                else -> MaterialTheme.colorScheme.onSurface
            },
            maxLines = 1
        )
    }
}
