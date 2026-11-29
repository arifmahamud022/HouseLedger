# 4. Environment Variable Documentation

> **Security Rule:** Never commit `.env`, `.env.production`, `env.production.json`, or `key.properties` to Git. All templates (`.env.example`, `env.production.example.json`, `key.properties.example`) contain blank/placeholder values only.

## 4.1 Backend Environment Variables (`/backend/.env`)

Validated strictly at startup by `backend/src/config/env.js` (Zod schema). Startup fails immediately if any required production value is missing or weak.

| Variable | Required | Default | Production Value / Rules |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | Must be `production` |
| `PORT` | Yes | `5000` | `5000` (or injected by hosting provider) |
| `LOG_LEVEL` | No | `info` | `info` or `warn` (Pino redacts all credentials) |
| `MONGODB_URI` | **Yes** | — | MongoDB Atlas SRV or Replica Set URI (`mongodb+srv://...` or `mongodb://...?replicaSet=rs0`) |
| `JWT_ACCESS_SECRET` *(or `JWT_SECRET`)* | **Yes** | — | Distinct random secret, `>= 32` chars (recommended 96 hex chars) |
| `JWT_ACCESS_EXPIRES_IN` *(or `JWT_EXPIRES_IN`)* | No | `15m` | Short-lived access token (e.g., `15m`) |
| `JWT_REFRESH_SECRET` | **Yes** | — | Distinct random secret, `>= 32` chars (must differ from access & restricted secrets) |
| `JWT_REFRESH_EXPIRES_IN` | No | `30d` | Refresh session window (e.g., `30d`) |
| `JWT_RESTRICTED_SECRET` | **Yes (Prod)** | — | Distinct random secret, `>= 32` chars; used solely for mandatory password-change tokens |
| `JWT_RESTRICTED_EXPIRES_IN` | No | `15m` | Short window to complete forced password rotation |
| `BCRYPT_SALT_ROUNDS` | No | `12` | Integer `10–14` (`12` recommended for production) |
| `CLIENT_URL` | Recommended | `""` | Primary HTTPS client origin (if using a web companion); never `*` |
| `CORS_ORIGINS` | Recommended | `""` | Comma-separated explicit HTTPS origins; wildcard `*` throws startup error in production |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` | 15-minute general API rate-limit window |
| `RATE_LIMIT_MAX_REQUESTS` | No | `300` | Max general API requests per window per IP |
| `AUTH_RATE_LIMIT_WINDOW_MS` | No | `900000` | 15-minute login/refresh brute-force window |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | No | `20` | Max auth attempts per window per IP |
| `MUTATION_RATE_LIMIT_WINDOW_MS` | No | `60000` | 1-minute financial mutation rate-limit window |
| `MUTATION_RATE_LIMIT_MAX_REQUESTS` | No | `60` | Max write mutations per minute per IP |
| `INITIAL_HOUSEHOLD_NAME` | First boot | `Primary Household` | Name of initial household created once |
| `INITIAL_ADMIN_NAME` | First boot | — | Full name of initial Admin |
| `INITIAL_ADMIN_EMAIL` | First boot | — | Valid email of initial Admin |
| `INITIAL_ADMIN_PASSWORD` | First boot | — | Strong initial password (`>= 8` chars); remove from env after first login & rotation |
| `INITIAL_ADMIN_MUST_CHANGE_PASSWORD` | No | `false` | Set `true` in production so initial Admin rotates bootstrap password immediately |

## 4.2 Flutter Build-Time Variables (`--dart-define` / `env.production.json`)

Only non-secret public runtime endpoints are injected into the Flutter binary:

| Variable | Development Default | Production Example |
| --- | --- | --- |
| `APP_ENV` | `development` | `production` (disables network logging & enforces HTTPS) |
| `API_BASE_URL` | `http://10.0.2.2:5000/api/v1` | `https://api.yourdomain.com/api/v1` (must start with `https://`) |
| `SOCKET_URL` | `http://10.0.2.2:5000` | `https://api.yourdomain.com` (must start with `https://`) |

## 4.3 Android Release Signing Variables (`mobile/android/key.properties` — Local/CI Only)

| Key | Description |
| --- | --- |
| `storeFile` | Absolute path to upload `.jks` keystore file (stored outside repository) |
| `storePassword` | Keystore password |
| `keyAlias` | Signing key alias (e.g., `upload`) |
| `keyPassword` | Key password |
