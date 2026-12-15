# Final Release Decision — BQQU SMART (v18.0.0)

## 1. Release Status
**`BLOCKED — NOT APPROVED`**

In-repo web application, backend API security, SQLite 58-table parity, deterministic `workflow_definitions` reconciliation, backup/restore automation, and Android manifest/signing configuration guards have been implemented and verified. Production release remains **blocked** on unexecuted native Android build/signing/device gates and pending formal risk-acceptance / governance sign-offs.

## 2. Completed & Verified Items
- **Root Dependency Reproducibility:** Added explicit `"react-is": "^19.3.1"` in `package.json`; excluded standalone `android-expo/` workspace in `tsconfig.json`.
- **Web Build & Automated Test Suite:** `npm run lint` (`0` errors), `npm run build` (`vite build` succeeded, 2,596 modules), and `npm test` (**30 test files, 272 tests passed**) all executed cleanly (`validation/web/`).
- **Backend & Security Hardening:** SQLite-persisted multi-dimension brute-force lockouts survive server restarts and IP rotation; exact-origin CORS preflight/write rejection returns `403` without ACAO leaks; negative RBAC, SoD (`403 SOD_VIOLATION`), M15/HR confidentiality, path confinement, and sandboxed attachment headers verified over live HTTP (`validation/security/`).
- **Database Integrity, Parity & Recovery:** Reconciled `workflow_definitions.updated_at` deterministically (`1797206400000`), verified `58` tables and `15,621` rows with `0` count/content diffs and `0` FK violations across server and Android SQLite DBs (`validation/database/parity-and-integrity-report.json`), and verified WAL-checkpointed backup/restore tamper rejection (`validation/backup-restore/backup-restore-drill.json`).
- **Offline Bundle & Android Static Configuration:** Bundled standalone `android-expo/assets/webapp/index.html` (`8,479.2 KB`) and verified `android-expo/scripts/verify-android-release-config.mjs` (explicit `CAMERA`/`INTERNET`/`VIBRATE` allowlist, disabled cleartext/backup, and fail-closed `GradleException` release signing guard).

## 3. Remaining Risks & Unfinished Items (Exact Blockers)
1. **Native Android Compilation & Release Signing (BLK-01):** JDK 17 (`java`/`javac`), Android SDK, Gradle native compilation, `keytool`, and `apksigner` are absent in this container (`validation/android/toolchain-availability.txt`). `expo prebuild --clean`, `./android/gradlew assembleRelease bundleRelease`, and `apksigner verify` were **not** executed.
2. **Physical Device Offline & Crash-Recovery Tests (BLK-02):** `adb` and target Android hardware are unavailable; airplane-mode field login, evidence capture, SQLite kill/crash recovery, and report export/sharing remain **unexecuted**.
3. **High/Critical Dependency Advisories Without Formal Sign-Off (BLK-03, BLK-04):**
   - `xlsx@0.18.5` retains 2 High upstream advisories (`GHSA-4r6h-8v6p-xvw6`, `GHSA-5pgg-2g8v-p4x9`) despite isolated bounded-parse & formula mitigations (`RA-2026-01` unsigned).
   - `android-expo` SDK 52 lockfile reports 39 advisories (1 Critical `tar@6.2.1`, 5 High `@expo/cli`/`cacache`/`image-size`/`@xmldom/xmldom`/`postcss`); all 6 High/Critical items are build/CLI tooling only, not APK runtime code (`RA-2026-02` unsigned; SDK 52 -> 58 bump requires native CI testing).
4. **Governance & Reference Data Sign-Off (BLK-05):** Formal Policy Owner sign-off on canonical seed timestamp `1797206400000` (`2026-12-14T00:00:00Z`) and live institutional OPDB kebele reference verification are external institutional gates.
5. **Non-Blocking Classifications:** `vite build` large-chunk notice (`8,592.25 kB` single entry) is intentional for standalone offline WebView HTML inlining (`validation/web/CHUNK_SIZE_CLASSIFICATION.md`). Interactive browser DOM testing was limited to Vitest SSR + Node runtime benchmarks (`validation/performance-accessibility/`).

## 4. Exact Next Actions Required for Release Sign-Off
1. Run on a provisioned Android release host (JDK 17 + Android SDK + institutional keystore):
   - `npm ci && npm --prefix android-expo ci`
   - `npx --prefix android-expo tsc --noEmit`
   - `cd android-expo && npm run bundle:webapp && npm run verify:release-config && npx expo prebuild --platform android --clean`
   - `cd android-expo/android && ./gradlew assembleRelease bundleRelease` (supplying `BQQU_RELEASE_*` via CI/secret store)
   - `apksigner verify --verbose --print-certs <release.apk>`
2. Install signed APK on physical Android hardware, execute offline airplane-mode login, M01–M15 capture, attachment upload/download, OS process kill / SQLite WAL crash recovery, and PDF/Excel sharing checks.
3. Obtain written sign-offs for `RA-2026-01` (or replace `xlsx`), `RA-2026-02`, canonical `workflow_definitions` timestamp (`1797206400000`), and verified OPDB dataset before flipping release decision to `APPROVED`.
