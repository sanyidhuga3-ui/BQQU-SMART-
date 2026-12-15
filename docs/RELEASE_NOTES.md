# BQQU SMART — Release Notes

## Final Production Source Reconciliation

### Key Engineering & Security Deliverables
- **Reconciled Database Parity:** `scripts/migrate_phase7_workflow.ts` now seeds `workflow_definitions` with `CANONICAL_WORKFLOW_SEED_UPDATED_AT` (`2026-12-14T00:00:00.000Z`) and conditional conflict updates, achieving 100% row-level equality across all 58 tables (`15,621` rows) between `data/bqqu_smart.sqlite` and `android-expo/assets/db/bqqu_smart.sqlite`.
- **Persistent Brute-Force Protection:** `auth_rate_limits` in SQLite persists login and first-run claim lockouts across restarts and enforces multi-dimension limits across account-wide (`login:<userId>:*`), IP-wide (`login:*:<ip>`), pair (`login:<userId>:<ip>`), and global claim buckets.
- **Exact-Origin CORS & CSRF Protection:** `server/app.ts` and `server/middleware/originPolicy.ts` enforce strict same-origin matching in production, loopback-only allowance in dev, and return HTTP `403 FORBIDDEN` on disallowed cross-origin `OPTIONS` preflights and state-changing requests.
- **Upload/Download & Backup Hardening:** Added explicit 10 MB attachment payload bounds, `Content-Security-Policy: sandbox; default-src 'none'` + `X-Content-Type-Options: nosniff` download headers, and `scripts/backup_and_restore_sqlite.ts` (`PRAGMA wal_checkpoint(TRUNCATE)`, atomic `VACUUM INTO`, SHA-256 manifest verification, and atomic restore).
- **Reproducible Builds & Documentation Hygiene:** Documented deterministic root installation via `bun.lock` (`bun install --frozen-lockfile`), formal risk acceptance for `xlsx@0.18.5`, updated `.env.example`, and removed superseded historical audit reports while preserving all technical specs and traceability artifacts.

### Remaining External Infrastructure & Data Prerequisites
1. **Android APK/AAB Build & Physical-Device Testing (`android-expo/`):** Requires an external build workstation with JDK 17, Android SDK 35, Gradle, `adb`, `apksigner`, release keystore credentials (`BQQU_RELEASE_*`), and an Android device/emulator (unavailable in the web container).
2. **Official OPDB Geographic Roster/GeoJSON:** Complete rural/urban kebele boundaries depend on importing the authoritative OPDB administrative dataset when supplied.
