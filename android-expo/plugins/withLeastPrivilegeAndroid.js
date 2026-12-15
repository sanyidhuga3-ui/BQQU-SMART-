const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
} = require('@expo/config-plugins');

const ALLOWED_PERMISSIONS = new Set([
  'android.permission.CAMERA',
  'android.permission.INTERNET',
  'android.permission.VIBRATE',
]);

const NETWORK_SECURITY_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`;

const RELEASE_SIGNING_BLOCK = `        release {
            // Release credentials must be supplied through protected Gradle properties or CI secrets.
            // Never fall back to the debug keystore for a release artifact.
            def releaseStoreFile = findProperty('BQQU_RELEASE_STORE_FILE')
            def releaseStorePassword = findProperty('BQQU_RELEASE_STORE_PASSWORD')
            def releaseKeyAlias = findProperty('BQQU_RELEASE_KEY_ALIAS')
            def releaseKeyPassword = findProperty('BQQU_RELEASE_KEY_PASSWORD')
            def isReleaseTask = gradle.startParameter.taskNames.any { it.toLowerCase().contains('release') }
            if (isReleaseTask && (!releaseStoreFile || !releaseStorePassword || !releaseKeyAlias || !releaseKeyPassword)) {
                throw new GradleException('Release signing properties are required; refusing unsigned release build.')
            }
            storeFile releaseStoreFile ? file(releaseStoreFile) : null
            storePassword releaseStorePassword
            keyAlias releaseKeyAlias
            keyPassword releaseKeyPassword
        }`;

function assertNoDebugReleaseSigning(contents) {
  const match = contents.match(/buildTypes\s*\{[\s\S]*?\brelease\s*\{([\s\S]*?)\n\s*\}/);
  if (match && /signingConfig\s+signingConfigs\.debug\b/.test(match[1])) {
    throw new Error('Release buildType cannot reference signingConfigs.debug.');
  }
}

function applyReleaseSigningGradle(contents) {
  let updated = contents;
  if (!updated.includes('BQQU_RELEASE_STORE_FILE')) {
    updated = updated.replace(
      /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*)(\})/,
      `$1\n${RELEASE_SIGNING_BLOCK}\n    $2`
    );
  }
  updated = updated.replace(
    /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
    '$1signingConfig signingConfigs.release'
  );
  assertNoDebugReleaseSigning(updated);
  return updated;
}

module.exports = function withLeastPrivilegeAndroid(config) {
  let next = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const permissions = manifest['uses-permission'] || [];
    manifest['uses-permission'] = permissions.filter((permission) =>
      ALLOWED_PERMISSIONS.has(permission?.$?.['android:name'])
    );

    const appEntry = manifest.application && manifest.application[0];
    if (appEntry && appEntry.$) {
      appEntry.$['android:allowBackup'] = 'false';
      appEntry.$['android:usesCleartextTraffic'] = 'false';
      appEntry.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    }
    return modConfig;
  });

  next = withDangerousMod(next, [
    'android',
    (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, 'network_security_config.xml'), NETWORK_SECURITY_XML, 'utf8');
      return modConfig;
    },
  ]);

  next = withAppBuildGradle(next, (modConfig) => {
    if (modConfig.modResults.language === 'groovy') {
      modConfig.modResults.contents = applyReleaseSigningGradle(modConfig.modResults.contents);
    }
    return modConfig;
  });

  return next;
};
