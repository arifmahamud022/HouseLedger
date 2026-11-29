# 9. Production API & Socket.IO Documentation

- **Base URL:** `https://<your-api-domain>/api/v1`
- **Health Endpoints (Public):**
  - `GET /health` and `GET /api/v1/health` — Liveness probe (`200 OK`, uptime + DB state)
  - `GET /health/ready` and `GET /api/v1/health/ready` — Readiness probe (`200 OK` when MongoDB connected; `503 SERVICE_UNAVAILABLE` when disconnected)
- **Authentication Header:** `Authorization: Bearer <accessToken>` (or `<passwordChangeToken>` exclusively on `POST /auth/change-password`)
- **Idempotency Header (Recommended on financial POSTs):** `Idempotency-Key: <uuid-v4>`
- **Standard Error Codes:** `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS / INVALID_TOKEN / TOKEN_EXPIRED`, `403 FORBIDDEN / ACCOUNT_INACTIVE / PASSWORD_CHANGE_REQUIRED / APPROVAL_FORBIDDEN`, `404 NOT_FOUND`, `409 CONFLICT / DUPLICATE_KEY`, `429 RATE_LIMIT_EXCEEDED`, `503 DATABASE_UNAVAILABLE / SERVICE_UNAVAILABLE`.

## 9.1 Authentication (`/api/v1/auth`)
| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | Public (rate-limited) | Email/username + password only. Returns `{ requiresPasswordChange: true, passwordChangeToken }` when forced, else `{ accessToken, refreshToken, user, household, membership }`. |
| `POST` | `/auth/refresh` | Public (rate-limited) | Rotates `{ refreshToken }`; blocked if inactive or `mustChangePassword = true`. |
| `POST` | `/auth/logout` | Access JWT | Revokes refresh token (or all devices with `allDevices: true`). |
| `GET` | `/auth/me` | Access JWT | Returns current user, household, and membership profile. |
| `POST` / `PUT` | `/auth/change-password` | Access **or** Restricted JWT | Validates `{ currentPassword, newPassword, confirmPassword }`, clears `mustChangePassword`, rotates `tokenVersion`, and returns fresh full session tokens. |

## 9.2 Profile, Household & Members
| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `GET` / `PATCH` | `/profile` | Access JWT | View or update own permitted fields (`fullName`, `email`, `phone`, `avatarColorIndex`). Role/status cannot be modified. |
| `GET` / `PATCH` | `/household/settings` | Access / **Admin** (`PATCH`) | `inviteCode` returned to Admin only and stripped from Socket.IO broadcasts. |
| `POST` | `/household/invite-code/regenerate` | **Admin** | Rotates household invite code. |
| `GET` | `/household/audit-logs` | Access JWT | Paginated append-only audit logs. |
| `GET` | `/members` | Access JWT | Lists household members and authoritative integer-paisa balances. |
| `GET` | `/members/:memberId` | Access JWT | Member details within caller's household. |
| `POST` | `/members` | **Admin** | Creates member (`mustChangePassword = true`). Blocks existing cross-household emails (`409`). |
| `PATCH` | `/members/:memberId` | **Admin** | Updates member metadata. |
| `PATCH` | `/members/:memberId/status` | **Admin** | Activates/deactivates member; deactivation revokes tokens & disconnects sockets. |
| `POST` | `/members/:memberId/deactivate` / `reactivate` | **Admin** | Dedicated lifecycle endpoints. |
| `POST` | `/members/:memberId/reset-password` | **Admin** | Sets temporary password, forces `mustChangePassword = true`, revokes all tokens/sockets. |

## 9.3 Combined Member Groups (`/api/v1/combined-groups`)
| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/combined-groups` | Access JWT | Lists active and historical uncombined groups (`?status=ACTIVE|UNCOMBINED`). |
| `GET` | `/combined-groups/:groupId` | Access JWT | Combined group overview, balances, and member attribution. |
| `GET` | `/combined-groups/:groupId/dashboard` | Access JWT | Full group dashboard (`?yearMonth=YYYY-MM`) + unified deduplicated history. |
| `GET` | `/combined-groups/:groupId/transactions` | Access JWT | Paginated combined transaction history (preserved after uncombine). |
| `GET` | `/combined-groups/:groupId/uncombine-preview` | **Admin** | Deterministic 50/50 split preview before committing uncombine. |
| `POST` | `/combined-groups` | **Admin** | Combines 2 distinct active uncombined members (`{ memberIds: [idA, idB], name }`). |
| `POST` | `/combined-groups/:groupId/uncombine` | **Admin** | Atomically splits combined balance 50/50 (including negative/odd paisa) with 0-paisa loss. |

## 9.4 Transactions, Dashboards & Approvals
| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `POST` | `/transactions/deposits` | **Admin** | Adds deposit to `targetMemberId` or `targetCombinedGroupId` (integer `amountPaisa > 0`). |
| `POST` | `/transactions/expenses` | Access JWT | Logs shared expense split equally across active eligible members on `effectiveDate`. |
| `GET` | `/transactions` | Access JWT | Paginated unified history (`type`, `status`, `memberId`, `combinedGroupId`, `yearMonth`, `startDate`, `endDate`, `search`, `sort`, `page`, `limit`). |
| `GET` | `/transactions/:transactionId` | Access JWT | Transaction details + immutable shares + pending approval info. |
| `GET` | `/dashboards/household` | Access JWT | Main dashboard (`?yearMonth=YYYY-MM`) with reconciliation check (`discrepancyPaisa === 0`). |
| `GET` | `/dashboards/members/:memberId` | Access JWT | Individual member dashboard (`?yearMonth=YYYY-MM`). |
| `GET` | `/reports/monthly-summary` | Access JWT | Opening/closing carry-forward report (`?yearMonth=YYYY-MM`). |
| `POST` | `/transactions/:transactionId/edit-requests` | Access JWT | Submits edit approval request; validates proposed expense splits immediately. |
| `POST` | `/transactions/:transactionId/delete-requests` | Access JWT | Submits delete (soft-reversal) approval request. |
| `GET` | `/approvals` / `/approvals/:requestId` | Access JWT | Lists and inspects approval requests. |
| `POST` | `/approvals/:requestId/approve` / `reject` | Access JWT (Eligible Peer) | Rejects requester and original creator (`403`); recalculates balances atomically on approval. |
| `GET` / `PATCH` | `/notifications` / `/notifications/:id/read` / `/notifications/read-all` | Access JWT | Household activity feed and read markers. |

## 9.5 Real-Time Socket.IO v4 Contract
- **Endpoint:** `wss://<your-api-domain>/socket.io/?EIO=4&transport=websocket`
- **Handshake Auth:** `{ auth: { token: "<accessToken>" } }` (rejects missing, expired, restricted, or inactive tokens).
- **Room Isolation:** Server assigns `household:<householdId>` automatically; client-supplied room join attempts are ignored.
- **Broadcast Events:** `deposit:created`, `expense:created`, `dashboard:refresh`, `approval:requested`, `approval:decided`, `member:created`, `member:updated`, `member:status_changed`, `combined_group:created`, `combined_group:uncombined`, `household:updated` (without `inviteCode`), `notification:created`.
- **Reconnection Resync:** Emit `session:resync` with `{ lastSeenAt }` to receive `{ ok: true, refreshRequired: true, householdId }` ack.

*For detailed request/response JSON payload examples, see also `backend/docs/API_DOCUMENTATION.md`.*
