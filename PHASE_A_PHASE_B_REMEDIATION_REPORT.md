# HOUSELEDGER — PHASE A & PHASE B SQA REMEDIATION REPORT

**Report Date:** 2026-11-30  
**Scope:** Remediation of all **Phase A (Must Fix: `BUG-001`–`BUG-006`)** and **Phase B (Should Fix: `BUG-007`–`BUG-012`)** defects from `/HOUSELEDGER_FULL_SQA_AUDIT_REPORT.md`, plus **`BUG-013`** (Mongoose duplicate listener guard).  
**Confirmed Production Hosting Architecture:**
- **Backend:** Render Docker Web Service (`/render.yaml`, `/backend/Dockerfile`, `node src/server.js`) — Vercel Serverless completely removed.
- **Database:** MongoDB Atlas (Replica Set with ACID multi-document transactions).
- **Mobile:** Flutter Android production release (`com.houseledger.mobile`).

> **Execution Boundary Notice:** No production deployment and no production MongoDB migration were executed. All backend automated tests and audits were executed inside this workspace; Flutter CLI (`flutter` / `dart`), Android SDK, and live MongoDB Atlas / Render cloud checks are **not available** in this container and are transparently reported as **External Verification Gates Pending Execution** before final public launch.

---

## 1. Executive Summary & Final Release Readiness Status

### Overall Release Readiness Status: **`CODE REMEDIATION COMPLETE — READY FOR STAGED CI, RENDER & ATLAS VERIFICATION`**

- **Phase A (Must Fix — 6/6 Defects Remediated):** `BUG-001`, `BUG-002`, `BUG-003`, `BUG-004`, `BUG-005`, `BUG-006`.
- **Phase B (Should Fix — 6/6 Defects Remediated):** `BUG-007`, `BUG-008`, `BUG-009`, `BUG-010`, `BUG-011`, `BUG-012`.
- **Additional Low Defect Remediated (1/2):** `BUG-013` (Mongoose connection listener guard).
- **Backend Automated Verification (Executed):**
  - `npm --prefix backend run check`: **PASS** (`5/5` scripts valid).
  - `npm --prefix backend test`: **`137/137` PASS across `27` suites** (`0` failed, `0` cancelled, `0` skipped, `21.04s`), including `15/15` Expense Payer Credit regression tests and `8/8` new Phase A/B remediation regression tests (`backend/tests/phase_ab_remediation.test.js`).
  - `npm --prefix backend audit --json`: **PASS — `0` vulnerabilities** (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`) following upgrade to `zod@^4.6.7`.
  - Repo-wide Vercel removal scan (`grep`): **0 active Vercel files, URLs, or runtime branches** remain anywhere in `backend/`, `mobile/`, `.github/`, `render.yaml`, or deployment docs.
- **External Gates Remaining Before Public Release:**
  1. Run repaired GitHub Actions workflow (`.github/workflows/build-flutter-apk.yml`) or local Flutter toolchain to verify `flutter analyze`, all Flutter unit/widget tests, and signed minified release APK/AAB compilation.
  2. Deploy standardized Render Docker service + MongoDB Atlas staging environment, execute `npm run db:verify-indexes` and (if upgrading pre-fix data) `npm run db:migrate:payer-credits:dry-run` → `db:migrate:payer-credits` after full backup, and run the live 16-item post-deployment checklist.

---

## 2. Complete Defect Remediation Register (Phase A & Phase B)

### Phase A — Must Fix (P0 / P1)

| Defect ID | Severity | Root Cause | Files Changed | Fix Implemented | Tests Executed & Actual Results |
|---|---|---|---|---|---|
| **`BUG-001`** | **Critical (P0)** | Partial migration to Vercel Serverless (`backend/vercel.json`, `backend/api/index.js`) bypassed `initSocketServer()`, broke Socket.IO WebSockets, broke in-memory household write locks & rate limiting, and pointed Flutter/CI URLs to Vercel. | Deleted `/backend/vercel.json`, `/backend/api/index.js`, `/backend/api/`; updated `/backend/package.json`, `/backend/src/config/database.js`, `/mobile/lib/core/config/app_config.dart`, `/mobile/env.production.example.json`, `/mobile/test/foundation_phase14_1_test.dart`, `/docs/02_BACKEND_DEPLOYMENT_GUIDE.md`, `/PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md` | Removed all Vercel serverless deployment artifacts and runtime branches; standardized backend on persistent Render Docker Web Service (`/render.yaml`, `/backend/Dockerfile`, `node src/server.js`); restored Render connection pool (`maxPoolSize: 20, minPoolSize: 2`); pointed Flutter & CI default production/staging URLs to Render HTTPS endpoints (`https://houseledger-api.onrender.com`). | **Executed:** `phase_ab_remediation.test.js` Test #1 (`PASS`), repo-wide `grep` confirming 0 active Vercel references (`PASS`). **Pending External Gate:** Live Render deploy + `wss://` Socket.IO check. |
| **`BUG-002`** | **Critical (P0)** | GitHub Actions workflow ran `flutter create` and overwrote committed `mobile/android/app/build.gradle.kts` (introducing deprecated `kotlinOptions` DSL incompatible with AGP 9.0 and stripping R8 minification & signing), and set `continue-on-error: true` on `flutter analyze && flutter test`. | `/.github/workflows/build-flutter-apk.yml` | Preserved committed `mobile/android/app/build.gradle.kts` (`kotlin { jvmToolchain(17) }`, `isMinifyEnabled = true`, `isShrinkResources = true`, `key.properties` signing) and `proguard-rules.pro` by deleting scaffold copies before non-destructive `cp -rn`; added explicit CI guard assertions verifying `isMinifyEnabled = true`, `isShrinkResources = true`, `jvmToolchain(17)`, and absence of `kotlinOptions`; removed `continue-on-error: true` so `flutter analyze && flutter test` are blocking gates; wired optional release keystore signing via GitHub Secrets with `if: always()` cleanup; switched `--dart-define` URLs to Render (`vars.PRODUCTION_API_BASE_URL` / `vars.PRODUCTION_SOCKET_URL`). | **Verified Statically:** Workflow YAML and `mobile/android/app/build.gradle.kts` reviewed line-by-line. **Pending External Gate:** Execute GitHub Actions workflow on push/dispatch to confirm green `flutter analyze`, `flutter test`, and signed `assembleRelease`. |
| **`BUG-003`** | **Critical (P0)** | No idempotent data migration script existed to backfill `payerCreditPaisa` & historical `payerCombinedGroupId` or reconcile materialized `Membership` caches on existing databases, causing `/members` & `/auth/*` to serve stale pre-fix balances while dashboards computed live payer-credit balances. | Created `/backend/scripts/migrateExpensePayerCredits.js`; updated `/backend/package.json`, `/docs/05_DATABASE_SETUP_AND_BACKUP_GUIDE.md`, `/docs/02_BACKEND_DEPLOYMENT_GUIDE.md`, `/PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md` | Implemented safe, idempotent CLI & programmatic migration (`db:migrate:payer-credits` and `db:migrate:payer-credits:dry-run`) supporting `--dry-run`, `--household-id=<ObjectId>`, and `--snapshot-out=<path>`. Uses pure `$set` updates only (never `$inc`), resolves historical `payerCombinedGroupId` from `CombinedGroup` active date windows, executes per household inside `withHouseholdFinancialLock` + `runInTransaction`, recomputes all `Membership` balance caches via `recalculateHouseholdBalancesInSession`, and enforces `verifyLedgerReconciliation(...).isBalanced === true` (`discrepancyPaisa === 0`) before commit. | **Executed:** `npm --prefix backend run check` (`PASS`), `phase_ab_remediation.test.js` Test #2 verifying dry-run, snapshot export, historical combined group resolution, idempotent 2× execution with 0 duplicate credits, and 0-paisa drift (`PASS`). **Pending External Gate:** Staging Atlas dry-run/apply before production cutover. |
| **`BUG-004`** | **High (P1)** | `transactionSnapshotSchema` in `ApprovalRequest.model.js` omitted `payerCreditPaisa` and `payerCombinedGroupId`, causing Mongoose `strict: true` to silently strip both fields from `originalSnapshot` in real MongoDB. | `/backend/src/models/ApprovalRequest.model.js` | Added `payerCreditPaisa: { type: Number, default: 0 }` and `payerCombinedGroupId: { type: Schema.Types.ObjectId, ref: 'CombinedGroup', default: null }` to `transactionSnapshotSchema`. | **Executed:** `phase_ab_remediation.test.js` Test #3 instantiating real Mongoose `ApprovalRequest` document and verifying `toObject().originalSnapshot` preserves both fields (`PASS`). |
| **`BUG-005`** | **High (P1)** | `socketManager.js` fell back to `origin: true` with `credentials: true` when `CORS_ORIGINS`/`CLIENT_URL` were empty in production, reflecting arbitrary browser `Origin` headers. | `/backend/src/socket/socketManager.js` | Implemented and exported `createSocketCorsOriginValidator(config)` and wired it into `initSocketServer`. Native mobile clients without an `Origin` header are allowed; any browser `Origin` must explicitly match `config.corsOrigins`; production never falls back to permissive origin reflection even when `corsOrigins` is empty. | **Executed:** `phase_ab_remediation.test.js` Test #4 verifying native mobile (no `Origin`) allowed, allowlisted origin allowed, unauthorized origin rejected, and empty allowlist in production rejects all browser origins (`PASS`). |
| **`BUG-006`** | **High (P1)** | `mobile/test/transactions_approvals_phase14_6_test.dart:797` asserted the removed heading `'Locked Equal-Share Snapshot'` after `transaction_details_screen.dart:327` was updated to `'Expense Payer Credit & Equal Shares'`. | `/mobile/test/transactions_approvals_phase14_6_test.dart` | Updated test assertion to verify `'Expense Payer Credit'` and `'Expense Payer Credit & Equal Shares'` matching `transaction_details_screen.dart:222,327`. Also updated `_FakeLedgerRepository` test doubles in `transactions_approvals_phase14_6_test.dart` and `profile_admin_navigation_phase14_7_test.dart` for `BUG-010` pagination compatibility. | **Verified Statically:** Matched exact widget text in `transaction_details_screen.dart`. **Pending External Gate:** Execute `flutter test` in CI/local Flutter SDK (not installed in container). |

---

### Phase B — Should Fix (P2) & Additional Low Fix (`BUG-013`)

| Defect ID | Severity | Root Cause | Files Changed | Fix Implemented | Tests Executed & Actual Results |
|---|---|---|---|---|---|
| **`BUG-007`** | **Medium (P2)** | Expense creation and edit-request validation checked only that `paidByMemberId` belonged to the household, allowing inactive or post-expense-date members to receive payer credit with 0 share; Flutter edit form also listed inactive members. | `/backend/src/services/transaction.service.js`, `/backend/src/services/approval.service.js`, `/mobile/lib/features/approvals/approval_request_form_screens.dart` | Enforced `isMemberEligibleOnDate(paidByMember, effectiveDate)` in `createExpenseTransaction`, `submitEditRequest`, and `approveRequest`. Filtered Flutter Edit Request Paid By dropdown to active members while preserving an existing historical inactive `tx.paidByMemberId` (labeled `(Inactive)`) if already assigned. | **Executed:** `phase_ab_remediation.test.js` Test #5 verifying deactivated and post-joining-date Paid By members return `400` on both `POST /api/v1/transactions/expenses` and `POST /api/v1/approvals/edit` (`PASS`). |
| **`BUG-008`** | **Medium (P2)** | Single-device logout removed only the refresh token hash without revoking the short-lived access token; neither `logoutController` nor `changePasswordController` evicted active Socket.IO connections. | `/backend/src/services/token.service.js`, `/backend/src/middleware/auth.middleware.js`, `/backend/src/services/auth.service.js`, `/backend/src/socket/socketManager.js`, `/backend/src/controllers/auth.controller.js` | Added unique `jti` (`crypto.randomUUID()`) to signed access tokens and bounded TTL in-memory access-token denylist checked on both HTTP `verifyAccessToken` and Socket.IO `validateLiveSocketIdentity`; updated `logoutUser` to immediately revoke caller `accessTokenJti` (and increment `tokenVersion` when logging out all sessions or last refresh token); wired immediate `disconnectUserSockets` (`USER_LOGGED_OUT` scoped to `{ onlyJti }` on single-device logout, and `PASSWORD_CHANGED` for all sockets on password change). | **Executed:** `phase_ab_remediation.test.js` Test #6 with two live WebSocket Socket.IO clients verifying single-device logout immediately evicts Device A's socket & rejects Device A's access token (`401`) while keeping Device B active, and `PUT /api/v1/auth/change-password` immediately evicts Device B's socket with `PASSWORD_CHANGED` (`PASS`). |
| **`BUG-009`** | **Medium (P2)** | `buildUserResponse` in `auth.service.js` omitted `totalExpensePayerCreditPaisa` and `netSettlementTransferPaisa` from `/auth/login`, `/auth/refresh`, and `/auth/me` membership objects. | `/backend/src/services/auth.service.js`, `/mobile/lib/features/shared/models/ledger_models.dart` | Added `totalExpensePayerCreditPaisa` and `netSettlementTransferPaisa` to `buildUserResponse` and parsed both fields in Flutter's `AuthUserProfile` model so `/auth/*` matches `/members` 1:1. | **Executed:** `phase_ab_remediation.test.js` Test #6 asserting all 5 balance breakdown fields on `GET /api/v1/auth/me` (`PASS`). |
| **`BUG-010`** | **Medium (P2)** | Flutter repository hardcoded fixed list limits (`100`/`50`) and discarded pagination metadata, hiding older records in Transactions, Approvals, Notifications, and Audit Logs. | `/mobile/lib/features/shared/repositories/houseledger_repository.dart`, `/mobile/lib/features/transactions/transaction_screens.dart`, `/mobile/lib/features/approvals/approval_screens.dart`, `/mobile/lib/features/settings/notifications_screen.dart`, `/mobile/test/transactions_approvals_phase14_6_test.dart`, `/mobile/test/profile_admin_navigation_phase14_7_test.dart` | Added `fetchTransactionsPage`, `fetchApprovalRequestsPage`, `fetchNotificationsPage`, and `fetchAuditLogsPage` returning `PaginatedResult<T>` while preserving legacy list methods; wired page state and `"Load More"` pagination controls across all 4 Flutter list views (Transaction Ledger, Approval Requests, Notifications tab, and Audit Logs tab). | **Verified Statically:** All 4 repository `*Page` methods, screen pagination states, and test doubles checked. **Pending External Gate:** Execute `flutter analyze && flutter test` in CI/local Flutter SDK. |
| **`BUG-011`** | **Medium (P2)** | Reactivating a deactivated member cleared `deactivatedDate = ''`, erasing historical inactive gaps on backdated expenses; `updateHouseholdMember` did not validate `joiningDate <= deactivatedDate`. | `/backend/src/models/Membership.model.js`, `/backend/src/services/financialEngine.service.js`, `/backend/src/services/household.service.js` | Added `activeIntervals: [{ startDate, endDate }]` schema to `Membership.model.js`; updated `isMemberEligibleOnDate` to evaluate `activeIntervals` when populated (with full backward-compatible fallback for legacy records); updated `household.service.js` to maintain interval boundaries on create/deactivate/reactivate, reject reactivation before prior deactivation date, reject `joiningDate > deactivatedDate`, and expose `activeIntervals` in member DTOs. | **Executed:** `phase_ab_remediation.test.js` Test #7 confirming deactivation on `2026-02-01` + invalid `joiningDate: 2026-02-15` rejected (`400`) + reactivation on `2026-03-01` produces two exact intervals and excludes the member from a backdated `2026-02-15` expense (`PASS`). |
| **`BUG-012`** | **Medium (P2)** | Direct backend dependency `zod@^3.24.2` had a high-severity advisory (`GHSA-mrhx-c7xc-m3w5`, fixed in `>=4.6.6`). | `/backend/package.json`, `/backend/package-lock.json`, `/backend/src/socket/socketEvents.js` | Upgraded `zod` to `^4.6.7` and updated `socketEvents.js` `z.record(z.string(), z.unknown())` for Zod v4 compatibility. | **Executed:** `npm --prefix backend test` (`137/137 PASS`), `phase_ab_remediation.test.js` Test #8 (`PASS`), and `npm --prefix backend audit --json` (`0` vulnerabilities across all severities — `PASS`). |
| **`BUG-013`** | **Low (P3)** | `connectDatabase()` attached duplicate `mongoose.connection.on('error'|'disconnected')` listeners on every reconnect attempt. | `/backend/src/config/database.js` | Added one-time `connectionListenersAttached` module guard before attaching `error` and `disconnected` listeners. | **Executed:** `phase_ab_remediation.test.js` Test #1 (`PASS`). |

---

## 3. Executed Verification Evidence vs. External Gates

### 3.1 Executed Commands & Actual Results (This Container)

| Verification Command | Exit Code | Actual Result |
|---|---:|---|
| `npm --prefix backend run check` | `0` | **PASS** — Syntax validated for `src/server.js`, `src/app.js`, `src/scripts/bootstrapAdmin.js`, `scripts/verifyIndexes.js`, `scripts/migrateExpensePayerCredits.js`. |
| `npm --prefix backend test` | `0` | **PASS** — **`137/137` tests passed across `27` suites** (`fail: 0`, `cancelled: 0`, `skipped: 0`, `duration_ms: 21041.93`). Includes `15/15` Expense Payer Credit tests, `8/8` Phase A/B Remediation tests, `114/114` Phases 13–17 tests. Phase 16 benchmark: `txCount=600`, `dashboardMs=15.00`, `listSearchMs=18.73`. |
| `npm --prefix backend audit --json` | `0` | **PASS** — `{"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}` (`zod@^4.6.7`). |
| `grep -rniE 'vercel' backend mobile .github render.yaml docs/02_* docs/05_*` | `0` | **PASS** — Zero active Vercel configs, URLs, or runtime branches (matches limited strictly to negative assertions in `phase_ab_remediation.test.js` and the non-serverless policy note in `docs/02_BACKEND_DEPLOYMENT_GUIDE.md`). |

### 3.2 Unexecuted External Verification Gates (Not Available in Container)

| External Gate | Why Not Executed Here | Exact Command / Action Required Externally |
|---|---|---|
| **Flutter Static Analysis (`flutter analyze`)** | `flutter` / `dart` SDK not installed in container | Run via GitHub Actions (`.github/workflows/build-flutter-apk.yml`) or locally: `cd mobile && flutter pub get && flutter analyze` |
| **Flutter Automated Test Suite (`89` tests across 11 files)** | `flutter` / `dart` SDK not installed in container | Run via GitHub Actions or locally: `cd mobile && flutter test --reporter expanded` |
| **Android Release APK & Play Store AAB Build** | Flutter & Android SDK / release keystore not present in container | Trigger GitHub Actions with `ANDROID_KEYSTORE_*` secrets or run `flutter build apk --release` & `flutter build appbundle --release` with `--dart-define=APP_ENV=production --dart-define=API_BASE_URL=https://<render-host>/api/v1 --dart-define=SOCKET_URL=https://<render-host>` |
| **Live MongoDB Atlas Index Sync, Migration & Real-DB Transactions** | `mongod` / Atlas credentials unavailable in container | Run against staging MongoDB Atlas first: `npm --prefix backend run db:verify-indexes` and `npm --prefix backend run db:migrate:payer-credits:dry-run` |
| **Live Render Staging Deployment & Multi-Device Socket.IO E2E** | No Render account credentials in container | Deploy `/render.yaml` to Render, verify `/health` and `/health/ready`, and test two physical Android devices on `wss://` |

---

## 4. Migration Safety, Idempotency & Recovery Verification (`BUG-003`)

Implemented in `/backend/scripts/migrateExpensePayerCredits.js` and documented in `/docs/05_DATABASE_SETUP_AND_BACKUP_GUIDE.md` (Section 5.4):

1. **Zero Historical Financial Alteration:** Never modifies `amountPaisa`, `effectiveDate`, `yearMonth`, `shares[]`, `createdByUserId`, `createdByMemberId`, `paidByMemberId`, `status`, or `AuditLog` documents.
2. **Idempotent `$set` Only (Zero Duplicate Payer Credits):**
   - Sets `payerCreditPaisa = amountPaisa` on `EXPENSE` records (and `0` on non-`EXPENSE`) only when missing or inconsistent.
   - Resolves historical `payerCombinedGroupId` from `CombinedGroup` active date windows (`combinedDate`..`uncombinedDate`) when missing, without overwriting already-attributed historical values.
   - Re-materializes `Membership` cached balances deterministically via `recalculateHouseholdBalancesInSession` from the full active ledger — never using `$inc`.
   - Verified in `phase_ab_remediation.test.js` Test #2: executing the migration twice yields `0` mutations on Run #2 and byte-identical balances (`0` duplicate credits).
3. **ACID Safety & Zero-Drift Gate:** Each household runs inside `withHouseholdFinancialLock` + `runInTransaction` and verifies `verifyLedgerReconciliation(...).isBalanced === true` (`discrepancyPaisa === 0`) before committing.
4. **Dry-Run & Recoverability:**
   - `--dry-run` plans all changes and computes before/after balances with zero database writes.
   - `--snapshot-out=<path>` exports full pre-migration/post-migration JSON snapshots for audit traceability.
   - `--household-id=<ObjectId>` enables phased single-household rollout.
   - Rollback is fully supported via MongoDB Atlas Cloud Backup Snapshot / Point-in-Time Recovery (PITR) and `./backend/scripts/backup-mongodb.sh` + `./backend/scripts/restore-mongodb.sh`.

---

## 5. Render Docker Backend Standardization Verification (`BUG-001`, `BUG-005`, `BUG-013`)

- **Hosting Blueprint:** `/render.yaml` (`runtime: docker`, `dockerContext: ./backend`, `dockerfilePath: ./backend/Dockerfile`, `healthCheckPath: /health/ready`, all secrets `sync: false`).
- **Entrypoint:** Persistent Node.js server (`node src/server.js`) initializing Express REST API, Socket.IO WebSockets, per-household write locks, JTI access-token denylist, and tiered rate limiters.
- **Database Pooling & Listener Safety (`backend/src/config/database.js`):** Standardized on `maxPoolSize: 20`, `minPoolSize: 2`, `serverSelectionTimeoutMS: 10000`, with `connectionListenersAttached` preventing duplicate Mongoose event logs.
- **CORS & WebSocket Security (`backend/src/app.js`, `backend/src/socket/socketManager.js`):** Both HTTP and Socket.IO enforce identical strict production allowlist semantics (allowing native Flutter mobile clients with no `Origin`, rejecting all unapproved browser origins, and never falling back to `origin: true` or `*`).
- **Vercel Removal:** `/backend/vercel.json`, `/backend/api/index.js`, and `/backend/api/` deleted; all Flutter configs and CI defaults switched to Render HTTPS endpoints.

---

## 6. Flutter CI / Android Release Pipeline Verification (`BUG-002`, `BUG-006`)

Updated `/.github/workflows/build-flutter-apk.yml`:
1. **Preserves Hardened Gradle Build:** Removes `flutter create` scaffold `android/app/build.gradle.kts` and `android/app/proguard-rules.pro` before non-destructive `cp -rn`, preserving committed `kotlin { jvmToolchain(17) }`, `isMinifyEnabled = true`, `isShrinkResources = true`, and `key.properties` signing.
2. **Automated Gradle Guard Step:** Fails fast in CI if `isMinifyEnabled = true`, `isShrinkResources = true`, or `jvmToolchain(17)` is missing, or if deprecated `kotlinOptions` reappears.
3. **Mandatory Quality Gates:** Removed `continue-on-error: true` — both `flutter analyze` and `flutter test --reporter expanded` now block APK packaging on any warning/failure.
4. **Release Keystore Signing:** Supports base64-encoded production keystore injection via GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `ANDROID_STORE_PASSWORD`) with guaranteed `if: always()` cleanup of temporary signing files.
5. **Render Production Endpoints:** Injects `--dart-define=APP_ENV=production`, `API_BASE_URL`, and `SOCKET_URL` targeting Render (`vars.PRODUCTION_API_BASE_URL` / `vars.PRODUCTION_SOCKET_URL`).

---

## 7. Remaining Defects & Deferred Phase C Items

All **Phase A (Must Fix)** and **Phase B (Should Fix)** defects (`BUG-001`–`BUG-012`) plus `BUG-013` are resolved. Only **1 Low-priority Phase C item (`BUG-014`)** remains deferred for post-launch optimization:

| Remaining Item | Severity | Summary & Planned Disposition |
|---|---|---|
| **`BUG-014`** (Phase C — Partial) | **Low (P3)** | Already resolved sub-items: Vercel blocking `/health` (deleted with Vercel) and stale `PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md` doc (updated). Remaining low-priority polish for Phase C: (1) add compound MongoDB indexes `{ householdId: 1, paidByMemberId: 1, status: 1 }` and `{ householdId: 1, payerCombinedGroupId: 1, status: 1 }` in `Transaction.model.js`, (2) update legacy JSDoc comment in `transaction.service.js`, (3) optionally surface `Expense Payer Credits` caption directly on `HeroBalanceCard` in `main_dashboard_screen.dart`, and (4) add real-MongoDB CI container test job. |

---

## 8. Updated Production Release Checklist (Ordered Gate)

> **STOP GATE:** Do not execute steps 3–6 until explicit user approval is given for live deployment and production database migration.

1. [ ] **Verify Repaired Flutter CI Workflow:** Push changes to GitHub and confirm `Build HouseLedger Android APK` passes `flutter analyze` (0 issues), all `flutter test` suites (100% pass), Gradle hardening checks, and produces a signed, R8-minified release APK.
2. [ ] **Configure Render & MongoDB Atlas Staging:** Deploy `/render.yaml` to a Render staging service with distinct `>= 32`-char `JWT_*` secrets, explicit `CORS_ORIGINS`, and MongoDB Atlas Replica Set URI (`M0`/`M10+`). Verify `GET /health` and `GET /health/ready` return `200 OK`.
3. [ ] **Staging Database Index Sync & Migration Dry-Run:** Run `npm --prefix backend run db:verify-indexes` and (against a clone of existing production data) run `npm --prefix backend run db:migrate:payer-credits:dry-run` → `db:migrate:payer-credits` → second `--dry-run` confirming `0` pending updates and `discrepancyPaisa === 0`.
4. [ ] **Execute Live 16-Item Post-Deployment Verification:** Test all 16 scenarios in `/PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md` (Section 3) using two physical Android devices connected over HTTPS & `wss://` (including Expense Payer Credit, Combined Group 2-share + 50/50 uncombine, Peer Approval `originalSnapshot` in real MongoDB, immediate logout/password-change socket eviction, and `"Load More"` pagination).
5. [ ] **Production Cutover (After Approval):** Take mandatory MongoDB Atlas Snapshot + `./backend/scripts/backup-mongodb.sh`, deploy production Render Docker service, run `npm run db:verify-indexes`, run `db:migrate:payer-credits:dry-run` then `db:migrate:payer-credits` (if upgrading pre-fix data), and verify `reconciliation.isBalanced === true`.
6. [ ] **Build & Publish Signed Android Release:** Build signed `app-release.apk` / `app-release.aab` pointing to the verified live Render HTTPS domain and complete Google Play Console release checks.
