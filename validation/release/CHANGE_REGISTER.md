# Verified Production Hardening Change Register

**Baseline to Current Remediation Cycle**

| File | Category | Summary of Verified Change |
|---|---|---|
| `package.json`, `bun.lock` | Dependency Reproducibility | Added explicit `"react-is": "^19.3.1"` dependency to root `package.json` (previously peer-resolved under `recharts@3.11.3`). |
| `tsconfig.json` | TypeScript Scope | Excluded standalone Expo workspace (`android-expo`), `node_modules`, and `dist` from root `tsc --noEmit` check; `npm run lint` passes with 0 errors. |
| `android-expo/plugins/withLeastPrivilegeAndroid.js` | Android Least Privilege & Signing | Switched Android permissions from deny-list to explicit `ALLOWED_PERMISSIONS` (`CAMERA`, `INTERNET`, `VIBRATE`); added `assertNoDebugReleaseSigning` and fail-closed `GradleException` when `BQQU_RELEASE_*` credentials are missing on release builds. |
| `android-expo/android/app/build.gradle` | Android Release Build Config | Synchronized `signingConfigs.release` block with fail-closed `GradleException` guard for release tasks while preserving `signingConfigs.debug` separation. |
| `android-expo/scripts/verify-android-release-config.mjs` | Release Config Verification | Created automated verifier checking `org.bqqu.smart.oromia`, approved permissions, `allowBackup="false"`, `usesCleartextTraffic="false"`, `network_security_config.xml`, `signingConfigs.release`, and bundled offline assets. |
| `android-expo/package.json` | Android Scripts | Added `"verify:release-config"` script and chained it into `build:apk`. |
| `android-expo/App.tsx` | Expo Type Safety | Added explicit `{ url: string }` annotation on `onShouldStartLoadWithRequest` callback (`strict: true`). |
| `server/services/identityAndAuthService.ts` | Persistent Auth Rate Limiting | Multi-dimension SQLite-persisted rate limiting across account (`login:${userId}:*`), IP (`login:*:${ip}`), pair, and first-run claim buckets (`auth_rate_limits`). |
| `server/app.ts` | Exact-Origin CORS Hardening | HTTP preflight and cross-origin write rejection (`403`), `Vary: Origin`, zero wildcard/loopback leaks in production mode. |
| `server/services/evidenceAndGovernanceService.ts`, `server/routes/apiV1.ts` | Upload/Download Security | Enforced 10 MB `MAX_ATTACHMENT_PAYLOAD_BYTES` limit, path confinement, and `Content-Security-Policy: sandbox; default-src 'none'` on downloads. |
| `scripts/migrate_phase7_workflow.ts`, `data/bqqu_smart.sqlite`, `android-expo/assets/db/bqqu_smart.sqlite` | DB Parity & Workflow Reconciliation | Canonicalized `CANONICAL_WORKFLOW_SEED_UPDATED_AT = 1797206400000` (`2026-12-14T00:00:00.000Z`); re-seeded both DBs to exact 58-table, 15,621-row parity. |
| `scripts/backup_and_restore_sqlite.ts` | Disaster Recovery | Created WAL-checkpointed `VACUUM INTO` backup + SHA-256 manifest + tamper-rejecting atomic restore CLI. |
| `.env.example` | Runtime Configuration | Documented `BQQU_SESSION_SECRET` (>= 32 bytes), `BQQU_ADMIN_PASSCODE`, `BQQU_DB_PATH`, `BQQU_UPLOAD_DIR`, and `PORT`. |
| `src/tests/productionHardeningAndResilience.test.ts` | Integration Test Coverage | Added 9 integration tests covering persistent brute force, CORS preflight, negative RBAC/SoD/M15/HR/scope, upload security, sync idempotency/conflict, 58-table parity, backup/restore drill, query latency, and Android release config verification. |
| `validation/**` | Evidence Repository | Generated verbatim command logs, parity JSONs, dependency classification, risk-acceptance templates, and release manifests. |
