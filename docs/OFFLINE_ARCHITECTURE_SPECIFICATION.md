# Offline Architecture Specification (`OFFLINE_ARCHITECTURE_SPECIFICATION.md`)

## Concept 2 Layered Offline Architecture
1. **Android Application Container (`/android-expo/`)**: Expo React Native host (`App.tsx`, `app.json`, `package.json`, `tsconfig.json`) using `react-native-webview`, `@react-native-async-storage/async-storage`, `expo-secure-store`, `expo-file-system`, `expo-sharing`, `expo-print`, and `BackHandler`/`AppState` lifecycle hooks.
2. **Standalone Offline Asset Bundle**: `android-expo/scripts/bundle-webapp.mjs` packages `dist/` into a single self-contained `android-expo/assets/webapp/index.html` with inlined JS, CSS, Leaflet styles, and base64 fonts (`0` network calls).
3. **Presentation Layer**: `HomeScreen.tsx`, `DashboardView.tsx`, `ActivityViews.tsx`, `DocumentManagerView.tsx`, `OromiaMapView.tsx`, `PlanningHrLocationsReports.tsx`, `GovernanceAndCommandCentre.tsx`.
4. **Business Logic Layer**: `src/lib/validation.ts`, `src/lib/permissions.ts`, `src/lib/geoValidation.ts`, `src/lib/oromiaGeoValidator.ts`, `src/lib/locationIds.ts`.
5. **Central Application State `S`**: `CentralAppState` (`schemaVersion: 4`, `saveRevision`, `lastAckRevision`), persisted under `"BQQU_SMART_STATE"`.
6. **Local Persistence & Reconciliation Layer**: Synchronous `localStorage` (`BQQU_SMART_STATE` + `BQQU_SMART_STATE_LKG`) + serialized `ReactNativeWebView.postMessage` queue (`@bqqu_smart/state` + `@bqqu_smart/state_lkg`) with `BQQU_WEBVIEW_READY`, `BQQU_NATIVE_INIT`, genuine `BQQU_SAVE_ACK` (holding `pendingWrites` until native confirms the revision), and `reconcileWebAndNativeStates()`.
7. **Security & Encryption Layer**: `src/lib/cryptoVault.ts` (Web Crypto AES-GCM-256 + SHA-256); native master key (`bqqu_smart_vault_master_key_v1`) stored exclusively in Android Keystore via `expo-secure-store` (synced into ephemeral WebView memory only via `BQQU_KEYSTORE_READY`, rotated via `rotateVaultMasterKey` / `BQQU_KEYSTORE_ROTATE`, and cleared on logout via `secureClearVaultKeys`).
8. **Local Attachment Storage**: IndexedDB `bqqu_smart_attachments_v1` + native `expo-file-system` bridge RPCs (`BQQU_ATTACHMENT_WRITE`, `BQQU_ATTACHMENT_READ`, `BQQU_ATTACHMENT_DELETE`) with SHA-256 verification and `cleanupOrphanAttachments()`.
9. **Backup & Restoration Layer**: SHA-256 checksummed JSON + AES-GCM encrypted backup packages (`createStateBackupPackage` / `parseAndVerifyBackupPackage`) + native `BQQU_SHARE_FILE` / `BQQU_PRINT_HTML`.
10. **Schema Migration Layer**: Sequential `migrateAppState()` upgrading legacy v1/v2/v3 states to v4 with `BQQU_SMART_PRE_MIGRATION_SNAPSHOT`, `quarantinedRecords`, and `MigrationExceptionReport`.
11. **Geographic Information Layer**: Locally bundled `leaflet`, `leaflet.css`, `OROMIA_LOCATIONS`, and `OROMIA_GEOJSON_BOUNDARIES`.

## Build & Packaging Commands
```bash
# 1. Build web SPA and bundle standalone offline HTML for Expo WebView
npm run build
node android-expo/scripts/bundle-webapp.mjs

# 2. Install Expo dependencies & compile Android APK/AAB externally (requires Android SDK / EAS)
cd android-expo
npm install
npx expo prebuild --platform android
# or: eas build --platform android --profile preview
```
