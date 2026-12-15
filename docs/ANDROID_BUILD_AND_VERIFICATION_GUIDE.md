# BQQU Smart — Signed Android APK Build & Airplane Mode Verification Guide

Because this container does not include a JDK, Gradle, Android SDK/Build-Tools, or attached Android hardware (`adb`), **Conditions 9 & 10** must be executed on an Android build workstation with Android Studio / SDK 35 + JDK 17 installed.

---

## 1. Prerequisites on Build Machine

1. **Node.js** `20+` or `22+` and `npm`
2. **JDK 17** (`JAVA_HOME` configured)
3. **Android SDK Platform 35**, **Android SDK Build-Tools**, and **Android SDK Platform-Tools (`adb`)** (`ANDROID_HOME` configured)
4. Verify bundled offline assets exist before building APK:
   - `android-expo/assets/webapp/index.html` (generated via `npm run build && node android-expo/scripts/bundle-webapp.mjs`)
   - `android-expo/assets/db/bqqu_smart.sqlite` (generated via `npx tsx scripts/consolidate_offline_sqlite.ts`)

---

## 2. Generate Genuine Release Signing Keystore & Signed Android APK (Condition 9)

### Option A — Local Gradle Prebuild + Signed Release APK (100% Offline Build)

```bash
# 1. Rebuild webapp bundle (from repo root)
npm install
npm run build
node android-expo/scripts/bundle-webapp.mjs

# 2. Install Expo dependencies & generate native android/ Gradle project
cd android-expo
npm install
npx expo prebuild --platform android --clean

# 3. Generate a private release signing keystore (store securely — never commit to git)
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore android/app/bqqu-release.keystore \
  -alias bqqu-smart-release \
  -keyalg RSA -keysize 4096 -validity 3650

# 4. Configure release signing credentials in android/gradle.properties (or CI env vars):
# BQQU_RELEASE_STORE_FILE=bqqu-release.keystore
# BQQU_RELEASE_KEY_ALIAS=bqqu-smart-release
# BQQU_RELEASE_STORE_PASSWORD=<keystore-password>
# BQQU_RELEASE_KEY_PASSWORD=<key-password>
# The Expo config plugin (plugins/withLeastPrivilegeAndroid.js) wires signingConfigs.release
# automatically on every `npx expo prebuild --platform android --clean` run without debug fallback.

# 5. Compile signed release APK
cd android
./gradlew assembleRelease

# 6. Verify APK signature via Android SDK apksigner
apksigner verify --verbose app/build/outputs/apk/release/app-release.apk
```

### Option B — Local EAS Build

```bash
cd android-expo
npm install
eas build --platform android --profile production --local
```

---

## 3. Physical Android Device Verification in Airplane Mode (Condition 10)

```bash
# Connect Android phone with USB Debugging enabled
adb devices
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

Execute every item below **with Airplane Mode ENABLED, Wi-Fi OFF, Mobile Data OFF**:

1. **Cold Launch Locked Gate:** Confirm app boots offline without network errors and presents **First-Run Setup** / **Local Operator Sign-In** (zero stale sessions).
2. **First-Run Account Claim & Lock/Unlock:** Claim initial Admin operator passcode (`createPasscodeCredential`), lock session, reject wrong passcode, and unlock with correct PBKDF2-SHA256 passcode.
3. **Reference & Seed Data Completeness:**
   - Verify 18 Departments (`D01–D18`), 149 Oromia locations, 25 offline GeoJSON boundaries on Map View (zero tile requests), 15 Fiscal Periods, 4,345 Unkaa / 3,256 canonical activities, and existing SQLite plans/records/reports.
4. **SQLite & Encrypted Vault Persistence Across App Kill:**
   - Create an M01 record, attach a local document via Document Picker, publish a new local configuration version (`v+1`), and log a local workflow delegation.
   - Force-stop the app (`adb shell am force-stop org.bqqu.smart.oromia`) or reboot phone in Airplane Mode.
   - Re-open app, sign back in, verify every record, attachment, config snapshot checksum, delegation, and M15/HR AES-GCM-256 confidential item persists intact in `SQLite/bqqu_smart.sqlite`.
   - Confirm Settings -> Storage shows `EXPO_SQLITE_PRIMARY` and non-zero `sqliteDbBytes`.
5. **Offline Standardized Excel/PDF Export & Encrypted Backup:**
   - Export Standardized 294-column `.xlsx` and `.pdf` via native Share/Print sheet and create/verify a `.bqqubackup` archive completely offline.

## 4. Execution Evidence Update — 2026-12-14

The supplied package SHA-256 is `e257abeeffbdd8860694cf8fad98fa64b976ed99f99b71a252d56b02aebca7b8`. Root typecheck/lint, 22 Vitest files / 216 tests, Vite production build, standalone WebView bundle generation (`8,252,708` bytes / `8,059.3 KB`, SHA-256 `1d322b07efb7c53f1f584e499d2afd8c8a85b776789b305aec917cdca29ef666`), SQLite consolidation (`android-expo/assets/db/bqqu_smart.sqlite` `23,429,120` bytes, SHA-256 `f24964ec28d677fb4cd516a6d3ac2707f924257edd4878b568e8ff8315a90de0`), Android dependency installation (`npm ci`, 885 packages), Android typecheck, and clean Expo prebuild (`npx expo prebuild --platform android --clean`) all passed. The generated SQLite asset passed `PRAGMA integrity_check = ok`, zero `PRAGMA foreign_key_check` violations, `schema_migrations = 10`, and zero row-count differences across all 58 tables.

The generated release project uses application ID `org.bqqu.smart.oromia`, version `18.0.0`, version code `18`, and enforces protected release signing (`BQQU_RELEASE_STORE_FILE`, `BQQU_RELEASE_STORE_PASSWORD`, `BQQU_RELEASE_KEY_ALIAS`, `BQQU_RELEASE_KEY_PASSWORD`), `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, `android:networkSecurityConfig="@xml/network_security_config"`, and least-privilege permissions (`CAMERA`, `INTERNET`, `VIBRATE` only) automatically through `android-expo/plugins/withLeastPrivilegeAndroid.js` across `--clean` prebuilds.

This sandbox (`Node.js v22.23.5`, `npm 10.9.9`) cannot execute Gradle release compilation or device verification because JDK 17 (`java` unavailable, `JAVA_HOME` unset), Android SDK 35 (`ANDROID_HOME` unset), `adb`, `apksigner`, `keytool`, an emulator/physical device, and organization signing credentials are unavailable. Do not record APK, AAB, signing, or device results until those prerequisites are supplied.
