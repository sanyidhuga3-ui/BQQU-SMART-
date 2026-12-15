# Function Inventory (`FUNCTION_INVENTORY.md`)

| Item ID | Module / File | Function Name | Purpose & Inputs/Outputs | Verification |
|---|---|---|---|---|
| FN-01 | `src/lib/locationIds.ts` | `generateLocationId(input, existingLocations)` | Deterministic FNV-1a / officialCode Location ID generator preserving legacy IDs | Tested (PASS) |
| FN-02 | `src/lib/geoValidation.ts` | `validateLocationHierarchy(locations, geoJson)` | Checks Region root, parent levels, cycles, duplicates, Oromia bbox, GeoJSON polygons | Tested (PASS) |
| FN-03 | `src/lib/geoValidation.ts` | `parseAndPreviewGeoImport(...)` | Parses CSV/JSON/GeoJSON, matches parents, diffs changes, validates before commit | Tested (PASS) |
| FN-04 | `src/lib/geoValidation.ts` | `canDeleteLocation(locationId, state)` | Blocks deletion of units referenced by children or operational records | Tested (PASS) |
| FN-05 | `src/lib/permissions.ts` | `canVerifyOrApproveEntity(user, entity, action)` | Enforces role authority + Segregation of Duties (blocks creator self-approval) | Tested (PASS) |
| FN-06 | `src/lib/permissions.ts` | `filterReadableRecords / Documents` | Redacts `CONFIDENTIAL_M15` and `CONFIDENTIAL_HR` outside authorized roles | Tested (PASS) |
| FN-07 | `src/lib/validation.ts` | `computeM04StockBalances(records, threshold)` | Calculates net stock & valuation across Receipt/Issue/Transfer/Return/Adjustment | Tested (PASS) |
| FN-08 | `src/lib/validation.ts` | `evaluateM14IndicatorFormula(formula, vars)` | Safe recursive-descent arithmetic evaluator (zero `eval`) | Tested (PASS) |
| FN-09 | `src/lib/validation.ts` | `validateOperationalRecord / DocumentRecord` | Validates all 15 modules & Firestore-aligned document rules (`docCode <= 48`) | Tested (PASS) |
| FN-10 | `src/lib/cryptoVault.ts` | `encryptConfidentialText / decryptConfidentialText` | AES-GCM-256 PBKDF2 encryption & decryption for vaults and backups | Tested (PASS) |
| FN-11 | `src/lib/offlineStorage.ts` | `saveStateImmediately / loadStateFromLocalStorage` | Persists `BQQU_SMART_STATE`, LKG recovery, and `ReactNativeWebView` queue | Tested (PASS) |
| FN-12 | `src/lib/offlineStorage.ts` | `createStateBackupPackage / parseAndVerifyBackupPackage` | Creates & verifies SHA-256 / AES-GCM backup envelopes | Tested (PASS) |
| FN-13 | `src/lib/planningReportingEngine.ts` | `computeImplementationProgress / computeIndicatorAchievement` | Calculates physical/financial/time RAG status & `HIGHER_IS_BETTER`/`LOWER_IS_BETTER`/`TARGET_EXACT` progress safely (null when unrecorded) | Tested (PASS) |
| FN-14 | `src/lib/planningReportingEngine.ts` | `reconcileQuarterlyToAnnual / allocateAnnualEqualSplit` | Reconciles Q1–Q4 targets/budgets against Annual Plans & generates exact 2-decimal Equal-Split quarters | Tested (PASS) |
| FN-15 | `src/lib/planningReportingEngine.ts` | `validateStrategicPlan / Annual / Quarterly / CorrectiveAction / ReportDraft / O4Template` | Enforces unique codes, mandatory fields, M15 classification, and incomplete submission rules | Tested (PASS) |
| FN-16 | `src/lib/planningReportingEngine.ts` | `evaluateSafeO4Formula / resolveAuthorizedO4AutoValues / populateAndRecalculateO4Fields` | Deterministic O4 formula parser (zero `eval`), M15-redacted auto-population & `manualOverride` lock | Tested (PASS) |
| FN-17 | `src/lib/planningReportingEngine.ts` | `generateExcelSpreadsheetMl / exportExcelWorkbook / generateInstitutionalPrintHtml / dispatchInstitutionalPrint` | Multi-sheet `.xls` XML export & printable A4 HTML (`BQQU_SHARE_FILE` / `BQQU_PRINT_HTML` on Android) | Tested (PASS) |
| FN-18 | `src/lib/permissions.ts` | `canTransitionPlanStatus / canTransitionReportStatus / filterReadableReports / filterReadableO4Reports` | 14-stage plan & report workflow enforcement, 20 PR rights, SoD, and M15 isolation | Tested (PASS) |
