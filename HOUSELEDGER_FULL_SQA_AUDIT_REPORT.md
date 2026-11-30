# HOUSELEDGER — FULL APPLICATION QUALITY ASSURANCE AUDIT REPORT

**Audit Date:** 2026-11-29  
**Auditor Role:** Senior Software Quality Assurance (SQA) Lead  
**Audit Mode:** STRICT AUDIT-ONLY (Zero source code, database, migration, or deployment modifications performed)  
**Scope:** End-to-End Application Audit — Node.js/Express/MongoDB/Socket.IO Backend, Flutter/Dart Mobile Application, Expense Payer Credit & Combined Member Balance Fix, Production Data Migration Readiness, Security, Performance, CI/CD, and Render vs. Vercel Deployment Architecture  

---

## 1. Executive Summary

An independent, full-stack SQA audit of **HouseLedger** was executed following the Expense Payer Credit & Combined Member Balance bug fix.

### Overall Release Verdict: **`NOT APPROVED FOR PRODUCTION`**

### Key Audit Outcomes
- **Core Financial Calculation Engine (Backend):** Independently verified and **mathematically sound**. All integer-paisa calculations for normal expenses (`+Amount` payer credit minus equal share), Combined Group payer credits (`+Amount` applied once to the group, `-2` individual shares deducted), uncombine 50/50 settlements (positive, negative, zero, odd-paisa), peer-approved edits, soft-reversals, and monthly carry-forward continuity reconcile to **0-paisa drift**.
- **Backend Automated Verification (Executed):** `npm --prefix backend run check` passed (`5/5` entry scripts), and the full Node.js automated suite passed **`129/129` tests across `26` suites** (`0` failed, `0` skipped, duration `18.25s`), including all **`15/15`** new Expense Payer Credit regression scenarios.
- **Critical Release Blockers Discovered (`14` Total Defects: `3 Critical`, `3 High`, `6 Medium`, `2 Low`):**
  1. **Production Deployment Split-Brain (Render vs. Vercel — `BUG-001`, CRITICAL):** The production deployment was partially shifted to Vercel Serverless (`https://house-ledger-weld.vercel.app`), which **permanently breaks Socket.IO real-time sync, forced session revocation, per-household write serialization locks, and distributed rate limiting**, directly contradicting the Phase 17 Render architecture (`render.yaml`, `Dockerfile`).
  2. **Broken Android CI/CD Release Pipeline (`BUG-002`, CRITICAL):** GitHub Actions fails `assembleRelease` with 3 AGP 9.0 script compilation errors, destructively overwrites `mobile/android/app/build.gradle.kts` via `flutter create` (stripping release minification and signing), and suppresses Flutter test/lint failures using `continue-on-error: true`.
  3. **Missing Production Data Migration Script & Cross-Screen Balance Mismatch (`BUG-003`, CRITICAL):** No production migration script or CLI/admin reconciliation entrypoint exists to backfill `payerCreditPaisa`/`payerCombinedGroupId` or re-materialize `Membership` balance caches on existing production households. Until reconciled, `/members` and `/auth/*` endpoints serve **stale pre-fix balances** while dashboards serve **new payer-credit balances**.
  4. **Mongoose Strict Schema Data Stripping (`BUG-004`, HIGH):** `ApprovalRequest.model.js` omits `payerCreditPaisa` and `payerCombinedGroupId` from `transactionSnapshotSchema`, causing MongoDB to silently strip both fields from `originalSnapshot` on save (masked by mocked backend unit tests).
  5. **Production Socket.IO CORS Wildcard Reflection (`BUG-005`, HIGH):** When `CORS_ORIGINS`/`CLIENT_URL` are unset in production, Socket.IO falls back to `origin: true` with `credentials: true`.
  6. **Broken Flutter Widget Test & Unexecuted Mobile Test Gate (`BUG-006`, HIGH):** Static inspection uncovered a guaranteed failing assertion in `mobile/test/transactions_approvals_phase14_6_test.dart:797` (`Locked Equal-Share Snapshot` was renamed to `Expense Payer Credit & Equal Shares`). Furthermore, because neither Flutter/Dart SDK nor `mongod` is installed in this audit container, all **89 Flutter tests**, Android APK compilation, and live MongoDB Atlas/cloud E2E verification remain **unexecuted/blocked**.

---

## 2. Application Coverage

### 2.1 Audited Architecture & Components
| Layer | Inspected Scope | Audit Method |
|---|---|---|
| **Backend Core & Config** | `app.js`, `server.js`, `api/index.js`, `config/env.js`, `config/database.js`, `config/logger.js`, `vercel.json`, `Dockerfile`, `render.yaml` | Static review + syntax verification (`npm run check`) |
| **MongoDB Models & Schemas** | `User`, `Household`, `Membership`, `CombinedGroup`, `Transaction`, `ApprovalRequest`, `AuditLog`, `Notification` | Static schema validation + Mongoose unit tests |
| **Financial Calculation Engine** | `financialEngine.service.js`, `transaction.service.js`, `combinedGroup.service.js`, `approval.service.js` | Independent mathematical reconciliation + live test execution |
| **Auth, RBAC & Governance** | `auth.service.js`, `token.service.js`, `auth.middleware.js`, `approval.middleware.js`, `rateLimiter.js`, `errorHandler.js`, `auth.controller.js` | Static security audit + automated auth/RBAC/governance tests |
| **Routes & Validators** | `auth`, `household`, `combinedGroup`, `transaction`, `approval`, `dashboard`, `notification`, `auditLog` routes + Zod schemas | Route/validator review + Supertest HTTP integration suite |
| **Real-Time Socket.IO** | `socketManager.js`, `socketEvents.js`, Flutter `socket_service.dart`, `app_providers.dart` | Static audit + loopback Socket.IO integration tests |
| **Flutter Mobile App** | `app_config.dart`, `api_client.dart`, `api_endpoints.dart`, `ledger_models.dart`, `houseledger_repository.dart`, `main_dashboard_screen.dart`, `dashboard_widgets.dart`, `combined_group_dashboard_screen.dart`, `individual_member_dashboard_screen.dart`, `add_expense_screen.dart`, `transaction_screens.dart`, `transaction_details_screen.dart`, `approval_screens.dart`, `approval_request_form_screens.dart`, `monthly_summary_screen.dart`, Android Gradle/Manifest/Network Security | Static code audit + contract cross-checking against backend APIs (Flutter CLI not available) |
| **Ops, Scripts & CI/CD** | `bootstrapAdmin.js`, `verifyIndexes.js`, `backup-mongodb.sh`, `restore-mongodb.sh`, `.github/workflows/build-flutter-apk.yml`, `PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md`, `docs/02_BACKEND_DEPLOYMENT_GUIDE.md` | Static audit + live production/CI log screenshots review |

### 2.2 Deployment Consistency Check (Render vs. Vercel)

**User Question:** *The latest report mentions Vercel for deployment, while Phase 17 production configuration includes Render deployment through `render.yaml`. What is the intended production hosting provider?*

**Evidence Collected:**
| Artifact | Hosting Provider Configured | Key Details |
|---|---|---|
| `/render.yaml` | **Render (Docker Web Service)** | `dockerContext: ./backend`, `healthCheckPath: /health/ready`, persistent Node container running `src/server.js` |
| `/backend/Dockerfile` | **Render / Container** | Multi-stage Node 20 Alpine container starting `node src/server.js` with persistent HTTP + Socket.IO server |
| `/docs/02_BACKEND_DEPLOYMENT_GUIDE.md` | **Render + MongoDB Atlas** | Explicit architecture note recommending Render Web Service specifically for persistent Socket.IO WebSockets |
| `/PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md` | **Render + MongoDB Atlas** | Production readiness checklist tied to Render Blueprint (`render.yaml`) and MongoDB Atlas M0/M10 |
| `/backend/vercel.json` & `/backend/api/index.js` | **Vercel Serverless** | Routes all traffic to serverless handler `api/index.js` calling `createApp(config)` **without `initSocketServer()`** |
| `/mobile/lib/core/config/app_config.dart:39,67-69,81-83` | **Vercel (`https://house-ledger-weld.vercel.app`)** | Hardcodes Vercel URL for both `apiBaseUrl` and `socketUrl`, defaulting `APP_ENV` to `'production'` |
| `/.github/workflows/build-flutter-apk.yml:62-63` | **Vercel (`https://house-ledger-weld.vercel.app`)** | Passes `--dart-define=API_BASE_URL=https://house-ledger-weld.vercel.app/api/v1` and `SOCKET_URL=https://house-ledger-weld.vercel.app` |
| Live User Logs (`image_d89468a8.png`, `image_4d9afc60.png`, `image_93c922c6.png`) | **Vercel (`house-ledger-weld.vercel.app`)** | Commit `b10a749 ("chore: migrate infrastructure to Vercel")` pushed; production API is currently deployed on Vercel |

**Authoritative SQA Conclusion:**
- **Originally Engineered & Architecturally Required Provider:** **Render (Persistent Docker Web Service) + MongoDB Atlas**. HouseLedger's real-time synchronization (`Socket.IO` with forced WebSocket transport), forced session revocation (`session:revoked` on deactivation/password reset), in-memory per-household financial write mutex (`householdLockQueues`), and in-memory rate limiting (`express-rate-limit`) **fundamentally require a persistent stateful Node.js server**.
- **Current Deployed Reality:** The repository was later half-migrated to **Vercel Serverless** without replacing Socket.IO (e.g., with Pusher/Ably/SSE), distributed locking (e.g., MongoDB/Redis locks), or distributed rate-limiting (e.g., Redis). As a result, **Vercel cannot support HouseLedger's approved architecture as currently implemented**, and the codebase is in an inconsistent split-brain state. **Recommendation:** Standardize production backend hosting on **Render (Docker Web Service via `render.yaml`) + MongoDB Atlas**, update `app_config.dart` and `.github/workflows/build-flutter-apk.yml` to the Render HTTPS URL, and remove unused Vercel serverless entrypoints (`backend/vercel.json`, `backend/api/index.js`) — OR formally re-architect real-time sync, locking, and rate-limiting before ever using Vercel.

---

## 3. Test Execution Summary

### 3.1 Environment Capabilities
- **Available:** `node v22.23.4`, `npm 10.9.9`, `openjdk 21.0.13`
- **Unavailable (Causing Blocked/Unexecuted Categories):** `flutter` CLI (not installed), `dart` SDK (not installed), `mongod` / live MongoDB Atlas credentials (not available in container), Android SDK / emulator.

### 3.2 Overall Test Execution Matrix
| Test Category | Total | Passed | Failed | Blocked | Not Executed | Pass % (Executed) | Pass % (Total) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Backend Syntax Validation (`npm run check`) | 5 | 5 | 0 | 0 | 0 | 100.0% | 100.0% |
| Backend Automated Suite (`node --test`, 26 suites / 19 files) | 129 | 129 | 0 | 0 | 0 | 100.0% | 100.0% |
| Backend Dependency Security Audit (`npm audit`) | 1 | 0 | 1 | 0 | 0 | 0.0% | 0.0% |
| Independent Financial Formula Verification (Desk + Engine Audit) | 12 | 12 | 0 | 0 | 0 | 100.0% | 100.0% |
| Flutter Automated Unit & Widget Tests (11 files) | 89 | 0 | 0 | 89 | 0 | N/A | 0.0% |
| Flutter Static Analysis (`flutter analyze`) | 1 | 0 | 0 | 1 | 0 | N/A | 0.0% |
| Android Release APK Build (`assembleRelease` / CI) | 1 | 0 | 1* | 0 | 0 | 0.0% | 0.0% |
| Live MongoDB Atlas + Real Mongoose Transaction & E2E Tests | 10 | 0 | 0 | 10 | 0 | N/A | 0.0% |
| **TOTAL** | **248** | **146** | **2** | **100** | **0** | **98.6%** | **58.9%** |

*\*Android Release APK failure is evidenced directly by the user's GitHub Actions build log (`assembleRelease` exit code 1 with 3 AGP 9.0 script compilation errors on `mobile/android/app/build.gradle.kts`).*  
*Note: Static code inspection of Flutter files is **never** counted as executed Flutter testing.*

### 3.3 Freshly Executed Backend Test Command Output
- Command: `npm --prefix backend run check` → **PASS** (exit code `0`: `src/server.js`, `src/app.js`, `src/scripts/bootstrapAdmin.js`, `scripts/verifyIndexes.js`, `api/index.js`).
- Command: `node --test --test-reporter=spec backend/tests/*.test.js` → **PASS** (`tests 129`, `suites 26`, `pass 129`, `fail 0`, `cancelled 0`, `skipped 0`, `duration_ms 18250.13`).
- Command: `npm --prefix backend audit --json` → **FAIL (1 HIGH)**: `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`, CVSS 7.5).

---

## 4. Feature-wise Test Results

### Module A: Authentication & Account Security
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Admin & Member Login / Invalid Credentials / Inactive Account Rejection | Automated (Backend) | PASS | `phase13_3.auth_security.test.js`, `m2_m3.models_auth.test.js` |
| Mandatory First-Login Password Change & Post-Admin-Reset Lockout | Automated (Backend) | PASS | `mandatory_password_change.test.js`, `phase13_3.auth_security.test.js` |
| Restricted Password-Change Token Blocked on Business Endpoints | Automated (Backend) | PASS | `auth.middleware.js` rejects `purpose: 'PASSWORD_CHANGE'` on protected routes |
| JWT Access/Refresh Rotation & Reuse Detection | Automated (Backend) | PASS | `token.service.js`, `auth.service.js` |
| Single-Device Logout & Self-Password-Change Immediate Revocation | Static + Automated | **FAIL** | **`BUG-008`**: Single-device logout keeps 15m access token valid; neither logout nor password change disconnects active sockets |
| Auth Payload Balance Contract (`/auth/login`, `/auth/me`, `/auth/refresh`) | Static Audit | **FAIL** | **`BUG-009`**, **`BUG-003`**: Missing `totalExpensePayerCreditPaisa` & `netSettlementTransferPaisa`; stale cached balances if unmigrated |
| Flutter Auth Screens & Mandatory Password Flow | Blocked | BLOCKED | `auth_phase14_2_test.dart` (12 tests), `mandatory_password_change_test.dart` (1 test) not executed |

### Module B: Role-Based Access Control (RBAC) & Household Isolation
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Admin-only endpoints (Create Member, Deposit, Combine/Uncombine, Reset Password, Audit Logs) | Automated (Backend) | PASS | `m5_m6.routes_security.test.js`, `phase13_4`, `phase13_5`, `phase13_7` |
| Cross-Household Data Isolation (IDOR checks) | Automated (Backend) | PASS | `householdId` scoped on all MongoDB queries & socket rooms |
| Member Deactivation / Reactivation & Historical Eligibility | Static + Automated | **FAIL** | **`BUG-011`**: Reactivation clears `deactivatedDate = ''`, erasing historical inactive interval |

### Module C: Expense Entry & Expense Payer Credit
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Normal 4-member Expense (`+4000` payer credit, `-1000` each) | Automated + Desk Audit | PASS | `expense_payer_credit.regression.test.js` (15/15 PASS) |
| Created By vs Paid By Separation (Creator gets 0 credit if not Paid By) | Automated + Desk Audit | PASS | `transaction.service.js:228-266` |
| Combined Group Payer Credit (`+4000` once to group, `-2000` shares = `+2000` net) | Automated + Desk Audit | PASS | `financialEngine.service.js:140-180` |
| Equal Split & Deterministic Odd-Paisa Rounding (Zero Drift) | Automated + Desk Audit | PASS | `distributeExpenseShares` sorted deterministically by `memberId` |
| Eligibility Validation of `paidByMemberId` (Inactive / Post-Date Member) | Static Audit | **FAIL** | **`BUG-007`**: Inactive or future-joined member can be selected as `paidByMemberId` (receives credit with 0 share) |
| Duplicate Submit Prevention (`Idempotency-Key`) | Automated (Backend) | PASS | `Transaction.model.js` unique sparse index + service guard |
| Flutter Add Expense Screen & Payer Credit Copy | Static + Blocked | BLOCKED | Static review clean; `financial_entry_phase14_5_test.dart` (7 tests) unexecuted |

### Module D: Deposits & Accounting Separation
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Admin-only Deposit Creation & Negative-to-Positive Recovery | Automated (Backend) | PASS | `phase13_7.transactions.test.js` |
| Strict Separation of Admin Deposits vs Expense Payer Credits | Automated + Desk Audit | PASS | `totalDepositsPaisa` excludes expenses; `totalExpensePayerCreditPaisa` tracks expenses separately |
| Deposit to Member Inside Active Combined Group | Automated (Backend) | PASS | Credits individual ledger & bubbles once to group balance |
| Flutter Add Deposit Screen | Blocked | BLOCKED | `financial_entry_phase14_5_test.dart` unexecuted |

### Module E: Combined Members & Uncombine (50/50 Settlement)
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Exactly-2-Member Rule, No Multi-Group Overlap, Same Household | Automated (Backend) | PASS | `phase13_5.combined_groups.test.js` |
| Combined Group Counts as 2 Individual Shares on Expenses | Automated (Backend) | PASS | `expense_payer_credit.regression.test.js` |
| Uncombine Preview & 50/50 Split (Positive, Negative, Zero, Odd Paisa) | Automated + Desk Audit | PASS | `combinedGroup.service.js` creates immutable `BALANCE_TRANSFER` |
| Historical Deduplication After Uncombine | Automated (Backend) | PASS | `phase13_5`, `expense_payer_credit.regression.test.js` |
| Flutter Combined Group Admin & Dashboard Screens | Blocked | BLOCKED | `members_combined_phase14_4_test.dart` (10 tests) unexecuted |

### Module F: Peer Approval Governance (Edit & Delete Requests)
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Requester & Original Creator Blocked From Self-Approval/Rejection | Automated (Backend) | PASS | `approval.middleware.js`, `approval.service.js` |
| Single-Processing Guard & Concurrent Double-Approval Prevention | Automated (Backend) | PASS | Atomic `PENDING` transition + household lock |
| Approved Edit (Amount / Date / Paid By Normal ↔ Combined Group) | Automated (Backend) | PASS | `expense_payer_credit.regression.test.js` |
| Approved Delete (Soft-Reversal Only, Zero Hard Deletion) | Automated (Backend) | PASS | `status = 'REVERSED'`, `reversedAt` set, history preserved |
| `originalSnapshot` Persistence in Real MongoDB | Static Audit | **FAIL** | **`BUG-004`**: `ApprovalRequest.model.js` strict schema strips `payerCreditPaisa` & `payerCombinedGroupId` |
| Edit Request Paid By Selector Filtering (Flutter) | Static Audit | **FAIL** | **`BUG-007`**: `approval_request_form_screens.dart:324` passes inactive members into Paid By dropdown |
| Flutter Transaction Details & Approval Tests | Static Audit + Blocked | **FAIL** | **`BUG-006`**: `transactions_approvals_phase14_6_test.dart:797` asserts removed text `'Locked Equal-Share Snapshot'` |

### Module G: Dashboards, Reports & Monthly Carry-Forward
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Main Dashboard, Individual Member Dashboard, Combined Group Dashboard | Automated (Backend) | PASS | `phase13_9.dashboards_reports.test.js`, `expense_payer_credit.regression.test.js` |
| Monthly Carry-Forward Continuity (`Closing[M] === Opening[M+1]`) | Automated + Desk Audit | PASS | `computeMonthlyCarryForwardReport` |
| Cross-Endpoint Consistency (`/dashboards/main` vs `/members` on Pre-Fix Data) | Static Audit | **FAIL** | **`BUG-003`**: `/members` reads materialized cache, causing mismatch until migrated |
| Main Dashboard Hero Card Accounting Clarity (Flutter) | Static Audit | **WARNING** | **`BUG-014`**: `HeroBalanceCard` omits `Expense Payer Credits`, making `Balance == Deposits` look unintuitive when Expenses > 0 |

### Module H: Transaction Ledger, Filtering, Pagination & Audit Logs
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Search, Type, Status, Member, Combined Group & Date Range Filters | Automated (Backend) | PASS | `phase13_7.transactions.test.js`, `phase16.qa_complete.test.js` |
| Immutable Audit Log Creation & Admin Access | Automated (Backend) | PASS | `AuditLog.model.js`, `phase13_10.notifications_audit.test.js` |
| Pagination & Large Ledger Scalability (Flutter) | Static Audit | **FAIL** | **`BUG-010`**: Flutter hardcodes `limit: 100` (transactions/approvals) and `50` (audit/notifications) with no load-more |
| MongoDB Query Index Coverage for Payer-Credit Filters | Static Audit | **FAIL** | **`BUG-014`**: Missing compound indexes on `paidByMemberId` & `payerCombinedGroupId` |

### Module I: Real-Time Sync (Socket.IO) & Notifications
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Loopback Socket.IO Auth, Room Isolation & Event Broadcasts | Automated (Backend) | PASS | `phase13_11.realtime_socket.test.js`, `phase15.e2e.integration.test.js` |
| Production Socket.IO Delivery on Current Vercel Deployment | Static + Infra Audit | **FAIL** | **`BUG-001`**: Vercel `api/index.js` never initializes Socket.IO; WebSockets fail continuously |
| Socket.IO CORS Policy in Production | Static Audit | **FAIL** | **`BUG-005`**: `origin: true` with `credentials: true` fallback when env vars empty |

### Module J: Production Data Migration, Backup/Restore & CI/CD
| Test Area | Execution Mode | Status | Evidence / Defect Reference |
|---|---|---|---|
| Production Payer-Credit Data Migration Script | Static Audit | **FAIL** | **`BUG-003`**: No migration script exists; `reconcileAndPersistHouseholdBalances` is dead code outside tests |
| Backup & Restore Shell Scripts (`backup-mongodb.sh`, `restore-mongodb.sh`) | Static Audit | PASS | Present and well-structured (`mongodump`/`mongorestore` with archive support) |
| GitHub Actions Android Release APK Build | Executed (CI Log) | **FAIL** | **`BUG-002`**: Fails on AGP 9.0 DSL; overwrites `build.gradle.kts`; `continue-on-error: true` masks Flutter tests |

---

## 5. Financial Calculation Audit

All formulas in `backend/src/services/financialEngine.service.js` were independently inspected line-by-line and cross-verified against exact paisa arithmetic (`1 BDT = 100 paisa`).

### 5.1 Core Formula Verification
For every member $m$ in a household:
$$\text{CurrentBalance}_m = \text{AdminDeposits}_m + \text{ExpensePayerCredits}_m - \text{ExpenseShares}_m + \text{NetSettlementTransfers}_m$$

For every active `EXPENSE` transaction $t$ of amount $A$:
- Payer credit added to `paidByMemberId`: $+A$ (counted **once**, never duplicated).
- Total shares deducted across $N$ eligible active individual members: $-\sum_{i=1}^{N} s_i = -A$ (with deterministic remainder `A % N` distributed `+1 paisa` to the first `A % N` members sorted by `memberId`).
- Net household balance impact of an expense: $+A - A = 0$.
- Household reconciliation invariant (`verifyLedgerReconciliation`, lines 754–768):
  $$\sum_m \text{CurrentBalance}_m = \text{TotalAdminDeposits} + \text{TotalExpensePayerCredits} - \text{TotalExpenses} = \text{TotalAdminDeposits}$$
  (verified with `totalExpensePayerCreditsPaisa === totalExpensesPaisa` and `0` paisa drift).

### 5.2 Scenario Reconciliation Matrix (Actual Engine Output vs. Expected)

| Scenario | Entity | Admin Deposit | Expense Payer Credit | Expense Share | Settlement Transfer | Expected Net | Actual Engine Output | Drift |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **1. Normal 4-Member Expense** (A creates ৳4,000, Paid By B) | Member A | ৳0 | ৳0 | -৳1,000 | ৳0 | **-৳1,000** | -৳1,000 (`-100000`) | ৳0 |
| | Member B | ৳0 | +৳4,000 | -৳1,000 | ৳0 | **+৳3,000** | +৳3,000 (`+300000`) | ৳0 |
| | Member C | ৳0 | ৳0 | -৳1,000 | ৳0 | **-৳1,000** | -৳1,000 (`-100000`) | ৳0 |
| | Member D | ৳0 | ৳0 | -৳1,000 | ৳0 | **-৳1,000** | -৳1,000 (`-100000`) | ৳0 |
| | **Household Sum** | **৳0** | **+৳4,000** | **-৳4,000** | **৳0** | **৳0** | **৳0** | **৳0** |
| **2. Combined Group A+B** (C creates ৳4,000, Paid By A) | Combined A+B | ৳0 | +৳4,000 (once) | -৳2,000 (2 shares) | ৳0 | **+৳2,000** | +৳2,000 (`+200000`) | ৳0 |
| | Member C | ৳0 | ৳0 | -৳1,000 | ৳0 | **-৳1,000** | -৳1,000 (`-100000`) | ৳0 |
| | Member D | ৳0 | ৳0 | -৳1,000 | ৳0 | **-৳1,000** | -৳1,000 (`-100000`) | ৳0 |
| | **Household Sum** | **৳0** | **+৳4,000** | **-৳4,000** | **৳0** | **৳0** | **৳0** | **৳0** |
| **3. Combined Group Uncombine 50/50** (Group A+B = +৳2,000: A=+৳3,000, B=-৳1,000) | Member A | ৳0 | +৳4,000 | -৳1,000 | -৳2,000 | **+৳1,000** | +৳1,000 (`+100000`) | ৳0 |
| | Member B | ৳0 | ৳0 | -৳1,000 | +৳2,000 | **+৳1,000** | +৳1,000 (`+100000`) | ৳0 |
| **4. Negative Combined Group Uncombine 50/50** (Group = -৳1,000) | Member A / B | — | — | — | Equalized | **-৳500 / -৳500** | -৳500 / -৳500 | ৳0 |
| **5. Odd-Paisa Expense** (৳100.01 = `10001` paisa across 3 members) | M1 / M2 / M3 | — | +`10001` (payer) | `3334 / 3334 / 3333` | ৳0 | Sum shares = `10001` | Sum shares = `10001` | 0 paisa |
| **6. Peer-Approved Edit** (Paid By B → A; Amount ৳4,000 → ৳6,000) | A / B / C / D | — | Reassigned to A (`+6000`) | `-1500` each | ৳0 | A:+৳4,500; B,C,D:-৳1,500 | Exact match | 0 paisa |
| **7. Peer-Approved Delete (Soft Reversal)** | All Members | — | Credit reversed (`0`) | Shares reversed (`0`) | ৳0 | Pre-expense state restored | Exact match | 0 paisa |
| **8. Monthly Carry-Forward** (Jan → Feb → Mar) | Household & Members | — | Included in month delta | Included in month delta | Included | `Closing[M] === Opening[M+1]` | Exact match | 0 paisa |

### 5.3 MongoDB Schema & Historical Transaction Compatibility Review
- **New `Transaction.model.js` Fields (Lines 107–126, 245–264):**
  - `payerCreditPaisa` (integer, required on `EXPENSE`, strictly enforced `=== amountPaisa` on `EXPENSE` and `=== 0` on `DEPOSIT`/`BALANCE_TRANSFER`).
  - `payerCombinedGroupId` (nullable `ObjectId`, strictly enforced `null` on non-`EXPENSE` types).
- **New `Membership.model.js` Field (Lines 52–57):**
  - `totalExpensePayerCreditPaisa` (integer, default `0`, min `0`).
- **Historical Compatibility Gaps Found:**
  1. **Stale Materialized Caches (`BUG-003`):** Pre-fix `Membership` docs in MongoDB still hold `totalExpensePayerCreditPaisa: 0` and `currentBalancePaisa` computed **without** payer credits. Live dashboard endpoints compute dynamically from `Transaction` docs (falling back to `tx.amountPaisa` when `payerCreditPaisa` is missing), whereas `GET /api/v1/members`, `GET /api/v1/members/:id`, and `/auth/*` read cached `Membership` fields directly — producing immediate cross-screen discrepancies on existing production data.
  2. **Historical `payerCombinedGroupId` Attribution:** On pre-fix expenses where the payer belonged to a Combined Group that was later uncombined, backfilling `payerCombinedGroupId` requires matching `effectiveDate` against `CombinedGroup.combinedDate`..`uncombinedDate` (not merely `membership.activeCombinedGroupId`), otherwise historical group-credit tags remain `null`.
  3. **`ApprovalRequest` Strict Schema Strip (`BUG-004`):** `ApprovalRequest.model.js` omits both new fields from `transactionSnapshotSchema`.

### 5.4 Production Data Migration Assessment (NOT Executed)
- **Current State:** **No migration script exists anywhere in the repository.** Only `bootstrapAdmin.js`, `verifyIndexes.js`, `backup-mongodb.sh`, and `restore-mongodb.sh` are present. `reconcileAndPersistHouseholdBalances` (`financialEngine.service.js:811`) is never invoked in production code or CLI scripts.
- **Required Safe Production Migration Design (Must Be Implemented & Tested Against Staging Copy Before Prod Release):**
  1. **Pre-Migration Backup:** Mandatory `mongodump --archive` via `backend/scripts/backup-mongodb.sh` + checksum verification.
  2. **Idempotency & Zero Duplicate Payer Credits:**
     - `Transaction` backfill MUST be a **pure set operation** (`payerCreditPaisa = amountPaisa` ONLY where `type: 'EXPENSE'` and `payerCreditPaisa !== amountPaisa`; `payerCreditPaisa = 0` on non-`EXPENSE` where missing). It must NEVER increment (`$inc`) balances directly.
     - `Membership` cache updates MUST run through `reconcileAndPersistHouseholdBalances(householdId)` — which deterministically recomputes from the full active ledger from scratch, guaranteeing running the migration 1×, 2×, or 10× yields byte-identical results with **zero duplicate payer credits**.
  3. **Dry-Run & Reconciliation Gate:** Support `--dry-run` outputting per-household before/after deltas and asserting `verifyLedgerReconciliation(...).isBalanced === true` for every household before committing.
  4. **Reversibility / Recoverability:** Write a migration audit log / backup snapshot of pre-migration `Membership` caches so rollback is possible via `restore-mongodb.sh` if any unexpected drift occurs.

---

## 6. Defect Report

### BUG-001 — Production Deployment Split-Brain (Render vs. Vercel) Breaks Socket.IO Real-Time Sync, Locking & Rate Limiting
- **Module:** Infrastructure / Deployment / Real-Time Sync
- **Severity:** **Critical** | **Priority:** **P0 (Release Blocker)**
- **Preconditions:** Backend deployed to Vercel (`https://house-ledger-weld.vercel.app`); Flutter app configured via `app_config.dart` and CI workflow to connect to Vercel.
- **Steps to Reproduce:**
  1. Deploy backend to Vercel via `backend/vercel.json` -> `backend/api/index.js`.
  2. Launch Flutter app pointing to `https://house-ledger-weld.vercel.app`.
  3. Observe Dashboard sync badge and perform an expense entry, deposit, or Admin member deactivation from a second device.
- **Expected Result:** Socket.IO authenticates over WebSocket, badge shows `"Live sync"`, and all connected household devices update instantly (including immediate forced logout on `session:revoked`).
- **Actual Result:** `backend/api/index.js` never initializes Socket.IO (`initSocketServer` is never called; `ioInstance` stays `null`), and Vercel Serverless does not support persistent WebSocket servers. Flutter's `SocketService` forces `.setTransports(['websocket'])` (`socket_service.dart:95`), looping forever in `"Reconnecting…"`, draining battery, and delivering **zero** real-time events or forced session revocations. Additionally, in-memory write locks (`financialEngine.service.js:19`) and rate limits (`rateLimiter.js`) are isolated per serverless lambda instance and fail under concurrency.
- **Concrete Evidence:**
  - `render.yaml:1-40` & `backend/Dockerfile` vs `backend/vercel.json` & `backend/api/index.js:1-106`
  - `mobile/lib/core/config/app_config.dart:39,67-69,81-83`
  - `.github/workflows/build-flutter-apk.yml:62-63`
  - `mobile/lib/core/realtime/socket_service.dart:95`
  - `backend/src/services/financialEngine.service.js:19` (`const householdLockQueues = new Map();`)
- **Root Cause:** Infrastructure was partially migrated to Vercel (`commit b10a749`) without re-architecting persistent WebSockets, write serialization locks, or rate limiting.
- **Recommended Fix:** Standardize production backend deployment on **Render (Docker Web Service via `render.yaml`) + MongoDB Atlas**, point `app_config.dart` and GitHub Actions `--dart-define` URLs to the Render HTTPS endpoint, and remove conflicting Vercel serverless artifacts.
- **Regression Test Requirement:** Live E2E test verifying WebSocket handshake (`connected`), `expense:created` cross-client broadcast, and `session:revoked` forced logout against deployed production staging URL.
- **Status:** **Open**

---

### BUG-002 — GitHub Actions Android Release APK Build Fails on AGP 9.0 DSL, Overwrites Production `build.gradle.kts`, and Ignores Flutter Tests
- **Module:** Mobile Build / CI-CD / Release Security
- **Severity:** **Critical** | **Priority:** **P0 (Release Blocker)**
- **Preconditions:** Push to `main` triggering `.github/workflows/build-flutter-apk.yml`.
- **Steps to Reproduce:**
  1. Trigger workflow `Build HouseLedger Android APK`.
  2. Observe `flutter analyze && flutter test` step and `Build Android Release APK` step.
- **Expected Result:** Workflow fails fast if `flutter analyze` or `flutter test` fails, preserves hardened `mobile/android/app/build.gradle.kts` (R8 minification, resource shrinking, release signing), and outputs a valid signed release APK.
- **Actual Result:**
  1. `assembleRelease` fails with exit code 1 due to 3 AGP 9.0 DSL compilation errors (`Line 17: android {`, `Line 27: kotlinOptions`, `Line 28: jvmTarget` deprecated/removed when `android.newDsl=true`).
  2. Lines 35–44 run `flutter create` and **overwrite** `mobile/android/app/build.gradle.kts`, stripping `isMinifyEnabled = true`, `isShrinkResources = true`, ProGuard rules, and release signing config.
  3. Line 52 sets `continue-on-error: true` on `flutter analyze && flutter test`, silently allowing broken builds/tests to ship.
- **Concrete Evidence:**
  - User CI failure screenshot (`image_ead8533e.png`, lines 112–138 of GitHub Actions log)
  - `.github/workflows/build-flutter-apk.yml:35-65`
  - `mobile/android/app/build.gradle.kts:17-55`
- **Root Cause:** CI workflow uses a legacy `flutter create` bootstrap hack paired with outdated `kotlinOptions { jvmTarget = ... }` syntax incompatible with AGP 9.0.
- **Recommended Fix:** Commit clean, AGP-compatible Android Gradle files (migrating `kotlinOptions` to `kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }` or pinning Flutter's supported AGP version in `settings.gradle.kts`), remove the destructive `flutter create` overwrite step, remove `continue-on-error: true`, and configure GitHub Secrets for release keystore signing.
- **Regression Test Requirement:** Clean GitHub Actions run passing `flutter analyze`, all 89+ `flutter test` cases, and producing a signed, minified `app-release.apk`.
- **Status:** **Open**

---

### BUG-003 — Missing Production Data Migration Script Causes Stale Materialized Balances on `/members` & `/auth/*` vs. Live Dashboards
- **Module:** Database Migration / Financial Integrity
- **Severity:** **Critical** | **Priority:** **P0 (Release Blocker)**
- **Preconditions:** Existing production MongoDB database containing pre-fix `EXPENSE` transactions and `Membership` documents.
- **Steps to Reproduce:**
  1. Deploy updated backend code against pre-fix production MongoDB records without running a migration.
  2. Call `GET /api/v1/dashboards/main` (computes live from `Transaction` docs with payer credit).
  3. Call `GET /api/v1/members` or `GET /api/v1/auth/me` (reads cached `Membership` fields directly).
- **Expected Result:** Every endpoint returns identical, reconciled balances reflecting Expense Payer Credits.
- **Actual Result:** Dashboard returns **new** balances (with payer credit), while `/members`, `/members/:id`, and `/auth/*` return **stale pre-fix** `currentBalancePaisa` and `totalExpensePayerCreditPaisa: 0` until a write operation happens to trigger recalculation for that household. No migration script exists, and `reconcileAndPersistHouseholdBalances` (`financialEngine.service.js:811`) is never invoked by any CLI script or route.
- **Concrete Evidence:**
  - `backend/src/services/household.service.js:48,60` (reads `Membership` directly)
  - `backend/src/services/auth.service.js:60-74` (reads `Membership` directly)
  - `backend/src/services/financialEngine.service.js:811` (unused outside `phase13_6.financial_engine.test.js`)
  - Directory listing of `backend/scripts/` and `backend/src/scripts/` (no migration script present)
- **Root Cause:** Migration script and operational reconciliation command were never created during the Expense Payer Credit fix.
- **Recommended Fix:** Create an idempotent, dry-run-capable CLI migration script (`backend/scripts/migrateExpensePayerCredits.js`) that: (1) backfills `Transaction.payerCreditPaisa` and historical `payerCombinedGroupId`, (2) executes `reconcileAndPersistHouseholdBalances` per household, and (3) verifies `0`-paisa drift via `verifyLedgerReconciliation`. Run against a staging snapshot first, then production immediately after `backup-mongodb.sh`.
- **Regression Test Requirement:** Automated migration idempotency test (seed legacy pre-fix docs lacking `payerCreditPaisa` and with stale `Membership` balances -> run migration twice -> assert identical balances, 0 duplicate credits, and 0 drift).
- **Status:** **Open**

---

### BUG-004 — `ApprovalRequest.model.js` Strict Schema Silently Strips `payerCreditPaisa` & `payerCombinedGroupId` From `originalSnapshot`
- **Module:** Peer Approvals / MongoDB Schema / Audit Trail
- **Severity:** **High** | **Priority:** **P1**
- **Preconditions:** Real MongoDB instance (not mocked in-memory store); user submits an Edit or Delete approval request on an `EXPENSE` transaction.
- **Steps to Reproduce:**
  1. Call `POST /api/v1/approvals/edit-requests` or `POST /api/v1/approvals/delete-requests` for an active `EXPENSE` transaction.
  2. Inspect the persisted `ApprovalRequest` document in MongoDB (`originalSnapshot`).
- **Expected Result:** `originalSnapshot.payerCreditPaisa` and `originalSnapshot.payerCombinedGroupId` are persisted verbatim for audit integrity.
- **Actual Result:** `approval.service.js:39-43` populates both fields, but `ApprovalRequest.model.js:9-27` (`transactionSnapshotSchema`) omits them. Mongoose's default `strict: true` silently strips both fields before inserting into MongoDB.
- **Concrete Evidence:**
  - `backend/src/services/approval.service.js:39-43`
  - `backend/src/models/ApprovalRequest.model.js:9-27`
- **Root Cause:** `transactionSnapshotSchema` was not updated when `payerCreditPaisa` and `payerCombinedGroupId` were added to `Transaction.model.js`. Mocked unit tests bypassed Mongoose subdocument strict stripping.
- **Recommended Fix:** Add `payerCreditPaisa: { type: Number, default: 0 }` and `payerCombinedGroupId: { type: Schema.Types.ObjectId, ref: 'CombinedGroup', default: null }` to `transactionSnapshotSchema` in `ApprovalRequest.model.js`.
- **Regression Test Requirement:** Mongoose model instantiation test asserting `new ApprovalRequest({ ..., originalSnapshot: { ..., payerCreditPaisa: 400000, payerCombinedGroupId } }).toObject().originalSnapshot` preserves both fields.
- **Status:** **Open**

---

### BUG-005 — Socket.IO Falls Back to Wildcard-Reflective `origin: true` With `credentials: true` in Production
- **Module:** Security / Real-Time Socket.IO
- **Severity:** **High** | **Priority:** **P1**
- **Preconditions:** Production environment deployed with `CORS_ORIGINS` and `CLIENT_URL` left empty/unset.
- **Steps to Reproduce:**
  1. Boot `src/server.js` in `NODE_ENV=production` without `CORS_ORIGINS` or `CLIENT_URL`.
  2. Initiate a cross-origin Socket.IO handshake from an arbitrary untrusted domain with credentials.
- **Expected Result:** Production startup fails fast if `CORS_ORIGINS` is unset (or rejects untrusted browser origins).
- **Actual Result:** `env.js` allows `corsOrigins: []` in production, and `socketManager.js:109` sets `origin: config.corsOrigins.length > 0 ? config.corsOrigins : true` with `credentials: true`, reflecting any arbitrary `Origin` header.
- **Concrete Evidence:**
  - `backend/src/socket/socketManager.js:106-112`
  - `backend/src/config/env.js` (no required-in-production guard on `CORS_ORIGINS`)
- **Root Cause:** Permissive fallback intended for local development carried over into production Socket.IO configuration.
- **Recommended Fix:** Reject arbitrary origins when `corsOrigins` is empty in production (`origin: config.corsOrigins.length > 0 ? config.corsOrigins : false`) and enforce explicit `CORS_ORIGINS` in `loadEnvConfig` for `NODE_ENV=production` (allowing native mobile clients that send no `Origin` header).
- **Regression Test Requirement:** Security test verifying Socket.IO rejects unauthorized browser `Origin` headers in production mode while permitting no-`Origin` mobile clients.
- **Status:** **Open**

---

### BUG-006 — Broken Flutter Widget Test Assertion After Expense Payer Credit UI Rename
- **Module:** Flutter Mobile / Automated Regression Suite
- **Severity:** **High** | **Priority:** **P1**
- **Preconditions:** Latest codebase after Expense Payer Credit UI update.
- **Steps to Reproduce:**
  1. Run `flutter test test/transactions_approvals_phase14_6_test.dart`.
- **Expected Result:** All 11 tests in `transactions_approvals_phase14_6_test.dart` pass.
- **Actual Result:** Test at line 797 (`displays locked shares, related Combined Group, and Edit/Delete actions...`) asserts `expect(find.text('Locked Equal-Share Snapshot'), findsOneWidget)`. However, `mobile/lib/features/transactions/transaction_details_screen.dart:327` renamed that section title to `'Expense Payer Credit & Equal Shares'`. The string `'Locked Equal-Share Snapshot'` no longer exists anywhere in `mobile/lib/`, guaranteeing test failure.
- **Concrete Evidence:**
  - `mobile/test/transactions_approvals_phase14_6_test.dart:797`
  - `mobile/lib/features/transactions/transaction_details_screen.dart:327`
- **Root Cause:** UI copy was updated during the Expense Payer Credit patch without executing `flutter test` to catch broken assertions.
- **Recommended Fix:** Update `transactions_approvals_phase14_6_test.dart:797` to assert `'Expense Payer Credit & Equal Shares'` and add dedicated Flutter widget tests verifying Expense Payer Credit cards, chips, and breakdowns on `AddExpenseScreen`, `TransactionDetailsScreen`, `IndividualMemberDashboardScreen`, `CombinedGroupDashboardScreen`, and `MonthlySummaryScreen`.
- **Regression Test Requirement:** Full `flutter analyze` (0 issues) + `flutter test` (`100%` pass) executed locally and enforced (without `continue-on-error`) in CI.
- **Status:** **Open**

---

### BUG-007 — Inactive or Post-Expense-Date Members Can Be Selected as `paidByMemberId` (Receives Payer Credit With 0 Share)
- **Module:** Financial Business Rules / Expense Entry & Edit Approvals
- **Severity:** **Medium** | **Priority:** **P2**
- **Preconditions:** Household contains an inactive member (or a member whose `joiningDate` is after `effectiveDate`).
- **Steps to Reproduce:**
  1. Submit `POST /api/v1/transactions/expenses` (or an Edit Request via `EditTransactionRequestScreen`) with `paidByMemberId` set to an inactive member or a member who joined after `effectiveDate`.
- **Expected Result:** System rejects inactive/ineligible payers (or explicitly documents and confirms out-of-band reimbursement), preventing accidental payer credits to deactivated members.
- **Actual Result:** Backend (`transaction.service.js:230-233` and `approval.service.js:85-95,460-473`) checks only household membership — NOT `isMemberEligibleOnDate(payer, effectiveDate)` or `isActive`. In Flutter, `approval_request_form_screens.dart:324` passes ALL `members` (including inactive members) into the Paid By dropdown. The deactivated member receives `+amountPaisa` payer credit with `0` share deduction.
- **Concrete Evidence:**
  - `backend/src/services/transaction.service.js:230-233`
  - `backend/src/services/approval.service.js:85-95,460-473`
  - `mobile/lib/features/approvals/approval_request_form_screens.dart:324`
- **Root Cause:** Eligibility check `isMemberEligibleOnDate` was applied to expense split participants, not to `paidByMemberId`.
- **Recommended Fix:** Enforce `isMemberEligibleOnDate(payerMembership, effectiveDate)` on expense creation and edit-request validation/approval, and filter inactive members out of the Flutter Edit Request Paid By dropdown (unless preserving an existing historical value).
- **Regression Test Requirement:** Backend & Flutter tests asserting inactive or post-expense-date `paidByMemberId` returns `400 VALIDATION_ERROR`.
- **Status:** **Open**

---

### BUG-008 — Single-Device Logout Leaves 15-Minute Access Token Valid & Neither Logout Nor Password Change Disconnects Active Sockets
- **Module:** Authentication & Session Security
- **Severity:** **Medium** | **Priority:** **P2**
- **Preconditions:** Authenticated user with an active access token and open Socket.IO connection.
- **Steps to Reproduce:**
  1. Call `POST /api/v1/auth/logout` with `{ refreshToken }` (single-device logout).
  2. Replay the previously issued `Authorization: Bearer <accessToken>` on `GET /api/v1/dashboards/main` within 15 minutes, or keep listening on the existing Socket.IO connection.
  3. Repeat after `POST /api/v1/auth/change-password`.
- **Expected Result:** Logged-out access token is immediately rejected, and active Socket.IO connections for revoked sessions are terminated.
- **Actual Result:** `auth.service.js:267-270` removes only the refresh token hash without incrementing `tokenVersion` or recording token revocation, so the access token works for up to 15 minutes. Furthermore, neither `logoutController` nor `changePasswordController` (`auth.controller.js:23-50`) calls `disconnectUserSockets(...)`, leaving already-connected sockets receiving live household events.
- **Concrete Evidence:**
  - `backend/src/services/auth.service.js:267-270`
  - `backend/src/controllers/auth.controller.js:23-50`
- **Root Cause:** `disconnectUserSockets` was wired only into admin password reset and member deactivation, not user logout or self-password-change.
- **Recommended Fix:** Disconnect revoked user sockets in `logoutController` and `changePasswordController` (other devices on password change) and implement `jti`-based short-lived access token denylist or `tokenVersion` bump on logout.
- **Regression Test Requirement:** Automated test confirming logged-out access tokens receive `401` and open Socket.IO clients disconnect immediately.
- **Status:** **Open**

---

### BUG-009 — `auth.service.js` `buildUserResponse` Omits `totalExpensePayerCreditPaisa` and `netSettlementTransferPaisa`
- **Module:** Backend API Contract / Auth
- **Severity:** **Medium** | **Priority:** **P2**
- **Preconditions:** Member with at least one Expense Payer Credit or Uncombine Settlement Transfer logs in or calls `GET /api/v1/auth/me`.
- **Steps to Reproduce:**
  1. Call `POST /api/v1/auth/login` or `GET /api/v1/auth/me`.
  2. Inspect `data.user.membership`.
- **Expected Result:** Membership summary includes all four balance components (`totalDepositsPaisa`, `totalExpensePayerCreditPaisa`, `totalExpenseSharePaisa`, `netSettlementTransferPaisa`) matching `/api/v1/members`.
- **Actual Result:** `buildUserResponse` (`auth.service.js:60-74`) returns `totalDepositsPaisa`, `totalExpenseSharePaisa`, and `currentBalancePaisa`, omitting `totalExpensePayerCreditPaisa` and `netSettlementTransferPaisa`. Consumers checking `deposits - shares === balance` see an apparent mismatch.
- **Concrete Evidence:** `backend/src/services/auth.service.js:60-74`
- **Root Cause:** Auth serializer was not updated alongside `household.service.js` during the Expense Payer Credit update.
- **Recommended Fix:** Include `totalExpensePayerCreditPaisa` and `netSettlementTransferPaisa` in `buildUserResponse`.
- **Regression Test Requirement:** Contract assertion on `GET /api/v1/auth/me` verifying all balance breakdown fields match `GET /api/v1/members/:id`.
- **Status:** **Open**

---

### BUG-010 — Flutter Repository Hardcodes Fixed List Limits (`100` / `50`) With No Pagination or "Load More"
- **Module:** Mobile Usability / Scalability
- **Severity:** **Medium** | **Priority:** **P2**
- **Preconditions:** Household with more than 100 transactions (or >50 audit logs/notifications).
- **Steps to Reproduce:**
  1. Open Transaction Ledger, Peer Approvals, Notifications, or Audit Logs in Flutter when >100 records exist.
  2. Scroll to the bottom of the list.
- **Expected Result:** User can paginate / load older records seamlessly using backend `page` & `totalPages` metadata.
- **Actual Result:** `houseledger_repository.dart` hardcodes `limit: 100` (`transactions`, `approvals`) and `limit: 50` (`notifications`, `auditLogs`) and discards backend pagination metadata, making older records unreachable without narrow date filters.
- **Concrete Evidence:** `mobile/lib/features/shared/repositories/houseledger_repository.dart:277,300,380,450`
- **Root Cause:** Repository returns `List<T>` instead of paginated envelope (`items` + `PaginationMeta`), and UI screens lack infinite-scroll / "Load More".
- **Recommended Fix:** Return `PaginationMeta` alongside items and add cursor/page-based "Load More" pagination to Transaction Ledger, Approvals History, Notifications, and Audit Logs.
- **Regression Test Requirement:** Widget test with >100 transactions verifying page 2 loads on scroll/tap.
- **Status:** **Open**

---

### BUG-011 — Reactivating a Deactivated Member Erases `deactivatedDate` History
- **Module:** Member Lifecycle / Historical Financial Accuracy
- **Severity:** **Medium** | **Priority:** **P2**
- **Preconditions:** Member deactivated on `2026-02-01` and later reactivated on `2026-04-01`.
- **Steps to Reproduce:**
  1. Deactivate Member D on `2026-02-01`.
  2. Reactivate Member D on `2026-04-01`.
  3. Create a backdated expense (or edit an existing expense date) to `2026-03-10`.
- **Expected Result:** Member D was inactive on `2026-03-10` and is excluded from that expense split.
- **Actual Result:** `household.service.js:331-332` overwrites `membership.deactivatedDate = ''` on reactivation, erasing the inactive period; Member D is erroneously charged for `2026-03-10`. Similarly, `updateHouseholdMember` (`household.service.js:238`) allows changing `joiningDate` without checking `deactivatedDate` ordering.
- **Concrete Evidence:** `backend/src/services/household.service.js:238,331-332`
- **Root Cause:** Single scalar `deactivatedDate` cannot represent multi-interval active/inactive history.
- **Recommended Fix:** Persist an `activeIntervals: [{ startDate, endDate }]` array (or block backdating before latest reactivation date) and validate `joiningDate <= deactivatedDate` on member updates.
- **Regression Test Requirement:** Unit test verifying a member deactivated in Feb and reactivated in Apr is excluded from Mar backdated expenses.
- **Status:** **Open**

---

### BUG-012 — High-Severity Vulnerability in Direct Backend Dependency `zod <4.6.6`
- **Module:** Dependency Security
- **Severity:** **Medium** (High per CVSS 7.5, downgraded to Medium operational risk due to `100kb` JSON body limit & rate limiting) | **Priority:** **P2**
- **Preconditions:** `backend/package.json` depends on `zod@^3.24.2`.
- **Steps to Reproduce:** Run `npm --prefix backend audit --json`.
- **Expected Result:** Zero high or critical advisories.
- **Actual Result:** 1 High vulnerability: `GHSA-mrhx-c7xc-m3w5` (CWE-770 — Memory Exhaustion when validating oversized constrained collections).
- **Concrete Evidence:** `npm --prefix backend audit --json` output (`range: "<4.6.6"`, `fixAvailable: { name: "zod", version: "4.6.7", isSemVerMajor: true }`).
- **Root Cause:** Outdated major version of `zod`.
- **Recommended Fix:** Plan and test upgrade to `zod@4.6.7+` (updating any breaking Zod v4 schema helpers across `backend/src/validators/`).
- **Regression Test Requirement:** Full 129+ backend test suite green after `zod` upgrade and `npm audit` returning 0 high/critical issues.
- **Status:** **Open**

---

### BUG-013 — `connectDatabase()` Attaches Duplicate Mongoose Event Listeners on Every Reconnect Attempt
- **Module:** Backend Stability / Operational Logging
- **Severity:** **Low** | **Priority:** **P3**
- **Preconditions:** Database connection fails transiently (e.g., Atlas IP whitelist error or network blip) and retries.
- **Steps to Reproduce:** Trigger multiple `connectDatabase()` calls when Atlas rejects connections.
- **Expected Result:** Exactly one `error` and one `disconnected` log per connection event; no listener leak.
- **Actual Result:** `database.js:25-31` registers new `.on('error')` and `.on('disconnected')` handlers on every call, multiplying logs and risking Node `MaxListenersExceededWarning`. Directly observed in the user's live production log screenshot (`image_d89468a8.png`), showing 3 identical `"MongoDB disconnected"` entries at `18:16:52.97`.
- **Concrete Evidence:** `backend/src/config/database.js:25-31`; live log screenshot `image_d89468a8.png`.
- **Root Cause:** Missing one-time listener registration guard (`listenersAttached` flag).
- **Recommended Fix:** Register `mongoose.connection.on(...)` listeners once at module scope or guard with a boolean flag.
- **Regression Test Requirement:** Unit test invoking `connectDatabase()` twice and verifying `mongoose.connection.listenerCount('disconnected') === 1`.
- **Status:** **Open**

---

### BUG-014 — Missing Payer-Credit DB Indexes, Blocking `/health` Probe on Serverless, Stale Documentation & Hero Card UX Clarity
- **Module:** Performance / Operations / UX Polish
- **Severity:** **Low** | **Priority:** **P3**
- **Concrete Evidence:**
  1. **Missing Indexes:** `Transaction.model.js:294-305` lacks compound indexes `{ householdId: 1, paidByMemberId: 1, status: 1 }` and `{ householdId: 1, payerCombinedGroupId: 1, status: 1 }`.
  2. **Blocking Health Check:** `backend/api/index.js:82-93` awaits `ensureDatabaseReady()` even on `GET /health` liveness requests (and `GET /` returns 404 `NOT_FOUND` as seen in `image_4d9afc60.png`).
  3. **Stale Docs / Comments:** `transaction.service.js:197` JSDoc still states *"creates zero reimbursement credit"*; `PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md:66` still lists *"Paid By = payer identity only (0 automatic credit)"*.
  4. **Default Dev Environment Footgun:** `app_config.dart:39` defaults `APP_ENV` to `'production'` pointing to Vercel even on local `flutter run`, contradicting its own doc comment on lines 26–27.
  5. **Dashboard Hero Clarity:** `main_dashboard_screen.dart:124-130` (`HeroBalanceCard`) displays `Total Household Balance`, `Total Deposits`, and `Total Expenses` without surfacing `Expense Payer Credits` (`data.totalExpensePayerCreditsPaisa`), which may confuse users seeing `Balance === Deposits` even when `Expenses > 0`.
- **Recommended Fix:** Add both compound MongoDB indexes, keep `/health` non-blocking, update stale comments/docs, restore safe local dev default in `app_config.dart` (with CI passing `APP_ENV=production`), and surface `Expense Payer Credits` or explanatory caption on `HeroBalanceCard`.
- **Status:** **Open**

---

## 7. Security Findings

| Area | Assessment | Findings & Status |
|---|---|---|
| **Password Storage & Credential Hygiene** | **STRONG** | `bcrypt` (cost >= 10), `passwordHash` marked `select: false`, strict Pino redaction (`logger.js:13-46`) covers passwords, tokens, and auth headers. |
| **JWT & Token Lifecycle** | **MODERATE (Defect)** | Separate secrets for access, refresh, and restricted password-change tokens; refresh rotation & reuse detection implemented. **Gap (`BUG-008`):** Single-device logout does not revoke active 15m access tokens or disconnect open sockets. |
| **CORS & WebSocket Security** | **WEAK (Defect)** | **Gap (`BUG-005`):** Socket.IO defaults to `origin: true` with `credentials: true` if `CORS_ORIGINS`/`CLIENT_URL` are unset in production. |
| **Input Validation & Injection Defense** | **STRONG** | Zod validation across routes, strict ObjectId validation, `mongoSanitize` strip of `$`/`.` keys, `100kb` Express JSON cap, `helmet` security headers. |
| **Authorization & Peer Governance** | **STRONG** | Server-side RBAC, household isolation on every query, server-enforced requester != reviewer and originalCreator != reviewer checks. |
| **Mobile Transport & Release Hardening** | **WEAK (Defect)** | `network_security_config.xml` enforces HTTPS (`cleartextTrafficPermitted="false"` except localhost), tokens stored in `flutter_secure_storage`. **Gap (`BUG-002`):** CI overwrites `build.gradle.kts`, stripping R8 obfuscation and release signing. |
| **Dependency Vulnerabilities** | **MODERATE (Defect)** | **Gap (`BUG-012`):** `zod@^3.24.2` (`GHSA-mrhx-c7xc-m3w5`, High CVSS 7.5). |
| **Secrets Management** | **STRONG** | Zero hardcoded credentials in source; `.env.example` contains placeholders only; fail-fast validation on weak/short JWT secrets in `env.js`. |

---

## 8. Performance Findings

- **Executed Backend Benchmark (`phase16.qa_complete.test.js`):**
  - Dataset: `600` household transactions.
  - Main Dashboard computation: **`18.63 ms`** (well within target `< 200 ms`).
  - Transaction list + search filtering: **`11.88 ms`**.
- **Identified Bottlenecks & Scaling Risks:**
  1. **Missing MongoDB Indexes (`BUG-014`):** Adding `{ householdId: 1, paidByMemberId: 1, status: 1 }` and `{ householdId: 1, payerCombinedGroupId: 1, status: 1 }` prevents collection scans as ledgers grow beyond thousands of transactions.
  2. **Unbounded Full-Ledger Recomputation:** `computeBalancesFromLedger` loads all active transactions for a household on every write and dashboard load. Acceptable for typical households (<5,000 transactions), but should be monitored and paired with index coverage and periodic snapshots if households span multi-year high-volume ledgers.
  3. **Client-Side Pagination Cap (`BUG-010`):** Flutter truncates lists at 100 transactions / 50 audit logs rather than paginating incrementally.
  4. **Reconnection Storm on Vercel (`BUG-001`):** Perpetual WebSocket reconnect retries every 2–15s waste mobile battery and generate unnecessary serverless edge traffic.

---

## 9. Flutter UI/UX Findings

*(Based on comprehensive static code inspection — runtime widget rendering could not be executed due to absence of Flutter SDK in the audit container.)*

- **Strengths Observed:**
  - Clean Material 3 FinTech visual hierarchy (`AppTheme`, tabular figures `FontFeature.tabularFigures()`, adaptive `Compact`/`Medium`/`Expanded` layouts via `ResponsiveLayoutBuilder`, dark/light semantic tokens).
  - Strict separation of **Admin Deposits** vs **Expense Payer Credits** clearly surfaced on `AddExpenseScreen`, `TransactionDetailsScreen`, `IndividualMemberDashboardScreen`, `CombinedGroupDashboardScreen`, and `MonthlySummaryScreen`.
  - No client-side financial calculation drift: balances and impacts are rendered strictly from backend JSON payloads.
  - Strong duplicate-submission guards (`_submitting` flag + `Idempotency-Key` UUIDs) and confirmation dialogs on destructive/governance actions.
- **UI/UX & Client Defects Found:**
  1. **`BUG-006` (High):** `transactions_approvals_phase14_6_test.dart:797` is out of sync with the renamed section title `'Expense Payer Credit & Equal Shares'` in `transaction_details_screen.dart:327`.
  2. **`BUG-007` (Medium):** `approval_request_form_screens.dart:324` exposes inactive members in the Paid By dropdown when submitting an Edit Request.
  3. **`BUG-010` (Medium):** No pagination / "Load More" on Transaction Ledger, Approvals, Notifications, or Audit Logs beyond hardcoded limits (`100`/`50`).
  4. **`BUG-014` (Low):** `HeroBalanceCard` (`main_dashboard_screen.dart:124-130`) does not show `Expense Payer Credits` alongside `Total Deposits` and `Total Expenses`, which can confuse users observing `Total Balance === Total Deposits` when expenses exist.
  5. **`BUG-001` (Critical UX Impact):** While pointed at Vercel, the header badge stays stuck on `"Reconnecting…"` permanently, eroding user trust in a financial ledger.

---

## 10. Regression Testing

- **Executed Backend Regression Suites (`129/129` PASS across `26` suites):**
  - `expense_payer_credit.regression.test.js`: **15/15 PASS** (normal 4-member, self-paid, combined group payer A/B, combined group 2-share charge, negative balances, odd-paisa rounding, peer-approved edit amount & payer reassignment normal ↔ combined group, soft-reversal delete, combine/uncombine 50/50 split without credit duplication, idempotency, concurrent double-approval protection, accounting separation, monthly carry-forward, and full API contract verification).
  - Legacy Phase 13 (`13.2`–`13.11`), Phase 15 E2E, Phase 16 QA, Phase 17 Production Readiness, and Mandatory Password Change suites: **114/114 PASS**.
- **Regression Blind Spots Identified:**
  1. Backend suites mock Mongoose models in-memory rather than running against a real `mongod` replica set — which allowed **`BUG-004`** (Mongoose strict schema stripping in `ApprovalRequest.model.js`) to pass undetected.
  2. Flutter regression suite (**89 tests across 11 files**) was **not executed** after the Expense Payer Credit UI changes — which allowed **`BUG-006`** to slip into the codebase.

---

## 11. Blocked & Unexecuted Tests

The following mandatory release verification gates could **not** be executed inside this environment and **must** be executed on a developer machine or fixed CI runner before release:

| Blocked Gate | Count | Reason Blocked | Exact Local / CI Verification Command |
|---|---:|---|---|
| Flutter Static Analysis | 1 | `flutter` SDK not installed in audit container | `cd mobile && flutter pub get && flutter analyze` |
| Flutter Unit & Widget Test Suite (11 files) | 89 | `flutter` SDK not installed in audit container | `cd mobile && flutter test --reporter expanded` |
| Android Release APK / AAB Build | 1 | `flutter` & Android SDK not installed; CI failing on AGP 9.0 (`BUG-002`) | `cd mobile && flutter build apk --release --dart-define=APP_ENV=production --dart-define=API_BASE_URL=https://<render-host>/api/v1 --dart-define=SOCKET_URL=https://<render-host>` |
| Live MongoDB Replica Set / Atlas Transaction & Schema Tests | 6 | `mongod` / Atlas credentials unavailable in container | `cd backend && MONGODB_URI="<staging-atlas-uri>" node scripts/verifyIndexes.js` + real-DB smoke suite (Expense, Deposit, Edit Approval `originalSnapshot`, Combine/Uncombine) |
| Live Production Staging E2E & Socket.IO Verification | 4 | No live Render staging instance accessible | Connect two physical Android devices (Admin + Member) to Render staging URL; verify WebSocket `"Live sync"`, live balance update, and forced logout on deactivation |

---

## 12. Recommended Fix Plan

### Phase A — Must Fix Before Production Release (P0 / P1 Blockers)
1. **Resolve Production Hosting Split-Brain (`BUG-001`):** Standardize backend production hosting on **Render (Docker Web Service via `render.yaml`) + MongoDB Atlas**, update `app_config.dart` and CI workflow URLs to Render, and remove conflicting Vercel serverless files.
2. **Repair Android CI/CD & AGP 9.0 Build (`BUG-002`):** Fix `mobile/android/app/build.gradle.kts` (`compilerOptions` DSL / compatible AGP), remove destructive `flutter create` overwrite in `.github/workflows/build-flutter-apk.yml`, remove `continue-on-error: true`, and wire release keystore signing.
3. **Implement & Dry-Run Production Data Migration (`BUG-003`):** Create idempotent `backend/scripts/migrateExpensePayerCredits.js` (backfill `payerCreditPaisa` + historical `payerCombinedGroupId`, run `reconcileAndPersistHouseholdBalances` per household, assert 0-paisa drift), validate against a staging clone of production, and run immediately post-backup during cutover.
4. **Fix `ApprovalRequest` Snapshot Schema (`BUG-004`):** Add `payerCreditPaisa` and `payerCombinedGroupId` to `transactionSnapshotSchema` in `ApprovalRequest.model.js`.
5. **Lock Down Production Socket.IO CORS (`BUG-005`):** Eliminate `origin: true` fallback in `socketManager.js:109` and require explicit `CORS_ORIGINS` in production.
6. **Fix Broken Flutter Widget Test & Run Full Mobile Suite (`BUG-006`):** Update `transactions_approvals_phase14_6_test.dart:797`, add Expense Payer Credit widget tests, and execute `flutter analyze && flutter test` to 100% green.

### Phase B — Should Fix Before Scaling / Next Patch (P2)
7. Enforce `isMemberEligibleOnDate` on `paidByMemberId` in backend services and filter inactive members from Flutter Edit Request Paid By dropdown (`BUG-007`).
8. Immediately invalidate access tokens and disconnect open Socket.IO sessions on logout and self-password-change (`BUG-008`).
9. Add `totalExpensePayerCreditPaisa` and `netSettlementTransferPaisa` to `auth.service.js` `buildUserResponse` (`BUG-009`).
10. Implement page/cursor pagination ("Load More") in Flutter Transaction Ledger, Approvals, Notifications, and Audit Logs (`BUG-010`).
11. Preserve historical inactive intervals on member reactivation instead of clearing `deactivatedDate` (`BUG-011`).
12. Upgrade `zod` to `>=4.6.7` to resolve `GHSA-mrhx-c7xc-m3w5` (`BUG-012`).

### Phase C — Future Improvements & Hardening (P3)
13. Guard `mongoose.connection.on(...)` listener registration in `database.js` (`BUG-013`).
14. Add compound MongoDB indexes on `paidByMemberId` and `payerCombinedGroupId`, keep `/health` non-blocking, clean stale JSDoc/Phase 17 docs, restore safe local dev default in `app_config.dart`, and surface `Expense Payer Credits` context on `HeroBalanceCard` (`BUG-014`).
15. Add an integration test suite running against a real MongoDB instance (e.g., MongoDB Memory Server / container replica set in CI) to catch Mongoose strict-schema and multi-document transaction issues automatically.

---

## 13. Final Release Recommendation

### Verdict: **`NOT APPROVED FOR PRODUCTION`**

**Objective Justification:**
While the newly fixed **Expense Payer Credit & Combined Member Balance** arithmetic is mathematically exact and passes **`129/129`** backend automated tests with `0`-paisa reconciliation drift, HouseLedger **cannot be approved for production release** until the following hard release gates are cleared:
1. **3 Critical Blockers (`BUG-001`, `BUG-002`, `BUG-003`):** Broken real-time sync/locking on Vercel vs. Render split-brain, broken Android Release APK CI pipeline, and absence of an idempotent production migration script to eliminate live vs. cached balance contradictions on existing households.
2. **3 High Blockers (`BUG-004`, `BUG-005`, `BUG-006`):** Silent MongoDB snapshot field stripping in `ApprovalRequest.model.js`, permissive Socket.IO CORS wildcard reflection in production, and a confirmed broken Flutter widget test assertion.
3. **Unexecuted Release Gates:** All `89` Flutter tests, `flutter analyze`, signed Android release APK build, and real MongoDB Atlas/Render staging E2E verification remain unexecuted.

**Next Step:** Awaiting user approval of this audit report and the **Phase A / Phase B** fix plan before implementing any code, test, migration, or deployment changes.
