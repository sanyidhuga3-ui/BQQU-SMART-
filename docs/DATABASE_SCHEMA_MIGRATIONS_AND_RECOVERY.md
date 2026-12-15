# BQQU SMART — Database Schema, Migrations, and Recovery Runbook

## 1. Consolidated SQLite Architecture

- **Authoritative Server Database:** `data/bqqu_smart.sqlite` (SQLite WAL mode, `PRAGMA foreign_keys = ON`, `PRAGMA synchronous = NORMAL`, `PRAGMA busy_timeout = 5000`).
- **Offline Android Seed Database:** `android-expo/assets/db/bqqu_smart.sqlite` (`PRAGMA journal_mode = DELETE`, vacuumed, read-only bundled APK asset copied on first launch to app-private `${FileSystem.documentDirectory}SQLite/bqqu_smart.sqlite`).
- **Current Verified State:** `58` non-internal SQLite tables, `15,621` total rows, schema migration version `10`, `PRAGMA integrity_check = ok`, `0` `PRAGMA foreign_key_check` violations, and **zero row-level content differences** between the server and Android SQLite databases.

## 2. Schema Migration History (`v1`–`v10`)

Managed sequentially and idempotently in `server/db/migrations.ts`:

| Version | Migration Name | Key Scope |
| :--- | :--- | :--- |
| `1` | `001_consolidated_core_schema` | Core tables: organizations, departments, roles, locations (4-level Region/Zone/Woreda/Kebele), location_boundaries, users, sessions, fiscal_periods, activities, activity_revisions, plans, plan_revisions, assignments, implementation_records, indicators, monitoring_observations, budget_allocations, corrective_actions, documents, document_versions, document_distributions, report_templates, o4_templates, reports, report_revisions, evidence_attachments, approvals, notifications, audit_events, offline_sync_batches, idempotency_keys, hr_staff, server_metadata. |
| `2` | `002_phase2_supporting_indexes` | Operational indexes on location, module, fiscal periods, approvals, notifications, audit, and sync batches. |
| `3` | `003_phase3_institutional_config_and_governance` | Institutional departments (`D01`–`D18`), org units, configuration versions, canonical activities (`3,256`), duplicate groups (`264`), institutional decisions, role reconciliation, effective-dated user role grants, and workflow policy guard tables. |
| `4` | `004_phase4_planning_budget_and_monitoring` | Extended 5-tier planning attributes, monitoring targets, and budget tracking columns. |
| `5` | `005_phase5_attachment_and_sync_durability` | Attachment checksum verification flags and sync durability tracking. |
| `6` | `006_phase6_reporting_consolidation_contracts` | Standardized 294-column and O4 reporting consolidation contract columns & revisions. |
| `7` | `007_phase7_canonical_workflow_and_immutability` | `workflow_definitions`, `workflow_delegations`, `workflow_escalations`, and SQLite triggers preventing `UPDATE`/`DELETE` on `audit_events` and `approvals`. |
| `8` | `008_module_consolidation_lineage` | Legacy-to-parent module consolidation lineage columns. |
| `9` | `009_table_management_and_dynamic_schemas` | Registry and dynamic DDL migration tracking (`table_registry`, `table_columns_metadata`, `table_migrations_log`). |
| `10` | `010_reporting_document_links_and_amharic_i18n` | Controlled document distribution linking and trilingual EN/OM/AM localization support. |

Auxiliary runtime tables created idempotently outside `schema_migrations`:
- `auth_rate_limits` (`server/services/identityAndAuthService.ts`) — persistent brute-force lockout tracking.
- `local_app_state`, `local_attachments_meta`, `local_migration_ledger` (`scripts/consolidate_offline_sqlite.ts`).
- Covering performance indexes (`ensurePerformanceIndexes` in `server/db/database.ts`).

## 3. Canonical `workflow_definitions` Timestamp Reconciliation

`scripts/migrate_phase7_workflow.ts` uses `CANONICAL_WORKFLOW_SEED_UPDATED_AT` (`Date.UTC(2026, 11, 14, 0, 0, 0, 0)` = `1797206400000`) and updates `updated_at` on conflict **only** when policy definition fields actually differ. Server startup (`server/app.ts`) no longer mutates timestamps on unchanged policy rows, guaranteeing row-for-row parity between `data/bqqu_smart.sqlite` and `android-expo/assets/db/bqqu_smart.sqlite`.

## 4. Backup, WAL Checkpointing, and Disaster Recovery Procedures

### Recovery Targets
- **RPO:** Immediate (all writes use SQLite transactions with WAL durability; run automated snapshot backups on a scheduled cron interval).
- **RTO:** `< 5 minutes` for verified snapshot restore via `scripts/backup_and_restore_sqlite.ts`.

### Creating a Verified Backup Snapshot

```bash
npx tsx scripts/backup_and_restore_sqlite.ts --mode=backup
```

This utility:
1. Executes `PRAGMA wal_checkpoint(TRUNCATE)` on `data/bqqu_smart.sqlite`.
2. Verifies `PRAGMA integrity_check = ok` and zero `PRAGMA foreign_key_check` violations.
3. Exports an atomic, standalone snapshot via `VACUUM INTO` (`data/backups/bqqu_smart_backup_<timestamp>.sqlite`).
4. Computes and writes `<backup>.manifest.json` with SHA-256 checksum, size, schema version, table count, and total row count.

### Verified Restore Procedure

1. Stop the running Node.js backend service so no active connections hold locks on `data/bqqu_smart.sqlite`.
2. Execute verified restore:
   ```bash
   npx tsx scripts/backup_and_restore_sqlite.ts \
     --mode=restore \
     --backup=data/backups/<backup-file>.sqlite \
     --target=data/bqqu_smart.sqlite \
     --sha256=<expected-manifest-sha256>
   ```
3. The script rejects any checksum mismatch or pre-restore integrity failure before touching the target database, cleans stale `-wal`/`-shm` sidecars, swaps the staged file atomically, re-enables `WAL` mode, and re-runs `PRAGMA integrity_check` and `PRAGMA foreign_key_check`.
4. Restart the server (`npm start`) and verify `GET /api/health`.
