# Universal Table Management & Schema Evolution Guide (`TABLE_MANAGEMENT_AND_SCHEMA_GUIDE.md`)

**Core Modules:**
- UI Management Centre: `src/components/tables/TableManagementCentre.tsx` (`route: 'tables'`)
- Universal Explorer & Inline Quick Trigger: `src/components/tables/UniversalTableToolbarAndEditor.tsx` (`UniversalTableDataExplorer`, `UniversalTableQuickTrigger`)
- Table Registry & Row Projection: `src/lib/tableRegistry.ts` (`CORE_TABLE_DEFINITIONS`)
- Offline Table & Migration Service: `src/lib/tableManagementClientService.ts`
- Server SQLite Schema & API Service: `server/services/tableManagementService.ts` & `/api/v1/tables/*` (`server/routes/apiV1.ts`)
- SQLite Migration `v8`: `008_universal_forms_and_table_management` (`server/db/migrations.ts`)

## Capabilities Implemented
1. **Create Custom Tables (`CREATE TABLE`) with Foreign Keys & Indexes:**
   - Admin-only schema creation with strict identifier validation (`^[a-z][a-z0-9_]{1,62}$`) blocking SQL keywords (`RESERVED_SQL_WORDS`) and protected system tables (`PROTECTED_CORE_SYSTEM_TABLES`).
   - Supports SQLite types mapped cleanly from domain types (`TEXT`, `INTEGER`, `REAL`, `BOOLEAN`, `DATE`, `DATETIME`, `CURRENCY_ETB`, `PERCENTAGE`, `SELECT`, `JSON`), optional foreign-key references (`REFERENCES target(id)`), uniqueness constraints, and secondary indexes (`CREATE INDEX IF NOT EXISTS ...`).
   - Automatically provisions `id TEXT PRIMARY KEY`, `status`, `created_at`, `updated_at`.

2. **View & Edit Table Configuration (`EDIT_METADATA`):**
   - Inspect column data types, SQLite types, primary/foreign keys, nullability, uniqueness, defaults, searchable flags, and sort settings across 21+ registered core tables and all user-created tables.
   - Update `displayName`, `description`, `moduleCode`, visibility, `searchableColumns`, and `defaultSortColumn`.

3. **Pre-Migration Schema Impact Preview & Safe DDL (`ADD COLUMN`, `RENAME COLUMN`, `RENAME TABLE`):**
   - Before executing `ADD_COLUMN`, `RENAME_COLUMN`, or `RENAME_TABLE`, `TableManagementCentre` presents a **Schema Migration Impact Preview** dialog detailing current vs. proposed schema versions, exact SQL DDL, affected row count, compatibility warnings, and rollback strategy.
   - `ADD_COLUMN` enforces identifier safety, duplicate column check, and non-empty table safety rule (requiring an explicit safe default literal value when adding a `NOT NULL` column).
   - Custom tables support physical SQLite renaming (`ALTER TABLE ... RENAME TO ...` and `ALTER TABLE ... RENAME COLUMN ... TO ...`), while protected core system tables preserve foreign-key contracts cleanly.

4. **Universal Record Operations & Automated Forms (`AutomatedFormGenerator.tsx`):**
   - Embedded inside `TableManagementCentre` and accessible in context via `UniversalTableQuickTrigger` across Operational Modules, Planning, Reporting, HR, Locations, Documents, AgTools, Users, Delegations, and Storage.
   - Automated forms provide local draft auto-save/restore cleanly for `PUBLIC_INTERNAL` forms (while strictly keeping `CONFIDENTIAL_M15` and `CONFIDENTIAL_HR` form edits in volatile memory), inline search filtering on long select/related lists (`>15` items), and an edit-mode Revision History accordion sourced from `state.auditLog`.
   - **Immutability & Data Safety:** Hard delete (`DELETE`) is disabled; eligible records are soft-archived (`status = 'ARCHIVED'`). `audit_events`, `approvals`, and `schema_migrations` remain strictly read-only.

5. **Auditability, Integrity Checks & Migration Rollback:**
   - Every schema action captures before/after JSON snapshots, exact parameterized/validated DDL statements, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, and `AuditEntry` (`TABLE_SCHEMA` / `TABLE_RECORD`).
   - Reversible migrations (`CREATE_TABLE` when empty, `ADD_COLUMN`, `RENAME_TABLE`, `RENAME_COLUMN`, `EDIT_METADATA`) can be cleanly rolled back with verification and audit trail logging.
