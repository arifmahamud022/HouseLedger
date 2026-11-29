# PHASE 17 — PRODUCTION DEPLOYMENT & APPLICATION RELEASE REPORT

**Application:** HouseLedger (Household Management & Shared Expense Tracking)  
**Version:** `1.0.0` (Android `versionName: 1.0.0`, `versionCode: 1`, `applicationId: com.houseledger.mobile`)  
**Report Date:** 2026-11-29  
**Strict Honesty Policy:** Artifacts or live deployments that could not be built/executed in this cloud container (due to unavailable Flutter SDK, Android keystore, or external cloud hosting credentials) are explicitly marked **Prepared — Local/Cloud Execution Required** and are **NOT** claimed as generated binaries or live deployed endpoints.

---

## 1. Production Preparation Completed & Verified

### 1.1 Backend Production Preparation (`/backend`)
- **Production Environment Validation (`backend/src/config/env.js`):** Zod-validated immutable config enforcing distinct `>= 32`-character `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `JWT_RESTRICTED_SECRET`, `BCRYPT_SALT_ROUNDS` (10–14, default 12), explicit CORS allowlist (wildcard `*` rejected in `NODE_ENV=production`), and tiered rate limiters.
- **Idempotent Admin Bootstrap (`backend/src/scripts/bootstrapAdmin.js`):** Safe on every server restart; creates initial Household + Admin once via environment variables and safely skips if an Admin already exists.
- **Health & Readiness Endpoints (`backend/src/routes/health.routes.js`):**
  - `GET /health` & `GET /api/v1/health` — Liveness probe (`200 OK`, uptime, MongoDB state).
  - `GET /health/ready` & `GET /api/v1/health/ready` — Load-balancer readiness probe (`200 OK` when MongoDB connected; `503 SERVICE_UNAVAILABLE` when disconnected).
- **Logging & Error Handling:** Pino structured JSON logger with strict credential redaction (`authorization`, `set-cookie`, passwords, tokens); centralized `errorHandler.js` suppresses stack traces in production and normalizes MongoDB outages to `503 DATABASE_UNAVAILABLE`.
- **Container & Managed Hosting Blueprint:**
  - `backend/Dockerfile` (multi-stage non-root Node 22 Alpine image with `/health/ready` `HEALTHCHECK`)
  - `backend/.dockerignore`
  - `render.yaml` (Render Web Service blueprint with `healthCheckPath: /health/ready` and all secrets marked `sync: false`)
- **Git Secret Protection:** Hardened `/.gitignore`, `/backend/.gitignore`, and `/mobile/.gitignore` to block `.env*`, `*.jks`, `*.keystore`, `*.p12`, `key.properties`, `env.*.json`, `backups/`, and `*.archive.gz`.

### 1.2 Database Preparation (`/backend/src/models` & `/backend/scripts`)
- Audited all **8 MongoDB collections** (`User`, `Household`, `Membership`, `CombinedGroup`, `Transaction`, `ApprovalRequest`, `AuditLog`, `Notification`) — verified immutable references, integer-paisa invariants, partial unique indexes (preventing duplicate active Combined Groups, concurrent pending Approval Requests, and duplicate idempotency keys), soft-reversal historical preservation, and append-only `AuditLog` middleware protection.
- Added `backend/scripts/verifyIndexes.js` (`npm --prefix backend run db:verify-indexes`) to synchronize and verify all indexes on production MongoDB Atlas.
- Added `backend/scripts/backup-mongodb.sh` (gzip archive + SHA-256 checksum + retention pruning) and `backend/scripts/restore-mongodb.sh` (checksum-verified disaster recovery) alongside MongoDB Atlas Continuous Cloud Backup (PITR) instructions.

### 1.3 Flutter Production & Android Release Preparation (`/mobile`)
- **Production Config (`mobile/lib/core/config/app_config.dart`, `mobile/lib/main.dart`, `mobile/env.production.example.json`):**
  - Environment injection via `--dart-define` / `--dart-define-from-file=env.production.json` (zero backend secrets in Flutter).
  - Network debug logging automatically disabled when `APP_ENV=production`.
  - Startup guard `AppConfig.assertValidConfiguration()` enforces `https://` for both `API_BASE_URL` and `SOCKET_URL` in production builds.
- **Android Release Configuration (`/mobile/android/`):**
  - `app/build.gradle.kts`: Package ID `com.houseledger.mobile`, `minSdk = 23`, release signing loaded exclusively from gitignored `key.properties` (fails fast if missing; zero hardcoded passwords), R8 minification & resource shrinking (`isMinifyEnabled = true`, `isShrinkResources = true`).
  - `key.properties.example`: Clean signing template.
  - `app/proguard-rules.pro`: Preserves Flutter engine and `flutter_secure_storage` / Tink crypto classes.
  - `app/src/main/AndroidManifest.xml`: App label `HouseLedger`, least-privilege permissions (`INTERNET`, `ACCESS_NETWORK_STATE` only), `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, `android:networkSecurityConfig="@xml/network_security_config"`.
  - `res/xml/network_security_config.xml` (strict HTTPS-only release) + `src/debug/res/xml/network_security_config.xml` (debug-only local loopback exception).
  - Adaptive launcher icon (`mipmap-anydpi-v26/ic_launcher.xml`, `drawable/ic_launcher_foreground.xml`) and branded splash screen (`drawable/launch_background.xml`, `values/styles.xml`, `values/colors.xml`).

---

## 2. Executed Verification Results (Automated Backend Checks)

| Check | Command | Status | Result |
| --- | --- | --- | --- |
| Backend Syntax Check | `npm --prefix backend run check` | **EXECUTED — PASS** | `server.js`, `app.js`, `bootstrapAdmin.js`, `verifyIndexes.js` valid |
| Backend Automated Test Suite (Phases 13–17) | `npm --prefix backend test` | **EXECUTED — PASS** | **114/114 tests passed across 25 suites** (0 failures, 17.57s) |
| Phase 17 Production Readiness Suite | `backend/tests/phase17.production_readiness.test.js` | **EXECUTED — PASS** | Verified production secret validation, wildcard CORS `*` rejection, `/health/ready` 503 vs 200 |
| Flutter Secret & Raw-Type Static Scan | `grep` across `mobile/lib` & `mobile/test` | **EXECUTED — PASS** | 0 hardcoded secrets; 0 raw `Map`/`List` violations |

---

## 3. Production Post-Deployment Verification Checklist (Section 6)

> **Status:** **NOT YET EXECUTED AGAINST LIVE CLOUD PRODUCTION** (no external cloud hosting credentials, MongoDB Atlas URI, or Flutter/Android build toolchain exist in this container). Execute all 16 checks against your live HTTPS deployment and signed release APK before Play Store submission:

- [ ] **0. Health Checks:** `GET https://<api>/health` returns `200`; `GET https://<api>/health/ready` returns `200` with `database.isConnected: true`.
- [ ] **1. Admin Login:** Login with bootstrapped Admin credentials succeeds via release APK.
- [ ] **2. Mandatory Password Change:** New/reset user forced to change password; cannot bypass to Dashboard.
- [ ] **3. Member Creation:** Admin creates 3 active members; temporary password never exposed in responses/logs.
- [ ] **4. Member Login:** Member completes mandatory password change and lands on Dashboard.
- [ ] **5. Deposit Creation:** Admin adds individual deposit and verifies instant balance update.
- [ ] **6. Expense Creation:** Member adds shared expense (testing `Paid By` ≠ `Created By` with 0 automatic credit).
- [ ] **7. Main Dashboard:** Total Household Balance = sum of member balances (`discrepancyPaisa === 0`).
- [ ] **8. Individual Member Dashboard:** Displays accurate deposits, expense shares, monthly summary, and history.
- [ ] **9. Combined Member Creation:** Admin combines 2 active members into one Combined Group.
- [ ] **10. Combined Balance & History:** Group shows aggregated balance, deposits, and deduplicated history preserving original creator & Paid By names.
- [ ] **11. Expense Split for Combined Members:** Shared expense still divides by total individual active members (Combined Group = 2 shares).
- [ ] **12. Uncombine & Equal Balance Distribution:** Uncombine splits balance deterministically 50/50 (verify odd/negative balance) with 0-paisa loss and preserved audit history.
- [ ] **13. Negative Balance Handling:** Member with negative balance can still log expenses, submit requests, and approve peer requests.
- [ ] **14. Approval Workflow:** Requester and original creator blocked from approving; third member approves edit/delete and balances recalculate accurately.
- [ ] **15. Real-Time Socket.IO Updates:** Two devices logged into the same household receive instant updates over `wss://` on deposit/expense/approval/combine events.
- [ ] **16. Logout & Session Expiration:** Logout revokes refresh token; expired access token refreshes cleanly once or redirects to Login when revoked.

---

## 4. Final Deliverables Status Matrix

| Deliverable | Location | Status |
| --- | --- | --- |
| Production-ready Backend | `/backend` (`Dockerfile`, `render.yaml`, `scripts/`, hardened `env.js` & `health.routes.js`) | **READY & TESTED (114/114 tests passing)** |
| Production-configured Flutter Application | `/mobile` (`app_config.dart`, `env.production.example.json`, `android/` release manifest/signing/ProGuard/network security/icon/splash) | **CONFIGURED — Local `flutter analyze` & `flutter test` required** |
| Release APK (`app-release.apk`) | Build via `/docs/03_FLUTTER_BUILD_AND_ANDROID_RELEASE_GUIDE.md` | **NOT GENERATED IN CONTAINER (Flutter SDK & release keystore required locally)** |
| Signed Play Store AAB (`app-release.aab`) | Build via `/docs/03_FLUTTER_BUILD_AND_ANDROID_RELEASE_GUIDE.md` | **NOT GENERATED IN CONTAINER (Flutter SDK & release keystore required locally)** |
| Live Cloud Backend Deployment | Deploy via `/render.yaml` & `/docs/02_BACKEND_DEPLOYMENT_GUIDE.md` | **NOT DEPLOYED FROM CONTAINER (Cloud hosting & Atlas credentials required)** |
| Complete Handover Documentation (10 Guides) | `/docs/01_*.md` through `/docs/10_*.md` | **COMPLETE** |
| Database Setup & Backup Scripts/Guide | `/backend/scripts/` & `/docs/05_DATABASE_SETUP_AND_BACKUP_GUIDE.md` | **COMPLETE** |
| QA & Production Reports | `/QA_REPORT_PHASE16.md` & `/PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md` | **COMPLETE** |

---

## 5. Known Limitations & Future Improvement Recommendations

1. **Local Release Build & Live Cloud Verification Gate:** Because `flutter`, `dart`, `mongod`, and cloud provider credentials are not present in this container, the final release team must run `flutter analyze`, `flutter test`, `flutter build apk --release`, `flutter build appbundle --release`, deploy to Render + MongoDB Atlas, and complete the 16-item Production Verification Checklist above before submitting to Google Play.
2. **Dependency Advisory (`zod <4.6.6` — `GHSA-mrhx-c7xc-m3w5`):** Currently mitigated by Express's `100kb` JSON payload cap and rate limiting. Plan a Zod v3 → v4 migration in a post-launch maintenance sprint to reach zero high-severity `npm audit` findings.
3. **Horizontal Scaling Beyond 1 Backend Instance:** Socket.IO rooms currently run in-memory on a single Node.js instance (sufficient for hundreds of concurrent households). Before scaling to multiple load-balanced replicas, configure `@socket.io/redis-adapter` and sticky sessions.
4. **Push Notifications (FCM):** Real-time updates currently sync live while the app is open via Socket.IO and on reopen via REST refresh. Adding Firebase Cloud Messaging (FCM) for background push alerts on pending approvals is a high-value v1.1 enhancement.
5. **CSV / PDF Monthly Statement Export:** Adding downloadable monthly ledger statements for household record-keeping is recommended for v1.1.
6. **Play Store Reviewer Account:** Because HouseLedger uses closed household accounts with no public sign-up, keep a dedicated staging/demo Admin & Member credential ready for Google Play Console **App Access** review.
