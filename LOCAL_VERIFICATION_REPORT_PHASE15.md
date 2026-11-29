# PHASE 15.1 — Local Environment Verification & Remaining Integration Validation Report

**Date:** 2026-11-28  
**Project:** HouseLedger Household Management Application (`/backend` + `/mobile`)  
**Reference:** `INTEGRATION_REPORT_PHASE15.md` (Section 7)  
**Target Local OS:** Windows 11 (PowerShell 5.1 / PowerShell 7+)

---

## 1. Final Phase 15 Completion Status

> **STATUS: PARTIALLY VERIFIED — PENDING LOCAL EXECUTION (DO NOT START PHASE 16 YET)**
>
> - **Backend Automated & Contract Integration:** **VERIFIED** (103 / 103 automated tests passing across 23 suites, live Express HTTP + real-TCP Socket.IO v4 E2E suite passing, syntax check passing, `/api/v1/health` verified in-process).
> - **Local MongoDB Replica-Set Persistence:** **UNVERIFIED** (`mongod` and `mongosh` are not installed in this cloud container).
> - **Flutter Static Analysis, Unit/Widget/Contract Tests & Live Android App:** **UNVERIFIED** (`flutter` and `dart` SDKs are not installed in this cloud container, and `/mobile/android/` platform runner files must be scaffolded locally before `flutter run`).
>
> **Gate to Phase 16:** Phase 15 must remain open until every command and checklist item in Sections 5, 6, and 7 below is executed on your Windows 11 machine and passes with zero errors.

---

## 2. Cloud Environment Audit (Actual Observed Tooling)

Executed in container to verify actual prerequisites:

| Tool | Observed Status | Version / Path | Impact |
|---|---|---|---|
| `node` | **Installed** | `v22.23.4` (`/usr/local/bin/node`) | Satisfies `backend/package.json` (`>=20.0.0`) |
| `npm` | **Installed** | `10.9.9` (`/usr/local/bin/npm`) | Backend scripts & test runner operational |
| `adb` | Installed | `/opt/android/sdk/platform-tools/adb` | No emulator available in container |
| `mongod` | **NOT INSTALLED** | — | Cannot run live MongoDB replica-set ACID transactions |
| `mongosh` | **NOT INSTALLED** | — | Cannot initialize/verify replica set `rs0` |
| `flutter` | **NOT INSTALLED** | — | Cannot run `flutter doctor`, `pub get`, `analyze`, `test`, or `run` |
| `dart` | **NOT INSTALLED** | — | Cannot run Dart static analyzer or unit tests |
| `docker` | **NOT INSTALLED** | — | Cannot spin up containerized MongoDB replica set |

---

## 3. Verified Commands & Actual Test Results (Executed in Container)

Only commands actually executed and observed are listed below. **No results were fabricated.**

| Command Executed | Exit Code | Actual Observed Result |
|---|---|---|
| `npm --prefix backend run check` | `0` | **PASS** — `node --check src/server.js && node --check src/app.js && node --check src/scripts/bootstrapAdmin.js` completed with 0 syntax errors. |
| `node --test backend/tests/phase15.e2e.integration.test.js` | `0` | **2 / 2 PASS (0 fail, 3.79s)** — Scenarios A–I E2E across live Express HTTP + real-TCP Socket.IO v4 WebSocket server + approval workflows + negative & odd-paisa 50/50 uncombine split + JWT refresh/reset/deactivation/logout. |
| `npm --prefix backend test` | `0` | **103 / 103 PASS across 23 suites (0 fail, 0 skipped, 14.30s)** — All backend suites from Phases 13.1–13.11 and Phase 15 passed. |
| In-process Express HTTP `GET /api/v1/health` probe | `0` | **HTTP 200 OK** — Returned `{"success":true,"message":"Service healthy","data":{"status":"ok","service":"houseledger-api","uptimeSeconds":0,...,"database":{"readyState":0,"state":"disconnected","isConnected":false}}}` (expected `disconnected` without `mongod`). |

---

## 4. Environment Issues, Config Audit Findings & Fixes Applied in Phase 15.1

### 4.1 Real Project Configuration & Prerequisite Gaps Identified

1. **Missing Flutter Android Platform Directory (`/mobile/android/`):**
   - Inspection of `/mobile` shows `lib/`, `test/`, `pubspec.yaml`, `analysis_options.yaml`, `.gitignore`, and `FLUTTER_COMPLETION_REPORT.md` — **no `android/` runner directory exists yet**.
   - Running `flutter run` directly inside `/mobile` will fail until `flutter create . --platforms=android` is run locally (safe & non-destructive; preserves `lib/` and `test/`).
2. **Android 9+ Cleartext HTTP Restriction vs. Default Local Dev URL:**
   - `mobile/lib/core/config/app_config.dart` defaults in development to:
     - `API_BASE_URL = http://10.0.2.2:5000/api/v1`
     - `SOCKET_URL = http://10.0.2.2:5000`
   - Android API 28+ blocks cleartext `http://` and `ws://` traffic by default. After scaffolding `mobile/android/`, `android:usesCleartextTraffic="true"` (for local dev builds) or a `network_security_config.xml` allowing `10.0.2.2` and `127.0.0.1` must be added to `mobile/android/app/src/main/AndroidManifest.xml`, otherwise Dio and Socket.IO will fail with `SocketException` / `CLEARTEXT communication to 10.0.2.2 not permitted`.
3. **Backend `.env` File Must Be Created with Strict Validation Rules:**
   - Only `backend/.env.example` exists in the repo; `backend/.env` is gitignored and must be created locally.
   - Verified against `backend/src/config/env.js`:
     - `MONGODB_URI` **must** connect to a **MongoDB Replica Set** (e.g. `mongodb://127.0.0.1:27017/houseledger?replicaSet=rs0`). `backend/src/config/database.js` (`runInTransaction`) uses multi-document ACID transactions with `readConcern: snapshot` and `writeConcern: majority`, which fail on standalone `mongod`.
     - `JWT_ACCESS_SECRET` (or `JWT_SECRET`), `JWT_REFRESH_SECRET`, and `JWT_RESTRICTED_SECRET` must **each be >= 32 characters** and **all three must be distinct** (`env.js` throws at boot if any two match).
     - `BCRYPT_SALT_ROUNDS` must be an integer between `10` and `14` (default `12`).
     - `INITIAL_HOUSEHOLD_NAME`, `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL`, and `INITIAL_ADMIN_PASSWORD` (`>= 8` chars) are required by `npm run bootstrap:admin` (and are also run idempotently on server boot).
4. **CORS & Socket.IO Configuration Verification:**
   - `backend/src/app.js` explicitly allows native mobile requests with no `Origin` header (`if (!origin) return callback(null, true)`) and allows `Content-Type`, `Authorization`, `X-Request-Id`, and `Idempotency-Key`.
   - `backend/src/socket/socketManager.js` authenticates JWT from `handshake.auth.token` (matching Flutter `socket_io_client` `^3.0.2` `.setAuth({'token': accessToken})`) over WebSocket transport (`['websocket']`).
5. **Command Syntax Discrepancy in `INTEGRATION_REPORT_PHASE15.md` Section 7:**
   - Section 7 used POSIX shell line continuations (`\`). Exact Windows 11 PowerShell commands (using backtick `` ` `` and native PowerShell cmdlets) are provided in Section 6 below.

### 4.2 Minor Fixes Applied During Phase 15.1 Audit
- **Strict Dart Analyzer Type Hygiene (`mobile/analysis_options.yaml` enables `strict-casts: true`, `strict-inference: true`, `strict-raw-types: true`):**
  - Updated `mobile/lib/core/network/api_client.dart` (`_unwrapPaginationMeta`), `mobile/lib/core/realtime/socket_service.dart` (socket callbacks + `handleIncomingEvent`), and `mobile/test/integration_phase15_test.dart` to use explicit `Map<dynamic, dynamic>` and `dynamic` parameter annotations instead of raw `Map` / untyped closures.
  - **Note for local `flutter analyze`:** Pre-existing Phase 14 files (`houseledger_repository.dart`, `auth_repository.dart`, `ledger_models.dart`) still contain `as Map` / `is Map` expressions that `strict-raw-types: true` may report as `info`/`warning` notices locally; address them only if `flutter analyze` reports them.

---

## 5. Unverified Tests & Remaining Blockers

### 5.1 Unverified Backend Items (Require Local MongoDB Replica Set)
- [ ] `npm install` on Windows 11 host
- [ ] Real `backend/.env` loading against live `mongod --replSet rs0`
- [ ] `npm run bootstrap:admin` creating initial Household + Admin in real MongoDB
- [ ] Live `npm run dev` HTTP server listening on port `5000` with `database.isConnected: true` on `GET /api/v1/health`
- [ ] Live Socket.IO WebSocket handshake & room sync against real MongoDB persistence

### 5.2 Unverified Flutter Items (Require Local Flutter SDK + Android SDK/Emulator)
- [ ] `flutter doctor -v` (confirm Flutter `>= 3.22` / Dart `>= 3.4.0 < 4.0.0` per `pubspec.yaml`, Android toolchain, and Android Emulator)
- [ ] `flutter create . --platforms=android` (scaffold missing `/mobile/android/` runner)
- [ ] Enable dev cleartext HTTP in `mobile/android/app/src/main/AndroidManifest.xml`
- [ ] `flutter pub get`
- [ ] `flutter analyze`
- [ ] `flutter test` across all **10 Flutter test files** in `/mobile/test/`:
  1. `auth_phase14_2_test.dart`
  2. `currency_and_widgets_test.dart`
  3. `dashboard_phase14_3_test.dart`
  4. `financial_entry_phase14_5_test.dart`
  5. `foundation_phase14_1_test.dart`
  6. `integration_phase15_test.dart`
  7. `mandatory_password_change_test.dart`
  8. `members_combined_phase14_4_test.dart`
  9. `profile_admin_navigation_phase14_7_test.dart`
  10. `transactions_approvals_phase14_6_test.dart`
- [ ] Android APK build & launch (`flutter run`) connected to live local backend (`http://10.0.2.2:5000`)

### 5.3 Unverified End-to-End UI Walkthrough Checklist (Run Locally on Android Emulator/Device)
- [ ] Admin login (`POST /api/v1/auth/login`) -> reaches Main Dashboard
- [ ] Admin creates Member A & Member B -> both require first-login password change
- [ ] Member login with temp password -> redirected to Mandatory Password Change -> cannot access Dashboard beforehand -> changes password -> lands on Dashboard
- [ ] Member management (edit member info, deactivate/reactivate, Admin password reset forcing next-login change)
- [ ] Combined Member creation (Admin combines Member A & B -> shown as 1 Combined Group on Dashboard with `2` member badge)
- [ ] Expense creation with Combined Members (`Paid By` = Member B, `Created By` = Member A -> equal 3-way split, Combined Group takes 2 individual shares, `Paid By` gets 0 credit)
- [ ] Deposit creation (Admin-only deposit to Member A -> Combined Group balance aggregates accurately; original recipient & creator preserved)
- [ ] Combined balance & unified transaction history (zero duplicate records; original creator & payer names preserved)
- [ ] Approval workflow (Member submits Edit/Delete request -> self/creator cannot approve -> eligible peer approves -> balances recalculate; Delete becomes `REVERSED`, never hard-deleted)
- [ ] Uncombine preview & execution (positive 50/50 split + negative balance test case -> `BALANCE_TRANSFER` created, historical group & transactions preserved)
- [ ] Real-time Socket.IO updates across two concurrent sessions/devices (e.g. emulator + second emulator/device) without manual reload
- [ ] Session expiration, silent JWT refresh, Admin deactivation immediate eviction (`ACCOUNT_DEACTIVATED`), and Logout confirmation wiping secure storage

---

## 6. Exact Windows 11 PowerShell Verification Commands

Run these steps in order from the **repository root** (replace `<REPO_ROOT>` with your actual project folder path, e.g., `C:\Projects\houseledger`).

### Step A — Start Local MongoDB Single-Node Replica Set (`rs0`)

> Prerequisite: MongoDB Community Server (`mongod`) + MongoDB Shell (`mongosh`) installed on Windows 11.

**PowerShell Terminal 1 (MongoDB Replica Set):**
```powershell
# Create a local data directory for the replica set
New-Item -ItemType Directory -Force -Path "C:\data\db-rs0" | Out-Null

# Start mongod as replica set rs0 on localhost:27017
mongod --replSet rs0 --port 27017 --dbpath "C:\data\db-rs0" --bind_ip 127.0.0.1
```

**PowerShell Terminal 2 (Initialize `rs0` once):**
```powershell
mongosh --eval 'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })'
mongosh --eval 'rs.status().myState'
# Expected output: 1 (PRIMARY)
```

### Step B — Configure, Test, Bootstrap & Start Backend

**PowerShell Terminal 2 (Backend):**
```powershell
Set-Location "<REPO_ROOT>\backend"

# 1. Install dependencies & verify Node version (>= 20)
node -v
npm install

# 2. Create backend\.env from template (only if not already present)
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env" }

# 3. Generate 3 DISTINCT 64-hex-char secrets (>= 32 chars each)
$accessSecret     = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$refreshSecret    = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$restrictedSecret = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 4. Write clean local development .env (edit Admin password/email as preferred)
@"
NODE_ENV=development
PORT=5000
LOG_LEVEL=info
MONGODB_URI=mongodb://127.0.0.1:27017/houseledger?replicaSet=rs0
JWT_ACCESS_SECRET=$accessSecret
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=$refreshSecret
JWT_REFRESH_EXPIRES_IN=30d
JWT_RESTRICTED_SECRET=$restrictedSecret
JWT_RESTRICTED_EXPIRES_IN=15m
BCRYPT_SALT_ROUNDS=12
CLIENT_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=300
AUTH_RATE_LIMIT_WINDOW_MS=900000
AUTH_RATE_LIMIT_MAX_REQUESTS=20
MUTATION_RATE_LIMIT_WINDOW_MS=60000
MUTATION_RATE_LIMIT_MAX_REQUESTS=60
INITIAL_HOUSEHOLD_NAME=HouseLedger Home
INITIAL_ADMIN_NAME=Household Admin
INITIAL_ADMIN_EMAIL=admin@houseledger.local
INITIAL_ADMIN_PASSWORD=AdminPass#2026
INITIAL_ADMIN_MUST_CHANGE_PASSWORD=false
"@ | Set-Content -Path ".env" -Encoding UTF8

# 5. Run syntax check & full backend test suite (expected: 103/103 pass)
npm run check
npm test

# 6. Bootstrap initial Household & Admin into MongoDB replica set
npm run bootstrap:admin

# 7. Start the backend API + Socket.IO server (keep this terminal open)
npm run dev
```

### Step C — Verify Live Backend Health & Socket.IO Handshake

**PowerShell Terminal 3 (API & Socket Smoke Checks):**
```powershell
# 1. Verify /api/v1/health reports database.isConnected = True
$health = Invoke-RestMethod -Uri "http://127.0.0.1:5000/api/v1/health" -Method Get
$health | ConvertTo-Json -Depth 5

# 2. Verify Admin Login returns JWT tokens
$loginBody = @{
  email      = "admin@houseledger.local"
  password   = "AdminPass#2026"
  deviceInfo = "win11-verification"
} | ConvertTo-Json

$loginRes = Invoke-RestMethod -Uri "http://127.0.0.1:5000/api/v1/auth/login" `
  -Method Post -ContentType "application/json" -Body $loginBody
$token = $loginRes.data.accessToken
Write-Host "Admin Login OK. Role: $($loginRes.data.user.membership.role)"

# 3. Verify Socket.IO Engine.IO v4 polling/handshake endpoint responds
Invoke-RestMethod -Uri "http://127.0.0.1:5000/socket.io/?EIO=4&transport=polling" -Method Get
```

### Step D — Scaffold Android Runner, Analyze, Test & Run Flutter

**PowerShell Terminal 3 (Flutter):**
```powershell
Set-Location "<REPO_ROOT>\mobile"

# 1. Check local Flutter & Android toolchain
flutter doctor -v

# 2. Scaffold missing Android platform runner (non-destructive; keeps lib/ and test/)
if (-not (Test-Path "android")) {
  flutter create . --platforms=android --org com.houseledger --project-name houseledger_mobile
}

# 3. Allow local dev cleartext HTTP (http://10.0.2.2:5000) in AndroidManifest.xml
$manifestPath = "android\app\src\main\AndroidManifest.xml"
$manifest = Get-Content $manifestPath -Raw
if ($manifest -notmatch "usesCleartextTraffic") {
  $manifest = $manifest -replace '<application\b', '<application android:usesCleartextTraffic="true"'
  Set-Content -Path $manifestPath -Value $manifest -Encoding UTF8
  Write-Host "Enabled android:usesCleartextTraffic=true for local dev in $manifestPath"
}

# 4. Install Dart/Flutter packages
flutter pub get

# 5. Run static analysis
flutter analyze

# 6. Run all 10 Flutter test suites (including integration_phase15_test.dart)
flutter test

# 7. List available Android emulators / connected devices
flutter devices

# 8. Launch on Android Emulator (default 10.0.2.2 -> Windows localhost:5000)
flutter run `
  --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 `
  --dart-define=SOCKET_URL=http://10.0.2.2:5000

# Optional: If running on a physical Android phone connected via USB instead of an emulator:
# adb reverse tcp:5000 tcp:5000
# flutter run --dart-define=API_BASE_URL=http://127.0.0.1:5000/api/v1 --dart-define=SOCKET_URL=http://127.0.0.1:5000
```

---

## 7. Remaining Blockers Summary

1. **Cloud Container Limitations (Non-Code):** `mongod`, `mongosh`, `flutter`, and `dart` are absent in this cloud workspace, preventing server-side execution of MongoDB replica-set persistence tests, `flutter analyze`, `flutter test`, and live Android emulator runs.
2. **Local Android Scaffold Required Once:** `/mobile/android/` is not checked into the repository yet and must be generated locally via Step D.2 + D.3 before `flutter run`.
3. **Local Sign-Off Required Before Phase 16:** Once you run Steps A–D on Windows 11 and confirm `flutter analyze`, `flutter test`, live MongoDB replica-set boot, and the Section 5.3 E2E walkthrough pass (or share any output/errors back here), Phase 15 can be marked **100% Complete** and Phase 16 can begin.
