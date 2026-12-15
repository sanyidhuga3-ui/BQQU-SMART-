# Android Release Configuration, Toolchain Availability & Blocking Gates

**Verification Scripts Executed:**  
- `node android-expo/scripts/bundle-webapp.mjs` -> `validation/android/bundle-webapp.txt` (PASSED, `8,479.2 KB`)  
- `node android-expo/scripts/verify-android-release-config.mjs` -> `validation/android/verify-android-release-config.txt` (PASSED)  
- Toolchain Probe -> `validation/android/toolchain-availability.txt`

## 1. Completed & Verified In-Repo Hardening

1. **Explicit Permission Allowlist (`android-expo/plugins/withLeastPrivilegeAndroid.js`):**  
   Replaced deny-list filtering with `ALLOWED_PERMISSIONS = new Set(['android.permission.CAMERA', 'android.permission.INTERNET', 'android.permission.VIBRATE'])`. Checked-in `android-expo/android/app/src/main/AndroidManifest.xml` declares only those 3 permissions alongside `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and `android:networkSecurityConfig="@xml/network_security_config"`.
2. **Fail-Closed Release Signing (`withLeastPrivilegeAndroid.js` & `android/app/build.gradle`):**  
   Added `assertNoDebugReleaseSigning` check and `GradleException('Release signing properties are required; refusing unsigned release build.')` when running any release Gradle task without `BQQU_RELEASE_STORE_FILE`, `BQQU_RELEASE_STORE_PASSWORD`, `BQQU_RELEASE_KEY_ALIAS`, and `BQQU_RELEASE_KEY_PASSWORD`.
3. **Standalone Verification Gate (`android-expo/scripts/verify-android-release-config.mjs`):**  
   Enforces `org.bqqu.smart.oromia`, approved permissions, cleartext/backup hardening, `signingConfigs.release`, and presence of bundled offline web HTML & SQLite DB.

## 2. Blocked Native Android Execution in This Environment

Per `validation/android/toolchain-availability.txt`, the following tools are absent in this container:
- `java` / `javac` (JDK 17): **NOT AVAILABLE** (`JAVA_HOME=UNSET`)
- `gradle` & Android SDK: **NOT AVAILABLE** (`ANDROID_HOME=UNSET`)
- `keytool` / `apksigner` / `adb`: **NOT AVAILABLE**
- `android-expo/node_modules`: Not installed in sandbox.

### Therefore NOT Executed (Release Blockers Until Executed in Android CI / Signing Host)
- `npm --prefix android-expo ci && npx tsc --noEmit`
- `npx expo prebuild --platform android --clean` runtime verification against Expo SDK 52
- `./android/gradlew assembleRelease bundleRelease` with institutional keystore (`BQQU_RELEASE_*`)
- `apksigner verify --verbose --print-certs` on release APK/AAB
- Physical/emulator APK install, offline airplane-mode login, camera/file attachment, SQLite kill/crash recovery, and report export/share checks.
