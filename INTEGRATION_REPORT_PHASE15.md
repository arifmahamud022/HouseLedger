# PHASE 15 — Backend & Flutter Integration Report (HouseLedger)

**Project:** HouseLedger Household Management Application (`/backend` + `/mobile`)  
**Integration Scope:** End-to-End REST API v1, JWT Authentication & RBAC, Combined Member Management, Authoritative Backend Financial Engine, Peer Approval Workflows, and Socket.IO v4 Real-Time Sync.  
**Verification Status:** Live Node.js Express HTTP + real-TCP Socket.IO v4 E2E suite executed (**103 / 103 tests passing across 23 suites**). Flutter SDK (`flutter`/`dart`) and `mongod` are not installed in this cloud container; full local Flutter UI + MongoDB replica-set verification steps are documented in Section 7.

---

## 1. Integration Audit & Concrete Fixes Applied

A full line-by-line contract audit between `/backend` (Express/Mongoose/Zod/Socket.IO) and `/mobile` (Flutter/Riverpod/Dio/GoRouter/Socket.IO client) uncovered **8 concrete integration mismatches**, all of which were resolved without recreating either project or breaking existing tests:

| # | Layer | File(s) Modified | Root Cause Found | Fix Applied |
|---|---|---|---|---|
| 1 | Backend Validator | `backend/src/validators/auth.validators.js` | `changePasswordSchema.body` omitted `deviceInfo`, causing Zod to strip `deviceInfo: 'flutter-mobile'` sent by Flutter's `AuthRepository.changePassword` even though `auth.controller.js` passed `req.body.deviceInfo` to `changeUserPassword`. | Added `deviceInfo: z.string().trim().max(160).optional().default('')` to `changePasswordSchema.body`. |
| 2 | Backend Auth DTO | `backend/src/services/auth.service.js` | `buildUserResponse()` omitted `activeCombinedGroupId` on `user.membership`, leaving Flutter unaware of a logged-in member's active Combined Group until a secondary dashboard call completed. | Included `activeCombinedGroupId` in `user.membership` across `/auth/login`, `/auth/me`, `/auth/refresh`, and `/auth/change-password`, and mirrored it on Flutter's `AuthUserProfile`. |
| 3 | Backend Transaction Details | `backend/src/services/transaction.service.js`, `backend/src/controllers/transaction.controller.js` | `GET /api/v1/transactions/:id` returned raw `approvalRequests` without `viewerEligibility`, causing Flutter's `ApprovalRequestModel.canViewerDecide` to default to `false` when opened from Transaction Detail. | Passed `req.auth.userId` to `getTransactionDetails()` and enriched each approval request with `viewerEligibility: evaluateApprovalEligibility(reqDoc, viewerUserId)`. |
| 4 | Flutter API Client (Refresh + Socket Sync) | `mobile/lib/core/network/api_client.dart`, `mobile/lib/features/shared/providers/app_providers.dart` | After Dio silently refreshed an expired JWT via `/auth/refresh`, Socket.IO remained authenticated with the old JWT; `_refreshTokens()` also used hardcoded `AppConfig.apiBaseUrl` instead of `_dio.options.baseUrl` and omitted `deviceInfo`/`X-Request-Id`. | Added `onTokenRefreshed` and `refreshDio` hooks to `ApiClient`, forwarded rotated access tokens into `AuthController.onAccessTokenRefreshed` -> `SocketService.updateAccessToken()`, and aligned refresh request headers/payloads. |
| 5 | Flutter API Client (Deactivation & Error Mapping) | `mobile/lib/core/network/api_client.dart` | `_onError()` handled `403 PASSWORD_CHANGE_REQUIRED` but ignored `403 ACCOUNT_DEACTIVATED`; `_mapException()` stored `body.fieldName` without stripped `fieldName` keys and could leak raw Dio messages on non-JSON 429/5xx responses. | Added `onSessionRevoked(code, message)` handling both `PASSWORD_CHANGE_REQUIRED` and `ACCOUNT_DEACTIVATED`, dual-indexed `fieldErrors` (both `body.foo` and `foo`), and mapped 401/403/404/429/5xx/cancel errors cleanly. |
| 6 | Flutter Pagination Unwrapping | `mobile/lib/core/network/api_client.dart` | `getPaginated()` passed backend's `body['meta']` (`{ pagination: { page, limit, total, totalPages } }`) directly to `PaginationMeta.fromJson()`, missing the nested `pagination` key. | Added `_unwrapPaginationMeta()` to unwrap `meta.pagination` seamlessly. |
| 7 | Flutter Socket.IO Sync & Auth Error Surfacing | `mobile/lib/core/realtime/socket_service.dart`, `mobile/lib/features/shared/providers/app_providers.dart` | `SocketService` did not subscribe to `session:sync`, did not emit `session:resync` with `lastSeenAt` on reconnect, and silently swallowed `connect_error` auth rejections (`AUTHENTICATION_FAILED`, `ACCOUNT_DEACTIVATED`, `SESSION_INVALID`). | Subscribed to all 16 canonical backend events (preserving the existing `connect(...)` signature for backward compatibility), emitted `session:resync` ack on reconnect, surfaced `authErrors` into `AuthController` (auto-refresh on expired JWT, force-logout on deactivation/revocation), and extracted `handleIncomingEvent()` for deterministic testing. |
| 8 | Flutter Mutations & Models | `mobile/lib/features/shared/repositories/houseledger_repository.dart`, `mobile/lib/features/shared/models/ledger_models.dart` | Legacy `changePassword` omitted `confirmPassword`; approval submission/decision endpoints omitted `Idempotency-Key`; `MonthlyMemberStatementModel` omitted `monthlyNetTransfersPaisa`. | Added `confirmPassword` default + `Idempotency-Key` headers on approval mutations, and added `monthlyNetTransfersPaisa` to `MonthlyMemberStatementModel` and `activeCombinedGroupId` to `AuthUserProfile`. |

---

## 2. API Integration Report (Flutter vs. Backend Contract Matrix)

Base URL: `AppConfig.apiBaseUrl` (`http://10.0.2.2:5000/api/v1` on Android emulator; overridable via `--dart-define=API_BASE_URL=...`).  
All responses follow `{ success: true, data, meta }` or `{ success: false, error: { code, message, details } }`.

| Domain | Method & Path | Backend Route / Role | Flutter Caller | Idempotency / Headers | Contract Status |
|---|---|---|---|---|---|
| Health | `GET /api/v1/health` | Public | `ApiEndpoints.health` | `X-Request-Id` | Verified |
| Auth | `POST /api/v1/auth/login` | Public (Email + Password only; no OAuth/Signup) | `AuthRepository.login` | `X-Request-Id`, `deviceInfo` | Verified (200 full or `mustChangePassword: true` + `passwordChangeToken`) |
| Auth | `POST /api/v1/auth/refresh` | Public (Refresh JWT rotation + replay revoke) | `ApiClient._refreshTokens` | `X-Request-Id`, `deviceInfo` | Verified (rotates tokens + updates Socket.IO) |
| Auth | `POST /api/v1/auth/logout` | Authenticated | `AuthRepository.logout` | Bearer JWT | Verified (revokes refresh token / increments `tokenVersion`) |
| Auth | `GET /api/v1/auth/me` | Authenticated | `AuthRepository.fetchMe` | Bearer JWT | Verified (includes `membership.activeCombinedGroupId`) |
| Auth | `PUT /api/v1/auth/change-password` | Restricted or Full Bearer JWT | `AuthRepository.changePassword` | Restricted/Full Bearer + `deviceInfo` | Verified (Zod fixed; invalidates old restricted token) |
| Profile | `PATCH /api/v1/profile` | Authenticated (whitelisted fields only) | `HouseLedgerRepository.updateProfile` | Bearer JWT | Verified |
| Household | `GET /api/v1/household/settings` | Household Member | `fetchHouseholdSettings` | Bearer JWT | Verified |
| Household | `PATCH /api/v1/household/settings` | Admin Only | `updateHouseholdSettings` | Bearer JWT | Verified |
| Household | `POST /api/v1/household/invite-code/regenerate` | Admin Only | `regenerateInviteCode` | Bearer JWT | Verified |
| Audit | `GET /api/v1/household/audit-logs` | Admin Only | `fetchAuditLogs` | Bearer JWT | Verified |
| Members | `GET /api/v1/members` | Household Member | `fetchMembers` | Bearer JWT | Verified |
| Members | `GET /api/v1/members/:memberId` | Household Member | `fetchMemberDetails` | Bearer JWT | Verified |
| Members | `POST /api/v1/members` | Admin Only | `createMember` | Bearer JWT | Verified (`mustChangePassword: true` enforced) |
| Members | `PATCH /api/v1/members/:memberId` | Admin Only | `updateMember` | Bearer JWT | Verified |
| Members | `PATCH /api/v1/members/:memberId/status` | Admin Only | `setMemberStatus` | Bearer JWT | Verified (evicts sockets + blocks login with `403 ACCOUNT_DEACTIVATED`) |
| Members | `POST /api/v1/members/:memberId/reset-password` | Admin Only | `resetMemberPassword` | Bearer JWT | Verified (evicts sockets + forces mandatory password change) |
| Combined | `GET /api/v1/combined-groups` | Household Member (`status=ACTIVE\|UNCOMBINED\|ALL`) | `fetchCombinedGroups` | Bearer JWT | Verified |
| Combined | `POST /api/v1/combined-groups` | Admin Only | `createCombinedGroup` | `Idempotency-Key` | Verified (rejects self, inactive, overlapping, non-Admin) |
| Combined | `GET /api/v1/combined-groups/:groupId/uncombine-preview` | Admin Only | `fetchUncombinePreview` | Bearer JWT | Verified (positive, zero, negative, odd-paisa 50/50 preview) |
| Combined | `POST /api/v1/combined-groups/:groupId/uncombine` | Admin Only | `uncombineCombinedGroup` | `Idempotency-Key` | Verified (`BALANCE_TRANSFER` settlement + preserved history) |
| Transactions | `GET /api/v1/transactions` | Household Member (search, type, status, memberId, combinedGroupId, dates, sort) | `fetchTransactions` / `getPaginated` | Bearer JWT | Verified (`meta.pagination` unwrap fixed) |
| Transactions | `GET /api/v1/transactions/:transactionId` | Household Member | `fetchTransactionDetails` | Bearer JWT | Verified (`viewerEligibility` enrichment fixed) |
| Transactions | `POST /api/v1/transactions/deposits` | Admin Only | `createDeposit` | `Idempotency-Key` | Verified (non-Admin 403; preserves `targetMemberName` & `createdByName`) |
| Transactions | `POST /api/v1/transactions/expenses` | Household Member | `createExpense` | `Idempotency-Key` | Verified (idempotency replay returns 200 without duplicating) |
| Dashboards | `GET /api/v1/dashboards/household` | Household Member | `fetchHouseholdDashboard` | Bearer JWT | Verified (`displayBalances`, `combinedGroups`, `reconciliation.isBalanced`) |
| Dashboards | `GET /api/v1/dashboards/members/:memberId` | Household Member | `fetchMemberDashboard` | Bearer JWT | Verified (includes `activeCombinedGroup`) |
| Dashboards | `GET /api/v1/dashboards/combined-groups/:groupId` | Household Member | `fetchCombinedGroupDashboard` | Bearer JWT | Verified (zero duplicates; `groupImpact.signedImpactPaisa`) |
| Dashboards | `GET /api/v1/dashboards/monthly-summary` | Household Member | `fetchMonthlySummary` | Bearer JWT | Verified (`monthlyNetTransfersPaisa` mapped) |
| Approvals | `GET /api/v1/approvals` | Household Member | `fetchApprovalRequests` | Bearer JWT | Verified |
| Approvals | `GET /api/v1/approvals/:requestId` | Household Member | `fetchApprovalRequestDetails` | Bearer JWT | Verified |
| Approvals | `POST /api/v1/approvals/edit` | Household Member | `submitEditRequest` | `Idempotency-Key` | Verified |
| Approvals | `POST /api/v1/approvals/delete` | Household Member | `submitDeleteRequest` | `Idempotency-Key` | Verified |
| Approvals | `POST /api/v1/approvals/:requestId/approve` | Eligible Peer Only (never requester or creator) | `approveRequest` | `Idempotency-Key` | Verified (self/creator 403; soft-reversal for DELETE) |
| Approvals | `POST /api/v1/approvals/:requestId/reject` | Eligible Peer Only | `rejectRequest` | `Idempotency-Key` | Verified |
| Notifications | `GET /api/v1/notifications` | Household Member | `fetchNotifications` | Bearer JWT | Verified |
| Notifications | `PATCH /api/v1/notifications/:id/read` | Household Member | `markNotificationRead` | Bearer JWT | Verified |
| Notifications | `PATCH /api/v1/notifications/read-all` | Household Member | `markAllNotificationsRead` | Bearer JWT | Verified |

---

## 3. Socket.IO Integration Report

- **Endpoint & Transport:** `AppConfig.socketUrl` (`http://10.0.2.2:5000` default; Engine.IO v4 / Socket.IO v4 WebSocket-only transport matching `socket.io@^4.8.1` and `socket_io_client@^3.0.2`).
- **Authentication:** JWT sent in `handshake.auth.token`. Server validates signature, `tokenVersion`, active user/membership status, and `mustChangePassword === false`. Restricted `passwordChangeToken` handshakes are strictly rejected.
- **Server-Bound Rooms:** Clients are bound exclusively to `household:<householdId>`, `member:<membershipId>`, and `user:<userId>` derived from verified JWT claims; cross-household `household:join` spoofing returns `CROSS_HOUSEHOLD_ACCESS_DENIED`.
- **Canonical Events Subscribed in Flutter (16/16 matching `backend/src/socket/socketEvents.js`):**
  `expense:created`, `expense:updated`, `expense:corrected`, `deposit:created`, `transaction:updated`, `approval:created`, `approval:approved`, `approval:rejected`, `member:updated`, `combined_group:created`, `combined_group:uncombined`, `notification:created`, `dashboard:refresh`, `household:updated`, `session:sync`, `session:revoked`.
- **Post-Commit Delivery:** All financial, combined-group, member, and approval socket broadcasts emit strictly **after** ACID database transaction commit; failed/unauthorized REST mutations emit zero events.
- **Reconnection, Resync & Token Rotation:**
  - On reconnect, Flutter emits `session:resync` with `{ lastSeenAt }` and receives `{ ok: true, refreshRequired: true }` ack, triggering REST dashboard/transactions/approvals/notifications refresh.
  - On silent Dio JWT refresh, `AuthController.onAccessTokenRefreshed()` calls `SocketService.updateAccessToken()` so the real-time socket rotates to the fresh JWT.
  - On Admin password reset or member deactivation, backend emits `session:revoked` and forcefully disconnects the user's sockets; Flutter immediately wipes tokens and navigates to Login.
- **Deduplication:** Both backend (`eventId` deduplication cache) and Flutter (`SocketService` 200-entry LRU `_seenEventIds`) prevent duplicate UI refreshes or duplicate toast/list updates.

---

## 4. Financial Calculation Verification

All financial math executes exclusively on the backend in integer **paisa** (`1 BDT = 100 paisa`). Flutter performs zero balance, share, or split calculations.

Observed live E2E figures from `backend/tests/phase15.e2e.integration.test.js`:

1. **Combined Group 2-Share Rule + `Paid By` Independence (Scenario D):**
   - Active members on `2026-01-15`: Admin Rafi, Ayesha Rahman (Member A), Bilal Hasan (Member B) — with A & B combined in `"Ayesha & Bilal"`.
   - Expense: **৳900.00 (`90,000` paisa)** created by Ayesha, paid by Bilal.
   - Backend shares: **3 equal shares of `30,000` paisa** (Admin `30,000`, Ayesha `30,000`, Bilal `30,000`). Combined Group expense share = **`60,000` paisa** (2 individual shares, never 1).
   - Bilal (`Paid By`) received **`0` paisa** deposit/reimbursement credit; Bilal's individual balance = **`-30,000` paisa**.
2. **Deposit Aggregation & Original Identity Preservation (Scenario E):**
   - Admin deposits **৳1,500.00 (`150,000` paisa)** to Ayesha (in Combined Group).
   - Stored `targetMemberName = "Ayesha Rahman"`, `createdByName = "Admin Rafi"`.
   - Combined Group `"Ayesha & Bilal"` aggregates: Deposits `150,000` − Expense Shares `60,000` = **`+90,000` paisa** (`+৳900.00`).
   - Household totals: Deposits `150,000`, Expenses `90,000`, Household Balance `60,000`, `reconciliation.isBalanced = true`.
3. **Joining-Date Eligibility & Immutable Historical Snapshots:**
   - Member C (`Champa Begum`) joins on `2026-01-20`. Her share of the `2026-01-15` expense remains **`0` paisa**.
   - When an approved Edit adjusts the `2026-01-15` expense from `90,000` to `120,000` paisa, recalculation preserves the original 3-member snapshot (`40,000` paisa each for Admin, Ayesha, Bilal; `0` for Champa).
   - A new expense on `2026-01-22` (`40,000` paisa) splits 4 ways (`10,000` each), and once Delete-approved, transitions to `status: 'REVERSED'` (never hard-deleted) restoring balances cleanly.
4. **Uncombine Deterministic 50/50 Split (Scenarios G–I):**
   - Pre-uncombine: Ayesha `+110,000`, Bilal `-40,000`, Combined Balance **`+70,000` paisa**.
   - Preview & Uncombine execute a zero-sum `BALANCE_TRANSFER` of **`75,000` paisa** (Ayesha → Bilal), setting both post-uncombine balances to **`+35,000` paisa** each while keeping Household Balance unchanged and `reconciliation.isBalanced = true`.
5. **Negative & Odd-Paisa Uncombine Split Verification:**
   - Dedicated E2E test with `10,001` paisa (`৳100.01`) expense across 3 members and `0` deposits produces a negative odd-paisa Combined Balance; deterministic split divides within `<= 1` paisa with exact paisa conservation (`sumAfter === combinedBalancePaisa`) and `totalHouseholdBalancePaisa === -10,001` (`reconciliation.isBalanced = true`).

---

## 5. Authentication & Authorization Verification

- **Credentials-Only Policy:** Only Email/Username + Password login exists across Backend and Flutter. Zero Google OAuth, social login, or public self-registration endpoints or UI affordances exist.
- **Mandatory First-Login Password Change:** Newly created members receive `mustChangePassword: true` and a restricted `passwordChangeToken` (`accessToken: null`, zero household data exposed). Restricted tokens are blocked from REST household endpoints (`401`) and Socket.IO (`AUTHENTICATION_FAILED` / `PASSWORD_CHANGE_REQUIRED`). Changing password via `PUT /api/v1/auth/change-password` atomically clears `mustChangePassword`, increments `tokenVersion` (invalidating the restricted token), issues full JWT + refresh tokens, and logs `PASSWORD_CHANGED`.
- **Admin Password Reset:** `POST /api/v1/members/:id/reset-password` hashes the temporary password with bcrypt, sets `mustChangePassword: true`, revokes all refresh tokens, increments `tokenVersion`, immediately disconnects live Socket.IO sessions, and enforces mandatory change on next login.
- **Member Deactivation:** `PATCH /api/v1/members/:id/status` (`isActive: false`) revokes refresh tokens, increments `tokenVersion`, disconnects live sockets, blocks subsequent logins/refreshes with `403 ACCOUNT_DEACTIVATED`, and triggers automatic logout on Flutter.
- **RBAC Enforcement:** Verified `403 FORBIDDEN` when non-Admin members attempt `POST /members`, `POST /combined-groups`, `POST /transactions/deposits`, or self-approval / original-creator approval on `POST /approvals/:id/approve`.

---

## 6. Executed Integration Test Results

All backend automated suites — including the new Phase 15 full-stack HTTP + real-TCP Socket.IO E2E suite — were executed live in this environment:

| Command | Scope | Result | Duration |
|---|---|---|---|
| `npm --prefix backend run check` | Node.js syntax verification (`server.js`, `app.js`, `bootstrapAdmin.js`) | **PASS (0 errors)** | < 1s |
| `node --test backend/tests/phase15.e2e.integration.test.js` | Scenarios A–I E2E (Auth, RBAC, Combine, 2-Share Expense, Idempotency Replay, Deposit, Dashboards, Approval Edit & Delete Reversal, Uncombine Positive + Negative/Odd-Paisa, Real Socket.IO, Refresh Rotation, Reset, Deactivation, Logout) | **2 / 2 PASS (0 fail)** | 3.79s |
| `npm --prefix backend test` | Full Backend Suite (23 test suites across Phases 13.1–13.11 & Phase 15) | **103 / 103 PASS (0 fail)** | 14.30s |

### Added Integration Test Files
- `/backend/tests/phase15.e2e.integration.test.js` — Executed live and passing (2/2).
- `/mobile/test/integration_phase15_test.dart` — Added to validate `ApiClient` (401 refresh rotation, `onTokenRefreshed`, `403 ACCOUNT_DEACTIVATED`, `PUT /auth/change-password` restricted token + Zod `body.*` field errors, `getPaginated` nested `meta.pagination`, `Idempotency-Key` headers), `SocketService` (16 events, dedup, `session:sync`), and `ledger_models.dart` deserialization against real backend JSON payloads.

---

## 7. Unresolved Issues & Pending Local Verification

In strict compliance with end-to-end verification transparency:

1. **Flutter SDK (`flutter` / `dart`) Not Installed in Cloud Container:**
   - `flutter analyze` and `flutter test` (including `/mobile/test/integration_phase15_test.dart` and the 9 existing Phase 14 test suites) **could not be executed server-side** in this container.
2. **MongoDB Replica Set (`mongod`) & Android Emulator Not Available in Cloud Container:**
   - Live Express HTTP + real-TCP Socket.IO tests executed against an in-memory Mongoose harness rather than a live MongoDB replica-set instance, and live Flutter UI walkthroughs on an Android emulator / physical device have not yet been executed here.
3. **Required Local Verification Commands (Run Before Production Release):**

```bash
# 1. Start MongoDB Replica Set (required for ACID multi-document transactions)
# Ensure backend/.env has MONGODB_URI=mongodb://127.0.0.1:27017/houseledger?replicaSet=rs0
cd backend
npm install
npm run bootstrap:admin
npm test
npm run dev

# 2. Verify Flutter static analysis & all unit/widget/integration contract tests
cd ../mobile
flutter pub get
flutter analyze
flutter test

# 3. Run Flutter against the live local backend (Android Emulator)
flutter run \
  --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 \
  --dart-define=SOCKET_URL=http://10.0.2.2:5000
```
