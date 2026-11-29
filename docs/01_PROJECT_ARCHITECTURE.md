# 1. HouseLedger Project Architecture Documentation

## 1.1 High-Level System Overview
HouseLedger is a multi-member household financial ledger and shared expense management system built as a decoupled Backend + Mobile architecture:

- **Backend (`/backend`):** Node.js 22 (ESM), Express 4, MongoDB 7+ (Replica Set), Mongoose 8, JWT (Access + Rotating Refresh + Restricted Password-Change tokens), bcryptjs, Zod validation, Pino structured logging, Helmet, `express-rate-limit`, and Socket.IO v4.
- **Mobile Client (`/mobile`):** Flutter (Dart >= 3.4), Material 3 design system, Riverpod state management, GoRouter role-based routing, Dio HTTP client with automatic token refresh & `Idempotency-Key` headers, `flutter_secure_storage`, `socket_io_client` v3, and `fl_chart`.

```
+-----------------------------------+        HTTPS REST (/api/v1) + WSS (Socket.IO)        +-----------------------------------+
|   Flutter Mobile App (/mobile)    | <--------------------------------------------------> |   Node.js API Server (/backend)   |
| - Riverpod + GoRouter RBAC        |                                                      | - Express + Helmet + RateLimit    |
| - Dio + Token Refresh Interceptor |                                                      | - Auth / RBAC / Zod Validators    |
| - FlutterSecureStorage (Tokens)   |                                                      | - Financial Engine (Integer Paisa)|
| - Real-Time Socket.IO Sync        |                                                      | - Household Financial Lock        |
+-----------------------------------+                                                      +----------------+------------------+
                                                                                                            |
                                                                                                            | Mongoose ACID Transactions
                                                                                                            v
                                                                                           +-----------------------------------+
                                                                                           |  MongoDB Replica Set (Atlas/rs0)  |
                                                                                           |  8 Collections + Partial Unique   |
                                                                                           |  Indexes + Immutable AuditLog     |
                                                                                           +-----------------------------------+
```

## 1.2 Core Architectural Invariants
1. **Integer Minor-Unit Accounting (Zero Float Drift):** Every monetary amount is stored and calculated strictly as safe integers in minor units (`paisa`, where `1 BDT = 100 paisa`).
2. **Backend-Authoritative Financial Engine (`backend/src/services/financialEngine.service.js`):** Flutter never computes authoritative balances or expense shares; all splits, balances, and monthly carry-forwards are calculated server-side inside MongoDB ACID transactions serialized per household via `withHouseholdFinancialLock`.
3. **Immutable Expense Snapshots:** Every `EXPENSE` stores `eligibleMemberIds` and `shares` at its `effectiveDate`. Adding or deactivating members later never alters past expenses.
4. **Paid By vs. Created By Separation:** `paidByMemberId` records who physically paid for an expense and creates **zero** automatic balance credit; `createdByUserId` records who logged the entry.
5. **Combined Member Accounting:** Combining two active members groups their UI display, deposits, and combined balance while preserving **two individual shares** in every expense split and preserving original `createdBy` / `paidBy` attribution. Uncombining splits the combined balance deterministically 50/50 (including positive, negative, zero, and odd minor-unit balances) via a zero-sum `BALANCE_TRANSFER` settlement.
6. **Peer Approval Governance:** Direct transaction edit/delete endpoints do not exist. Modifications require an `ApprovalRequest` approved by a third eligible household member (neither requester nor original transaction creator).
7. **Append-Only Audit Trail:** `AuditLog` rejects updates and deletions via Mongoose middleware hooks.
8. **Strict Closed-Household Authentication:** Email/username + password only. No Google OAuth, social login, public registration, or self-service forgot-password endpoints exist. Admin creates members with a temporary password and enforces mandatory first-login password change via a restricted `passwordChangeToken`.

## 1.3 Repository Structure
```
/
├── backend/                  # Production Node.js API & Socket.IO server
│   ├── Dockerfile            # Multi-stage non-root Node 22 Alpine image
│   ├── .env.example          # Environment template (zero secret values)
│   ├── scripts/              # Index verification + MongoDB backup/restore scripts
│   ├── src/
│   │   ├── config/           # env.js (Zod validated), database.js, logger.js (Pino redaction)
│   │   ├── middleware/       # auth, rbac, rateLimiter, validateRequest, errorHandler
│   │   ├── models/           # 8 Mongoose schemas with indexes & invariants
│   │   ├── routes/           # Express v1 routers + /health & /health/ready
│   │   ├── controllers/      # Thin HTTP controllers
│   │   ├── services/         # auth, household, transaction, financialEngine, combinedGroup, approval, notification
│   │   ├── socket/           # Authenticated Socket.IO v4 household rooms & deduplication
│   │   └── scripts/          # Idempotent bootstrapAdmin.js
│   └── tests/                # 25 automated test suites (114 tests)
├── mobile/                   # Production Flutter mobile application
│   ├── android/              # Android release config, signing template, ProGuard, Network Security Config, adaptive icon & splash
│   ├── lib/
│   │   ├── core/             # AppConfig, theme, GoRouter RBAC, Dio ApiClient, TokenStorage, SocketService
│   │   └── features/         # auth, dashboard, members, transactions, approvals, reports, settings, shared
│   └── test/                 # 11 Flutter widget & contract test suites
├── docs/                     # Complete Phase 17 handover documentation (10 guides)
├── render.yaml               # Render Web Service deployment blueprint
└── PRODUCTION_DEPLOYMENT_REPORT_PHASE17.md
```
