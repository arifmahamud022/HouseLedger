package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.HomeWork
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.local.PasswordHasher
import com.example.data.model.HouseholdMember
import com.example.data.model.MemberRole
import com.example.domain.FinancialEngine
import com.example.ui.components.DatePickerField
import com.example.ui.components.EmptyStateCard
import com.example.ui.components.ErrorBannerCard
import com.example.ui.components.LabeledInputField
import com.example.ui.components.MemberAvatar
import com.example.ui.components.StatusPill
import com.example.ui.components.SurfaceGroup
import com.example.ui.theme.AvatarPalette
import com.example.ui.theme.LedgerTheme
import com.example.ui.viewmodel.HouseholdScreenState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MoreHubScreen(
    state: HouseholdScreenState.Ready,
    onOpenAllMembers: () -> Unit,
    onOpenMyDashboard: () -> Unit,
    onOpenMonthlyReports: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenProfile: () -> Unit,
    onOpenAdminDashboard: () -> Unit,
    onOpenAuditLogs: () -> Unit,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        TopAppBar(
            title = {
                Column {
                    Text("More & Settings", style = MaterialTheme.typography.titleLarge)
                    Text(
                        text = "${state.activeHousehold.name} · ${state.currentMember.role}",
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
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            item {
                SurfaceGroup {
                    MenuActionRow(
                        icon = Icons.Outlined.Person,
                        title = "My Individual Dashboard",
                        subtitle = "View your deposits, expense shares & balance history",
                        onClick = onOpenMyDashboard,
                        testTag = "more_my_dashboard"
                    )
                    HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                    MenuActionRow(
                        icon = Icons.Outlined.Groups,
                        title = "All Household Members",
                        subtitle = "${state.financialSummary.activeMembersCount} active · ${state.members.size} total",
                        onClick = onOpenAllMembers,
                        testTag = "more_all_members"
                    )
                    HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                    MenuActionRow(
                        icon = Icons.Outlined.BarChart,
                        title = "Monthly Financial Summary",
                        subtitle = "Carry-forward statements & 6-month trend",
                        onClick = onOpenMonthlyReports,
                        testTag = "more_monthly_reports"
                    )
                    HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                    MenuActionRow(
                        icon = Icons.Outlined.Notifications,
                        title = "Notifications",
                        subtitle = if (state.unreadNotificationsCount > 0) "${state.unreadNotificationsCount} unread alerts" else "All caught up",
                        badgeText = if (state.unreadNotificationsCount > 0) state.unreadNotificationsCount.toString() else null,
                        onClick = onOpenNotifications,
                        testTag = "more_notifications"
                    )
                    HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                    MenuActionRow(
                        icon = Icons.Outlined.History,
                        title = "Household Audit Trail",
                        subtitle = "${state.auditLogs.size} immutable activity records",
                        onClick = onOpenAuditLogs,
                        testTag = "more_audit_logs"
                    )
                }
            }

            if (state.isAdmin) {
                item {
                    SurfaceGroup {
                        MenuActionRow(
                            icon = Icons.Outlined.AdminPanelSettings,
                            title = "Admin Control Center",
                            subtitle = "Create users, reset passwords, deposits & settings",
                            onClick = onOpenAdminDashboard,
                            testTag = "more_admin_panel"
                        )
                    }
                }
            }

            item {
                SurfaceGroup(contentPadding = 16.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Outlined.HomeWork,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary
                            )
                            Spacer(Modifier.width(12.dp))
                            Column {
                                Text(
                                    text = state.activeHousehold.name,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    text = "${state.activeHousehold.currencyCode} (${state.activeHousehold.currencySymbol}) · Admin-managed accounts",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = LedgerTheme.colors.mutedText
                                )
                            }
                        }
                        StatusPill(
                            text = "ACTIVE",
                            containerColor = MaterialTheme.colorScheme.primaryContainer,
                            contentColor = MaterialTheme.colorScheme.primary
                        )
                    }
                }
            }

            item {
                SurfaceGroup {
                    MenuActionRow(
                        icon = Icons.Outlined.Person,
                        title = "Profile & Account",
                        subtitle = state.currentMember.email.ifBlank { state.currentMember.fullName },
                        onClick = onOpenProfile,
                        testTag = "more_profile"
                    )
                }
            }
        }
    }
}

@Composable
fun MenuActionRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
    badgeText: String? = null,
    testTag: String? = null
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .then(if (testTag != null) Modifier.testTag(testTag) else Modifier)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (badgeText != null) {
            StatusPill(
                text = badgeText,
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = Color.White
            )
            Spacer(Modifier.width(6.dp))
        }
        Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
            contentDescription = null,
            tint = LedgerTheme.colors.mutedText
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminDashboardScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenAddBalance: () -> Unit,
    onOpenMemberManagement: () -> Unit,
    onOpenHouseholdSettings: () -> Unit,
    onOpenPendingRequests: () -> Unit,
    onOpenMonthlyReports: () -> Unit,
    onOpenAuditLogs: () -> Unit
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Admin Control Center") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        if (!state.isAdmin) {
            Box(Modifier.fillMaxSize().padding(padding).padding(16.dp), contentAlignment = Alignment.Center) {
                EmptyStateCard(
                    title = "Admin Access Only",
                    subtitle = "Administrative controls are reserved for the household Admin."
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
            SurfaceGroup {
                MenuActionRow(
                    icon = Icons.Rounded.AccountBalanceWallet,
                    title = "Add Member Deposit",
                    subtitle = "Credit any member's balance directly in BDT",
                    onClick = onOpenAddBalance,
                    testTag = "admin_add_deposit"
                )
                HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                MenuActionRow(
                    icon = Icons.Outlined.Groups,
                    title = "Manage Users & Members",
                    subtitle = "Create user logins, reset passwords, edit or deactivate",
                    onClick = onOpenMemberManagement,
                    testTag = "admin_manage_members"
                )
                HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                MenuActionRow(
                    icon = Icons.Outlined.Settings,
                    title = "Household Settings",
                    subtitle = "Update household name & account security info",
                    onClick = onOpenHouseholdSettings,
                    testTag = "admin_household_settings"
                )
            }

            SurfaceGroup {
                MenuActionRow(
                    icon = Icons.Rounded.FactCheck,
                    title = "Pending Approval Requests",
                    subtitle = "${state.pendingRequestsCount} awaiting peer review",
                    badgeText = if (state.pendingRequestsCount > 0) state.pendingRequestsCount.toString() else null,
                    onClick = onOpenPendingRequests
                )
                HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                MenuActionRow(
                    icon = Icons.Outlined.BarChart,
                    title = "Monthly Financial Summary",
                    subtitle = "Review opening/closing carry-forward statements",
                    onClick = onOpenMonthlyReports
                )
                HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                MenuActionRow(
                    icon = Icons.Outlined.History,
                    title = "Audit Logs",
                    subtitle = "Inspect every ledger mutation & governance decision",
                    onClick = onOpenAuditLogs
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MemberManagementScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit,
    onOpenAddMember: () -> Unit,
    onOpenEditMember: (String) -> Unit,
    onToggleMemberStatus: (HouseholdMember, Boolean) -> Unit,
    onResetMemberPassword: (HouseholdMember, String) -> Unit
) {
    var pendingStatusMember by remember { mutableStateOf<HouseholdMember?>(null) }
    var pendingResetMember by remember { mutableStateOf<HouseholdMember?>(null) }
    var tempPassword by remember { mutableStateOf("") }
    var resetError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Users & Members") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        },
        floatingActionButton = {
            if (state.isAdmin) {
                FloatingActionButton(
                    onClick = onOpenAddMember,
                    modifier = Modifier.testTag("add_member_fab")
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = "Create User")
                }
            }
        }
    ) { padding ->
        if (!state.isAdmin) {
            Box(Modifier.fillMaxSize().padding(padding).padding(16.dp), contentAlignment = Alignment.Center) {
                EmptyStateCard(title = "Admin Access Only", subtitle = "Only Admins can create or manage household users.")
            }
            return@Scaffold
        }

        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(padding),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                SurfaceGroup {
                    state.members.forEachIndexed { idx, member ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 14.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                MemberAvatar(member.fullName, member.avatarColorIndex, size = 40.dp)
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(member.fullName, style = MaterialTheme.typography.titleSmall)
                                        StatusPill(
                                            text = member.role,
                                            containerColor = MaterialTheme.colorScheme.primaryContainer,
                                            contentColor = MaterialTheme.colorScheme.primary
                                        )
                                    }
                                    if (member.email.isNotBlank()) {
                                        Text(
                                            text = member.email,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Text(
                                        text = if (member.active) {
                                            "Active · Joined ${FinancialEngine.formatDisplayDate(member.joiningDate)}"
                                        } else {
                                            "Inactive since ${FinancialEngine.formatDisplayDate(member.deactivatedDate)}"
                                        },
                                        style = MaterialTheme.typography.labelSmall,
                                        color = LedgerTheme.colors.mutedText
                                    )
                                    if (member.mustChangePassword) {
                                        Spacer(Modifier.height(4.dp))
                                        StatusPill(
                                            text = "MUST CHANGE PASSWORD",
                                            containerColor = MaterialTheme.colorScheme.tertiaryContainer,
                                            contentColor = MaterialTheme.colorScheme.onTertiaryContainer
                                        )
                                    }
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End
                            ) {
                                TextButton(onClick = { onOpenEditMember(member.id) }) {
                                    Text("Edit")
                                }
                                TextButton(
                                    onClick = {
                                        tempPassword = ""
                                        resetError = null
                                        pendingResetMember = member
                                    },
                                    modifier = Modifier.testTag("reset_password_button_${member.id}")
                                ) {
                                    Text("Reset Password")
                                }
                                if (member.linkedUid != state.currentUserId) {
                                    TextButton(onClick = { pendingStatusMember = member }) {
                                        Text(
                                            text = if (member.active) "Deactivate" else "Activate",
                                            color = if (member.active) LedgerTheme.colors.negativeText else LedgerTheme.colors.positiveText
                                        )
                                    }
                                }
                            }
                        }
                        if (idx < state.members.lastIndex) {
                            HorizontalDivider(modifier = Modifier.padding(horizontal = 16.dp), color = LedgerTheme.colors.hairlineBorder)
                        }
                    }
                }
            }
        }
    }

    pendingStatusMember?.let { member ->
        val deactivating = member.active
        AlertDialog(
            onDismissRequest = { pendingStatusMember = null },
            title = { Text(if (deactivating) "Deactivate ${member.fullName}?" else "Reactivate ${member.fullName}?") },
            text = {
                Text(
                    if (deactivating) {
                        "Deactivating blocks ${member.fullName} from logging in and excludes them from future expenses while preserving all historical expenses and balances."
                    } else {
                        "Reactivating restores login access and includes ${member.fullName} in future equal expense splits."
                    }
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onToggleMemberStatus(member, !deactivating)
                        pendingStatusMember = null
                    }
                ) {
                    Text(if (deactivating) "Deactivate" else "Reactivate")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingStatusMember = null }) { Text("Cancel") }
            }
        )
    }

    pendingResetMember?.let { member ->
        AlertDialog(
            onDismissRequest = { pendingResetMember = null },
            title = { Text("Reset Password for ${member.fullName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "Assign a new temporary password. ${member.fullName} will be required to change it on their next login. Existing passwords are never visible.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (resetError != null) {
                        ErrorBannerCard(message = resetError!!)
                    }
                    PasswordInputField(
                        label = "New Temporary Password",
                        value = tempPassword,
                        onValueChange = { tempPassword = it; resetError = null },
                        placeholder = "Min 8 chars (letters & numbers)",
                        testTag = "reset_temp_password_input"
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val policyErr = PasswordHasher.validatePasswordPolicy(tempPassword)
                        if (policyErr != null) {
                            resetError = policyErr
                            return@Button
                        }
                        onResetMemberPassword(member, tempPassword)
                        pendingResetMember = null
                    },
                    modifier = Modifier.testTag("confirm_reset_password_button")
                ) {
                    Text("Set Temp Password")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingResetMember = null }) { Text("Cancel") }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateEditMemberScreen(
    memberId: String?,
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onCreateMember: (fullName: String, email: String, initialPassword: String, role: MemberRole, joiningDate: String, avatarColorIndex: Long) -> Unit,
    onUpdateMember: (member: HouseholdMember, fullName: String, email: String, role: MemberRole, joiningDate: String, avatarColorIndex: Long) -> Unit
) {
    val existing = remember(memberId, state.members) {
        if (memberId != null) state.members.firstOrNull { it.id == memberId } else null
    }
    var fullName by remember(existing?.id) { mutableStateOf(existing?.fullName ?: "") }
    var email by remember(existing?.id) { mutableStateOf(existing?.email ?: "") }
    var initialPassword by remember(existing?.id) { mutableStateOf("") }
    var role by remember(existing?.id) { mutableStateOf(existing?.parsedRole ?: MemberRole.MEMBER) }
    var joiningDate by remember(existing?.id) { mutableStateOf(existing?.joiningDate ?: FinancialEngine.todayIsoDate()) }
    var colorIndex by remember(existing?.id) { mutableLongStateOf(existing?.avatarColorIndex ?: (state.members.size % AvatarPalette.size).toLong()) }
    var validationError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (existing == null) "Create User Account" else "Edit User") },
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
                    placeholder = "e.g., Tanvir Ahmed",
                    testTag = "member_name_input"
                )
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Login Email",
                    value = email,
                    onValueChange = { email = it; validationError = null },
                    placeholder = "member@example.com",
                    helperText = "The user will sign in with this email address.",
                    testTag = "member_email_input"
                )

                if (existing == null) {
                    Spacer(Modifier.height(14.dp))
                    PasswordInputField(
                        label = "Initial Temporary Password",
                        value = initialPassword,
                        onValueChange = { initialPassword = it; validationError = null },
                        placeholder = "Min 8 characters (letters & numbers)",
                        helperText = "Share this temporary password with the user. They must change it on their first login.",
                        testTag = "member_initial_password_input"
                    )
                }

                Spacer(Modifier.height(14.dp))

                Text("Role", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(8.dp))
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    SegmentedButton(
                        selected = role == MemberRole.MEMBER,
                        onClick = { role = MemberRole.MEMBER },
                        shape = SegmentedButtonDefaults.itemShape(0, 2)
                    ) { Text("Member") }
                    SegmentedButton(
                        selected = role == MemberRole.ADMIN,
                        onClick = { role = MemberRole.ADMIN },
                        shape = SegmentedButtonDefaults.itemShape(1, 2)
                    ) { Text("Admin") }
                }

                Spacer(Modifier.height(14.dp))
                DatePickerField(
                    label = "Joining Date",
                    isoDate = joiningDate,
                    onDateSelected = { joiningDate = it }
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Member participates only in expenses on or after this joining date. Historical expenses never change.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                Spacer(Modifier.height(16.dp))
                Text("Avatar Color", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(10.dp))
                AvatarColorPickerRow(
                    selectedIndex = colorIndex,
                    onSelect = { colorIndex = it }
                )
            }

            Button(
                onClick = {
                    val cleanedName = fullName.trim()
                    val cleanedEmail = email.trim()
                    if (cleanedName.length < 2) {
                        validationError = "Enter a valid name (at least 2 characters)."
                        return@Button
                    }
                    if (!cleanedEmail.contains("@") || !cleanedEmail.contains(".")) {
                        validationError = "Enter a valid login email address."
                        return@Button
                    }
                    if (existing == null) {
                        val policyErr = PasswordHasher.validatePasswordPolicy(initialPassword)
                        if (policyErr != null) {
                            validationError = policyErr
                            return@Button
                        }
                        onCreateMember(cleanedName, cleanedEmail, initialPassword, role, joiningDate, colorIndex)
                    } else {
                        onUpdateMember(existing, cleanedName, cleanedEmail, role, joiningDate, colorIndex)
                    }
                },
                enabled = !isBusy,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("save_member_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = Color.White)
                } else {
                    Text(if (existing == null) "Create User Account" else "Save Changes", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
fun AvatarColorPickerRow(
    selectedIndex: Long,
    onSelect: (Long) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        AvatarPalette.forEachIndexed { idx, color ->
            val selected = selectedIndex.toInt() == idx
            Box(
                modifier = Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(color)
                    .then(
                        if (selected) Modifier.border(3.dp, MaterialTheme.colorScheme.onSurface, CircleShape)
                        else Modifier
                    )
                    .clickable { onSelect(idx.toLong()) },
                contentAlignment = Alignment.Center
            ) {
                if (selected) {
                    Icon(Icons.Rounded.Check, contentDescription = "Selected", tint = Color.White, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HouseholdSettingsScreen(
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    onBack: () -> Unit,
    onSaveName: (String) -> Unit
) {
    var householdName by remember(state.activeHousehold.name) { mutableStateOf(state.activeHousehold.name) }
    var validationError by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Household Settings") },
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
                Text("General Settings", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Household Name",
                    value = householdName,
                    onValueChange = { householdName = it; validationError = null },
                    placeholder = "Household name",
                    testTag = "settings_household_name_input"
                )
                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Currency",
                    value = "${state.activeHousehold.currencyCode} (${state.activeHousehold.currencySymbol})",
                    onValueChange = {},
                    placeholder = "",
                    readOnly = true,
                    helperText = "All ledger amounts are stored in exact integer paisa."
                )
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = {
                        if (householdName.trim().length < 2) {
                            validationError = "Household name must be at least 2 characters."
                            return@Button
                        }
                        onSaveName(householdName.trim())
                    },
                    enabled = !isBusy,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().height(48.dp)
                ) {
                    Text("Save Household Name")
                }
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Text("Admin-Controlled Authentication", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Only the Household Admin can create new user accounts or reset temporary passwords from Users & Members. Newly created accounts must change their password on first login.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AuditLogsScreen(
    state: HouseholdScreenState.Ready,
    onBack: () -> Unit
) {
    val dateFmt = remember { SimpleDateFormat("dd MMM yyyy · hh:mm a", Locale.US) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Household Audit Logs") },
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
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (state.auditLogs.isEmpty()) {
                item {
                    EmptyStateCard(
                        title = "No audit events yet",
                        subtitle = "Every deposit, expense, member change, and approval decision is recorded here permanently."
                    )
                }
            } else {
                item {
                    SurfaceGroup {
                        state.auditLogs.forEachIndexed { idx, log ->
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(16.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    StatusPill(
                                        text = log.action.replace("_", " "),
                                        containerColor = MaterialTheme.colorScheme.surfaceVariant,
                                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    val timeStr = if (log.createdAtMillis > 0L) dateFmt.format(Date(log.createdAtMillis)) else "Just now"
                                    Text(
                                        text = timeStr,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = LedgerTheme.colors.mutedText
                                    )
                                }
                                Spacer(Modifier.height(8.dp))
                                Text(
                                    text = log.summary,
                                    style = MaterialTheme.typography.titleSmall,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                if (log.details.isNotBlank()) {
                                    Spacer(Modifier.height(2.dp))
                                    Text(
                                        text = log.details,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = "Actor: ${log.actorName}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = LedgerTheme.colors.mutedText
                                )
                            }
                            if (idx < state.auditLogs.lastIndex) {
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
