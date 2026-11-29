# HouseLedger Backend API & Socket.IO Documentation

Base URL: `http://<host>:<port>/api/v1`  
Content-Type: `application/json`  
Authentication: `Authorization: Bearer <accessToken>` (or `<passwordChangeToken>` exclusively for mandatory first-login/post-reset password change).

## Response Envelopes

### Success (`200 OK` / `201 Created`)
```json
{
  "success": true,
  "message": "Human-readable status message",
  "data": {}
}
```

### Paginated Success (`200 OK`)
```json
{
  "success": true,
  "message": "Transactions retrieved",
  "data": [],
  "meta": {
    "pagination": {
      "page": 1,
      "limit": 25,
      "total": 42,
      "totalPages": 2,
      "hasNextPage": true,
      "hasPrevPage": false
    }
  }
}
```

### Error (`400`, `401`, `403`, `404`, `409`, `413`, `429`, `500`)
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "requestId": "uuid",
    "details": [{ "field": "body.amountPaisa", "message": "Expected integer" }]
  }
}
```

---

## 1. Health Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Liveness + MongoDB connection status |
| `GET` | `/api/v1/health` | Public | Versioned health check |

---

## 2. Authentication Endpoints (`/api/v1/auth`)

> **Policy:** Only email/username + password login is supported. Google OAuth, social login, public registration, and self-service forgot password do not exist.

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/auth/login` | Public (rate-limited) | Login with `{ identifier | email | username, password }`. If `mustChangePassword === true`, returns `requiresPasswordChange: true` and a restricted `passwordChangeToken` only. Otherwise returns `accessToken`, `refreshToken`, `user`, `household`, `membership`. |
| `POST` | `/auth/refresh` | Public (rate-limited) | Rotate refresh token (`{ refreshToken }`). Blocked if `mustChangePassword === true` or account is inactive. |
| `POST` | `/auth/logout` | Access JWT | Revokes provided refresh token (or all refresh tokens when `allDevices: true`). |
| `GET` | `/auth/me` | Access JWT | Returns current authenticated user, active household, and membership context. |
| `POST` / `PUT` | `/auth/change-password` | Access JWT **or** Restricted Password-Change JWT | Verifies `{ currentPassword, newPassword, confirmPassword }`, rejects reusing current password, sets `mustChangePassword = false`, rotates `tokenVersion`, and issues a fresh full session (`accessToken` + `refreshToken`). |

---

## 3. Profile, Household & Member Management (`/api/v1/profile`, `/api/v1/household`, `/api/v1/members`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/profile` | Access JWT | View own user profile & membership details. |
| `PATCH` | `/profile` | Access JWT | Update own `{ fullName | name, email, phone, avatarColorIndex }`. Cannot alter role, household, or status. |
| `GET` | `/household/settings` | Access JWT | View household settings (`inviteCode` visible to Admin only). |
| `PATCH` | `/household/settings` | **Admin** | Update `{ name, address, notes }`. |
| `POST` | `/household/invite-code/regenerate` | **Admin** | Rotate household invite code. |
| `GET` | `/household/audit-logs` | Access JWT | Paginated immutable audit logs (`?page=1&limit=25`). |
| `GET` | `/members` | Access JWT | List all members in caller's household with balances. |
| `GET` | `/members/:memberId` | Access JWT | View single member's permitted details within caller's household. |
| `POST` | `/members` | **Admin** | Create member (`{ fullName | name, email, username?, password | initialPassword, joiningDate, phone?, avatarColorIndex? }`). Forces `mustChangePassword = true`. Never returns password. |
| `PATCH` | `/members/:memberId` | **Admin** | Edit member name, email, phone, joiningDate, avatarColorIndex. |
| `PATCH` | `/members/:memberId/status` | **Admin** | Toggle active status `{ isActive, effectiveDate? }`. Deactivation revokes tokens and disconnects active sockets. |
| `POST` | `/members/:memberId/deactivate` | **Admin** | Deactivate member effective date (preserves history; evicts active sessions/sockets). |
| `POST` | `/members/:memberId/reactivate` | **Admin** | Reactivate previously deactivated member. |
| `POST` | `/members/:memberId/reset-password` | **Admin** | Assign temporary password `{ temporaryPassword }`, force `mustChangePassword = true`, increment `tokenVersion`, revoke refresh tokens & sockets. Never returns temporary password. |

---

## 4. Deposits & Expenses (`/api/v1/transactions`)

> **Financial Rules:** All amounts are integer minor units (`amountPaisa`, 1 BDT = 100 paisa). Direct `PUT`/`PATCH`/`DELETE` routes do not exist — modifications require peer approval.

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/transactions/deposits` | **Admin** | Add deposit (`{ targetMemberId | memberId, amountPaisa, effectiveDate | date, title?, description?, idempotencyKey? }`). Auto-assigns `createdBy` from authenticated Admin. |
| `POST` | `/transactions/expenses` | Access JWT (Admin or Member) | Add shared expense (`{ title, amountPaisa, effectiveDate | date, paidByMemberId | paidBy, description?, idempotencyKey? }`). Splits equally across eligible active members on `effectiveDate` with deterministic paisa rounding. `paidBy` receives zero credit. Client-supplied shares are stripped. |
| `GET` | `/transactions` | Access JWT | Paginated transaction history. Query params: `page`, `limit`, `search`, `type` (`DEPOSIT`\|`EXPENSE`), `status` (`ACTIVE`\|`REVERSED`), `memberId`, `yearMonth` (`YYYY-MM`), `startDate`/`fromDate` (`YYYY-MM-DD`), `endDate`/`toDate` (`YYYY-MM-DD`), `sort` (`newest`\|`oldest`\|`amount_desc`\|`amount_asc`). |
| `GET` | `/transactions/deposits` | Access JWT | Paginated deposits with the same filter/sort parameters. |
| `GET` | `/transactions/expenses` | Access JWT | Paginated expenses with the same filter/sort parameters. |
| `GET` | `/transactions/:transactionId` | Access JWT | Full transaction snapshot, share breakdown, and linked approval requests. |

---

## 5. Dashboards & Financial Reporting (`/api/v1/dashboards`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/dashboards/household` | Access JWT | Main Household Dashboard (`?yearMonth=YYYY-MM&trendMonths=6`). Returns `household`, `financialSummary` (total balance, deposits, expenses, active member count, member-wise balances), `reconciliation`, `currentMonthReport` (carry-forward), `expenseTrends`/`monthlyTrends`, `depositHistory`, `recentTransactions`, `pendingRequestsCount`, `unreadNotificationsCount`, `timezone: "UTC"`. |
| `GET` | `/dashboards/members/:memberId` | Access JWT | Individual Member Dashboard (`?yearMonth=YYYY-MM&startDate&endDate&type&sort`). Accessible to all members of the same household (including inactive peers). Returns `memberName`, `memberSummary`, `monthlyStatement`, `relevantActivity`, and `memberImpact`-annotated `transactions`. |
| `GET` | `/dashboards/monthly-summary` | Access JWT | Monthly carry-forward statement (`?yearMonth=YYYY-MM`) + 6-month trend series. |

---

## 6. Transaction Edit & Delete Approval Workflow (`/api/v1/approvals`)

> **Governance Rules:** Identical for Admin and Members. Requester CANNOT approve/reject their own request (`403`). Original transaction creator CANNOT approve/reject requests on their transaction (`403`). Only `PENDING` requests can be decided once (`409` on replay/race). Deletions perform soft-reversal (`status: "REVERSED"`), never hard deletion.

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/approvals` | Access JWT | List household approval requests (`?status=PENDING|APPROVED|REJECTED&page=1&limit=25`) with computed `viewerEligibility`. |
| `GET` | `/approvals/:requestId` | Access JWT | Request details, original snapshot, proposed changes, `viewerEligibility`, and linked transaction. |
| `POST` | `/approvals/edit` | Access JWT | Submit edit request `{ transactionId, reason, proposedChanges: { title?, description?, amountPaisa?, effectiveDate|date?, paidByMemberId|paidBy? } }`. |
| `POST` | `/approvals/delete` | Access JWT | Submit delete (reversal) request `{ transactionId, reason }`. |
| `POST` | `/approvals/:requestId/approve` | Access JWT + Peer Governance | Atomically approve pending request, update or soft-reverse transaction, recalculate shares/balances, write audit log, emit real-time events. |
| `POST` | `/approvals/:requestId/reject` | Access JWT + Peer Governance | Atomically reject pending request `{ decisionNote? }`, leave transaction/balances untouched, write audit log. |

---

## 7. Notifications (`/api/v1/notifications`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/notifications` | Access JWT | Paginated household notifications with `isRead` and `unreadCount`. |
| `PATCH` | `/notifications/read-all` | Access JWT | Marks all household notifications read for caller. |
| `PATCH` | `/notifications/:notificationId/read` | Access JWT | Marks a single notification read for caller. |

---

## 8. Socket.IO Real-Time Protocol

- **Transport:** Socket.IO v4 on the same HTTP server (`ws://<host>:<port>/socket.io/`).
- **Handshake Auth:** Pass `auth: { token: "<accessToken>", lastSeenAt?: "<ISO-8601>" }` or `Authorization: Bearer <accessToken>`. Restricted `mustChangePassword` tokens and deactivated accounts are rejected.
- **Server-Derived Rooms:** `household:<householdId>`, `member:<membershipId>`, `user:<userId>`. Client-supplied household IDs are never trusted.
- **Client-to-Server Events:**
  - `household:join` (`householdId | { householdId }`, ack): Validates caller belongs to that exact verified household; cross-household IDs return `{ ok: false, error: "CROSS_HOUSEHOLD_ACCESS_DENIED" }`.
  - `session:resync` (`{ lastSeenAt? }`, ack): Revalidates live User & Membership status in MongoDB and returns `{ ok: true, householdId, memberId, serverTime, refreshRequired: true }` (or emits `session:revoked` and disconnects if deactivated).
- **Server-to-Client Events (all validated, secret-stripped, deduplicated, emitted strictly post-commit):**
  - `session:sync`, `session:revoked`
  - `expense:created`, `expense:updated`, `expense:corrected`
  - `deposit:created`, `transaction:updated`
  - `approval:created`, `approval:approved`, `approval:rejected`
  - `member:updated`, `household:updated`
  - `combined_group:created`, `combined_group:uncombined`
  - `notification:created`, `dashboard:refresh`

---

## 9. Combined Member / Group Management (`/api/v1/combined-groups`)

Reversible financial grouping of two active household members. Both members keep separate login accounts and count as **two separate individual shares** in every shared expense calculation.

| Method | Path | Access | Notes |
|---|---|---|---|
| `GET` | `/combined-groups` | Access JWT | List household combined groups (`?status=ACTIVE\|UNCOMBINED\|ALL`) with live backend-computed combined balance, deposits, expense share, and per-member breakdown. |
| `GET` | `/combined-groups/:groupId` | Access JWT | Retrieve live details for a single household combined group. |
| `POST` | `/combined-groups` | **Admin JWT** | Combine two distinct active ungrouped members (`{ memberIds: [idA, idB], name? }`). Enforced via lock, transaction, and partial unique MongoDB index. |
| `GET` | `/combined-groups/:groupId/uncombine-preview` | **Admin JWT** | Read-only backend preview of exact 50/50 split (with deterministic paisa remainder for odd positive/negative balances) and settlement transfer delta. |
| `POST` | `/combined-groups/:groupId/uncombine` | **Admin JWT** | Atomically uncombine an active group, record zero-sum `BALANCE_TRANSFER` settlement if needed, clear group links, write AuditLog + Notification, and emit Socket.IO events. |
| `GET` | `/dashboards/combined-groups/:groupId` | Access JWT | Combined Group Dashboard: combined balance, total deposits, combined expense shares, monthly carry-forward statement, and deduplicated unified transaction history preserving original `createdByName` & `paidByName`. |

> Existing `GET /transactions` also accepts `?combinedGroupId=<id>`, `GET /dashboards/household` includes `combinedGroups` and `displayBalances`, and deactivating a member in an active combined group is blocked (`409`) until the group is uncombined.
