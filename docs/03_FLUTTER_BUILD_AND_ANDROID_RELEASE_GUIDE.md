# 3. Flutter Build & Android Release Guide (APK & Play Store AAB)

## 3.1 Verified Flutter Production Configuration
- **App Name:** `HouseLedger` (11 characters; compliant with Google Play's <= 30-character policy)
- **Android Application ID / Package ID:** `com.houseledger.mobile`
- **Version & Build Number:** `1.0.0+1` (`versionName = "1.0.0"`, `versionCode = 1` in `mobile/pubspec.yaml` and `mobile/android/app/build.gradle.kts`)
- **Secure Token Storage:** `flutter_secure_storage` (Android EncryptedSharedPreferences / Keystore) — passwords are never persisted locally.
- **Permissions (`mobile/android/app/src/main/AndroidManifest.xml`):** Strictly minimal — `INTERNET` and `ACCESS_NETWORK_STATE` only (zero storage, camera, location, or contacts permissions).
- **Backup & Transport Security:** `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and release `network_security_config.xml` enforcing HTTPS/WSS (`cleartextTrafficPermitted="false"`). Startup guard `AppConfig.assertValidConfiguration()` blocks non-HTTPS URLs when `APP_ENV=production`.
- **Debug Logging Disabled in Release:** `AppConfig.enableNetworkLogging` evaluates to `false` when `APP_ENV=production`.
- **Adaptive Icon & Splash Screen:** Branded emerald/navy adaptive launcher icon (`mipmap-anydpi-v26/ic_launcher.xml` + `ic_launcher_foreground.xml`) and `launch_background.xml` configured in `mobile/android/app/src/main/res/`.

## 3.2 Prerequisite: Initialize Android Gradle Wrapper Locally
If your local clone only contains the committed `/mobile/android/app/...` release configuration files, run the following once inside `/mobile` (with Flutter >= 3.24 installed) to generate any missing platform wrapper files without overwriting our production `AndroidManifest.xml`, `build.gradle.kts`, or `res/` configs:
```bash
cd mobile
flutter pub get
flutter analyze
flutter test
```
*(If `android/settings.gradle.kts` or `android/gradlew` is missing on first local checkout, run `flutter create --platforms=android --org com.houseledger .` in a scratch copy and copy only `gradlew`, `gradlew.bat`, `gradle/wrapper/`, `settings.gradle.kts`, and root `build.gradle.kts` into `mobile/android/` while preserving our customized `mobile/android/app/` files.)*

## 3.3 Generate Upload Keystore & Signing Configuration (Never Commit!)
Generate an upload keystore on your local release machine (store a secure encrypted backup in your password manager/vault):
```bash
keytool -genkey -v \
  -keystore ~/houseledger-upload-keystore.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias upload
```
Create `mobile/android/key.properties` from `mobile/android/key.properties.example` (gitignored):
```properties
storePassword=<YOUR_STORE_PASSWORD>
keyPassword=<YOUR_KEY_PASSWORD>
keyAlias=upload
storeFile=/Users/<you>/houseledger-upload-keystore.jks
```

## 3.4 Configure Production API URL (`env.production.json`)
Copy `mobile/env.production.example.json` to `mobile/env.production.json` (gitignored) and enter your live HTTPS backend URL:
```json
{
  "APP_ENV": "production",
  "API_BASE_URL": "https://api.yourdomain.com/api/v1",
  "SOCKET_URL": "https://api.yourdomain.com"
}
```
> **Security:** Never place JWT secrets, MongoDB URIs, or Admin passwords in `env.production.json` or any `--dart-define` value.

## 3.5 Build Release APK (Internal Testing) & Signed AAB (Google Play Store)
### Signed Release APK (Internal Testing)
```bash
cd mobile
flutter build apk --release \
  --dart-define-from-file=env.production.json \
  --obfuscate --split-debug-info=build/app/outputs/symbols
```
Output artifact: `mobile/build/app/outputs/flutter-apk/app-release.apk`

### Signed Android App Bundle / AAB (Google Play Store)
```bash
cd mobile
flutter build appbundle --release \
  --dart-define-from-file=env.production.json \
  --obfuscate --split-debug-info=build/app/outputs/symbols
```
Output artifact: `mobile/build/app/outputs/bundle/release/app-release.aab`

### Verify Signing Certificate (Optional Check)
```bash
jarsigner -verify -verbose -certs mobile/build/app/outputs/bundle/release/app-release.aab
```

## 3.6 Incrementing Releases
Before every subsequent Play Store upload, increment both semantic version and integer build number in `mobile/pubspec.yaml`:
```yaml
version: 1.0.1+2
```

## 3.7 Google Play Store Metadata, Privacy Policy & Required Assets

### App Title & Descriptions (Play Policy Compliant)
- **App Name (<= 30 chars):** `HouseLedger`
- **Short Description (<= 80 chars):** `Shared household ledger for deposits, equal expense splits, and member balances.`
- **Full Description:**
  > HouseLedger helps shared households, roommates, and family homes track deposits, shared expenses, and individual or combined member balances with complete transparency.
  >
  > Key Features:
  > - Real-Time Household Overview: Track total household balance, monthly deposits, shared expenses, and individual or combined member balances.
  > - Fair Equal Expense Splitting: Shared expenses divide automatically among active household members using exact minor-unit accounting, preserving immutable historical records.
  > - Combined Member Groups: Pair two household members for unified deposit and balance tracking while keeping individual expense shares and original transaction attribution intact.
  > - Peer Approval Governance: Edits and deletions to existing financial entries require review and approval by another eligible household member, backed by a full audit trail.
  > - Role-Based Household Access: Closed household accounts managed by an Admin with mandatory first-login password setup and secure encrypted session tokens.

### Privacy Policy Requirements (Mandatory for Play Store)
Host a publicly accessible HTTPS Privacy Policy URL (e.g., `https://yourdomain.com/privacy-policy`) and link it in Google Play Console → **App Content → Privacy Policy**. It must disclose:
1. **Data Collected:** Member name, email address, optional phone number, and user-entered household financial records (deposits, expenses, approval notes, audit logs).
2. **Purpose:** Exclusively for household ledger functionality and account authentication (no third-party advertising, tracking SDKs, or data selling).
3. **Security:** Passwords hashed server-side with bcrypt; tokens stored in encrypted device storage; all traffic encrypted in transit via HTTPS/TLS.
4. **Data Deletion / Retention:** How a household member can request account deactivation or data deletion via their Household Admin or support email (`Data Safety` form in Play Console must declare account deletion mechanism).

### Required Play Store Visual & Compliance Assets
| Asset | Specification |
| --- | --- |
| App Icon (High-res) | `512 × 512 px`, 32-bit PNG (no alpha), matching `ic_launcher_foreground.xml` |
| Feature Graphic | `1024 × 500 px`, PNG or JPEG |
| Phone Screenshots | Minimum 2 (recommended 4–8), 16:9 or 9:16, min 320px / max 3840px (Dashboard, Add Expense, Combined Group, Approvals, Transaction History) |
| 7-inch & 10-inch Tablet Screenshots | Recommended (captures NavigationRail adaptive layout) |
| Data Safety Form | Declare Name, Email, Financial info (user-entered ledger), encrypted in transit, not shared with third parties |
| App Access (Reviewer Test Account) | Because login is closed (no public registration), provide a dedicated staging/demo Admin & Member credential in Play Console → **App Access** for Google Play reviewers |
| Content Rating | IARC questionnaire (Everyone / Utility & Finance, no UGC outside closed private household) |
