# PHASE 16 — COMPLETE QUALITY ASSURANCE, SECURITY & FINANCIAL TESTING REPORT

**Application:** HouseLedger (Household Management & Shared Expense Tracking)  
**Components Reviewed:** `/backend` (Node.js 22 / Express / Mongoose / JWT / Socket.IO) & `/mobile` (Flutter / Riverpod / GoRouter / Dio)  
**QA Execution Date:** 2026-11-29  
**QA Policy Enforced:** Zero unexecuted tests marked as passed. Every executed pass is backed by real command output; environment-blocked checks are explicitly marked **Not Executed (Environment Blocked)**.

---

## 1. Executive Summary & Environment Scope

| Execution Domain | Status | Evidence |
| --- | --- | --- |
| Backend Syntax Check (`npm --prefix backend run check`) | **PASSED** | Exit code 0 (`server.js`, `app.js`, `bootstrapAdmin.js`) |
| Backend Automated Test Suite (`npm --prefix backend test`) | **PASSED (110/110 across 24 suites)** | 0 failures, 0 skipped, 26.8s total duration |
| Phase 16 Dedicated QA Suite (`backend/tests/phase16.qa_complete.test.js`) | **PASSED (7/7 sections)** | Real Express HTTP + real TCP Socket.IO v4 + security + concurrency + 600-tx benchmark |
| Backend Dependency Audit (`npm --prefix backend audit --omit=dev`) | **EXECUTED (1 High Advisory)** | `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`); see Section 7 |
| Flutter Static Secret & Type Compliance Scan (`grep`) | **PASSED** | 0 hardcoded secrets/tokens/print leaks; 0 raw `Map`/`List` types under `strict-raw-types: true` |
| Flutter Static Analysis (`flutter analyze`) & Widget Tests (`flutter test`) | **NOT EXECUTED (Environment Blocked)** | `flutter` and `dart` binaries are unavailable in this cloud container (`which flutter dart` empty) |
| Live MongoDB Replica-Set Runtime Verification (`mongod --replSet rs0`) | **NOT EXECUTED (Environment Blocked)** | `mongod` binary is unavailable in this cloud container (`which mongod` empty) |

---

## 2. Functional Test Results

### 2.1 Authentication Testing (Section 1) — **EXECUTED & PASSED (Backend HTTP + Socket.IO)**
Executed via `backend/tests/phase16.qa_complete.test.js` (Section 1) and existing suites (`mandatory_password_change.test.js`, `phase13_3.auth_security.test.js`, `phase15.e2e.integration.test.js`):

| Test Case | Execution Status | Result |
| --- | --- | --- |
| Valid login (Admin & Member, Email + Password only) | Executed | **PASS** — Issues access + refresh JWTs, returns user & household profile |
| Invalid login (wrong password / unknown email) | Executed | **PASS** — 401 `INVALID_CREDENTIALS`, no account enumeration |
| Inactive / deactivated member login | Executed | **PASS** — 403 `ACCOUNT_INACTIVE` |
| Mandatory first-login password change | Executed | **PASS** — Login returns `mustChangePassword: true` + restricted `passwordChangeToken` (no access/refresh tokens) |
| Mandatory password change bypass prevention | Executed | **PASS** — Restricted token rejected (401/403) on `/dashboards/household`, `/transactions`, `/transactions/expenses`, `/members`, and Socket.IO handshake |
| Admin password reset -> forced password change | Executed | **PASS** — Invalidates existing sessions, revokes refresh tokens, forces `mustChangePassword: true` on next login |
| Member self-service password change | Executed | **PASS** — Verifies current password, rejects reuse of identical password, updates bcrypt hash |
| Expired JWT rejection | Executed | **PASS** — Expired access token returns 401 `TOKEN_EXPIRED` |
| Logout & refresh token revocation | Executed | **PASS** — Revokes refresh token; subsequent `/auth/refresh` returns 401 |
| Unauthorized route access (no token / malformed token) | Executed | **PASS** — 401 `UNAUTHORIZED` / `INVALID_TOKEN` |
| Admin-only route protection (Member calling Admin endpoints) | Executed | **PASS** — 403 `FORBIDDEN` on `/members` POST, `/transactions/deposits` POST, `/combined-groups` POST, `/household` PATCH, password reset |

### 2.2 Member Management Testing (Section 2) — **EXECUTED & PASSED**
Executed via `backend/tests/phase16.qa_complete.test.js` (Section 2) & `phase13_4.admin_member_management.test.js`:

| Test Case | Execution Status | Result |
| --- | --- | --- |
| Admin creates member with temporary password | Executed | **PASS** — Forces `mustChangePassword: true`; creates audit log |
| Admin updates member information (name, joining date, phone) | Executed | **PASS** — Updates persisted and audited |
| Admin deactivates & reactivates member | Executed | **PASS** — Deactivated member blocked from login/Socket.IO immediately; reactivation restores access |
| Admin resets member password | Executed | **PASS** — Forces mandatory password change on next login |
| Members cannot create accounts / no public registration route | Executed | **PASS** — 403 on `POST /members`; 404 on `/auth/register` & `/auth/signup` |
| Members cannot access Admin-only functions | Executed | **PASS** — 403 enforced across all Admin routes |
| Cross-household email takeover prevention (**Bug #1 regression**) | Executed | **PASS** — Admin A cannot register or link an email belonging to Household B (409 Conflict) |

### 2.3 Combined Member Testing (Section 3, Cases A–M) — **EXECUTED & PASSED**
Executed via `backend/tests/phase16.qa_complete.test.js` (Section 3) & `phase15.e2e.integration.test.js`:

| Case | Scenario | Execution Status | Result |
| --- | --- | --- | --- |
| **A** | Combine two eligible active members | Executed | **PASS** — Active Combined Group created; both members linked; pre-existing balances aggregated |
| **B** | Attempt to combine a member with themselves | Executed | **PASS** — Rejected with 400 validation error |
| **C** | Attempt to combine an already combined member with another group | Executed | **PASS** — Rejected with 409 conflict |
| **D** | Verify combined deposits and balances | Executed | **PASS** — Combined balance = sum of member balances; deposit to Combined Group credits exact total |
| **E** | Verify combined transaction history | Executed | **PASS** — Unified, deduplicated transaction history for both members |
| **F** | Verify original transaction creator and Paid By information | Executed | **PASS** — Original `createdByName` and `paidByName` preserved; never overwritten with group name |
| **G** | Verify both members count as two individual shares in expense splitting | Executed | **PASS** — 4 active members (1 Combined Group of 2 + 2 individuals) split 10,000 paisa into 4 × 2,500 paisa; Combined Group share = 5,000 paisa |
| **H** | Uncombine a group with a positive balance | Executed | **PASS** — Split deterministically 50/50 (e.g., +10,000 → +5,000 / +5,000) |
| **I** | Uncombine a group with a negative balance | Executed | **PASS** — Split deterministically 50/50 preserving exact deficit (e.g., -5,001 → -2,501 / -2,500) |
| **J** | Uncombine a group with zero balance | Executed | **PASS** — Both members receive exactly 0 paisa |
| **K** | Uncombine a group with an odd minor-unit balance | Executed | **PASS** — Remainder 1 paisa deterministically assigned; sum equals original combined balance |
| **L** | Verify no balance duplication or financial loss | Executed | **PASS** — `verifyLedgerReconciliation` confirms 0-paisa discrepancy before and after every combine/uncombine |
| **M** | Verify complete audit history after uncombine | Executed | **PASS** — Combine, uncombine settlement snapshot, and all historical transactions remain intact & auditable |

### 2.4 Approval Workflow Testing (Section 5) — **EXECUTED & PASSED**
Executed via `backend/tests/phase16.qa_complete.test.js` (Section 5) & `phase13_7.approval_workflow.test.js`:

| Test Case | Execution Status | Result |
| --- | --- | --- |
| Requester cannot approve their own request | Executed | **PASS** — 403 `APPROVAL_FORBIDDEN` |
| Original transaction creator cannot approve request | Executed | **PASS** — 403 `APPROVAL_FORBIDDEN` |
| Eligible third-party member can approve / reject | Executed | **PASS** — Succeeds with 200 and updates transaction & balances |
| Only pending requests can be processed | Executed | **PASS** — Re-processing approved/rejected request rejected with 409 |
| Concurrent duplicate approval prevention | Executed | **PASS** — Parallel approval calls serialize under financial lock; only 1 succeeds, second returns 409 |
| Approved edit/delete recalculates balances accurately | Executed | **PASS** — Exact 0-paisa reconciliation after edit and delete approvals |
| Unsplittable expense edit rejected at submission (**Bug #5 regression**) | Executed | **PASS** — `amountPaisa < eligibleMembers.length` rejected immediately with 400 on `POST /transactions/:id/edit-requests` |
| Audit history preserved | Executed | **PASS** — Request submission, decision, and before/after states recorded in `AuditLog` |

### 2.5 UI/UX Testing (Section 8) — **STATIC AUDIT COMPLETED / RUNTIME NOT EXECUTED (Environment Blocked)**

| Area | Verification Method | Status | Findings |
| --- | --- | --- | --- |
| Android screen sizes (360×640, 412×915, 840×1180) | Code audit (`responsive.dart`, `app_router.dart`) + new test `mobile/test/qa_ui_ux_phase16_test.dart` | **Not Executed (Environment Blocked)** | Uses `WindowSizeClass` (`Compact` → `NavigationBar`, `Medium/Expanded` → `NavigationRail`), `ResponsiveContentContainer` width caps, `SingleChildScrollView` |
| Navigation & Admin-only route protection | Code audit (`app_router.dart`) + `profile_admin_navigation_phase14_7_test.dart` | **Not Executed (Environment Blocked)** | `GoRouter.redirect` gates unauthenticated, `passwordChangeRequired`, and all Admin routes (`/admin`, `/admin/*`, `/members/add`, `/deposits/add`, `/settings/household`, `/members/:id/edit`) |
| Mandatory password change navigation lock | Code audit (`mandatory_change_password_screen.dart`, `app_router.dart`) | **Not Executed (Environment Blocked)** | Enforced by both `PopScope(canPop: false)` and `GoRouter.redirect` locking to `/mandatory-change-password` |
| Forms & validation | Code audit (`login_screen.dart`, `add_expense_screen.dart`, `add_deposit_screen.dart`, `app_text_fields.dart`) | **Not Executed (Environment Blocked)** | `AppAmountField` restricts to `^\d*\.?\d{0,2}`; client validation matches backend Zod schemas |
| Loading, empty & error states | Code audit (`app_feedback_views.dart`, `main.dart`) | **Not Executed (Environment Blocked)** | `LoadingStateView`, `DashboardSkeletonView`, `EmptyStateView`, `ErrorStateView` with retry callback; splash gate in `main.dart` prevents dashboard flash |
| Accessibility & readability | Code audit (`app_buttons.dart`, `app_theme.dart`, `app_text_fields.dart`) | **Not Executed (Environment Blocked)** | Buttons enforce `>= 48dp` (`AppSpacing.minTouchTarget` / `primaryButtonHeight: 50dp`), password toggles include tooltips, labels ellipsize cleanly |
| Combined Group screens | Code audit (`combined_group_dashboard_screen.dart`, `combined_members_admin_screen.dart`) | **Not Executed (Environment Blocked)** | Displays backend-authoritative combined balance/deposits/expense shares, active/uncombined status pills, and original creator/paid-by attribution |
| Dart `strict-raw-types` static analysis compliance | Static scan (`grep`) across `mobile/lib` & `mobile/test` (**Bug #6 fixed**) | **Static Check Passed** (`flutter analyze` Not Executed) | Fixed 84 raw `Map` casts/checks in 3 files; 0 remaining raw `Map`/`List` occurrences |

---

## 3. Financial Calculation Test Results (Section 4) — **EXECUTED & PASSED**

Executed via `backend/tests/phase16.qa_complete.test.js` (Sections 3 & 4), `phase13_6.financial_engine.test.js`, and `m4_m7_m8.financial_governance.test.js`:

| Financial Invariant | Execution Status | Verified Outcome |
| --- | --- | --- |
| `Member balance = deposits − expense shares` | Executed | **PASS** — Verified across deposits, expenses, edits, deletes, and uncombines |
| `Household balance = Σ(member balances)` | Executed | **PASS** — `reconciliation.isBalanced === true`, `discrepancyPaisa === 0` at every checkpoint |
| Equal expense division among eligible active members | Executed | **PASS** — Integer minor-unit (paisa) arithmetic; zero floating-point math |
| Combined members contribute 2 individual shares | Executed | **PASS** — Both members receive separate immutable share entries in `tx.shares` |
| `Paid By` does NOT create automatic balance credit | Executed | **PASS** — Verified payer's balance only decreases by their own equal share (0 reimbursement credit) |
| Deposits increase exact target member / combined group balance | Executed | **PASS** — Individual and Combined Group deposits verified |
| Negative balances supported without restricting actions | Executed | **PASS** — Members with negative balances can still submit expenses, requests, and approvals |
| Monthly carry-forward (`Opening + Month Deposits − Month Expenses = Closing`) | Executed | **PASS** — Multi-month carry-forward verified across consecutive `YYYY-MM` periods |
| New members do NOT share historical expenses prior to `joiningDate` | Executed | **PASS** — Expenses dated before new member's `joiningDate` exclude that member |
| Historical expense snapshots remain immutable | Executed | **PASS** — Adding/deactivating members later does not mutate existing `tx.eligibleMemberIds` or `tx.shares` |
| Minor-unit rounding is deterministic | Executed | **PASS** — `10001 / 3` consistently distributes `[3334, 3334, 3333]` sorted deterministically by member ID |
| `Σ(expense shares) === original expense amountPaisa` | Executed | **PASS** — Verified for even splits, prime/odd amounts, and post-edit recalculations |

---

## 4. Security Test Results (Section 6) — **EXECUTED & PASSED (with 1 Dependency Advisory Noted)**

Executed via `backend/tests/phase16.qa_complete.test.js` (Section 6), `phase13_3.auth_security.test.js`, `phase13_9.realtime_socket.test.js`, `npm audit`, and Flutter static security scan:

| Security Control | Execution Status | Result |
| --- | --- | --- |
| Passwords hashed with bcrypt (`>= 10` rounds), never stored in plaintext | Executed | **PASS** — Verified `$2a$`/`$2b$` bcrypt hash in storage; never returned in API responses |
| JWT signature, expiry, and token-type validation (access vs refresh vs restricted) | Executed | **PASS** — Cross-token misuse (using refresh or restricted token as access token) blocked |
| No hardcoded secrets, API keys, JWT secrets, or debug credential prints in Flutter | Executed (Static Scan) | **PASS** — `grep` scan across `mobile/lib` confirmed 0 hardcoded secrets and 0 `print`/`debugPrint` credential leaks; tokens stored in `FlutterSecureStorage` |
| Admin-only endpoints protected server-side (RBAC) | Executed | **PASS** — All Admin endpoints enforce `requireRole(ROLES.ADMIN)` |
| Members cannot modify their own or peers' roles/permissions | Executed | **PASS** — Profile update validator rejects/strips `role`, `status`, `isActive`; member update is Admin-only |
| Cross-household data & account isolation | Executed | **PASS** — Household A cannot read/mutate Household B transactions, members, approvals, dashboards, or hijack Household B user emails (**Bug #1 fixed**) |
| Socket.IO rooms authenticated & isolated | Executed | **PASS** — Real TCP WebSocket handshake rejects missing/invalid/restricted/inactive tokens; client room spoofing ignored; cross-household events never leak |
| Admin-only `inviteCode` stripped from household-wide Socket.IO events (**Bug #2 fixed**) | Executed | **PASS** — Non-Admin connected sockets receive `household:updated` without `inviteCode` |
| Sensitive data redacted from Pino logs & API responses (**Bug #3 fixed**) | Executed | **PASS** — Verified `password`, `initialPassword`, `temporaryPassword`, `passwordHash`, `accessToken`, `refreshToken`, `refreshTokens`, `authorization`, and `set-cookie` serialize as `[REDACTED]` |
| Strict input validation prevents invalid financial records | Executed | **PASS** — Negative/zero amounts, non-integer paisa, invalid dates, unknown IDs, and unsplittable edit amounts (**Bug #5 fixed**) rejected with 400 |
| Production dependency vulnerability audit (`npm audit --omit=dev`) | Executed | **WARNING (1 High)** — `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`); mitigated by Express `100kb` JSON body limit (see Section 7) |

---

## 5. Performance & Reliability Test Results (Section 7) — **EXECUTED & PASSED**

Executed via `backend/tests/phase16.qa_complete.test.js` (Section 7):

| Benchmark / Reliability Test | Dataset / Load | Budget | Measured Result | Status |
| --- | --- | --- | --- | --- |
| Main Household Dashboard aggregation (`GET /api/v1/dashboards/household?yearMonth=2026-03`) | 600 transactions across 6 months + 4 members | `< 1500 ms` | **20.29 ms** (25.67 ms cold) | **PASS** |
| Paginated & filtered Transaction History search (`GET /api/v1/transactions?page=1&limit=25&search=Groceries&type=EXPENSE`) | 600 transactions (`total >= 200`, `hasNextPage: true`) | `< 1000 ms` | **21.18 ms** (61.57 ms cold) | **PASS** |
| Simultaneous Deposit submissions | 10 concurrent `POST /transactions/deposits` via `Promise.all` | 0 lost updates, 0-paisa drift | **10/10 HTTP 201**, exact balances reconciled | **PASS** |
| Simultaneous Expense submissions | 10 concurrent `POST /transactions/expenses` via `Promise.all` | 0 lost updates, 0-paisa drift | **10/10 HTTP 201**, exact balances reconciled | **PASS** |
| Concurrent Duplicate Approval race condition | 2 parallel `POST /approvals/:id/approve` calls | Exactly 1 approval applied | **1 HTTP 200, 1 HTTP 409**, single recalculation | **PASS** |
| Socket.IO disconnection, reconnection & session resync | Real TCP WebSocket drop + reconnect + `session:resync` ack | `ok: true, refreshRequired: true` | Verified cleanly | **PASS** |
| Database connectivity failure handling (**Bug #4 fixed**) | Simulated `MongoServerSelectionError` with internal URI | Clean 503, zero URI/stack leak | **HTTP 503 `DATABASE_UNAVAILABLE`**, no `mongodb://` or stack exposed | **PASS** |

*Note on Benchmark Scope:* Latency numbers above were measured against the Express + Mongoose service pipeline using the in-memory Mongoose store (no disk/network RTT to `mongod`). Real-world MongoDB replica-set latency with production indexes should be re-measured locally once `mongod` is running.

---

## 6. Fixed Issues List (Section 9)

All 6 defects discovered during Phase 16 QA were fixed cleanly without altering approved product features, and verified with regression tests:

### Issue #1 — Cross-Household Account Hijacking via `createHouseholdMember` (Severity: **Critical / Security**)
- **Problem:** In `backend/src/services/household.service.js`, when an Admin called `POST /api/v1/members` with an email address already belonging to a user in a *different* household, the service linked that existing `User` document into the Admin's household. Once linked, the attacker Admin could invoke Admin Password Reset or Deactivate on that membership, impacting the victim's global `User` account in their original household.
- **Root Cause:** `createHouseholdMember` only threw `ConflictError` if an `existingMembership` existed in the *same* household, falling through to attach the existing `User` record across tenants.
- **Fix:** Updated `backend/src/services/household.service.js` (`lines 105–110`) to unconditionally reject linking any existing email account across households with `ConflictError('An account with this email already exists')`.
- **Regression Test:** `backend/tests/phase16.qa_complete.test.js` (Section 2 & Section 6).
- **Result:** **FIXED & VERIFIED (PASS)**.

### Issue #2 — Admin-Only `inviteCode` Broadcast to All Household Members over Socket.IO (Severity: **High / Security**)
- **Problem:** In `backend/src/services/household.service.js`, `updateHouseholdSettings` emitted `SOCKET_EVENTS.HOUSEHOLD_UPDATED` with the entire `result.household` object — including the Admin-only `inviteCode` — to the household-wide Socket.IO room, leaking the invite code to non-Admin members connected in real time.
- **Root Cause:** `result.household` contained `inviteCode` for the Admin REST response and was passed directly into `emitHouseholdEvent`.
- **Fix:** Destructured and stripped `inviteCode` before broadcasting `SOCKET_EVENTS.HOUSEHOLD_UPDATED` (`backend/src/services/household.service.js`, `lines 640–646`), while continuing to return `inviteCode` in the Admin REST response.
- **Regression Test:** `backend/tests/phase16.qa_complete.test.js` (Section 6 — real TCP Socket.IO client logged in as non-Admin asserts `inviteCode === undefined` on `household:updated`).
- **Result:** **FIXED & VERIFIED (PASS)**.

### Issue #3 — Incomplete Pino Log Redaction for Sensitive Auth Fields (Severity: **Medium / Security**)
- **Problem:** `backend/src/config/logger.js` redacted `*.password` and `*.temporaryPassword`, but omitted `*.initialPassword`, `*.refreshTokens`, `res.headers["set-cookie"]`, and deeply nested `req.body.*` / `*.*.*` credential paths.
- **Root Cause:** Redaction path list only covered top-level 1-hop wildcard fields.
- **Fix:** Expanded `redact.paths` in `backend/src/config/logger.js` (`lines 13–46`) to explicitly redact `initialPassword`, `refreshTokens`, `res.headers["set-cookie"]`, `req.body.*` credential fields, and 2-hop `*.*.*` nested credential fields.
- **Regression Test:** `backend/tests/phase16.qa_complete.test.js` (Section 6 — captures live Pino JSON output stream and asserts zero plaintext secrets appear).
- **Result:** **FIXED & VERIFIED (PASS)**.

### Issue #4 — MongoDB Availability Errors Returned 500 `INTERNAL_ERROR` Instead of 503 `DATABASE_UNAVAILABLE` (Severity: **Medium / Reliability**)
- **Problem:** In `backend/src/middleware/errorHandler.js`, database outage errors (`MongoNetworkError`, `MongoServerSelectionError`, `MongooseServerSelectionError`, `MongoTopologyClosedError`, `MongoNotPrimaryError`, `MongoNetworkTimeoutError`) fell through to generic HTTP 500 `INTERNAL_ERROR`, preventing clients from distinguishing transient DB outages for graceful retry UX.
- **Root Cause:** `normalizeError` lacked explicit normalization for MongoDB/Mongoose connectivity error classes.
- **Fix:** Added explicit MongoDB/Mongoose outage normalization in `backend/src/middleware/errorHandler.js` (`lines 50–68`) returning clean HTTP `503` with code `DATABASE_UNAVAILABLE` and safe message without exposing internal connection strings or stack traces.
- **Regression Test:** `backend/tests/phase16.qa_complete.test.js` (Section 7 — simulates `MongoServerSelectionError` containing an internal `mongodb://` URI and verifies HTTP 503 `DATABASE_UNAVAILABLE` with zero leakage).
- **Result:** **FIXED & VERIFIED (PASS)**.

### Issue #5 — Expense Edit Approval Requests Accepted Unsplittable Amounts (`amountPaisa < eligibleMembers.length`) (Severity: **Medium / Financial Integrity**)
- **Problem:** In `backend/src/services/approval.service.js`, `submitEditRequest` only validated eligible members when `effectiveDate` changed, and did not validate proposed `amountPaisa` against `recalculateTransactionSharesForCorrection`. A member could submit an edit request reducing an expense to e.g. `2 paisa` across `4 eligible members`, creating a stuck `PENDING` request that later failed with 400 when a peer attempted to approve it.
- **Root Cause:** Pre-validation in `submitEditRequest` checked `getEligibleMembersForDate` only on date changes instead of invoking `recalculateTransactionSharesForCorrection` for both date and amount modifications.
- **Fix:** Updated `backend/src/services/approval.service.js` (`lines 92–105`) to run `recalculateTransactionSharesForCorrection` whenever `effectiveDate` or `amountPaisa` changes on an `EXPENSE` edit request, rejecting unsplittable amounts immediately at submission time with HTTP 400; removed unused `getEligibleMembersForDate` import.
- **Regression Test:** `backend/tests/phase16.qa_complete.test.js` (Section 5 — verifies `amountPaisa: 2` across 4 eligible members returns HTTP 400 immediately on edit request submission).
- **Result:** **FIXED & VERIFIED (PASS)**.

### Issue #6 — 84 Raw `Map` Casts/Checks Violating `strict-raw-types: true` in Flutter Analysis (Severity: **Medium / Build & Code Quality**)
- **Problem:** `mobile/analysis_options.yaml` enables `strict-raw-types: true`, but 84 occurrences of raw `as Map` / `is Map` (without type arguments `<dynamic, dynamic>`) existed across `auth_repository.dart`, `houseledger_repository.dart`, and `ledger_models.dart`, which would fail strict `flutter analyze`.
- **Root Cause:** JSON response decoding helpers used untyped `Map` instead of `Map<dynamic, dynamic>`.
- **Fix:** Parameterized all 84 occurrences to `Map<dynamic, dynamic>` across:
  - `mobile/lib/features/auth/auth_repository.dart`
  - `mobile/lib/features/shared/repositories/houseledger_repository.dart`
  - `mobile/lib/features/shared/models/ledger_models.dart`
- **Verification:** `grep -rnE "as Map([^<]|$)|is Map([^<]|$)|as List([^<]|$)|is List([^<]|$)" mobile/lib mobile/test` confirmed `ZERO_RAW_TYPES`. (`flutter analyze` remains pending local SDK execution.)
- **Result:** **FIXED (Static Scan Verified; Local `flutter analyze` Pending)**.

---

## 7. Remaining Known Issues & Environment Blockers

1. **Flutter Runtime & Static Analyzer Not Executed in Container (Environment Blocker):**
   - `flutter` and `dart` SDKs are not installed in this cloud container.
   - **Action Required Locally:** Run:
     ```bash
     cd mobile
     flutter pub get
     flutter analyze
     flutter test
     ```
     This will execute all 11 Flutter test files (including the newly added `mobile/test/qa_ui_ux_phase16_test.dart` covering Section 8 Android viewports, 1.3× font scaling, and 48dp touch targets) and confirm zero analyzer warnings.

2. **Live MongoDB Replica-Set Integration Not Executed in Container (Environment Blocker):**
   - `mongod` is not installed in this cloud container; all 110 backend tests ran with real Express HTTP, real bcrypt/JWT, real financial locking, and real TCP Socket.IO v4 against an in-memory Mongoose store.
   - **Action Required Locally:** Start a single-node MongoDB replica set (`rs0`), run `npm --prefix backend run bootstrap:admin`, start `npm --prefix backend start`, and perform the end-to-end smoke check against the running Flutter app on an Android emulator/device (see `LOCAL_VERIFICATION_REPORT_PHASE15.md` for exact steps).

3. **Backend Production Dependency Advisory (`zod <4.6.6` — `GHSA-mrhx-c7xc-m3w5`, Severity: High):**
   - `npm --prefix backend audit --omit=dev` flagged `zod@3.24.2` for potential memory exhaustion when validating oversized constrained collections; the fix requires upgrading to `zod@4.6.7` (a breaking major version upgrade).
   - **Current Mitigation:** Express strictly enforces a `100kb` JSON request body limit (`express.json({ limit: '100kb' })`), all endpoints are rate-limited (`express-rate-limit`), and no HouseLedger schema accepts unbounded large collections.
   - **Recommended Follow-up:** Schedule a dedicated Zod v3 → v4 migration before public production launch to achieve zero high-severity `npm audit` findings.

---

## 8. Release Readiness Recommendation

**Recommendation: CONDITIONAL GO — READY FOR LOCAL DEVICE & STAGING VERIFICATION (HOLD PRODUCTION RELEASE UNTIL LOCAL GATE PASSES)**

- **Backend Core, Security & Financial Integrity:** **PRODUCTION-GRADE.** All 110/110 automated backend tests pass (0 failures), including comprehensive Phase 16 coverage of Auth, RBAC, Combined Members A–M, deterministic minor-unit financial math, peer approval governance, 20-way concurrency with 0-paisa drift, Socket.IO real-time auth/isolation/reconnect, and all 5 backend bug fixes.
- **Required Pre-Release Gate (Local Machine with Flutter SDK + MongoDB Replica Set):**
  1. Pass `cd mobile && flutter analyze && flutter test` (all 11 test suites, 0 errors/warnings).
  2. Verify live `mongod --replSet rs0` transactional writes (`runInTransaction`), unique index enforcement, and real Android emulator/device UI verification across compact phone and tablet layouts.
  3. Plan Zod v4 upgrade (`npm audit`) before public production deployment.
