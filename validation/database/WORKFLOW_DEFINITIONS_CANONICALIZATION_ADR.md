# `workflow_definitions` Timestamp Reconciliation & Schema Parity ADR

**Status:** Reconciled deterministically across Server & Android SQLite artifacts (awaiting Policy Owner metadata timestamp sign-off)  
**Machine Evidence:** `validation/database/parity-and-integrity-report.json`

## 1. Context

A previous review identified three `workflow_definitions` rows (`BQQU-5-TIER-DEFAULT-2026-12`, `BQQU-ACTIVE-WF-SPEC-1.2`, `BQQU-POST-CLOSURE-REOPEN-2026`) whose `updated_at` timestamps drifted between `data/bqqu_smart.sqlite` and `android-expo/assets/db/bqqu_smart.sqlite` because `scripts/migrate_phase7_workflow.ts` called `Date.now()` unconditionally on each migration run.

## 2. Canonical Deterministic Decision

- Updated `scripts/migrate_phase7_workflow.ts` to define:
  - `CANONICAL_WORKFLOW_SEED_UPDATED_AT = Date.UTC(2026, 11, 14, 0, 0, 0, 0)` (`1797206400000`, `2026-12-14T00:00:00.000Z`).
- Conditional `ON CONFLICT(id) DO UPDATE` preserves the existing `updated_at` when workflow definition metadata and policy fields (`workflow_json`, `policy_version`, etc.) are unchanged, ensuring idempotent re-seeding on startup or migration produces zero drift.
- Re-seeded both `data/bqqu_smart.sqlite` (WAL checkpointed) and `android-expo/assets/db/bqqu_smart.sqlite` (`PRAGMA journal_mode = DELETE`, `VACUUM`).

## 3. Verified Live Integrity & Cross-Database Parity

Verified via `validation/database/parity-and-integrity-report.json` and `src/tests/productionHardeningAndResilience.test.ts`:
- `data/bqqu_smart.sqlite` SHA-256: `987698196e06e69ea22809ccd125731e3cad8e64825cdb26f6cbd3a23b5bede6`
- `android-expo/assets/db/bqqu_smart.sqlite` SHA-256: `23de14aaba79cbc5eebf2507f29f1e455c547903afc2a438bebd87d9fe973d07`
- **Table count:** `58` vs `58` (exact schema match)
- **Row count:** `15,621` vs `15,621` (`0` row-count diffs, `0` row-content diffs across all 58 tables)
- **Integrity & Foreign Keys:** `PRAGMA integrity_check = ok` and `0` foreign key violations on both databases.
- **Note on File-Level SHA-256 vs Logical Parity:** The two SQLite files differ only in SQLite header page-size / journal-mode / `VACUUM` metadata (`WAL` vs `DELETE` for read-only bundled APK assets), while all 58 tables and 15,621 rows are byte-for-byte content-identical.

## 4. Open External Sign-Off

- Confirm with BQQU Workflow Policy Owner that canonical seed timestamp `1797206400000` (`2026-12-14T00:00:00Z`) is approved for the authoritative release ledger.
- Load verified live OPDB kebele/reference data if institutional production deployment replaces seeded reference hierarchy rows.
