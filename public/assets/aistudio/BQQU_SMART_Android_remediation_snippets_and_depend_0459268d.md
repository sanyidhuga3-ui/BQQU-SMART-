# BQQU SMART Android remediation snippets and dependency update plan

## Important project constraint

BQQU SMART is an Expo-managed Android project. The repository contains `android-expo/app.json` and a custom config plugin, but no committed `android/` directory or source `build.gradle` files. Expo generates `android/build.gradle`, `android/app/build.gradle`, `gradle.properties`, and the manifest during `npx expo prebuild`.

Do not hand-edit generated Gradle files as the primary fix. Put durable changes in `app.json`, `plugins/withLeastPrivilegeAndroid.js`, and the package manifests. Generate the native project, inspect the generated files, then build and test it. Commit the generated `android/` directory only if the release policy requires a bare/prebuilt project.

The current Android direct versions are:

```json
{
  "expo": "~52.0.0",
  "expo-asset": "~11.0.0",
  "expo-document-picker": "~13.0.0",
  "expo-file-system": "~18.0.0",
  "expo-print": "~14.0.0",
  "expo-secure-store": "~14.0.0",
  "expo-sharing": "~13.0.0",
  "expo-sqlite": "~15.0.3",
  "expo-status-bar": "~2.0.0",
  "react": "18.3.1",
  "react-native": "0.76.5",
  "react-native-webview": "13.12.5"
}
```

The audit suggested `expo@58.1.3`, `expo-asset@58.0.21`, and `react-native@0.89.1` as possible fix targets. These are major migration targets, not drop-in Gradle edits. Resolve the complete compatible Expo package family with Expo tooling before committing versions.

## 1. Migration commands for the dependency graph

Create a migration branch and preserve the current installation:

```bash
cd android-expo
cp package.json package.json.sdk52-backup
cp package-lock.json package-lock.json.sdk52-backup
npm audit --omit=dev --json > ../validation/dependency-audit/android-before.json
npm explain tar
npm explain @xmldom/xmldom
npm explain postcss
npm explain image-size
```

Use Expo’s version-aware installer rather than editing all `expo-*` versions by hand:

```bash
npx expo-doctor
npx expo install --fix
```

If the approved target is the audit-suggested Expo 58 line, use this as a migration request, not as an unconditional command:

```bash
# Run only after confirming that the Expo 58 / React Native 0.89.1
# combination is supported by the project and release environment.
npx expo install expo@58.1.3 react-native@0.89.1
npx expo install --fix
npx expo-doctor
```

Do not independently set `expo-asset` to `58.0.21` while leaving the other Expo modules on SDK 52 versions. Let `npx expo install --fix` choose the matching versions for:

```text
expo
expo-asset
expo-document-picker
expo-file-system
expo-print
expo-secure-store
expo-sharing
expo-sqlite
expo-status-bar
react
react-native
react-native-webview
```

After the migration:

```bash
rm -rf node_modules
npm ci
npx expo-doctor
npm run typecheck
npm run bundle:webapp
npm audit --omit=dev
npm audit --omit=dev --json > ../validation/dependency-audit/android-after.json
```

## 2. Durable `app.json` settings

Keep these settings in `android-expo/app.json`:

```json
{
  "expo": {
    "name": "BQQU Smart",
    "slug": "bqqu-smart-oromia",
    "version": "18.0.0",
    "orientation": "portrait",
    "assetBundlePatterns": [
      "assets/webapp/**",
      "assets/db/**"
    ],
    "android": {
      "package": "org.bqqu.smart.oromia",
      "versionCode": 18,
      "allowBackup": false,
      "usesCleartextTraffic": false,
      "permissions": [
        "android.permission.CAMERA",
        "android.permission.INTERNET",
        "android.permission.VIBRATE"
      ]
    },
    "plugins": [
      "expo-secure-store",
      "./plugins/withLeastPrivilegeAndroid"
    ]
  }
}
```

Only include `INTERNET` and `VIBRATE` if the generated Expo template or the application actually requires them. Do not add storage, overlay, contacts, location, phone, SMS, or notification permissions without a documented feature and test.

If the current project deliberately relies on the default Expo permission set, the custom plugin must remove every permission outside the approved allowlist after all Expo plugins run.

## 3. Replace the permission filtering with an explicit allowlist

The current plugin removes three denied permissions. An allowlist is safer because a future Expo module can introduce a new permission without the custom plugin knowing about it.

In `plugins/withLeastPrivilegeAndroid.js`, replace the removal-only logic with this pattern:

```js
const ALLOWED_PERMISSIONS = new Set([
  'android.permission.CAMERA',
  'android.permission.INTERNET',
  'android.permission.VIBRATE',
]);

function enforcePermissionAllowlist(manifest) {
  const permissions = manifest['uses-permission'] || [];
  manifest['uses-permission'] = permissions.filter((permission) => {
    const name = permission?.$?.['android:name'];
    return ALLOWED_PERMISSIONS.has(name);
  });
  return manifest;
}
```

Use it in the manifest callback:

```js
next = withAndroidManifest(next, (modConfig) => {
  const manifest = modConfig.modResults.manifest;
  enforcePermissionAllowlist(manifest);

  const application = manifest.application?.[0];
  if (application?.$) {
    application.$['android:allowBackup'] = 'false';
    application.$['android:fullBackupContent'] = 'false';
    application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    application.$['android:usesCleartextTraffic'] = 'false';
    application.$['android:networkSecurityConfig'] =
      '@xml/network_security_config';
  }
  return modConfig;
});
```

Whether `fullBackupContent="false"` and `dataExtractionRules` are supported by the selected target SDK must be verified against the generated manifest. If the selected SDK does not support one of these attributes, use the supported equivalent and record the result.

## 4. Network security XML

Keep the generated file at:

```text
android/app/src/main/res/xml/network_security_config.xml
```

Generate it from the config plugin:

```js
const NETWORK_SECURITY_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`;
```

For a production API allowlist, use a domain configuration instead of permitting cleartext globally:

```xml
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="true">api.example.org</domain>
  </domain-config>
</network-security-config>
```

Replace `api.example.org` with the approved production hostname. Do not add a debug override to the release configuration. If local HTTP development is needed, restrict it to a debug-only manifest or development build.

## 5. Release signing config in `app/build.gradle`

The generated `android/app/build.gradle` should contain a release signing configuration equivalent to this Groovy snippet:

```groovy
android {
    signingConfigs {
        debug {
            // Generated debug configuration only.
        }

        release {
            def releaseStoreFile = findProperty('BQQU_RELEASE_STORE_FILE')
            def releaseStorePassword = findProperty('BQQU_RELEASE_STORE_PASSWORD')
            def releaseKeyAlias = findProperty('BQQU_RELEASE_KEY_ALIAS')
            def releaseKeyPassword = findProperty('BQQU_RELEASE_KEY_PASSWORD')

            if (!releaseStoreFile || !releaseStorePassword ||
                    !releaseKeyAlias || !releaseKeyPassword) {
                throw new GradleException(
                    'Release signing properties are required; refusing unsigned release build.'
                )
            }

            storeFile file(releaseStoreFile)
            storePassword releaseStorePassword
            keyAlias releaseKeyAlias
            keyPassword releaseKeyPassword
        }
    }

    buildTypes {
        release {
            signingConfig signingConfigs.release
            // Set minifyEnabled only after measuring and testing the Expo bundle.
            minifyEnabled false
            shrinkResources false
        }
    }
}
```

The release build must never contain:

```groovy
signingConfig signingConfigs.debug
```

The custom config plugin should inject or verify this block during prebuild. A safer implementation also rejects an existing release block that silently falls back to debug signing:

```js
function assertNoDebugReleaseSigning(contents) {
  const releaseBlock = contents.match(
    /buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?\}/
  )?.[0] || '';

  if (/signingConfig\s+signingConfigs\.debug/.test(releaseBlock)) {
    throw new Error(
      'Refusing prebuild: release build type uses the debug signing configuration.'
    );
  }
}
```

Use protected Gradle properties or CI secret injection. Do not put passwords in `gradle.properties` committed to source control.

## 6. `gradle.properties` values

The generated `android/gradle.properties` may contain project settings like these:

```properties
android.useAndroidX=true
android.enableJetifier=true
org.gradle.jvmargs=-Xmx4g -Dfile.encoding=UTF-8
org.gradle.parallel=true
org.gradle.caching=true
```

Inject signing values only in the build environment:

```bash
export ORG_GRADLE_PROJECT_BQQU_RELEASE_STORE_FILE="$RUNNER_TEMP/bqqu-release.jks"
export ORG_GRADLE_PROJECT_BQQU_RELEASE_STORE_PASSWORD="$BQQU_RELEASE_STORE_PASSWORD"
export ORG_GRADLE_PROJECT_BQQU_RELEASE_KEY_ALIAS="$BQQU_RELEASE_KEY_ALIAS"
export ORG_GRADLE_PROJECT_BQQU_RELEASE_KEY_PASSWORD="$BQQU_RELEASE_KEY_PASSWORD"
```

Gradle property lookup then works with `findProperty('BQQU_RELEASE_STORE_FILE')`. Ensure the keystore file exists and is readable only by the build user:

```bash
chmod 600 "$RUNNER_TEMP/bqqu-release.jks"
```

Never print the properties or run `set -x` while signing variables are present.

## 7. Root `android/build.gradle` version block

Do not select AGP, Gradle, Kotlin, NDK, or compile SDK versions independently of the Expo-generated template. After the Expo migration, copy the generated values from the selected SDK template. The root project should have a version block structurally similar to this:

```groovy
buildscript {
    ext {
        buildToolsVersion = findProperty('android.buildToolsVersion') ?: '<TEMPLATE_BUILD_TOOLS_VERSION>'
        minSdkVersion = Integer.parseInt(
            findProperty('android.minSdkVersion') ?: '<TEMPLATE_MIN_SDK_VERSION>'
        )
        compileSdkVersion = Integer.parseInt(
            findProperty('android.compileSdkVersion') ?: '<TEMPLATE_COMPILE_SDK_VERSION>'
        )
        targetSdkVersion = Integer.parseInt(
            findProperty('android.targetSdkVersion') ?: '<TEMPLATE_TARGET_SDK_VERSION>'
        )
        kotlinVersion = findProperty('android.kotlinVersion') ?: '<TEMPLATE_KOTLIN_VERSION>'
        ndkVersion = findProperty('android.ndkVersion') ?: '<TEMPLATE_NDK_VERSION>'
    }
}
```

The placeholders must be replaced by the exact values generated by the approved Expo SDK. Do not use placeholders in a release branch.

For example, if the selected SDK template explicitly generates SDK 35, use the template-generated equivalent:

```groovy
compileSdkVersion = 35
targetSdkVersion = 35
```

Do not assume that Expo 58 necessarily uses the same AGP, Gradle, Kotlin, or NDK versions as Expo 52. Capture the generated values in the migration report.

## 8. `android/app/build.gradle` application block

The generated app module should contain values equivalent to:

```groovy
android {
    namespace 'org.bqqu.smart.oromia'
    compileSdk rootProject.ext.compileSdkVersion

    defaultConfig {
        applicationId 'org.bqqu.smart.oromia'
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 18
        versionName '18.0.0'
    }
}
```

Use the exact syntax produced by the selected Expo template. Some templates use `compileSdkVersion` instead of `compileSdk`; do not mix syntax from different Gradle plugin generations.

## 9. Add a generated-configuration verification script

Create `scripts/verify-android-release-config.mjs`:

```js
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');

const manifest = fs.readFileSync(manifestPath, 'utf8');
const gradle = fs.readFileSync(gradlePath, 'utf8');

const requiredManifestValues = [
  'android:allowBackup="false"',
  'android:usesCleartextTraffic="false"',
  'android:networkSecurityConfig="@xml/network_security_config"',
];

for (const value of requiredManifestValues) {
  if (!manifest.includes(value)) {
    throw new Error(`Missing Android manifest control: ${value}`);
  }
}

if (!/signingConfig\s+signingConfigs\.release/.test(gradle)) {
  throw new Error('Release build does not use signingConfigs.release');
}

if (/release[\s\S]{0,1200}signingConfig\s+signingConfigs\.debug/.test(gradle)) {
  throw new Error('Release build contains a debug signing fallback');
}

if (!manifest.includes('org.bqqu.smart.oromia')) {
  throw new Error('Unexpected Android application ID');
}

console.log('Android release configuration checks passed.');
```

Run it after every clean prebuild:

```bash
npx expo prebuild --clean
node scripts/verify-android-release-config.mjs
```

## 10. Build and signing commands

Use a clean build directory:

```bash
cd android-expo
npx expo prebuild --clean
node scripts/verify-android-release-config.mjs
cd android
./gradlew clean
./gradlew assembleRelease
./gradlew bundleRelease
```

Verify the APK:

```bash
apksigner verify --verbose app/build/outputs/apk/release/app-release.apk
sha256sum app/build/outputs/apk/release/app-release.apk
sha256sum app/build/outputs/bundle/release/app-release.aab
```

Inspect permissions and manifest values:

```bash
apkanalyzer manifest permissions app/build/outputs/apk/release/app-release.apk
apkanalyzer manifest print app/build/outputs/apk/release/app-release.apk
```

Reject the artifact if:

- It is signed by the debug certificate.
- Release signing properties were missing or bypassed.
- Cleartext traffic is enabled.
- Backup is enabled.
- An unapproved permission is present.
- The application ID, version code, or version name is wrong.
- Offline WebView or database assets are missing.

## 11. Dependency audit and Gradle dependency checks

Run both JavaScript and Gradle dependency reports:

```bash
npm audit --omit=dev
./gradlew dependencies
./gradlew dependencyInsight --dependency tar
./gradlew dependencyInsight --dependency okhttp
./gradlew dependencyInsight --dependency androidx.security
```

The `npm audit` findings for `tar`, `@xmldom/xmldom`, `postcss`, `image-size`, `glob`, `minimatch`, and related packages are primarily in the Expo/Metro/tooling graph. Do not add arbitrary Gradle dependencies to fix them. Upgrade the compatible Expo/React Native toolchain or isolate the build-only dependency.

## 12. Required post-change checks

After dependency or Gradle changes, run:

```bash
cd android-expo
rm -rf node_modules
npm ci
npx expo-doctor
npm run typecheck
npm run bundle:webapp
npx expo prebuild --clean
node scripts/verify-android-release-config.mjs
cd android
./gradlew clean assembleRelease bundleRelease
apksigner verify --verbose app/build/outputs/apk/release/app-release.apk
```

Then perform:

- APK installation on each supported API level.
- Cold launch in airplane mode.
- First-run account claim.
- Login lockout and unlock.
- Offline record creation and synchronization.
- Duplicate and reordered mutation replay.
- Crash and force-stop recovery.
- Attachment authorization and checksum checks.
- Backup and restore.
- Logcat secret and personal-data review.

## 13. What must not be changed blindly

Do not apply any of these without a compatibility and regression plan:

```text
expo 52 -> expo 58
react-native 0.76.5 -> 0.89.1
AGP version
Gradle wrapper version
Kotlin version
NDK version
compileSdkVersion
minSdkVersion
targetSdkVersion
R8/minification settings
New Architecture setting
Hermes/JSC setting
```

The correct order is:

1. Select the supported Expo target.
2. Run Expo’s version-aware package migration.
3. Generate native files with `expo prebuild`.
4. Inspect generated Gradle and manifest files.
5. Apply only durable custom-plugin changes.
6. Build signed artifacts.
7. Run device and offline regression tests.
8. Re-run npm and Gradle audits.
9. Record exact versions and hashes in the release manifest.

## 14. Acceptance evidence

The Android remediation is closed only when the evidence directory contains:

```text
validation/dependency-audit/android-before.json
validation/dependency-audit/android-after.json
validation/android/expo-doctor.txt
validation/android/typecheck.txt
validation/android/prebuild.txt
validation/android/manifest.txt
validation/android/gradle-config.txt
validation/android/assemble-release.txt
validation/android/bundle-release.txt
validation/android/apksigner.txt
validation/android/permissions.txt
validation/android/device-matrix.csv
validation/android/airplane-mode-results.md
validation/android/offline-recovery-results.md
validation/android/logcat-review.md
```

The final report must state:

- Exact Expo and React Native versions.
- Exact Gradle, AGP, Kotlin, NDK, and SDK versions generated by the selected template.
- Every package changed and why.
- Every audit finding resolved or formally accepted.
- APK/AAB hashes and signing fingerprint.
- Device matrix and offline test results.
- Remaining blockers and owners.

Do not label the Android release production-ready while any critical or high dependency advisory, signing failure, manifest-control failure, failed regression test, unresolved database reconciliation, or unavailable mandatory device test remains open.
