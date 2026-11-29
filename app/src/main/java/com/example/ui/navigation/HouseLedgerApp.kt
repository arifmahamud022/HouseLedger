package com.example.ui.navigation

import android.net.Uri
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FactCheck
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.FactCheck
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.ReceiptLong
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.example.data.local.LocalHouseholdRepository
import com.example.ui.components.EmptyStateCard
import com.example.ui.screens.AddBalanceScreen
import com.example.ui.screens.AddExpenseScreen
import com.example.ui.screens.AdminDashboardScreen
import com.example.ui.screens.AllMembersScreen
import com.example.ui.screens.AuditLogsScreen
import com.example.ui.screens.ChangePasswordScreen
import com.example.ui.screens.CreateEditMemberScreen
import com.example.ui.screens.DeleteTransactionRequestScreen
import com.example.ui.screens.EditProfileScreen
import com.example.ui.screens.EditTransactionRequestScreen
import com.example.ui.screens.HouseholdSettingsScreen
import com.example.ui.screens.IndividualMemberDashboardScreen
import com.example.ui.screens.InitialAdminSetupScreen
import com.example.ui.screens.LoginScreen
import com.example.ui.screens.MainHouseholdDashboardScreen
import com.example.ui.screens.MemberDetailsScreen
import com.example.ui.screens.MemberManagementScreen
import com.example.ui.screens.MonthlyReportsScreen
import com.example.ui.screens.MoreHubScreen
import com.example.ui.screens.NotificationsScreen
import com.example.ui.screens.PendingRequestsScreen
import com.example.ui.screens.ProfileScreen
import com.example.ui.screens.RequestDetailScreen
import com.example.ui.screens.SplashLoadingScreen
import com.example.ui.screens.TransactionDetailScreen
import com.example.ui.screens.TransactionHistoryScreen
import com.example.ui.viewmodel.HouseholdActions
import com.example.ui.viewmodel.HouseholdScreenState
import com.example.ui.viewmodel.HouseholdViewModel

object HouseLedgerRoutes {
    const val HOME = "home"
    const val LEDGER = "ledger"
    const val APPROVALS = "approvals"
    const val MORE = "more"

    const val ALL_MEMBERS = "all_members"
    const val MEMBER_DASHBOARD = "member_dashboard/{memberId}"
    const val MEMBER_DETAILS = "member_details/{memberId}"
    const val ADD_EXPENSE = "add_expense"
    const val ADD_BALANCE = "add_balance?memberId={memberId}"
    const val TRANSACTION_DETAIL = "transaction_detail/{transactionId}"
    const val EDIT_REQUEST = "edit_request/{transactionId}"
    const val DELETE_REQUEST = "delete_request/{transactionId}"
    const val REQUEST_DETAIL = "request_detail/{requestId}"
    const val MONTHLY_REPORTS = "monthly_reports"
    const val ADMIN_DASHBOARD = "admin_dashboard"
    const val MEMBER_MANAGEMENT = "member_management"
    const val CREATE_MEMBER = "create_member"
    const val EDIT_MEMBER = "edit_member/{memberId}"
    const val HOUSEHOLD_SETTINGS = "household_settings"
    const val AUDIT_LOGS = "audit_logs"
    const val NOTIFICATIONS = "notifications"
    const val PROFILE = "profile"
    const val EDIT_PROFILE = "edit_profile"
    const val CHANGE_PASSWORD = "change_password"

    fun memberDashboard(memberId: String) = "member_dashboard/${Uri.encode(memberId)}"
    fun memberDetails(memberId: String) = "member_details/${Uri.encode(memberId)}"
    fun addBalance(memberId: String? = null) =
        if (memberId.isNullOrBlank()) "add_balance?memberId=" else "add_balance?memberId=${Uri.encode(memberId)}"
    fun transactionDetail(txId: String) = "transaction_detail/${Uri.encode(txId)}"
    fun editRequest(txId: String) = "edit_request/${Uri.encode(txId)}"
    fun deleteRequest(txId: String) = "delete_request/${Uri.encode(txId)}"
    fun requestDetail(reqId: String) = "request_detail/${Uri.encode(reqId)}"
    fun editMember(memberId: String) = "edit_member/${Uri.encode(memberId)}"
}

private data class BottomNavTab(
    val route: String,
    val label: String,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector
)

private val PrimaryTabs = listOf(
    BottomNavTab(HouseLedgerRoutes.HOME, "Home", Icons.Rounded.Home, Icons.Outlined.Home),
    BottomNavTab(HouseLedgerRoutes.LEDGER, "Ledger", Icons.Rounded.ReceiptLong, Icons.Outlined.ReceiptLong),
    BottomNavTab(HouseLedgerRoutes.APPROVALS, "Approvals", Icons.Rounded.FactCheck, Icons.Outlined.FactCheck),
    BottomNavTab(HouseLedgerRoutes.MORE, "More", Icons.Rounded.GridView, Icons.Outlined.GridView)
)

@Composable
fun HouseLedgerApp() {
    val context = LocalContext.current
    val viewModelFactory = remember(context) {
        object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T {
                val repo = LocalHouseholdRepository(context.applicationContext)
                return HouseholdViewModel(repository = repo) as T
            }
        }
    }

    val viewModel: HouseholdViewModel = viewModel(factory = viewModelFactory)
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val isBusy by viewModel.isBusy.collectAsStateWithLifecycle()
    val authError by viewModel.authError.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(viewModel) {
        viewModel.feedbackMessage.collect { msg ->
            snackbarHostState.showSnackbar(msg)
        }
    }

    when (val state = uiState) {
        HouseholdScreenState.Loading -> {
            SplashLoadingScreen()
        }

        HouseholdScreenState.NeedsInitialAdminSetup -> {
            Scaffold(
                snackbarHost = { SnackbarHost(snackbarHostState) },
                contentWindowInsets = WindowInsets(0, 0, 0, 0)
            ) { innerPadding ->
                Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                    InitialAdminSetupScreen(
                        isBusy = isBusy,
                        errorMessage = authError,
                        onClearError = { viewModel.clearAuthError() },
                        onSetupAdmin = { hhName, adminName, email, password ->
                            viewModel.setupInitialAdmin(hhName, adminName, email, password)
                        }
                    )
                }
            }
        }

        HouseholdScreenState.Unauthenticated -> {
            Scaffold(
                snackbarHost = { SnackbarHost(snackbarHostState) },
                contentWindowInsets = WindowInsets(0, 0, 0, 0)
            ) { innerPadding ->
                Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                    LoginScreen(
                        isBusy = isBusy,
                        errorMessage = authError,
                        onClearError = { viewModel.clearAuthError() },
                        onLogin = { email, password ->
                            viewModel.login(email, password)
                        }
                    )
                }
            }
        }

        is HouseholdScreenState.MustChangePassword -> {
            Scaffold(
                snackbarHost = { SnackbarHost(snackbarHostState) },
                contentWindowInsets = WindowInsets(0, 0, 0, 0)
            ) { innerPadding ->
                Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                    ChangePasswordScreen(
                        member = state.member,
                        householdName = state.householdName,
                        isMandatory = true,
                        isBusy = isBusy,
                        errorMessage = authError,
                        onClearError = { viewModel.clearAuthError() },
                        onUpdatePassword = { currentPwd, newPwd ->
                            viewModel.changeOwnPassword(currentPwd, newPwd)
                        },
                        onSignOut = { viewModel.signOut() }
                    )
                }
            }
        }

        is HouseholdScreenState.Error -> {
            Scaffold(snackbarHost = { SnackbarHost(snackbarHostState) }) { innerPadding ->
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(innerPadding)
                        .padding(20.dp),
                    contentAlignment = Alignment.Center
                ) {
                    EmptyStateCard(
                        title = "Unable to Load Household",
                        subtitle = state.message,
                        actionLabel = "Sign Out",
                        onAction = { viewModel.signOut() }
                    )
                }
            }
        }

        is HouseholdScreenState.Ready -> {
            key(state.currentUserId) {
                HouseholdNavigationShell(
                    state = state,
                    isBusy = isBusy,
                    authError = authError,
                    onClearAuthError = { viewModel.clearAuthError() },
                    actions = viewModel,
                    snackbarHostState = snackbarHostState,
                    onSignOut = { viewModel.signOut() }
                )
            }
        }
    }
}

@Composable
private fun HouseholdNavigationShell(
    state: HouseholdScreenState.Ready,
    isBusy: Boolean,
    authError: String?,
    onClearAuthError: () -> Unit,
    actions: HouseholdActions,
    snackbarHostState: SnackbarHostState,
    onSignOut: () -> Unit
) {
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val showBottomBar = currentRoute in PrimaryTabs.map { it.route }
    val showExpenseFab = currentRoute == HouseLedgerRoutes.HOME || currentRoute == HouseLedgerRoutes.LEDGER

    Scaffold(
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = {
            if (showBottomBar) {
                NavigationBar(
                    containerColor = MaterialTheme.colorScheme.surface,
                    tonalElevation = 0.dp
                ) {
                    PrimaryTabs.forEach { tab ->
                        val selected = currentRoute == tab.route
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                if (tab.route == HouseLedgerRoutes.APPROVALS && state.pendingRequestsCount > 0) {
                                    BadgedBox(
                                        badge = {
                                            Badge { Text(state.pendingRequestsCount.coerceAtMost(99).toString()) }
                                        }
                                    ) {
                                        Icon(
                                            imageVector = if (selected) tab.selectedIcon else tab.unselectedIcon,
                                            contentDescription = tab.label
                                        )
                                    }
                                } else {
                                    Icon(
                                        imageVector = if (selected) tab.selectedIcon else tab.unselectedIcon,
                                        contentDescription = tab.label
                                    )
                                }
                            },
                            label = { Text(tab.label) },
                            modifier = Modifier.testTag("nav_tab_${tab.route}")
                        )
                    }
                }
            }
        },
        floatingActionButton = {
            if (showExpenseFab) {
                ExtendedFloatingActionButton(
                    onClick = { navController.navigate(HouseLedgerRoutes.ADD_EXPENSE) },
                    icon = { Icon(Icons.Rounded.Add, contentDescription = null) },
                    text = { Text("Add Expense") },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.testTag("fab_add_expense")
                )
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = HouseLedgerRoutes.HOME,
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = if (showBottomBar) innerPadding.calculateBottomPadding() else 0.dp)
        ) {
            composable(HouseLedgerRoutes.HOME) {
                MainHouseholdDashboardScreen(
                    state = state,
                    onOpenMemberDashboard = { id -> navController.navigate(HouseLedgerRoutes.memberDashboard(id)) },
                    onOpenAllMembers = { navController.navigate(HouseLedgerRoutes.ALL_MEMBERS) },
                    onOpenTransactionDetail = { id -> navController.navigate(HouseLedgerRoutes.transactionDetail(id)) },
                    onOpenTransactionHistory = {
                        navController.navigate(HouseLedgerRoutes.LEDGER) {
                            popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                            launchSingleTop = true
                            restoreState = true
                        }
                    },
                    onOpenAddExpense = { navController.navigate(HouseLedgerRoutes.ADD_EXPENSE) },
                    onOpenAddBalance = { navController.navigate(HouseLedgerRoutes.addBalance()) },
                    onOpenPendingRequests = {
                        navController.navigate(HouseLedgerRoutes.APPROVALS) {
                            popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                            launchSingleTop = true
                            restoreState = true
                        }
                    },
                    onOpenMonthlyReports = { navController.navigate(HouseLedgerRoutes.MONTHLY_REPORTS) },
                    onOpenNotifications = { navController.navigate(HouseLedgerRoutes.NOTIFICATIONS) },
                    onOpenProfile = { navController.navigate(HouseLedgerRoutes.PROFILE) }
                )
            }

            composable(HouseLedgerRoutes.LEDGER) {
                TransactionHistoryScreen(
                    state = state,
                    onOpenTransactionDetail = { id -> navController.navigate(HouseLedgerRoutes.transactionDetail(id)) },
                    onOpenAddExpense = { navController.navigate(HouseLedgerRoutes.ADD_EXPENSE) }
                )
            }

            composable(HouseLedgerRoutes.APPROVALS) {
                PendingRequestsScreen(
                    state = state,
                    onOpenRequestDetail = { id -> navController.navigate(HouseLedgerRoutes.requestDetail(id)) }
                )
            }

            composable(HouseLedgerRoutes.MORE) {
                MoreHubScreen(
                    state = state,
                    onOpenAllMembers = { navController.navigate(HouseLedgerRoutes.ALL_MEMBERS) },
                    onOpenMyDashboard = { navController.navigate(HouseLedgerRoutes.memberDashboard(state.currentMember.id)) },
                    onOpenMonthlyReports = { navController.navigate(HouseLedgerRoutes.MONTHLY_REPORTS) },
                    onOpenNotifications = { navController.navigate(HouseLedgerRoutes.NOTIFICATIONS) },
                    onOpenProfile = { navController.navigate(HouseLedgerRoutes.PROFILE) },
                    onOpenAdminDashboard = { navController.navigate(HouseLedgerRoutes.ADMIN_DASHBOARD) },
                    onOpenAuditLogs = { navController.navigate(HouseLedgerRoutes.AUDIT_LOGS) }
                )
            }

            composable(HouseLedgerRoutes.ALL_MEMBERS) {
                AllMembersScreen(
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenMemberDashboard = { id -> navController.navigate(HouseLedgerRoutes.memberDashboard(id)) },
                    onOpenAddMember = if (state.isAdmin) {
                        { navController.navigate(HouseLedgerRoutes.CREATE_MEMBER) }
                    } else null
                )
            }

            composable(
                route = HouseLedgerRoutes.MEMBER_DASHBOARD,
                arguments = listOf(navArgument("memberId") { type = NavType.StringType })
            ) { entry ->
                val memberId = entry.arguments?.getString("memberId").orEmpty()
                IndividualMemberDashboardScreen(
                    memberId = memberId,
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenMemberDetails = { id -> navController.navigate(HouseLedgerRoutes.memberDetails(id)) },
                    onOpenTransactionDetail = { txId -> navController.navigate(HouseLedgerRoutes.transactionDetail(txId)) },
                    onOpenAddBalanceForMember = { id -> navController.navigate(HouseLedgerRoutes.addBalance(id)) }
                )
            }

            composable(
                route = HouseLedgerRoutes.MEMBER_DETAILS,
                arguments = listOf(navArgument("memberId") { type = NavType.StringType })
            ) { entry ->
                val memberId = entry.arguments?.getString("memberId").orEmpty()
                MemberDetailsScreen(
                    memberId = memberId,
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenEditMember = { id -> navController.navigate(HouseLedgerRoutes.editMember(id)) },
                    onOpenAddBalanceForMember = { id -> navController.navigate(HouseLedgerRoutes.addBalance(id)) }
                )
            }

            composable(HouseLedgerRoutes.ADD_EXPENSE) {
                AddExpenseScreen(
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onSubmitExpense = { title, amountPaisa, effectiveDate, description, paidBy ->
                        actions.addExpense(
                            title = title,
                            amountPaisa = amountPaisa,
                            effectiveDate = effectiveDate,
                            description = description,
                            paidByMember = paidBy,
                            onSuccess = { navController.popBackStack() }
                        )
                    }
                )
            }

            composable(
                route = HouseLedgerRoutes.ADD_BALANCE,
                arguments = listOf(navArgument("memberId") { type = NavType.StringType; defaultValue = "" })
            ) { entry ->
                val preselectedId = entry.arguments?.getString("memberId")?.ifBlank { null }
                AddBalanceScreen(
                    state = state,
                    preselectedMemberId = preselectedId,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onSubmitDeposit = { targetMember, amountPaisa, effectiveDate, description ->
                        actions.addDeposit(
                            targetMember = targetMember,
                            amountPaisa = amountPaisa,
                            effectiveDate = effectiveDate,
                            description = description,
                            onSuccess = { navController.popBackStack() }
                        )
                    }
                )
            }

            composable(
                route = HouseLedgerRoutes.TRANSACTION_DETAIL,
                arguments = listOf(navArgument("transactionId") { type = NavType.StringType })
            ) { entry ->
                val txId = entry.arguments?.getString("transactionId").orEmpty()
                TransactionDetailScreen(
                    transactionId = txId,
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenEditRequest = { id -> navController.navigate(HouseLedgerRoutes.editRequest(id)) },
                    onOpenDeleteRequest = { id -> navController.navigate(HouseLedgerRoutes.deleteRequest(id)) },
                    onOpenRequestDetail = { reqId -> navController.navigate(HouseLedgerRoutes.requestDetail(reqId)) }
                )
            }

            composable(
                route = HouseLedgerRoutes.EDIT_REQUEST,
                arguments = listOf(navArgument("transactionId") { type = NavType.StringType })
            ) { entry ->
                val txId = entry.arguments?.getString("transactionId").orEmpty()
                EditTransactionRequestScreen(
                    transactionId = txId,
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onSubmitEditRequest = { tx, title, amount, date, paidBy, desc, reason ->
                        actions.submitEditRequest(
                            transaction = tx,
                            proposedTitle = title,
                            proposedAmountPaisa = amount,
                            proposedEffectiveDate = date,
                            proposedPaidBy = paidBy,
                            proposedDescription = desc,
                            reason = reason,
                            onSuccess = { navController.popBackStack() }
                        )
                    }
                )
            }

            composable(
                route = HouseLedgerRoutes.DELETE_REQUEST,
                arguments = listOf(navArgument("transactionId") { type = NavType.StringType })
            ) { entry ->
                val txId = entry.arguments?.getString("transactionId").orEmpty()
                DeleteTransactionRequestScreen(
                    transactionId = txId,
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onSubmitDeleteRequest = { tx, reason ->
                        actions.submitDeleteRequest(
                            transaction = tx,
                            reason = reason,
                            onSuccess = { navController.popBackStack() }
                        )
                    }
                )
            }

            composable(
                route = HouseLedgerRoutes.REQUEST_DETAIL,
                arguments = listOf(navArgument("requestId") { type = NavType.StringType })
            ) { entry ->
                val reqId = entry.arguments?.getString("requestId").orEmpty()
                RequestDetailScreen(
                    requestId = reqId,
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onApprove = { req, note ->
                        actions.approveRequest(req, note) { navController.popBackStack() }
                    },
                    onReject = { req, note ->
                        actions.rejectRequest(req, note) { navController.popBackStack() }
                    }
                )
            }

            composable(HouseLedgerRoutes.MONTHLY_REPORTS) {
                MonthlyReportsScreen(
                    state = state,
                    onBack = { navController.popBackStack() },
                    onShiftMonth = { delta -> actions.shiftSelectedMonth(delta) },
                    onOpenMemberDashboard = { id -> navController.navigate(HouseLedgerRoutes.memberDashboard(id)) }
                )
            }

            composable(HouseLedgerRoutes.ADMIN_DASHBOARD) {
                AdminDashboardScreen(
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenAddBalance = { navController.navigate(HouseLedgerRoutes.addBalance()) },
                    onOpenMemberManagement = { navController.navigate(HouseLedgerRoutes.MEMBER_MANAGEMENT) },
                    onOpenHouseholdSettings = { navController.navigate(HouseLedgerRoutes.HOUSEHOLD_SETTINGS) },
                    onOpenPendingRequests = { navController.navigate(HouseLedgerRoutes.APPROVALS) },
                    onOpenMonthlyReports = { navController.navigate(HouseLedgerRoutes.MONTHLY_REPORTS) },
                    onOpenAuditLogs = { navController.navigate(HouseLedgerRoutes.AUDIT_LOGS) }
                )
            }

            composable(HouseLedgerRoutes.MEMBER_MANAGEMENT) {
                MemberManagementScreen(
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenAddMember = { navController.navigate(HouseLedgerRoutes.CREATE_MEMBER) },
                    onOpenEditMember = { id -> navController.navigate(HouseLedgerRoutes.editMember(id)) },
                    onToggleMemberStatus = { member, active -> actions.setMemberActiveStatus(member, active) },
                    onResetMemberPassword = { member, tempPwd -> actions.resetMemberPassword(member, tempPwd) }
                )
            }

            composable(HouseLedgerRoutes.CREATE_MEMBER) {
                CreateEditMemberScreen(
                    memberId = null,
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onCreateMember = { fullName, email, initialPwd, role, joiningDate, colorIdx ->
                        actions.addMember(fullName, email, initialPwd, role, joiningDate, colorIdx) {
                            navController.popBackStack()
                        }
                    },
                    onUpdateMember = { _, _, _, _, _, _ -> }
                )
            }

            composable(
                route = HouseLedgerRoutes.EDIT_MEMBER,
                arguments = listOf(navArgument("memberId") { type = NavType.StringType })
            ) { entry ->
                val memberId = entry.arguments?.getString("memberId").orEmpty()
                CreateEditMemberScreen(
                    memberId = memberId,
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onCreateMember = { _, _, _, _, _, _ -> },
                    onUpdateMember = { member, fullName, email, role, joiningDate, colorIdx ->
                        actions.updateMember(member, fullName, email, role, joiningDate, colorIdx) {
                            navController.popBackStack()
                        }
                    }
                )
            }

            composable(HouseLedgerRoutes.HOUSEHOLD_SETTINGS) {
                HouseholdSettingsScreen(
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onSaveName = { newName -> actions.updateHouseholdSettings(newName) }
                )
            }

            composable(HouseLedgerRoutes.AUDIT_LOGS) {
                AuditLogsScreen(
                    state = state,
                    onBack = { navController.popBackStack() }
                )
            }

            composable(HouseLedgerRoutes.NOTIFICATIONS) {
                NotificationsScreen(
                    state = state,
                    onBack = { navController.popBackStack() },
                    onMarkRead = { id -> actions.markNotificationRead(id) },
                    onMarkAllRead = { actions.markAllNotificationsRead() },
                    onOpenTransactionDetail = { txId -> navController.navigate(HouseLedgerRoutes.transactionDetail(txId)) },
                    onOpenRequestDetail = { reqId -> navController.navigate(HouseLedgerRoutes.requestDetail(reqId)) }
                )
            }

            composable(HouseLedgerRoutes.PROFILE) {
                ProfileScreen(
                    state = state,
                    onBack = { navController.popBackStack() },
                    onOpenEditProfile = { navController.navigate(HouseLedgerRoutes.EDIT_PROFILE) },
                    onOpenChangePassword = {
                        onClearAuthError()
                        navController.navigate(HouseLedgerRoutes.CHANGE_PASSWORD)
                    },
                    onOpenMyDashboard = { navController.navigate(HouseLedgerRoutes.memberDashboard(state.currentMember.id)) },
                    onSignOut = onSignOut
                )
            }

            composable(HouseLedgerRoutes.EDIT_PROFILE) {
                EditProfileScreen(
                    state = state,
                    isBusy = isBusy,
                    onBack = { navController.popBackStack() },
                    onSaveProfile = { fullName, email, colorIdx ->
                        actions.updateOwnProfile(fullName, email, colorIdx) {
                            navController.popBackStack()
                        }
                    }
                )
            }

            composable(HouseLedgerRoutes.CHANGE_PASSWORD) {
                ChangePasswordScreen(
                    member = state.currentMember,
                    householdName = state.activeHousehold.name,
                    isMandatory = false,
                    isBusy = isBusy,
                    errorMessage = authError,
                    onClearError = onClearAuthError,
                    onUpdatePassword = { currentPwd, newPwd ->
                        actions.changeOwnPassword(currentPwd, newPwd) {
                            navController.popBackStack()
                        }
                    },
                    onBack = { navController.popBackStack() }
                )
            }
        }
    }
}
