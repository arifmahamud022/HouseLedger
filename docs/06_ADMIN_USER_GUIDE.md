# 6. Admin User Guide

## 6.1 First-Time Login & Password Rotation
1. Open **HouseLedger** on your Android device and sign in with the bootstrapped `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD`.
2. If `INITIAL_ADMIN_MUST_CHANGE_PASSWORD=true` was configured (recommended), you will be redirected to **Set Your Personal Password**. Choose a private password (`>= 8` characters, differing from the temporary password) to unlock the dashboard.
3. After confirming Admin access, remove `INITIAL_ADMIN_PASSWORD` from your server environment variables.

## 6.2 Managing Household Members
Open **More → Admin Panel → Member Management**:
- **Create Member:** Tap **Add Member**, enter Full Name, Email, optional Phone, Joining Date (`YYYY-MM-DD`), and an initial temporary password. Share the temporary password securely with the member; on first login, the app forces them to set their own private password before accessing any screen.
- **Edit Member:** Tap any member → **Edit** to update their display name, email, phone, or joining date.
- **Deactivate / Reactivate Member:** Deactivating immediately revokes the member's active sessions and disconnects their real-time Socket.IO connection while preserving 100% of their past transactions, expense shares, and audit history. Future expenses after their deactivation date will no longer include them. Reactivating restores login and future expense eligibility.

## 6.3 Admin Password Reset
If a household member forgets their password:
1. Open **More → Admin Panel → Password Management → Reset Member Password**.
2. Select the member and assign a new temporary password.
3. Submitting immediately logs the member out of all devices and forces a mandatory password change on their next login.

## 6.4 Recording Deposits (Admin-Only)
1. Open **More → Admin Panel → Add Deposit** (or tap **+ Deposit** from a Member or Combined Group dashboard).
2. Choose either an individual **Member** or an active **Combined Group** as the recipient.
3. Enter the positive amount, effective date, and optional note, then submit.
4. Balances update across all connected household members in real time via Socket.IO.

## 6.5 Household Settings & Invite Code
Open **More → Admin Panel → Household Settings**:
- Update household name, address, and notes.
- View or regenerate the household invite code (Admin-only; never exposed to regular members via REST or Socket.IO).

## 6.6 Governance & Peer Approvals
Admins follow the same financial transparency rules as all members:
- Existing deposits and expenses cannot be silently edited or deleted.
- Submit an Edit or Delete Request with a clear reason; another eligible household member (neither the requester nor the original transaction creator) must approve it before balances recalculate.
