# 5. Database Setup, Schema Audit & Backup/Recovery Guide

## 5.1 MongoDB Production Topology & Security
HouseLedger requires a **MongoDB Replica Set** (MongoDB 7.0+) because financial mutations (deposits, expenses, combine/uncombine settlements, approval executions) run inside multi-document ACID transactions (`readConcern: 'snapshot'`, `writeConcern: 'majority'`).

### MongoDB Atlas Production Security Checklist
1. **Cluster Tier:** M10+ Dedicated (for production Continuous Cloud Backup & Point-in-Time Recovery) or M0 (staging).
2. **Least-Privilege Database User:** Create a dedicated user `houseledger_app` with role **`readWrite`** scoped strictly to the `houseledger` database (never grant `atlasAdmin` or `root` to the application user).
3. **Network Access:** Restrict IP Access List to your hosting provider's static outbound IPs (e.g., Render static outbound IPs) or VPC Peering / PrivateLink. Avoid `0.0.0.0/0` in production wherever static egress IPs are available.
4. **Encryption:** TLS 1.2+ enforced in transit (`mongodb+srv://`), encryption at rest enabled on Atlas storage volumes.
5. **Query Sanitization:** `mongoose.set('strictQuery', true)` and `mongoose.set('sanitizeFilter', true)` are enabled globally in `backend/src/config/database.js`.

## 5.2 Complete Schema, Reference & Index Audit (All 8 Collections)

All 8 collections were reviewed in Phase 17 and can be synchronized/verified via `npm --prefix backend run db:verify-indexes`:

| Collection / Model | Key References & Integrity Guards | Verified Production Indexes |
| --- | --- | --- |
| `users` (`User`) | `activeHouseholdId -> Household`; `passwordHash` (`select: false`, bcrypt regex validated); `refreshTokens` (`select: false`); `toJSON`/`toObject` strip secrets | `{ email: 1 }` (unique), `{ activeHouseholdId: 1, status: 1 }`, `{ role: 1, status: 1 }` |
| `households` (`Household`) | `createdByUserId -> User` (immutable); `inviteCode` auto-generated crypto-random | `{ inviteCode: 1 }` (unique), `{ createdByUserId: 1 }` |
| `memberships` (`Membership`) | `householdId -> Household`, `userId -> User` (both immutable); `activeCombinedGroupId -> CombinedGroup`; `activeIntervals[]` preserves historical active/inactive windows across reactivation; integer paisa balances (`totalDepositsPaisa`, `totalExpensePayerCreditPaisa`, `totalExpenseSharePaisa`, `netSettlementTransferPaisa`, `currentBalancePaisa` allows negative) | `{ householdId: 1, userId: 1 }` (unique), `{ householdId: 1, isActive: 1, joiningDate: 1 }`, `{ userId: 1, isActive: 1 }` |
| `combinedgroups` (`CombinedGroup`) | `householdId -> Household`, `memberIds[2] -> Membership` (immutable, canonically sorted, rejects self-combine); `uncombineSettlement` preserves before/after balances & transfer link | `{ householdId: 1, status: 1, createdAt: -1 }`, **`{ householdId: 1, memberIds: 1 }` (unique partial where `status: 'ACTIVE'`)** — prevents any member joining 2 active groups simultaneously |
| `transactions` (`Transaction`) | `householdId`, `type`, `createdByUserId`, `createdByMemberId` immutable; validates `Σ(shares.sharePaisa) === amountPaisa` and `payerCreditPaisa === amountPaisa` on `EXPENSE`; `payerCombinedGroupId` records historical group attribution; soft-reversals (`REVERSED`) preserve history | `{ householdId: 1, effectiveDate: -1, createdAt: -1 }`, `{ householdId: 1, yearMonth: 1, status: 1 }`, `{ householdId: 1, type: 1, status: 1 }`, `{ householdId: 1, targetMemberId: 1, status: 1 }`, `{ householdId: 1, fromMemberId: 1, status: 1 }`, `{ householdId: 1, toMemberId: 1, status: 1 }`, `{ householdId: 1, combinedGroupId: 1, effectiveDate: -1 }`, `{ householdId: 1, 'shares.memberId': 1, status: 1 }`, **`{ householdId: 1, idempotencyKey: 1 }` (unique partial where string)** |
| `approvalrequests` (`ApprovalRequest`) | `householdId`, `transactionId`, `requestType`, `requesterUserId`, `originalCreatorUserId` immutable; `originalSnapshot` preserves `payerCreditPaisa` and `payerCombinedGroupId`; pre-validate hook blocks requester or original creator as reviewer | `{ householdId: 1, status: 1, createdAt: -1 }`, `{ householdId: 1, transactionId: 1, status: 1 }`, **`{ householdId: 1, transactionId: 1 }` (unique partial where `status: 'PENDING'`)** — prevents concurrent duplicate requests |
| `auditlogs` (`AuditLog`) | All fields `immutable: true`; `updateOne`/`updateMany`/`findOneAndUpdate`/`deleteOne`/`deleteMany`/`findOneAndDelete` hooks throw error (strictly append-only) | `{ householdId: 1, createdAt: -1 }`, `{ householdId: 1, action: 1, createdAt: -1 }`, `{ householdId: 1, targetId: 1, createdAt: -1 }` |
| `notifications` (`Notification`) | `householdId` immutable; `eventId` UUID unique for deduplication; `readByUserIds -> User[]` | `{ eventId: 1 }` (unique), `{ householdId: 1, createdAt: -1 }`, `{ householdId: 1, readByUserIds: 1 }` |

## 5.3 Backup Strategy & Disaster Recovery Procedures

### Tier 1 — Automated Cloud Backups (Recommended Primary)
- Enable **MongoDB Atlas Cloud Backup** on your production M10+ cluster:
  - Daily snapshots retained for 30 days.
  - Weekly snapshots retained for 12 weeks.
  - Monthly snapshots retained for 12 months.
  - Continuous Cloud Backup (Oplog PITR) with 7-day granularity for minute-level disaster recovery.

### Tier 2 — Off-Platform Encrypted Logical Backups (`mongodump`)
Schedule a daily cron job (e.g., `0 2 * * *` UTC) running `backend/scripts/backup-mongodb.sh` and sync the resulting `.archive.gz` + `.sha256` to encrypted off-site object storage (AWS S3 / GCS with SSE-KMS):
```bash
MONGODB_URI="mongodb+srv://..." BACKUP_DIR=/var/backups/houseledger BACKUP_RETENTION_DAYS=30 \
  ./backend/scripts/backup-mongodb.sh
```

### Restore & Verification Runbook
1. Pause or scale down API writes (put maintenance notice / scale Render service to 0 instances) if performing a full database restore.
2. Restore first to a **staging database** to confirm integrity before overwriting production:
   ```bash
   MONGODB_URI="mongodb+srv://.../houseledger_staging" \
     ./backend/scripts/restore-mongodb.sh /var/backups/houseledger/houseledger_YYYYMMDDTHHMMSSZ.archive.gz
   ```
3. Re-sync indexes after restore:
   ```bash
   MONGODB_URI="mongodb+srv://.../houseledger_staging" npm --prefix backend run db:verify-indexes
   ```
4. Verify financial reconciliation on the restored instance via `GET /api/v1/dashboards/household` (`reconciliation.isBalanced === true`, `discrepancyPaisa === 0`).
5. Perform monthly restore drills in staging to verify backup readability.

## 5.4 Historical Expense Payer Credit Migration & Rollback Runbook

For existing MongoDB databases containing historical `EXPENSE` records written before the Expense Payer Credit rule, use the idempotent migration script `/backend/scripts/migrateExpensePayerCredits.js`.

### Safety Guarantees
- **Zero Financial History Mutation:** Never alters `amountPaisa`, `effectiveDate`, `yearMonth`, `shares[]`, `createdByUserId`, `createdByMemberId`, `paidByMemberId`, `status`, or `AuditLog` entries.
- **Strictly Idempotent (`$set` only, never `$inc`):** Backfills `payerCreditPaisa = amountPaisa` and historical `payerCombinedGroupId` (resolved from `CombinedGroup` active window at `effectiveDate` / `createdAt`, or preserved if already set) only where missing/outdated. Re-running produces zero additional mutations and zero duplicate credits.
- **Per-Household ACID Isolation & Reconciliation Gate:** Executes each household inside `withHouseholdFinancialLock` + `runInTransaction`, recomputes cached `Membership` totals via `recalculateHouseholdBalancesInSession`, and asserts `verifyLedgerReconciliation(...).isBalanced === true` (`discrepancyPaisa === 0`) before committing.

### Execution Procedure (Staging First, Then Production)
1. **Take Mandatory Pre-Migration Backups:**
   - Trigger an on-demand **MongoDB Atlas Snapshot** in the Atlas console.
   - Run an off-platform logical backup via `./backend/scripts/backup-mongodb.sh` and verify its `.sha256` checksum.
2. **Dry-Run & Capture Pre-Migration Balance Snapshot (No Database Writes):**
   ```bash
   MONGODB_URI="mongodb+srv://..." npm --prefix backend run db:migrate:payer-credits:dry-run -- \
     --snapshot-out=/tmp/houseledger_pre_migration_snapshot.json
   ```
   Review the JSON report (`expensesPlanned`, `membershipsPlanned`, `before` vs `after` balances, and `reconciliation.isBalanced === true`). You can scope to a single household first with `--household-id=<ObjectId>`.
3. **Apply Migration:**
   ```bash
   MONGODB_URI="mongodb+srv://..." npm --prefix backend run db:migrate:payer-credits -- \
     --snapshot-out=/tmp/houseledger_applied_snapshot.json
   ```
4. **Verify Idempotency & Reconciliation:**
   - Re-run `--dry-run` immediately and confirm `expensesPlanned === 0` and `membershipsPlanned === 0`.
   - Verify `GET /api/v1/dashboards/household` returns `reconciliation.isBalanced === true` and `discrepancyPaisa === 0`.
5. **Rollback / Recovery Procedure (If Needed):**
   - **Preferred:** Restore the pre-migration MongoDB Atlas Snapshot or Point-in-Time Recovery (PITR) timestamp captured in Step 1.
   - **Alternative Logical Restore:** Restore the `.archive.gz` backup from Step 1 using `./backend/scripts/restore-mongodb.sh`, then run `npm --prefix backend run db:verify-indexes`.
   - Store the exported JSON snapshot file securely for audit traceability (never commit to Git).

