# 2. Backend Hosting & Deployment Guide

## 2.1 Confirmed Production Hosting Stack
- **API & Socket.IO Hosting:** **Render Web Service** (long-running Docker runtime via `/render.yaml` and `/backend/Dockerfile`, Starter or Standard plan with persistent WebSocket support and zero-downtime health-checked deploys).
  - *Important Architecture Rule:* **Serverless hosting (e.g., Vercel Functions) is NOT supported** for HouseLedger because real-time Socket.IO rooms, per-household write locks, immediate access-token denylist eviction, and tiered rate limiters require a persistent Node.js process (`node src/server.js`).
  - *Alternative container providers supported via `backend/Dockerfile`:* Railway, Fly.io, AWS ECS/App Runner, or DigitalOcean App Platform (ensure sticky sessions or single-instance scaling unless a Redis Socket.IO adapter is configured).
- **Managed Database:** **MongoDB Atlas** (Replica Set enabled out-of-the-box — required for multi-document ACID transactions). Use **M10+** for production continuous cloud backups and Point-in-Time Recovery (PITR), or **M0** for staging/internal testing.
- **TLS / HTTPS:** Terminated automatically at Render's edge proxy with managed TLS 1.2/1.3 certificates (`trust proxy = 1` is pre-configured in `backend/src/app.js`).

## 2.2 Pre-Deployment Secret Generation
Generate three **distinct** cryptographically strong secrets (`>= 32` characters each) on your local machine — **never reuse the same string across variables and never commit them to Git**:

```bash
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_RESTRICTED_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
```

## 2.3 Deploying to Render via Blueprint (`render.yaml`)
1. Push the repository to your private GitHub repository (verify `.gitignore` excludes `.env`, `key.properties`, `*.jks`, and `backups/`).
2. In the **Render Dashboard**, choose **New → Blueprint**, connect your repository, and select `/render.yaml`.
3. Configure all `sync: false` environment variables in Render's **Environment** panel:
   - `MONGODB_URI`: `mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/houseledger?retryWrites=true&w=majority&appName=houseledger`
   - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_RESTRICTED_SECRET` (distinct 48+ byte hex strings)
   - `CLIENT_URL` / `CORS_ORIGINS`: Explicit HTTPS origins (e.g., `https://app.yourdomain.com`). Wildcard `*` is rejected by `env.js` in production, and Socket.IO enforces the exact same origin allowlist without permissive fallback. Native Flutter mobile requests without an `Origin` header are allowed cleanly.
   - One-time Initial Admin Bootstrap variables:
     - `INITIAL_HOUSEHOLD_NAME`
     - `INITIAL_ADMIN_NAME`
     - `INITIAL_ADMIN_EMAIL`
     - `INITIAL_ADMIN_PASSWORD` (strong temporary password, `>= 8` chars)
     - `INITIAL_ADMIN_MUST_CHANGE_PASSWORD=true` (recommended so the Admin rotates the bootstrap password on first login)
4. Trigger **Deploy**. On startup (`src/server.js`), the backend automatically:
   - Validates all environment variables via Zod (`loadEnvConfig()`).
   - Connects to MongoDB Atlas (`connectDatabase()`).
   - Runs idempotent one-time initial Admin creation (`bootstrapInitialAdminFromEnv()`). Subsequent restarts safely no-op even if variables remain set.
   - Starts the HTTP + Socket.IO server on `PORT`.
5. **Post-Bootstrap Hardening:** After verifying the first Admin login and password rotation, remove `INITIAL_ADMIN_PASSWORD` from the Render Environment panel and run index verification once via Render Shell:
   ```bash
   npm run db:verify-indexes
   ```
6. **Upgrading an Existing Pre-Payer-Credit Database (If Applicable):** If deploying onto a MongoDB Atlas database that already contains historical `EXPENSE` records created before the Expense Payer Credit rule, take a full MongoDB Atlas snapshot + logical backup first, then run the idempotent payer-credit migration dry-run and apply steps documented in `/docs/05_DATABASE_SETUP_AND_BACKUP_GUIDE.md` (Section 5.4):
   ```bash
   npm run db:migrate:payer-credits:dry-run -- --snapshot-out=/tmp/payer-credit-pre-migration-snapshot.json
   npm run db:migrate:payer-credits -- --snapshot-out=/tmp/payer-credit-applied-snapshot.json
   ```

## 2.4 Self-Hosted Docker Deployment (Alternative)
```bash
# Build image
docker build -t houseledger-api:1.0.0 ./backend

# Run container using an untracked production env file (chmod 600)
docker run -d \
  --name houseledger-api \
  --restart unless-stopped \
  --env-file /etc/houseledger/production.env \
  -p 5000:5000 \
  houseledger-api:1.0.0
```
Place behind Nginx or Caddy with TLS (Let's Encrypt) and WebSocket upgrade headers (`Upgrade` / `Connection: upgrade`) for `/socket.io/`.

## 2.5 Production API URL & Health-Check Verification
Once deployed to your custom domain (e.g., `https://api.yourdomain.com`):
- **Production REST Base URL:** `https://api.yourdomain.com/api/v1`
- **Production Socket.IO URL:** `https://api.yourdomain.com`
- **Liveness Probe:**
  ```bash
  curl -i https://api.yourdomain.com/health
  # Expected: HTTP 200 {"success":true,"message":"Service healthy","data":{"status":"ok","database":{"state":"connected","isConnected":true}}}
  ```
- **Readiness Probe (load-balancer gate):**
  ```bash
  curl -i https://api.yourdomain.com/health/ready
  # Expected: HTTP 200 when MongoDB connected; HTTP 503 SERVICE_UNAVAILABLE if MongoDB is disconnected
  ```

## 2.6 Restart, Rollback & Recovery Procedures
- **Graceful Shutdown:** `src/server.js` listens for `SIGTERM` and `SIGINT`, stops accepting new Socket.IO and HTTP connections, cleanly disconnects Mongoose, and exits within a 10-second timeout.
- **Zero-Downtime Restart (Render):** Trigger **Manual Deploy → Restart** or roll back to the previous immutable Docker build in Render **Events**. Because `healthCheckPath: /health/ready` is configured, traffic shifts only after MongoDB connects.
- **Emergency Session Revocation:** Rotating `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET` and restarting invalidates all active tokens globally if a device or secret is ever compromised.
