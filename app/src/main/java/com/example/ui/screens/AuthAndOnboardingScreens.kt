package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.Login
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.local.PasswordHasher
import com.example.data.model.HouseholdMember
import com.example.ui.components.ErrorBannerCard
import com.example.ui.components.LabeledInputField
import com.example.ui.components.SurfaceGroup
import com.example.ui.theme.LedgerTheme

@Composable
fun SplashLoadingScreen(
    message: String = "Loading household ledger…"
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Image(
                painter = painterResource(R.drawable.ic_houseledger_logo_1795682155913),
                contentDescription = "HouseLedger emblem",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(72.dp)
                    .clip(RoundedCornerShape(18.dp))
            )
            Spacer(Modifier.height(20.dp))
            CircularProgressIndicator(
                modifier = Modifier.size(28.dp),
                strokeWidth = 2.5.dp,
                color = MaterialTheme.colorScheme.primary
            )
            Spacer(Modifier.height(14.dp))
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
fun PasswordInputField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    helperText: String? = null,
    testTag: String? = null
) {
    var visible by remember { mutableStateOf(false) }

    Column(modifier = modifier.fillMaxWidth()) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
        Spacer(Modifier.height(6.dp))
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            placeholder = {
                Text(
                    text = placeholder,
                    color = LedgerTheme.colors.mutedText
                )
            },
            singleLine = true,
            visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            trailingIcon = {
                IconButton(onClick = { visible = !visible }) {
                    Icon(
                        imageVector = if (visible) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        contentDescription = if (visible) "Hide password" else "Show password"
                    )
                }
            },
            shape = RoundedCornerShape(12.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = MaterialTheme.colorScheme.primary,
                unfocusedBorderColor = LedgerTheme.colors.hairlineBorder
            ),
            modifier = Modifier
                .fillMaxWidth()
                .then(if (testTag != null) Modifier.testTag(testTag) else Modifier)
        )
        if (!helperText.isNullOrBlank()) {
            Spacer(Modifier.height(4.dp))
            Text(
                text = helperText,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

/**
 * One-time bootstrap screen shown ONLY when no Admin account exists yet.
 * Once the initial Admin creates the household, this screen permanently locks
 * and the app opens exclusively to the Email & Password Login screen.
 */
@Composable
fun InitialAdminSetupScreen(
    isBusy: Boolean,
    errorMessage: String?,
    onClearError: () -> Unit,
    onSetupAdmin: (householdName: String, adminName: String, email: String, password: String) -> Unit
) {
    var householdName by remember { mutableStateOf("") }
    var adminName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf<String?>(null) }

    val activeError = localError ?: errorMessage

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 480.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(R.drawable.ic_houseledger_logo_1795682155913),
                contentDescription = "HouseLedger Logo",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(56.dp)
                    .clip(RoundedCornerShape(16.dp))
            )

            Spacer(Modifier.height(10.dp))
            Text(
                text = "HouseLedger",
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "First-Time Setup · Create Household & Admin Account",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )

            Spacer(Modifier.height(16.dp))

            SurfaceGroup(contentPadding = 18.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Rounded.AdminPanelSettings,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(22.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "Initial Admin Account",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Set up the primary Admin account once. After setup, only Admin can create member logins and reset passwords.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (activeError != null) {
                    Spacer(Modifier.height(12.dp))
                    ErrorBannerCard(message = activeError)
                }

                Spacer(Modifier.height(14.dp))
                LabeledInputField(
                    label = "Household Name",
                    value = householdName,
                    onValueChange = { householdName = it; localError = null; onClearError() },
                    placeholder = "e.g., Dhaka Residence",
                    testTag = "setup_household_name_input"
                )
                Spacer(Modifier.height(12.dp))
                LabeledInputField(
                    label = "Admin Full Name",
                    value = adminName,
                    onValueChange = { adminName = it; localError = null; onClearError() },
                    placeholder = "e.g., Arif Rahman",
                    testTag = "setup_admin_name_input"
                )
                Spacer(Modifier.height(12.dp))
                LabeledInputField(
                    label = "Admin Email",
                    value = email,
                    onValueChange = { email = it; localError = null; onClearError() },
                    placeholder = "admin@example.com",
                    keyboardType = KeyboardType.Email,
                    testTag = "setup_admin_email_input"
                )
                Spacer(Modifier.height(12.dp))
                PasswordInputField(
                    label = "Admin Password",
                    value = password,
                    onValueChange = { password = it; localError = null; onClearError() },
                    placeholder = "At least 8 characters (letters & numbers)",
                    testTag = "setup_admin_password_input"
                )
                Spacer(Modifier.height(12.dp))
                PasswordInputField(
                    label = "Confirm Password",
                    value = confirmPassword,
                    onValueChange = { confirmPassword = it; localError = null; onClearError() },
                    placeholder = "Re-enter password",
                    testTag = "setup_admin_confirm_password_input"
                )

                Spacer(Modifier.height(18.dp))
                Button(
                    onClick = {
                        localError = null
                        onClearError()
                        if (householdName.trim().length < 2) {
                            localError = "Enter a household name (at least 2 characters)."
                            return@Button
                        }
                        if (adminName.trim().length < 2) {
                            localError = "Enter the Admin's full name (at least 2 characters)."
                            return@Button
                        }
                        if (!email.contains("@") || !email.contains(".")) {
                            localError = "Enter a valid email address."
                            return@Button
                        }
                        PasswordHasher.validatePasswordPolicy(password)?.let { policyErr ->
                            localError = policyErr
                            return@Button
                        }
                        if (password != confirmPassword) {
                            localError = "Password and confirmation do not match."
                            return@Button
                        }
                        onSetupAdmin(householdName.trim(), adminName.trim(), email.trim(), password)
                    },
                    enabled = !isBusy,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp)
                        .testTag("setup_admin_submit_button")
                ) {
                    if (isBusy) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(20.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(Modifier.width(10.dp))
                        Text("Creating Household…")
                    } else {
                        Text(
                            text = "Create Household & Admin Account",
                            style = MaterialTheme.typography.labelLarge
                        )
                    }
                }
            }
        }
    }
}

/**
 * Standard Email & Password Login screen.
 * No Google Sign-In and no public self-registration: users can only sign in
 * with credentials created by the Household Admin.
 */
@Composable
fun LoginScreen(
    isBusy: Boolean,
    errorMessage: String?,
    onClearError: () -> Unit,
    onLogin: (email: String, password: String) -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf<String?>(null) }

    val activeError = localError ?: errorMessage

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 460.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(R.drawable.ic_houseledger_logo_1795682155913),
                contentDescription = "HouseLedger Logo",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(60.dp)
                    .clip(RoundedCornerShape(16.dp))
            )

            Spacer(Modifier.height(12.dp))
            Text(
                text = "HouseLedger",
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Shared household deposits, equal expense splits & peer approvals in BDT (৳).",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )

            Spacer(Modifier.height(22.dp))

            SurfaceGroup(contentPadding = 18.dp) {
                Text(
                    text = "Member & Admin Login",
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Sign in with the email and password issued by your household Admin.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (activeError != null) {
                    Spacer(Modifier.height(12.dp))
                    ErrorBannerCard(message = activeError)
                }

                Spacer(Modifier.height(16.dp))
                LabeledInputField(
                    label = "Email Address",
                    value = email,
                    onValueChange = { email = it; localError = null; onClearError() },
                    placeholder = "member@example.com",
                    keyboardType = KeyboardType.Email,
                    testTag = "login_email_input"
                )
                Spacer(Modifier.height(14.dp))
                PasswordInputField(
                    label = "Password",
                    value = password,
                    onValueChange = { password = it; localError = null; onClearError() },
                    placeholder = "Enter your password",
                    testTag = "login_password_input"
                )

                Spacer(Modifier.height(20.dp))
                Button(
                    onClick = {
                        localError = null
                        onClearError()
                        if (email.trim().isEmpty() || password.isEmpty()) {
                            localError = "Enter both your email address and password."
                            return@Button
                        }
                        onLogin(email.trim(), password)
                    },
                    enabled = !isBusy,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp)
                        .testTag("login_submit_button")
                ) {
                    if (isBusy) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(20.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(Modifier.width(10.dp))
                        Text("Signing in…")
                    } else {
                        Icon(
                            imageVector = Icons.Rounded.Login,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "Sign In",
                            style = MaterialTheme.typography.labelLarge
                        )
                    }
                }
            }

            Spacer(Modifier.height(16.dp))

            SurfaceGroup(contentPadding = 16.dp) {
                Row(verticalAlignment = Alignment.Top) {
                    Icon(
                        imageVector = Icons.Outlined.Shield,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(
                            text = "Admin-Controlled Access",
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "Public self-registration is disabled. Your Household Admin creates each member account and provides an initial temporary password.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

/**
 * Used both for Mandatory First-Login / Post-Reset Password Change (blocking access
 * to the Dashboard until updated) and Voluntary Password Change from Profile.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChangePasswordScreen(
    member: HouseholdMember,
    householdName: String,
    isMandatory: Boolean,
    isBusy: Boolean,
    errorMessage: String?,
    onClearError: () -> Unit,
    onUpdatePassword: (currentPassword: String, newPassword: String) -> Unit,
    onBack: () -> Unit = {},
    onSignOut: () -> Unit = {}
) {
    if (isMandatory) {
        // Prevent bypassing mandatory password change via hardware/gesture back
        BackHandler(enabled = true) { }
    }

    var currentPassword by remember { mutableStateOf("") }
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf<String?>(null) }

    val activeError = localError ?: errorMessage

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(if (isMandatory) "Change Password Required" else "Change Password")
                },
                navigationIcon = {
                    if (!isMandatory) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                        }
                    }
                },
                actions = {
                    if (isMandatory) {
                        TextButton(
                            onClick = onSignOut,
                            modifier = Modifier.testTag("mandatory_change_sign_out_button")
                        ) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.Logout,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text("Sign Out")
                        }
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
            if (isMandatory) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.Top
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Security,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(22.dp)
                        )
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(
                                text = "Set Your Personal Password",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = "Welcome, ${member.fullName} ($householdName). Before accessing the household dashboard, replace the temporary password issued by your Admin.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                        }
                    }
                }
            }

            if (activeError != null) {
                ErrorBannerCard(message = activeError)
            }

            SurfaceGroup(contentPadding = 16.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Outlined.Lock,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(20.dp)
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = member.email,
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }

                Spacer(Modifier.height(14.dp))
                PasswordInputField(
                    label = if (isMandatory) "Current / Temporary Password" else "Current Password",
                    value = currentPassword,
                    onValueChange = { currentPassword = it; localError = null; onClearError() },
                    placeholder = "Enter current password",
                    testTag = "change_password_current_input"
                )
                Spacer(Modifier.height(14.dp))
                PasswordInputField(
                    label = "New Password",
                    value = newPassword,
                    onValueChange = { newPassword = it; localError = null; onClearError() },
                    placeholder = "Minimum 8 characters",
                    helperText = "Must be at least 8 characters, include letters and numbers, and differ from your current password.",
                    testTag = "change_password_new_input"
                )
                Spacer(Modifier.height(14.dp))
                PasswordInputField(
                    label = "Confirm New Password",
                    value = confirmPassword,
                    onValueChange = { confirmPassword = it; localError = null; onClearError() },
                    placeholder = "Re-enter new password",
                    testTag = "change_password_confirm_input"
                )
            }

            Button(
                onClick = {
                    localError = null
                    onClearError()
                    if (currentPassword.isEmpty()) {
                        localError = "Enter your current password."
                        return@Button
                    }
                    PasswordHasher.validatePasswordPolicy(newPassword)?.let { err ->
                        localError = err
                        return@Button
                    }
                    if (newPassword == currentPassword) {
                        localError = "New password must be different from your current password."
                        return@Button
                    }
                    if (newPassword != confirmPassword) {
                        localError = "New password and confirmation do not match."
                        return@Button
                    }
                    onUpdatePassword(currentPassword, newPassword)
                },
                enabled = !isBusy,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp)
                    .testTag("change_password_submit_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        strokeWidth = 2.dp,
                        color = Color.White
                    )
                } else {
                    Text(
                        text = if (isMandatory) "Update Password & Continue" else "Update Password",
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            }

            if (isMandatory) {
                OutlinedButton(
                    onClick = onSignOut,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                ) {
                    Text("Cancel & Return to Login")
                }
            }
        }
    }
}
