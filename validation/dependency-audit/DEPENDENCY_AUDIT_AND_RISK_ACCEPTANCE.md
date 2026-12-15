# Dependency Audit & Time-Limited Risk-Acceptance Register

**Audit Date:** 2026-12-15  
**Scope:** Root Node/Web Workspace (`package.json`, `bun.lock`) and Android Expo Container (`android-expo/package.json`, `android-expo/package-lock.json`)

## 1. Root Workspace Verification (`package.json` / `bun.lock`)

- **Reproducibility Fix (`react-is`):** `recharts@3.11.3` declares `react-is` as a peerDependency. Added explicit `"react-is": "^19.3.1"` in root `package.json` and `bun.lock` (`npm ls react-is` confirms clean deduped tree `react-is@19.3.1`).
- **`bun audit --json` Output (`validation/dependency-audit/root-after.json`):**
  - **2 High Advisories on `xlsx@0.18.5`** (0 Critical, 0 Moderate, 0 Low):
    1. `GHSA-4r6h-8v6p-xvw6` (CVSS 7.8, CWE-1321): Prototype Pollution in SheetJS (`<0.19.3`).
    2. `GHSA-5pgg-2g8v-p4x9` (CVSS 7.5, CWE-1333): Regular Expression Denial of Service (ReDoS) (`<0.20.2`).
  - **Upstream Status:** No patched version (`>=0.20.2`) is published on the public npm registry (`xlsx` remains capped at `0.18.5` on npm).
  - **Technical Mitigations Already Implemented & Tested (`src/utils/excelImportSecurity.ts` & `src/utils/planningExcelUtils.ts`):**
    - Workbook parsing runs in an isolated parser path (`parseExcelWorkbookIsolatedAsync`) with strict **5 MB max file size**, **100 max sheets**, **20,000 max cells**, prototype-pollution property scrubbing, and unsupported dynamic formula stripping (e.g., `=WEBSERVICE(...)`).
    - All exported text cells pass `sanitizeSpreadsheetTextCell()` to neutralize leading formula characters (`=`, `+`, `-`, `@`, tab, CR).
  - **Status:** Requires formal named **Security Officer / Release Authority** sign-off before production acceptance (or replacement with `exceljs` / SheetJS CDN tarball in a future release).

## 2. Android Expo Container (`android-expo/package-lock.json`)

- **`npm --prefix android-expo audit --package-lock-only --json` Output (`validation/dependency-audit/android-before.json`):**
  - Total: **39 advisories** (1 Critical, 5 High, 33 Moderate).
- **High & Critical Chain Classification (`validation/dependency-audit/android-package-classification.json`):**

| Package | Version(s) | Severity | Lockfile Path / Scope | Shipped in APK Runtime? |
|---|---|---|---|---|
| `tar` | `6.2.1` | Critical | `@expo/cli` / CLI archive extraction | **No** (dev/build CLI tooling only) |
| `@expo/cli` | `0.22.28` | High | Expo local dev & build CLI | **No** (host CLI only) |
| `cacache` | `18.0.4` | High | `@expo/cli` / CLI HTTP/build cache | **No** (host CLI only) |
| `image-size` | `1.2.1` | High | `@expo/prebuild-config` / asset sizing | **No** (build prebuild only) |
| `@xmldom/xmldom` | `0.7.13`, `0.9.12` | High | `@expo/config-plugins` / `plist` XML parsing | **No** (build prebuild only) |
| `postcss` | `8.4.49` | High | Metro / Expo web CSS tooling | **No** (build tooling only) |

- **Expo SDK 52 vs 58 Compatibility Decision:**
  - `npm audit fix --force` proposes jumping `expo` from `~52.0.0` to `58.1.3` (breaking semver major change affecting React Native `0.76.5`, `expo-sqlite`, `expo-secure-store`, `react-native-webview`, Gradle/AGP, and native Android modules).
  - **No speculative major upgrade was performed** because native JDK 17 / Android SDK / Gradle / device testing is unavailable in this environment.

## 3. Formal Time-Limited Risk-Acceptance Proposal (Awaiting External Approval)

| Risk ID | Component | Compensating Controls | Residual Risk | Proposed Expiry | Sign-Off Status |
|---|---|---|---|---|---|
| RA-2026-01 | `xlsx@0.18.5` | Isolated async parse, 5 MB/100-sheet/20k-cell limits, formula neutralization, authenticated institutional upload only | Medium (trusted workbook uploads) | 90 days or migration to `exceljs` | **PENDING — Security Officer & Release Manager** |
| RA-2026-02 | `android-expo` SDK 52 CLI/prebuild advisories (`tar`, `@xmldom/xmldom`, `postcss`, `image-size`, `cacache`) | None of these 6 packages execute inside the Android APK WebView/SQLite runtime; CI builds run in isolated ephemeral containers | Low (CI build host scope only) | Next scheduled Expo SDK major upgrade | **PENDING — Android Release Engineer & Security Officer** |
