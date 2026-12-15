import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const expoRoot = path.resolve(__dirname, '..');

const EXPECTED_PACKAGE = 'org.bqqu.smart.oromia';
const ALLOWED_PERMISSIONS = new Set([
  'android.permission.CAMERA',
  'android.permission.INTERNET',
  'android.permission.VIBRATE',
]);

function fail(errors, msg) {
  errors.push(msg);
}

function main() {
  const errors = [];

  const appJsonPath = path.join(expoRoot, 'app.json');
  const pluginPath = path.join(expoRoot, 'plugins', 'withLeastPrivilegeAndroid.js');
  const manifestPath = path.join(expoRoot, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  const buildGradlePath = path.join(expoRoot, 'android', 'app', 'build.gradle');
  const netSecPath = path.join(expoRoot, 'android', 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml');
  const webHtmlPath = path.join(expoRoot, 'assets', 'webapp', 'index.html');
  const seedDbPath = path.join(expoRoot, 'assets', 'db', 'bqqu_smart.sqlite');

  for (const [label, filePath] of [
    ['app.json', appJsonPath],
    ['withLeastPrivilegeAndroid.js', pluginPath],
    ['AndroidManifest.xml', manifestPath],
    ['build.gradle', buildGradlePath],
    ['network_security_config.xml', netSecPath],
    ['assets/webapp/index.html', webHtmlPath],
    ['assets/db/bqqu_smart.sqlite', seedDbPath],
  ]) {
    if (!fs.existsSync(filePath)) {
      fail(errors, `Missing required Android release artifact: ${label} (${path.relative(expoRoot, filePath)})`);
    }
  }

  if (fs.existsSync(appJsonPath)) {
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    const androidCfg = appJson?.expo?.android || {};
    if (androidCfg.package !== EXPECTED_PACKAGE) {
      fail(errors, `app.json android.package expected "${EXPECTED_PACKAGE}", got "${androidCfg.package}"`);
    }
    if (androidCfg.allowBackup !== false) {
      fail(errors, 'app.json android.allowBackup must be false');
    }
    if (androidCfg.usesCleartextTraffic !== false) {
      fail(errors, 'app.json android.usesCleartextTraffic must be false');
    }
    const configuredPerms = Array.isArray(androidCfg.permissions) ? androidCfg.permissions : [];
    for (const perm of configuredPerms) {
      if (!ALLOWED_PERMISSIONS.has(perm)) {
        fail(errors, `Disallowed permission in app.json: ${perm}`);
      }
    }
    const plugins = Array.isArray(appJson?.expo?.plugins) ? appJson.expo.plugins : [];
    if (!plugins.includes('./plugins/withLeastPrivilegeAndroid')) {
      fail(errors, 'app.json expo.plugins must include ./plugins/withLeastPrivilegeAndroid');
    }
  }

  if (fs.existsSync(pluginPath)) {
    const pluginSrc = fs.readFileSync(pluginPath, 'utf8');
    if (!pluginSrc.includes('ALLOWED_PERMISSIONS')) {
      fail(errors, 'withLeastPrivilegeAndroid.js must use explicit ALLOWED_PERMISSIONS allowlist');
    }
    if (!pluginSrc.includes('assertNoDebugReleaseSigning')) {
      fail(errors, 'withLeastPrivilegeAndroid.js must enforce assertNoDebugReleaseSigning');
    }
    if (!pluginSrc.includes('GradleException')) {
      fail(errors, 'withLeastPrivilegeAndroid.js must include fail-closed GradleException release signing guard');
    }
  }

  if (fs.existsSync(manifestPath)) {
    const manifest = fs.readFileSync(manifestPath, 'utf8');
    if (!manifest.includes('android:allowBackup="false"')) {
      fail(errors, 'AndroidManifest.xml must specify android:allowBackup="false"');
    }
    if (!manifest.includes('android:usesCleartextTraffic="false"')) {
      fail(errors, 'AndroidManifest.xml must specify android:usesCleartextTraffic="false"');
    }
    if (!manifest.includes('android:networkSecurityConfig="@xml/network_security_config"')) {
      fail(errors, 'AndroidManifest.xml must reference @xml/network_security_config');
    }
    const permMatches = [...manifest.matchAll(/<uses-permission\s+[^>]*android:name="([^"]+)"/g)].map((m) => m[1]);
    if (permMatches.length === 0) {
      fail(errors, 'AndroidManifest.xml declares zero permissions');
    }
    for (const perm of permMatches) {
      if (!ALLOWED_PERMISSIONS.has(perm)) {
        fail(errors, `Unapproved permission in AndroidManifest.xml: ${perm}`);
      }
    }
  }

  if (fs.existsSync(netSecPath)) {
    const netSec = fs.readFileSync(netSecPath, 'utf8');
    if (!netSec.includes('cleartextTrafficPermitted="false"')) {
      fail(errors, 'network_security_config.xml must set cleartextTrafficPermitted="false"');
    }
  }

  if (fs.existsSync(buildGradlePath)) {
    const gradle = fs.readFileSync(buildGradlePath, 'utf8');
    if (!gradle.includes(`applicationId '${EXPECTED_PACKAGE}'`) && !gradle.includes(`applicationId "${EXPECTED_PACKAGE}"`)) {
      fail(errors, `build.gradle applicationId must be ${EXPECTED_PACKAGE}`);
    }
    for (const prop of [
      'BQQU_RELEASE_STORE_FILE',
      'BQQU_RELEASE_STORE_PASSWORD',
      'BQQU_RELEASE_KEY_ALIAS',
      'BQQU_RELEASE_KEY_PASSWORD',
      'GradleException',
    ]) {
      if (!gradle.includes(prop)) {
        fail(errors, `build.gradle missing required release signing guard token: ${prop}`);
      }
    }
    const releaseBuildTypeMatch = gradle.match(/buildTypes\s*\{[\s\S]*?\brelease\s*\{([\s\S]*?)\n\s*\}/);
    if (!releaseBuildTypeMatch) {
      fail(errors, 'build.gradle missing buildTypes.release block');
    } else {
      const releaseBody = releaseBuildTypeMatch[1];
      if (/signingConfigs\.debug/.test(releaseBody)) {
        fail(errors, 'build.gradle release buildType must never use signingConfigs.debug');
      }
      if (!/signingConfig\s+signingConfigs\.release/.test(releaseBody)) {
        fail(errors, 'build.gradle release buildType must reference signingConfigs.release');
      }
    }
  }

  if (errors.length > 0) {
    console.error('Android release configuration verification FAILED:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('Android release configuration verification PASSED:');
  console.log(`  - Package: ${EXPECTED_PACKAGE}`);
  console.log(`  - Approved permissions only: ${Array.from(ALLOWED_PERMISSIONS).join(', ')}`);
  console.log('  - Cleartext traffic disabled & backup disabled (AndroidManifest.xml + network_security_config.xml)');
  console.log('  - Release signing fail-closed guard verified in withLeastPrivilegeAndroid.js + build.gradle');
  console.log(`  - Offline assets present: webapp HTML (${(fs.statSync(webHtmlPath).size / 1024).toFixed(1)} KB), SQLite DB (${(fs.statSync(seedDbPath).size / 1024).toFixed(1)} KB)`);
}

main();
