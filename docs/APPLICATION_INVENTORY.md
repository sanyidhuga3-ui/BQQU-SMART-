# BQQU Smart — Application Inventory (`APPLICATION_INVENTORY.md`)

| Item ID | Module / Layer | Artifact Path | Existing Status | Required Status | Gap | Priority | Assigned Task | Verification Result |
|---|---|---|---|---|---|---|---|---|
| INV-01 | Entry & Shell | `src/App.tsx`, `src/main.tsx` | Implemented | Concept 2 + Concept 4 React SPA shell | None | P0 | Built & wired | Verified (`tsc --noEmit`, `vite build`) |
| INV-02 | Domain Types | `src/types/bqqu.ts` | Implemented | Complete 15-module + LocationUnit v4 + migration/snapshot types | None | P0 | Updated | Verified (`tsc --noEmit`) |
| INV-03 | RBAC & SoD | `src/lib/permissions.ts` | Implemented | 7-role matrix + SoD + confidentiality + strict scope guards | None | P0 | Built & enforced | Tested (`bqqu.test.ts`) |
| INV-04 | Geographic IDs | `src/lib/locationIds.ts` | Implemented | Deterministic Unicode-aware `generateLocationId()` | None | P1 | Hardened | Tested (`bqqu.test.ts`) |
| INV-05 | Oromia Dataset | `src/data/oromiaData.ts` | Implemented (149 units + 25 GeoJSON) | 4-level dataset + GeoJSON (24 Zones, 29 East Hararghe Woredas/Towns, 42 Bedeno Kebeles) | Remaining regional Admin-4 kebeles require OPDB import | P1 | Expanded + Importer | Tested (`bqqu.test.ts`) |
| INV-06 | Geo Validation & Importer | `src/lib/geoValidation.ts`, `src/lib/oromiaGeoValidator.ts` | Implemented | Hierarchy validation + CSV/TSV/semicolon/JSON/GeoJSON preview + rollback | None | P1 | Hardened | Tested (`bqqu.test.ts`) |
| INV-07 | Crypto Vault | `src/lib/cryptoVault.ts` | Implemented | Web Crypto AES-GCM-256 + SHA-256 + Keystore bridge + key rotation | Hardware Keystore tested on physical Android | P0 | Hardened | Tested (`bqqu.test.ts`) |
| INV-08 | Offline Storage & Bridge | `src/lib/offlineStorage.ts` | Implemented | `BQQU_SMART_STATE` + genuine `BQQU_SAVE_ACK` + revision reconciliation + IDB/native blobs + migration snapshot | Native APK QA on device | P0 | Hardened | Tested (`bqqu.test.ts`) |
| INV-09 | Business Validation | `src/lib/validation.ts` | Implemented | M01–M15 checks, M04 balances, M14 safe parser, M11 QR | None | P0 | Built | Tested (`bqqu.test.ts`) |
| INV-10 | Home Screen | `src/components/HomeScreen.tsx` | Implemented | Concept 4 18-section institutional home | None | P2 | Built | Verified (`vite build`) |
| INV-11 | Analytics Dashboard | `src/components/DashboardView.tsx` | Implemented | Analytical portfolio, M&E, map & zone table | None | P2 | Built | Verified (`vite build`) |
| INV-12 | Offline GIS Map | `src/components/OromiaMapView.tsx` | Implemented | Offline Leaflet + GeoJSON + clustering + M15 exclusion + provenance labels | None | P2 | Hardened | Verified (`vite build`) |
| INV-13 | Cascading Selector | `src/components/CascadingLocationSelector.tsx` | Implemented | 4-level Region→Zone→Woreda→Kebele + search | None | P1 | Built | Verified (`vite build`) |
| INV-14 | Activities M01–M13, M15 | `src/components/ActivityViews.tsx` | Implemented | Full CRUD, `RETURNED` resubmission, QR, vault encryption, strict scope | None | P3 | Hardened | Verified (`vite build`) |
| INV-15 | M14 M&E & Ag Tools | `src/components/MeAndAgTools.tsx` | Implemented | Formula evaluator, `RETURNED` editing, `CascadingLocationSelector`, calendar, weather | None | P3 | Hardened | Tested (`bqqu.test.ts`) |
| INV-16 | Document Control | `src/components/DocumentManagerView.tsx` | Implemented | Full Part I lifecycle, diffs, auto-saved camera blobs, SHA-256 check, native share/print | None | P3 | Hardened | Tested (`bqqu.test.ts`) |
| INV-17 | Planning/HR/Locations/Reports | `src/components/PlanningHrLocationsReports.tsx` | Implemented | Workplan, HR vault, Geo rollback/report export, strict-scoped 8 reports | None | P3 | Hardened | Verified (`vite build`) |
| INV-18 | Governance & Backup | `src/components/GovernanceAndCommandCentre.tsx` | Implemented | Config, Alerts, strict Search, Profile, Users, Audit, Storage/Keystore/Orphan cleanup | None | P4 | Hardened | Verified (`vite build`) |
| INV-19 | QR & Camera Modal | `src/components/QrComponents.tsx` | Implemented | Offline `qrcode` PNG/SVG + `onQrDetected` modal | None | P3 | Built | Verified (`vite build`) |
| INV-20 | Expo Android Container | `android-expo/App.tsx`, `scripts/bundle-webapp.mjs` | Implemented | Native WebView + `AsyncStorage` + `expo-secure-store` + `expo-file-system` + `bundle-webapp.mjs` | External EAS/Android SDK APK compile | P0 | Implemented & bundled (`3294.9 KB`) | Verified (`bundle-webapp.mjs`) |
| INV-21 | Automated Tests | `src/tests/bqqu.test.ts` | Implemented | Vitest suite across M1–M4 + V18 bridge/crypto/migration checks | Device hardware E2E | P5 | Expanded & Executed | **17/17 PASSED** |
