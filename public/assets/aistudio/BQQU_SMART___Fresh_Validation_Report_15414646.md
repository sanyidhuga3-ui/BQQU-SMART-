# BQQU SMART — Fresh Validation Report

**Validation date:** 15 December 2026 23:13 (+03:00)
**Basis:** User-supplied BQQU SMART source archive and final review report
**Decision:** **BLOCKED — not certified for production acceptance**

## Scope

This run continued the supplied master execution prompt against the extracted source. It performed fresh dependency installation, corrected one reproducible dependency defect, reran web checks, verified both SQLite databases, checked the Android wrapper, regenerated the offline web bundle, and ran dependency audits. No production credentials, signing keys, external services, or physical Android devices were available.

## Changes applied during this run

- Added the missing runtime dependency `react-is` to the root `package.json`.
- Generated a root `package-lock.json` from a clean npm installation.
- Regenerated Android `assets/webapp/index.html` using the successful production web build.

No application logic, database records, authentication policy, workflow policy, or historical documentation was deleted or rewritten.

## Fresh results

| Gate | Result | Evidence |
|---|---|---|
| Root clean dependency installation | PASS | `npm install --legacy-peer-deps --no-audit --no-fund`; 304 packages initially, then `react-is` added |
| Root TypeScript check | PASS | `npm run lint` / `tsc --noEmit` |
| Root automated tests | PASS | 28 test files, 257 tests passed |
| Root production web build | PASS | Vite build completed; large-chunk warnings remain |
| Root dependency audit | BLOCKED | 1 high direct `xlsx` advisory; no automatic fix available |
| Server SQLite integrity | PASS | `PRAGMA integrity_check = ok`; 0 foreign-key violations |
| Android seed SQLite integrity | PASS | `PRAGMA integrity_check = ok`; 0 foreign-key violations |
| Database structural parity | PASS | 58 tables and 15,621 rows in each database; table counts match |
| Database semantic parity | BLOCKED / REQUIRES APPROVED RULE | Only `workflow_definitions.updated_at` differs: all 3 rows are `1797349250579` in server vs `1797279289368` in Android seed |
| Android dependency installation | PASS | `android-expo/npm ci` completed |
| Android TypeScript check | PASS | `android-expo/npm run typecheck` |
| Offline WebView bundle | PASS | `npm run bundle:webapp` generated 7,739.4 KB HTML |
| Android dependency audit | BLOCKED | 39 advisories: 1 critical, 5 high, 33 moderate; several require Expo/React Native major upgrades |
| Android APK/AAB build | NOT RUN / BLOCKED | No EAS credentials, Android SDK/Gradle release environment, or signing keystore |
| Physical-device/offline Android tests | NOT RUN / BLOCKED | `adb` and test device unavailable |

## Initial failure and correction

Before the correction, clean root installation produced a reproducible failure: Vite could not resolve `react-is` from `recharts`, and 12 of 28 test suites failed during import. Adding `react-is` as a direct dependency and regenerating the lockfile removed the import failure. The rerun then passed all 28 suites and 257 tests.

## Remaining release blockers

1. The root `xlsx@0.18.5` dependency remains affected by high-severity Prototype Pollution and ReDoS advisories. No automatic fix is available; a formally approved, time-limited risk acceptance or a safe replacement/remediation is required.
2. The Android tree reports 39 production dependency advisories, including one critical and five high. The required upgrade path includes major Expo/React Native changes and was not applied speculatively.
3. The three `workflow_definitions.updated_at` differences require an approved canonical timestamp rule and a fresh row-level reconciliation report. They were not changed because the execution prompt prohibits inventing or silently changing approved workflow data.
4. Stable production `BQQU_SESSION_SECRET` provisioning through a deployment secret manager was not verifiable in this sandbox.
5. Persistent/distributed brute-force controls, backup/restore drills, WAL/disk-full recovery, measured performance, accessibility/manual device checks, upload/download confinement, and multi-replica operational tests require a provisioned deployment environment and were not certified by these local checks.
6. Signed APK/AAB generation, signature verification, supported API matrix testing, airplane-mode testing, crash recovery, and device validation remain unexecuted.

## Release conclusion

The source now has a reproducible root npm installation path in this working copy and passes fresh web typecheck, tests, build, database integrity, Android typecheck, and offline bundle generation. That is not sufficient for production acceptance. The application remains **BLOCKED** until the security advisories/risk decisions, database timestamp reconciliation, operational security controls, and Android signing/device gates are closed with evidence.
