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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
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
import com.example.data.model.NotificationType
import com.example.domain.FinancialEngine
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.ErrorBannerCard
import com.example.ui.components.LabeledInputField
import com.example.ui.components.MemberAvatar
import com.example.ui.components.StatusPill
import com.example.ui.components.SurfaceGroup
import com.example.ui.theme.LedgerTheme
import com.example.ui.viewmodel.HouseholdScreenState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onMarkRead: (String) -> Unit,
    onMarkAllRead: () -> Unit,
    onOpenTransactionDetail: (String) -> Unit,
    onOpenRequestDetail: (String) -> Unit
) {
    val dateFmt = remember { SimpleDateFormat("dd MMM · hh:mm a", Locale.US) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Notifications") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    if (state.unreadNotificationsCount > 0) {
                        TextButton(
                            onClick = onMarkAllRead,
                            modifier = Modifier.testTag("mark_all_read_button")
                        ) {
                            Text("Mark all read")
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
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (state.notifications.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = "No notifications yet",
                        subtitle = "Real-time updates for expenses, deposits, and approval requests will appear here.",
                        icon = Icons.Outlined.Notifications
                    )
                }
            } else {
                item {
                    SurfaceGroup {
                        state.notifications.forEachIndexed { idx, notif ->
                            val isUnread = state.currentUserId !in notif.readByUids
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(
                                        if (isUnread) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.25f)
                                        else Color.Transparent
                                    )
                                    .clickable {
                                        if (isUnread) onMarkRead(notif.id)
                                        when (notif.parsedType) {
                                            NotificationType.EXPENSE, NotificationType.DEPOSIT -> {
                                                if (notif.referenceId.isNotBlank()) onOpenTransactionDetail(notif.referenceId)
                                            }
                                            NotificationType.REQUEST_SUBMITTED,
                                            NotificationType.REQUEST_APPROVED,
                                            NotificationType.REQUEST_REJECTED -> {
                                                if (notif.referenceId.isNotBlank()) onOpenRequestDetail(notif.referenceId)
                                            }
                                            else -> Unit
                                        }
                                    }
                                    .padding(16.dp),
                                verticalAlignment = Alignment.Top
                            ) {
                                Box(
                                    modifier = Modifier
                                        .padding(top = 6.dp)
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(if (isUnread) MaterialTheme.colorScheme.primary else Color.Transparent)
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = notif.title,
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = if (isUnread) FontWeight.Bold else FontWeight.Medium,
                                            color = MaterialTheme.colorScheme.onSurface
                                        )
                                        val timeText = if (notif.createdAtMillis > 0L) dateFmt.format(Date(notif.createdAtMillis)) else "Now"
                                        Text(
                                            text = timeText,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = LedgerTheme.colors.mutedText
                                        )
                                    }
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = notif.message,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            if (idx < state.notifications.lastIndex) {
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
fun ProfileScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenEditProfile: () -> Unit,
    onOpenChangePassword: () -> Unit,
    onOpenMyDashboard: () -> Unit,
    onSignOut: () -> Unit
) {
    val member = state.currentMember
    val summary = state.financialSummary.memberSummaries.firstOrNull { it.member.id == member.id }
    val currency = state.activeHousehold.currencySymbol

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Profile & Account") },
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
            SurfaceGroup(contentPadding = 18.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    MemberAvatar(member.fullName, member.avatarColorIndex, size = 58.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(member.fullName, style = MaterialTheme.typography.titleLarge)
                        Text(
                            text = member.email.ifBlank { state.userProfile?.email ?: "" },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Spacer(Modifier.height(6.dp))
                        StatusPill(
                            text = "${member.role} · ${state.activeHousehold.name}",
                            containerColor = MaterialTheme.colorScheme.primaryContainer,
                            contentColor = MaterialTheme.colorScheme.primary
                        )
                    }
                }

                Spacer(Modifier.height(16.dp))
                HorizontalDivider(color = LedgerTheme.colors.hairlineBorder)
                Spacer(Modifier.height(12.dp))

                DetailKeyValue("Joining Date", FinancialEngine.formatDisplayDate(member.joiningDate))
                DetailKeyValue("Account Status", if (member.active) "Active" else "Inactive")
                if (summary != null) {
                    DetailKeyValue("Current Balance", FinancialEngine.formatBdt(summary.currentBalancePaisa, currency))
                }

                Spacer(Modifier.height(14.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onOpenEditProfile,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .weight(1f)
                            .height(48.dp)
                            .testTag("edit_profile_button")
                    ) {
                        Icon(Icons.Outlined.Edit, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Edit Profile")
                    }
                    OutlinedButton(
                        onClick = onOpenMyDashboard,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f).height(48.dp)
                    ) {
                        Text("My Dashboard")
                    }
                }
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Outlined.Shield,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary
                    )
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text("Account Security", style = MaterialTheme.typography.titleSmall)
                        Text(
                            text = "Admin-managed email & password authentication. Role, joining date, and balances are strictly read-only here to protect ledger integrity.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Spacer(Modifier.height(14.dp))
                OutlinedButton(
                    onClick = onOpenChangePassword,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .testTag("profile_change_password_button")
                ) {
                    Icon(Icons.Outlined.Lock, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Change Password", style = MaterialTheme.typography.labelLarge)
                }
            }

            OutlinedButton(
                onClick = onSignOut,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = LedgerTheme.colors.negativeText),
                border = BorderStroke(1.dp, LedgerTheme.colors.negativeText.copy(alpha = 0.4f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
                    .testTag("sign_out_button")
            ) {
                Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Sign Out", style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditProfileScreen(
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onSaveProfile: (fullName: String, email: String, avatarColorIndex: Long) -> Unit
) {
    val member = state.currentMember
    var fullName by remember(member.id) { mutableStateOf(member.fullName) }
    var email by remember(member.id) { mutableStateOf(member.email) }
    var colorIndex by remember(member.id) { mutableLongStateOf(member.avatarColorIndex) }
    var validationError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Edit My Profile") },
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
                LabeledInputField(
                    label = "Full Name",
                    value = fullName,
                    onValueChange = { fullName = it; validationError = null },
                    placeholder = "Your display name",
                    testTag = "edit_profile_name_input"
                )
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Contact Email",
                    value = email,
                    onValueChange = { email = it },
                    placeholder = "you@example.com"
                )
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Role (Read-Only)",
                    value = member.role,
                    onValueChange = {},
                    placeholder = "",
                    readOnly = true
                )
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Joining Date (Read-Only)",
                    value = FinancialEngine.formatDisplayDate(member.joiningDate),
                    onValueChange = {},
                    placeholder = "",
                    readOnly = true
                )
                Spacer(Modifier.height(16.dp))
                Text("Avatar Color", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(10.dp))
                AvatarColorPickerRow(selectedIndex = colorIndex, onSelect = { colorIndex = it })
            }

            Button(
                onClick = {
                    if (fullName.trim().length < 2) {
                        validationError = "Please enter at least 2 characters for your name."
                        return@Button
                    }
                    onSaveProfile(fullName.trim(), email.trim(), colorIndex)
                },
                enabled = !isBusy,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("save_profile_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                } else {
                    Text("Save Profile", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}
