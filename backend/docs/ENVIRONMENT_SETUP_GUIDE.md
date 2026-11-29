# HouseLedger Backend — Environment Setup Guide

## Prerequisites

1. **Node.js:** `>= 20.0.0` (verified on Node.js `v22.23.4`).
2. **MongoDB Replica Set:** MongoDB `>= 6.0` configured as a Replica Set (`?replicaSet=rs0`) or **MongoDB Atlas** (M0 Free Tier or higher).
   - *Why Replica Set?* Financial writes (deposits, expenses, approval execution, and atomic balance recalculation) use multi-document ACID transactions (`session.withTransaction`).

---

## 1. Install Dependencies

```bash
npm --prefix backend ci
```

---

## 2. Configure Environment Variables

Copy `backend/.env.example` to `backend/.env` (never commit `.env` to Git):

```bash
cp backend/.env.example backend/.env
```

Generate three distinct cryptographically strong secrets (`>= 32` characters each):

```bash
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('JWT_RESTRICTED_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
```

### Required Variables

| Variable | Example / Notes |
|---|---|
| `NODE_ENV` | `development` or `production` |
| `PORT` | `5000` |
| `LOG_LEVEL` | `info` (production) or `debug` (development) |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/houseledger?replicaSet=rs0` or MongoDB Atlas SRV URI |
| `JWT_SECRET` | `>= 32` char random secret (access tokens) |
| `JWT_EXPIRES_IN` | `15m` |
| `JWT_REFRESH_SECRET` | `>= 32` char distinct random secret (refresh tokens) |
| `JWT_REFRESH_EXPIRES_IN` | `30d` |
| `JWT_RESTRICTED_SECRET` | `>= 32` char distinct random secret (mandatory password-change tokens only) |
| `JWT_RESTRICTED_EXPIRES_IN` | `15m` |
| `BCRYPT_SALT_ROUNDS` | `12` (recommended for production) |
| `CLIENT_URL` | Allowed web/Flutter web origin (e.g., `https://app.yourdomain.com`) |
| `CORS_ORIGINS` | Comma-separated allowed origins (mobile native apps without `Origin` header are allowed) |
| `INITIAL_HOUSEHOLD_NAME` | Household name for one-time initial Admin bootstrap |
| `INITIAL_ADMIN_NAME` | Initial Admin display name |
| `INITIAL_ADMIN_EMAIL` | Initial Admin login email |
| `INITIAL_ADMIN_PASSWORD` | Strong initial password (`>= 8` chars, uppercase, lowercase, number) |
| `INITIAL_ADMIN_MUST_CHANGE_PASSWORD` | `false` (default after secure bootstrap) |

> **Security Note:** Never expose any backend `.env` variable to Flutter clients. After the initial Admin has been bootstrapped once, you may clear `INITIAL_ADMIN_PASSWORD` from the runtime environment.

---

## 3. Local MongoDB Single-Node Replica Set (Optional for Local Dev)

If running MongoDB locally with Docker:

```bash
docker run -d --name houseledger-mongo -p 27017:27017 mongo:7 --replSet rs0
docker exec -it houseledger-mongo mongosh --eval "rs.initiate()"
```

---

## 4. Bootstrap Initial Admin & Run Server

- **Development (auto-reload):**
  ```bash
  npm --prefix backend run dev
  ```
- **Production:**
  ```bash
  npm --prefix backend run start:prod
  ```
- **Standalone one-time Admin bootstrap CLI (optional; server startup also runs idempotent bootstrap automatically):**
  ```bash
  npm --prefix backend run bootstrap:admin
  ```
- **Health Verification:**
  ```bash
  curl http://127.0.0.1:5000/api/v1/health
  ```

---

## 5. Running Verification & Test Suites

```bash
# Syntax check across server, app, and bootstrap entrypoints
npm --prefix backend run check

# Run the entire automated test suite (all 19 suites)
npm --prefix backend test

# Targeted domain suites
npm --prefix backend run test:models
npm --prefix backend run test:auth
npm --prefix backend run test:members
npm --prefix backend run test:transactions
npm --prefix backend run test:financial
npm --prefix backend run test:approvals
npm --prefix backend run test:dashboards
npm --prefix backend run test:realtime
npm --prefix backend run test:qa
```
