# 8. Combined Member Management Guide

## 8.1 What Is a Combined Member Group?
A **Combined Member Group** pairs **exactly two active household members** (for example, a couple or siblings sharing a single budget pool) so their balances, deposits, and transaction history are displayed together cleanly on the Main Dashboard — **without changing fair per-person expense splitting**.

## 8.2 Core Financial & Display Rules
1. **Two Individual Shares Always Preserved:** If a household has 4 active members and Members A & B are combined into one group, a ৳1,000 expense still splits **4 ways (৳250 per person)**. The Combined Group's total share is `৳250 + ৳250 = ৳500` (2 individual shares).
2. **Combined Balance:** Equals `Member A's balance + Member B's balance` at all times.
3. **Deposits to a Combined Group:** Admins can record deposits directly to an active Combined Group, increasing the combined balance cleanly.
4. **Unified History with Original Identity:** The Combined Group dashboard merges both members' transactions into one deduplicated timeline while strictly preserving the original **Created By** and **Paid By** member names (never overwriting individual attribution with the group name).
5. **Eligibility Constraints:**
   - A member **cannot** be combined with themselves.
   - A member already belonging to an **ACTIVE** Combined Group **cannot** be added to a second group until uncombined.
   - Both members must be active in the same household.

## 8.3 Combining Two Members (Admin-Only)
1. Open **More → Admin Panel → Combined Members**.
2. Tap **Combine Members**.
3. Select **Member 1** and **Member 2** (only uncombined active members are eligible).
4. Enter a display name (e.g., *Rahim & Karim*) and confirm.
5. Their existing balances are immediately aggregated on the Main Dashboard and an audit record is created.

## 8.4 Uncombining a Group & Deterministic 50/50 Balance Settlement (Admin-Only)
1. Open **More → Admin Panel → Combined Members**, locate the active group, and tap **Uncombine Group**.
2. Review the server-calculated settlement preview showing the exact split before confirming:
   - **Positive even balance (e.g., +৳100.00):** Each member receives `+৳50.00`.
   - **Negative balance (e.g., -৳50.01):** Split deterministically into `-৳25.01` and `-৳25.00` (exact sum `-৳50.01`).
   - **Zero balance (৳0.00):** Both members receive `৳0.00`.
   - **Odd minor-unit balance (e.g., +৳100.01 / 10,001 paisa):** Remainder 1 paisa is deterministically allocated (`5,001` and `5,000` paisa) so total household balance never drifts by even 1 paisa.
3. Confirm **Uncombine**. The backend atomically records a zero-sum `BALANCE_TRANSFER` settlement (when needed), sets the group status to `UNCOMBINED`, preserves the group's complete historical transaction timeline and audit log, and restores both members individually on the Main Dashboard.
