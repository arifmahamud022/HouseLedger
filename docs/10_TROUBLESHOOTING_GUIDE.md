# 10. Production Troubleshooting Guide

## 10.1 Backend Startup Failures
| Symptom / Error | Cause | Fix |
| --- | --- | --- |
| `Invalid environment configuration: JWT_RESTRICTED_SECRET is required in production` | Production requires 3 distinct secrets (`>= 32` chars each) | Set unique `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `JWT_RESTRICTED_SECRET` in hosting env panel. |
| `Wildcard CORS origin "*" is prohibited in production` | `CORS_ORIGINS` or `CLIENT_URL` contains `*` | Replace `*` with explicit HTTPS origin(s) or leave blank for mobile-only native clients. |
| `Transaction numbers are only allowed on a replica set member or mongos` | Connected to standalone MongoDB instead of a Replica Set | Use MongoDB Atlas (`mongodb+srv://...`) or initialize local `rs0` (`rs.initiate()`). |
| `GET /health/ready` returns `503 SERVICE_UNAVAILABLE` | MongoDB Atlas IP Allowlist blocks host, wrong DB credentials, or cluster paused | Add host static egress IP to Atlas Network Access; verify `MONGODB_URI` username/password and DB name. |

## 10.2 Authentication & Session Issues
| Symptom | Cause | Fix |
| --- | --- | --- |
| User stuck on **Set Your Personal Password** screen | `mustChangePassword: true` is active (new member or Admin password reset) | Complete password change with a new password differing from the temporary password. Cannot be bypassed by design. |
| `401 TOKEN_EXPIRED` repeatedly in Flutter | Device clock severely skewed or refresh token revoked (logout / password reset / deactivation) | User signs in again; confirm device time sync (`Automatic date & time`). |
| `403 ACCOUNT_INACTIVE` | Member was deactivated by Admin | Admin reactivates member in **Admin Panel → Member Management**. |

## 10.3 Financial & Approval Issues
| Symptom | Cause | Fix |
| --- | --- | --- |
| `400` when submitting an expense edit request for a very small amount | Proposed `amountPaisa` is smaller than the number of eligible active members (cannot allocate `>= 1` paisa per share) | Increase proposed amount or verify effective date. |
| `403 APPROVAL_FORBIDDEN` when tapping Approve | Approver is either the requester or the original transaction creator | A third eligible active household member must review and approve/reject. |
| `409` when combining two members | One of the members already belongs to an active Combined Group | Uncombine their existing group first, then create the new Combined Group. |

## 10.4 Real-Time Socket.IO Issues
| Symptom | Cause | Fix |
| --- | --- | --- |
| Socket disconnects or fails behind reverse proxy | Reverse proxy missing WebSocket upgrade headers or short idle timeout | Ensure proxy forwards `Upgrade` and `Connection: upgrade` on `/socket.io/` and timeout >= 60s; Flutter client automatically falls back to REST refresh on reconnect. |
| Real-time updates work on one instance but not across scaled replicas | Multiple backend instances without shared Socket.IO adapter | Keep 1 instance for small/medium deployments, or add `@socket.io/redis-adapter` before scaling horizontally. |

## 10.5 Flutter & Android Release Build Issues
| Symptom | Cause | Fix |
| --- | --- | --- |
| Gradle error: `Release signing requires mobile/android/key.properties` | `mobile/android/key.properties` not configured on build machine | Copy `mobile/android/key.properties.example` to `mobile/android/key.properties` and set real keystore paths & passwords locally. |
| App crashes immediately on launch in production build with `StateError: Production builds require HTTPS` | `APP_ENV=production` built with an `http://` `API_BASE_URL` or `SOCKET_URL` | Update `env.production.json` to use `https://` URLs and rebuild. |
| Network calls fail with cleartext error on Android release APK | Android `network_security_config.xml` blocks `http://` in release builds by design | Point release builds strictly to an HTTPS production API endpoint. |
| R8 release build strips secure storage classes | Missing ProGuard rules | Ensure `mobile/android/app/proguard-rules.pro` is included in `buildTypes.release`. |
