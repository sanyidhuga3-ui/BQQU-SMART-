import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { runInTransaction } from './database.ts';

export interface SqliteMigration {
  version: number;
  name: string;
  description: string;
  upSql: string;
  downSql: string;
}

export const CONSOLIDATED_MIGRATIONS: SqliteMigration[] = [
  {
    version: 1,
    name: '001_consolidated_core_schema',
    description:
      'Consolidates Oromia organization, 4-level geo hierarchy, RBAC users/sessions, Unkaa activity catalog & revisions, 5-tier planning, assignments, M01-M15 records, M14 indicators & monitoring, controlled documents/versions, standardized/O4/institutional reports, SHA-256 evidence attachments, unified approvals, notifications, immutable audit trail, and offline idempotent sync into one unified SQLite schema.',
    upSql: `
      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        regional_headquarters TEXT NOT NULL,
        active_reporting_period TEXT NOT NULL,
        minimum_stock_threshold REAL NOT NULL DEFAULT 200 CHECK (minimum_stock_threshold >= 0),
        require_dual_approval_for_financials INTEGER NOT NULL DEFAULT 1 CHECK (require_dual_approval_for_financials IN (0, 1)),
        enforce_strict_location_scope INTEGER NOT NULL DEFAULT 1 CHECK (enforce_strict_location_scope IN (0, 1)),
        geo_dataset_version TEXT NOT NULL,
        crop_calendar_region_note TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS departments (
        id TEXT PRIMARY KEY,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        functional_area_id TEXT NOT NULL,
        source_status TEXT NOT NULL DEFAULT 'SEED_VERIFIED' CHECK (source_status IN ('SEED_VERIFIED', 'OFFICIAL_MASTER', 'PROVISIONAL')),
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS roles (
        role_code TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        description TEXT NOT NULL,
        ux_profile_id TEXT NOT NULL,
        permissions_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS locations (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        official_code TEXT,
        name TEXT NOT NULL,
        english_name TEXT,
        afaan_oromo_name TEXT,
        level TEXT NOT NULL CHECK (level IN ('REGION', 'ZONE', 'WOREDA', 'KEBELE')),
        administrative_type TEXT,
        parent_id TEXT REFERENCES locations(id) ON DELETE RESTRICT,
        region_id TEXT,
        zone_id TEXT,
        woreda_id TEXT,
        kebele_id TEXT,
        path_json TEXT NOT NULL DEFAULT '[]',
        depth INTEGER NOT NULL DEFAULT 0 CHECK (depth BETWEEN 0 AND 3),
        latitude REAL,
        longitude REAL,
        verification_status TEXT NOT NULL DEFAULT 'VERIFIED',
        coordinate_quality TEXT NOT NULL DEFAULT 'CENTROID_ESTIMATED',
        boundary_quality TEXT NOT NULL DEFAULT 'NONE',
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_locations_parent ON locations(parent_id);
      CREATE INDEX IF NOT EXISTS idx_locations_level ON locations(level);

      CREATE TABLE IF NOT EXISTS location_boundaries (
        location_id TEXT PRIMARY KEY REFERENCES locations(id) ON DELETE CASCADE,
        feature_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        role_code TEXT NOT NULL REFERENCES roles(role_code) ON DELETE RESTRICT,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        assigned_location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        passcode_hash TEXT,
        passcode_salt TEXT,
        passcode_updated_at INTEGER,
        last_active_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_code);
      CREATE INDEX IF NOT EXISTS idx_users_loc ON users(assigned_location_id);

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_code TEXT NOT NULL REFERENCES roles(role_code) ON DELETE RESTRICT,
        device_label TEXT NOT NULL DEFAULT 'web',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        revoked_at INTEGER,
        revoke_reason TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS activities (
        id TEXT PRIMARY KEY,
        source_row_id TEXT,
        canonical_activity_id TEXT,
        duplicate_group_id TEXT,
        is_redundant INTEGER NOT NULL DEFAULT 0 CHECK (is_redundant IN (0, 1)),
        excel_row INTEGER,
        parent_id TEXT,
        depth INTEGER NOT NULL DEFAULT 0,
        row_kind TEXT NOT NULL,
        tl_code TEXT NOT NULL DEFAULT '',
        activity_oromo TEXT NOT NULL,
        activity_english TEXT NOT NULL DEFAULT '',
        unit_original TEXT NOT NULL DEFAULT '',
        unit_normalized TEXT NOT NULL DEFAULT '',
        unit_status TEXT NOT NULL DEFAULT 'RESOLVED' CHECK (unit_status IN ('RESOLVED', 'UNRESOLVED', 'PROVISIONAL')),
        non_numeric_marker TEXT,
        functional_category TEXT NOT NULL,
        bqqu_module TEXT NOT NULL,
        disaggregation TEXT NOT NULL DEFAULT 'NONE',
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        sort_order INTEGER NOT NULL,
        annual_plan REAL,
        monthly_plan REAL,
        monthly_actual REAL,
        quarterly_plan REAL,
        quarterly_actual REAL,
        cumulative_plan REAL,
        cumulative_actual REAL,
        source_formulas_json TEXT,
        version_number INTEGER NOT NULL DEFAULT 1,
        updated_by TEXT,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_activities_module ON activities(bqqu_module);
      CREATE INDEX IF NOT EXISTS idx_activities_category ON activities(functional_category);
      CREATE INDEX IF NOT EXISTS idx_activities_parent ON activities(parent_id);

      CREATE TABLE IF NOT EXISTS activity_revisions (
        id TEXT PRIMARY KEY,
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        changed_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        change_reason TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        changed_at INTEGER NOT NULL,
        UNIQUE(activity_id, version_number)
      );

      CREATE TABLE IF NOT EXISTS fiscal_periods (
        id TEXT PRIMARY KEY,
        period_code TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        frequency TEXT NOT NULL,
        gregorian_year TEXT NOT NULL,
        ethiopian_fiscal_year TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        submission_deadline TEXT NOT NULL,
        approval_deadline TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('UPCOMING', 'OPEN', 'GRACE_PERIOD', 'CLOSED', 'ARCHIVED')),
        allow_incomplete_submission INTEGER NOT NULL DEFAULT 0 CHECK (allow_incomplete_submission IN (0, 1)),
        responsible_unit TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        plan_code TEXT NOT NULL UNIQUE,
        tier TEXT NOT NULL CHECK (tier IN ('STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY')),
        title TEXT NOT NULL,
        parent_plan_id TEXT REFERENCES plans(id) ON DELETE RESTRICT,
        fiscal_year_label TEXT NOT NULL DEFAULT '2026',
        ethiopian_fiscal_year TEXT NOT NULL DEFAULT 'EFY 2018/2019',
        quarter TEXT,
        month_label TEXT,
        week_start_date TEXT,
        week_end_date TEXT,
        module TEXT NOT NULL DEFAULT 'M14',
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        department_name TEXT NOT NULL,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        status TEXT NOT NULL,
        version_number INTEGER NOT NULL DEFAULT 1,
        target_total REAL,
        actual_total REAL,
        target_unit TEXT NOT NULL DEFAULT '',
        total_budget_etb REAL,
        budget_source TEXT,
        payload_json TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        return_reason TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plans_tier_status ON plans(tier, status);
      CREATE INDEX IF NOT EXISTS idx_plans_loc ON plans(location_id);

      CREATE TABLE IF NOT EXISTS plan_revisions (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        saved_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        saved_by_name TEXT NOT NULL,
        reason TEXT NOT NULL,
        summary_snapshot TEXT NOT NULL,
        target_snapshot TEXT NOT NULL,
        saved_at INTEGER NOT NULL,
        UNIQUE(plan_id, version_number)
      );

      CREATE TABLE IF NOT EXISTS assignments (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        horizon TEXT NOT NULL,
        module TEXT NOT NULL,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        assignee_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        parent_plan_id TEXT REFERENCES plans(id) ON DELETE SET NULL,
        parent_activity_id TEXT,
        linked_record_id TEXT,
        due_date TEXT NOT NULL,
        priority TEXT NOT NULL,
        status TEXT NOT NULL,
        completion_pct REAL,
        verification_status TEXT,
        return_reason TEXT,
        supervisor_comments TEXT,
        payload_json TEXT NOT NULL,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_assignments_assignee ON assignments(assignee_user_id);
      CREATE INDEX IF NOT EXISTS idx_assignments_loc ON assignments(location_id);

      CREATE TABLE IF NOT EXISTS implementation_records (
        id TEXT PRIMARY KEY,
        module TEXT NOT NULL,
        reference_code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        status TEXT NOT NULL,
        confidentiality TEXT NOT NULL CHECK (confidentiality IN ('PUBLIC_INTERNAL', 'RESTRICTED_OPERATIONAL', 'CONFIDENTIAL_HR', 'CONFIDENTIAL_M15')),
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        region_id TEXT,
        zone_id TEXT,
        woreda_id TEXT,
        kebele_id TEXT,
        latitude REAL,
        longitude REAL,
        coordinate_source TEXT,
        quantity REAL,
        unit TEXT,
        financial_amount_etb REAL,
        reporting_period TEXT NOT NULL,
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        encrypted_payload TEXT,
        is_sealed INTEGER NOT NULL DEFAULT 0 CHECK (is_sealed IN (0, 1)),
        payload_json TEXT NOT NULL,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        verified_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        return_reason TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_records_status ON implementation_records(status);
      CREATE INDEX IF NOT EXISTS idx_records_conf ON implementation_records(confidentiality);

      CREATE TABLE IF NOT EXISTS indicators (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        module TEXT NOT NULL,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        reporting_period TEXT NOT NULL,
        unit TEXT NOT NULL,
        baseline REAL NOT NULL DEFAULT 0,
        target REAL NOT NULL DEFAULT 0,
        actual REAL NOT NULL DEFAULT 0,
        formula TEXT NOT NULL,
        formula_locked INTEGER NOT NULL DEFAULT 0 CHECK (formula_locked IN (0, 1)),
        evidence_ref TEXT,
        status TEXT NOT NULL,
        return_reason TEXT,
        linked_plan_id TEXT REFERENCES plans(id) ON DELETE SET NULL,
        payload_json TEXT NOT NULL,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        verified_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_indicators_loc ON indicators(location_id);

      CREATE TABLE IF NOT EXISTS monitoring_observations (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
        plan_level TEXT NOT NULL,
        activity_id TEXT,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        module TEXT NOT NULL,
        monitoring_date TEXT NOT NULL,
        reporting_period TEXT NOT NULL,
        planned_qty REAL,
        actual_qty REAL,
        unit TEXT NOT NULL DEFAULT '',
        planned_budget_etb REAL,
        actual_expenditure_etb REAL,
        expenditure_ledger_available INTEGER NOT NULL DEFAULT 0 CHECK (expenditure_ledger_available IN (0, 1)),
        field_observations TEXT NOT NULL DEFAULT '',
        bottlenecks TEXT NOT NULL DEFAULT '',
        verification_status TEXT NOT NULL CHECK (verification_status IN ('PENDING_REVIEW', 'VERIFIED', 'FLAGGED')),
        monitored_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        verified_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        doc_code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        template_type TEXT NOT NULL,
        module TEXT NOT NULL,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        reporting_period TEXT NOT NULL,
        confidentiality TEXT NOT NULL CHECK (confidentiality IN ('PUBLIC_INTERNAL', 'RESTRICTED_OPERATIONAL', 'CONFIDENTIAL_HR', 'CONFIDENTIAL_M15')),
        status TEXT NOT NULL,
        content TEXT NOT NULL,
        linked_record_id TEXT,
        encrypted_payload TEXT,
        current_version INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        return_reason TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS document_versions (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        saved_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        change_note TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        content TEXT NOT NULL,
        saved_at INTEGER NOT NULL,
        UNIQUE(doc_id, version_number)
      );

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        report_kind TEXT NOT NULL CHECK (report_kind IN ('STANDARDIZED', 'INSTITUTIONAL', 'O4')),
        report_code TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        template_id TEXT NOT NULL,
        template_version INTEGER NOT NULL DEFAULT 1,
        module_scope TEXT NOT NULL DEFAULT 'ALL',
        reporting_period_id TEXT NOT NULL,
        reporting_period_label TEXT NOT NULL,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        department_name TEXT NOT NULL,
        confidentiality TEXT NOT NULL CHECK (confidentiality IN ('PUBLIC_INTERNAL', 'RESTRICTED_OPERATIONAL', 'CONFIDENTIAL_HR', 'CONFIDENTIAL_M15')),
        status TEXT NOT NULL,
        version_number INTEGER NOT NULL DEFAULT 1,
        header_json TEXT NOT NULL DEFAULT '{}',
        body_json TEXT NOT NULL,
        integrity_audit_json TEXT,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        approved_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
        return_reason TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS evidence_attachments (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('DOCUMENT', 'RECORD', 'PLAN', 'REPORT', 'O4_REPORT', 'MONITORING', 'CORRECTIVE_ACTION')),
        entity_id TEXT NOT NULL,
        module TEXT NOT NULL,
        location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        sha256_checksum TEXT NOT NULL,
        confidentiality TEXT NOT NULL CHECK (confidentiality IN ('PUBLIC_INTERNAL', 'RESTRICTED_OPERATIONAL', 'CONFIDENTIAL_HR', 'CONFIDENTIAL_M15')),
        source TEXT NOT NULL CHECK (source IN ('UPLOAD', 'CAMERA_CAPTURE', 'QR_SCAN', 'OFFLINE_SYNC')),
        version_number INTEGER NOT NULL DEFAULT 1,
        storage_key TEXT NOT NULL,
        verified_integrity INTEGER NOT NULL DEFAULT 1 CHECK (verified_integrity IN (0, 1)),
        uploaded_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        uploaded_at INTEGER NOT NULL,
        deleted_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_attachments_entity ON evidence_attachments(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS idx_attachments_checksum ON evidence_attachments(sha256_checksum);

      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        from_status TEXT NOT NULL,
        to_status TEXT NOT NULL,
        action TEXT NOT NULL,
        actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        comment TEXT NOT NULL DEFAULT '',
        created_by_user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_approvals_entity ON approvals(entity_type, entity_id);

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        severity TEXT NOT NULL,
        category TEXT NOT NULL,
        target_route TEXT,
        target_entity_id TEXT,
        required_roles_json TEXT NOT NULL DEFAULT '[]',
        dismissed INTEGER NOT NULL DEFAULT 0 CHECK (dismissed IN (0, 1)),
        snoozed_until INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        role_code TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        confidentiality TEXT NOT NULL CHECK (confidentiality IN ('PUBLIC_INTERNAL', 'RESTRICTED_OPERATIONAL', 'CONFIDENTIAL_HR', 'CONFIDENTIAL_M15')),
        summary TEXT NOT NULL,
        request_id TEXT,
        idempotency_key TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_events(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_conf ON audit_events(confidentiality);

      CREATE TABLE IF NOT EXISTS offline_sync_batches (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        idempotency_key TEXT NOT NULL UNIQUE,
        client_revision INTEGER NOT NULL,
        server_revision INTEGER NOT NULL,
        mutation_count INTEGER NOT NULL,
        applied_count INTEGER NOT NULL,
        conflict_count INTEGER NOT NULL,
        status TEXT NOT NULL,
        result_json TEXT NOT NULL,
        synced_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        idempotency_key TEXT PRIMARY KEY,
        method TEXT NOT NULL,
        route TEXT NOT NULL,
        actor_user_id TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        response_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS server_metadata (
        meta_key TEXT PRIMARY KEY,
        meta_value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS server_metadata;
      DROP TABLE IF EXISTS idempotency_keys;
      DROP TABLE IF EXISTS offline_sync_batches;
      DROP TABLE IF EXISTS audit_events;
      DROP TABLE IF EXISTS notifications;
      DROP TABLE IF EXISTS approvals;
      DROP TABLE IF EXISTS evidence_attachments;
      DROP TABLE IF EXISTS reports;
      DROP TABLE IF EXISTS document_versions;
      DROP TABLE IF EXISTS documents;
      DROP TABLE IF EXISTS monitoring_observations;
      DROP TABLE IF EXISTS indicators;
      DROP TABLE IF EXISTS implementation_records;
      DROP TABLE IF EXISTS assignments;
      DROP TABLE IF EXISTS plan_revisions;
      DROP TABLE IF EXISTS plans;
      DROP TABLE IF EXISTS fiscal_periods;
      DROP TABLE IF EXISTS activity_revisions;
      DROP TABLE IF EXISTS activities;
      DROP TABLE IF EXISTS sessions;
      DROP TABLE IF EXISTS users;
      DROP TABLE IF EXISTS location_boundaries;
      DROP TABLE IF EXISTS locations;
      DROP TABLE IF EXISTS roles;
      DROP TABLE IF EXISTS departments;
      DROP TABLE IF EXISTS organizations;
    `,
  },
  {
    version: 2,
    name: '002_hr_isolation_and_provenance_indexes',
    description:
      'Adds isolated HR staff table (CONFIDENTIAL_HR), bilingual localization metadata table, and targeted query/uniqueness indexes for activity duplicate provenance and approved-report conflict prevention.',
    upSql: `
      CREATE TABLE IF NOT EXISTS hr_staff (
        id TEXT PRIMARY KEY,
        staff_code TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        role_code TEXT NOT NULL REFERENCES roles(role_code) ON DELETE RESTRICT,
        job_title TEXT NOT NULL,
        duty_location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        employment_type TEXT NOT NULL CHECK (employment_type IN ('PERMANENT', 'CONTRACT', 'SEASONAL')),
        phone TEXT,
        email TEXT,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        confidentiality TEXT NOT NULL DEFAULT 'CONFIDENTIAL_HR' CHECK (confidentiality = 'CONFIDENTIAL_HR'),
        encrypted_notes TEXT,
        organization_unit_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS localization_bundles (
        lang_code TEXT PRIMARY KEY CHECK (lang_code IN ('en', 'om')),
        bundle_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_activities_dup_group ON activities(duplicate_group_id);
      CREATE INDEX IF NOT EXISTS idx_activities_unit_status ON activities(unit_status);
      CREATE INDEX IF NOT EXISTS idx_records_mod_loc_period ON implementation_records(module, location_id, reporting_period);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_single_approved_slot
        ON reports(report_kind, category, location_id, reporting_period_id)
        WHERE status = 'APPROVED';
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_reports_single_approved_slot;
      DROP INDEX IF EXISTS idx_records_mod_loc_period;
      DROP INDEX IF EXISTS idx_activities_unit_status;
      DROP INDEX IF EXISTS idx_activities_dup_group;
      DROP TABLE IF EXISTS localization_bundles;
      DROP TABLE IF EXISTS hr_staff;
    `,
  },
  {
    version: 3,
    name: '003_phase3_institutional_configuration',
    description:
      'Adds institutional org_units hierarchy, 18 canonical departments (D01-D18), 3,256 canonical activities, 264 confirmed duplicate groups, role reconciliation (7 active vs 8 proposed), effective-dated user_role_grants, 5-scope columns on users, open decision register (DEC-001..DEC-011), versioned configuration_versions snapshots, reference_registers, and strictly DRAFT_NOT_ACTIVATED workflow_policy_configs.',
    upSql: `
      ALTER TABLE users ADD COLUMN org_unit_id TEXT;
      ALTER TABLE users ADD COLUMN scope_type TEXT NOT NULL DEFAULT 'GEOGRAPHIC' CHECK (scope_type IN ('INSTITUTION', 'DEPARTMENT', 'ORG_UNIT', 'GEOGRAPHIC', 'ASSIGNMENT'));
      ALTER TABLE users ADD COLUMN assigned_activity_ids_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE users ADD COLUMN institutional_department_code TEXT;

      CREATE TABLE IF NOT EXISTS org_units (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        unit_type TEXT NOT NULL CHECK (unit_type IN ('INSTITUTION', 'DIRECTORATE', 'DEPARTMENT', 'TEAM', 'SECTION', 'ORG_UNIT')),
        parent_id TEXT REFERENCES org_units(id) ON DELETE RESTRICT,
        department_code TEXT,
        authority_status TEXT NOT NULL CHECK (authority_status IN ('APPROVED_SOURCE_BASELINE', 'PROVISIONAL_PENDING_DEC_007', 'ADMIN_CONFIGURED')),
        decision_ref TEXT NOT NULL,
        responsible_role_label TEXT,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_org_units_parent ON org_units(parent_id);

      CREATE TABLE IF NOT EXISTS institutional_departments (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        source_worksheet_name TEXT NOT NULL,
        source_register_rows INTEGER NOT NULL,
        canonical_activities_count INTEGER NOT NULL,
        duplicate_groups_confirmed INTEGER NOT NULL,
        redundant_records_consolidated INTEGER NOT NULL,
        units_requiring_confirmation INTEGER NOT NULL,
        head_validation_status TEXT NOT NULL,
        head_validation_note TEXT NOT NULL,
        mapped_legacy_department_id TEXT REFERENCES departments(id) ON DELETE SET NULL,
        primary_module TEXT NOT NULL,
        modules_json TEXT NOT NULL,
        org_unit_id TEXT REFERENCES org_units(id) ON DELETE SET NULL,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS institutional_role_reconciliation (
        code TEXT PRIMARY KEY,
        source_layer TEXT NOT NULL CHECK (source_layer IN ('RUNTIME_ACTIVE', 'PROPOSED_SOURCE')),
        label TEXT NOT NULL,
        mapped_runtime_role TEXT,
        approval_status TEXT NOT NULL,
        decision_ref TEXT NOT NULL,
        permissions_summary TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_role_grants (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role_code TEXT NOT NULL REFERENCES roles(role_code) ON DELETE RESTRICT,
        scope_type TEXT NOT NULL CHECK (scope_type IN ('INSTITUTION', 'DEPARTMENT', 'ORG_UNIT', 'GEOGRAPHIC', 'ASSIGNMENT')),
        scope_department_id TEXT,
        scope_org_unit_id TEXT,
        scope_location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        assigned_entity_ids_json TEXT NOT NULL DEFAULT '[]',
        effective_from INTEGER NOT NULL,
        effective_to INTEGER,
        granted_by_user_id TEXT NOT NULL,
        grant_reason TEXT NOT NULL DEFAULT '',
        revoked_at INTEGER,
        revoked_by_user_id TEXT,
        revoke_reason TEXT,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_user_role_grants_user ON user_role_grants(user_id, active);

      CREATE TABLE IF NOT EXISTS canonical_activities (
        canonical_activity_id TEXT PRIMARY KEY,
        department_code TEXT NOT NULL REFERENCES institutional_departments(code) ON DELETE RESTRICT,
        department_name TEXT NOT NULL,
        parent_activity_id TEXT,
        hierarchy_level INTEGER NOT NULL,
        record_type TEXT NOT NULL,
        source_wording TEXT NOT NULL,
        measurement_unit TEXT,
        measurement_unit_source_value TEXT,
        unit_validation_status TEXT NOT NULL,
        historical_annual_target_ref REAL,
        historical_annual_target_source_value TEXT,
        is_non_numeric_historical_marker INTEGER NOT NULL DEFAULT 0 CHECK (is_non_numeric_historical_marker IN (0, 1)),
        primary_source_workbook TEXT NOT NULL,
        primary_source_row INTEGER NOT NULL,
        consolidation_status TEXT NOT NULL,
        hierarchy_method TEXT NOT NULL,
        head_validation_status TEXT NOT NULL,
        sort_order INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_canonical_activities_dept ON canonical_activities(department_code);
      CREATE INDEX IF NOT EXISTS idx_canonical_activities_unit_status ON canonical_activities(unit_validation_status);

      CREATE TABLE IF NOT EXISTS activity_duplicate_groups (
        id TEXT PRIMARY KEY,
        department_code TEXT NOT NULL REFERENCES institutional_departments(code) ON DELETE RESTRICT,
        department_name TEXT NOT NULL,
        normalized_wording TEXT NOT NULL,
        candidate_activity_ids TEXT NOT NULL,
        canonical_activity_id TEXT NOT NULL,
        consolidated_duplicate_ids TEXT NOT NULL,
        source_references TEXT NOT NULL,
        unit_consistency TEXT NOT NULL,
        historical_target_consistency TEXT NOT NULL,
        decision TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS institutional_decisions (
        decision_id TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        status TEXT NOT NULL,
        evidence_required TEXT NOT NULL,
        affected_feature TEXT NOT NULL,
        implementation_constraint TEXT NOT NULL,
        approval_attachment TEXT NOT NULL,
        resolved_at INTEGER,
        resolved_by_user_id TEXT
      );

      CREATE TABLE IF NOT EXISTS reference_registers (
        id TEXT PRIMARY KEY,
        register_type TEXT NOT NULL,
        code TEXT NOT NULL,
        label TEXT NOT NULL,
        status TEXT NOT NULL,
        decision_ref TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(register_type, code)
      );

      CREATE TABLE IF NOT EXISTS configuration_versions (
        id TEXT PRIMARY KEY,
        version_number INTEGER NOT NULL UNIQUE,
        version_tag TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'ROLLED_BACK', 'SUPERSEDED')),
        effective_from TEXT NOT NULL,
        effective_to TEXT,
        sha256_checksum TEXT NOT NULL,
        calendar_rule_version TEXT NOT NULL,
        policy_activation TEXT NOT NULL CHECK (policy_activation = 'DRAFT_NOT_ACTIVATED'),
        snapshot_json TEXT NOT NULL,
        change_reason TEXT NOT NULL,
        actor_user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_configuration_versions_status ON configuration_versions(status);

      CREATE TABLE IF NOT EXISTS workflow_policy_configs (
        id TEXT PRIMARY KEY,
        config_version TEXT NOT NULL,
        activation_status TEXT NOT NULL CHECK (activation_status = 'DRAFT_NOT_ACTIVATED'),
        production_activation_allowed INTEGER NOT NULL DEFAULT 0 CHECK (production_activation_allowed = 0),
        manifest_sha256 TEXT NOT NULL,
        policy_json TEXT NOT NULL,
        blocking_decisions_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_configuration_versions_status;
      DROP INDEX IF EXISTS idx_canonical_activities_unit_status;
      DROP INDEX IF EXISTS idx_canonical_activities_dept;
      DROP INDEX IF EXISTS idx_user_role_grants_user;
      DROP INDEX IF EXISTS idx_org_units_parent;
      DROP TABLE IF EXISTS workflow_policy_configs;
      DROP TABLE IF EXISTS configuration_versions;
      DROP TABLE IF EXISTS reference_registers;
      DROP TABLE IF EXISTS institutional_decisions;
      DROP TABLE IF EXISTS activity_duplicate_groups;
      DROP TABLE IF EXISTS canonical_activities;
      DROP TABLE IF EXISTS user_role_grants;
      DROP TABLE IF EXISTS institutional_role_reconciliation;
      DROP TABLE IF EXISTS institutional_departments;
      UPDATE org_units SET parent_id = NULL;
      DROP TABLE IF EXISTS org_units;
      ALTER TABLE users DROP COLUMN institutional_department_code;
      ALTER TABLE users DROP COLUMN assigned_activity_ids_json;
      ALTER TABLE users DROP COLUMN scope_type;
      ALTER TABLE users DROP COLUMN org_unit_id;
    `,
  },
  {
    version: 4,
    name: '004_phase4_planning_consolidation',
    description:
      'Add Phase 4 canonical planning columns (department_code, org_unit_id, canonical_activity_id, subactivity_id, responsible_officer_id, budget_reference_code, revision_of_plan_id), plan revision JSON snapshots, and planning hierarchy indexes.',
    upSql: `
      ALTER TABLE plans ADD COLUMN department_code TEXT;
      ALTER TABLE plans ADD COLUMN org_unit_id TEXT;
      ALTER TABLE plans ADD COLUMN canonical_activity_id TEXT;
      ALTER TABLE plans ADD COLUMN subactivity_id TEXT;
      ALTER TABLE plans ADD COLUMN responsible_officer_id TEXT;
      ALTER TABLE plans ADD COLUMN budget_reference_code TEXT;
      ALTER TABLE plans ADD COLUMN revision_of_plan_id TEXT;
      ALTER TABLE plan_revisions ADD COLUMN payload_snapshot_json TEXT;

      CREATE INDEX IF NOT EXISTS idx_plans_dept_code ON plans(department_code);
      CREATE INDEX IF NOT EXISTS idx_plans_canon_act ON plans(canonical_activity_id);
      CREATE INDEX IF NOT EXISTS idx_plans_parent ON plans(parent_plan_id);
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_plans_parent;
      DROP INDEX IF EXISTS idx_plans_canon_act;
      DROP INDEX IF EXISTS idx_plans_dept_code;
      ALTER TABLE plan_revisions DROP COLUMN payload_snapshot_json;
      ALTER TABLE plans DROP COLUMN revision_of_plan_id;
      ALTER TABLE plans DROP COLUMN budget_reference_code;
      ALTER TABLE plans DROP COLUMN responsible_officer_id;
      ALTER TABLE plans DROP COLUMN subactivity_id;
      ALTER TABLE plans DROP COLUMN canonical_activity_id;
      ALTER TABLE plans DROP COLUMN org_unit_id;
      ALTER TABLE plans DROP COLUMN department_code;
    `,
  },
  {
    version: 5,
    name: '005_phase6_reporting_consolidation',
    description:
      'Add Phase 6 canonical reporting columns (department_code, org_unit_id, canonical_activity_id, subactivity_id, approved_plan_id, reporting_tier, revision_of_report_id, evidence_completeness_json), report_revisions history snapshots table, and reporting indexes.',
    upSql: `
      ALTER TABLE reports ADD COLUMN department_code TEXT;
      ALTER TABLE reports ADD COLUMN org_unit_id TEXT;
      ALTER TABLE reports ADD COLUMN canonical_activity_id TEXT;
      ALTER TABLE reports ADD COLUMN subactivity_id TEXT;
      ALTER TABLE reports ADD COLUMN approved_plan_id TEXT;
      ALTER TABLE reports ADD COLUMN reporting_tier TEXT DEFAULT 'MONTHLY';
      ALTER TABLE reports ADD COLUMN revision_of_report_id TEXT;
      ALTER TABLE reports ADD COLUMN evidence_completeness_json TEXT;

      CREATE TABLE IF NOT EXISTS report_revisions (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        revision_number INTEGER NOT NULL DEFAULT 1,
        status_at_snapshot TEXT NOT NULL,
        changed_by_user_id TEXT NOT NULL,
        change_reason TEXT NOT NULL DEFAULT '',
        payload_snapshot_json TEXT NOT NULL,
        changed_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_reports_dept_code ON reports(department_code);
      CREATE INDEX IF NOT EXISTS idx_reports_plan_id ON reports(approved_plan_id);
      CREATE INDEX IF NOT EXISTS idx_reports_tier ON reports(reporting_tier);
      CREATE INDEX IF NOT EXISTS idx_report_revisions_report_id ON report_revisions(report_id);
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_report_revisions_report_id;
      DROP INDEX IF EXISTS idx_reports_tier;
      DROP INDEX IF EXISTS idx_reports_plan_id;
      DROP INDEX IF EXISTS idx_reports_dept_code;
      DROP TABLE IF EXISTS report_revisions;
      ALTER TABLE reports DROP COLUMN evidence_completeness_json;
      ALTER TABLE reports DROP COLUMN revision_of_report_id;
      ALTER TABLE reports DROP COLUMN reporting_tier;
      ALTER TABLE reports DROP COLUMN approved_plan_id;
      ALTER TABLE reports DROP COLUMN subactivity_id;
      ALTER TABLE reports DROP COLUMN canonical_activity_id;
      ALTER TABLE reports DROP COLUMN org_unit_id;
      ALTER TABLE reports DROP COLUMN department_code;
    `,
  },
  {
    version: 6,
    name: '006_phase7_workflow_and_governance',
    description:
      'Add Phase 7 canonical workflow_definitions, workflow_delegations, workflow_escalations tables, immutable SQLite append-only triggers on audit_events and approvals, enriched decision/audit metadata, workflow notifications metadata, and uniform revision counters across records, tasks, and indicators.',
    upSql: `
      ALTER TABLE implementation_records ADD COLUMN version_number INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE assignments ADD COLUMN version_number INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE indicators ADD COLUMN version_number INTEGER NOT NULL DEFAULT 1;

      ALTER TABLE approvals ADD COLUMN entity_revision INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE approvals ADD COLUMN workflow_definition_id TEXT NOT NULL DEFAULT 'BQQU-ACTIVE-WF-SPEC-1.2';
      ALTER TABLE approvals ADD COLUMN workflow_version TEXT NOT NULL DEFAULT '1.2.0';
      ALTER TABLE approvals ADD COLUMN decision TEXT NOT NULL DEFAULT 'TRANSITION';
      ALTER TABLE approvals ADD COLUMN justification TEXT NOT NULL DEFAULT '';
      ALTER TABLE approvals ADD COLUMN on_behalf_of_user_id TEXT;
      ALTER TABLE approvals ADD COLUMN delegation_id TEXT;
      ALTER TABLE approvals ADD COLUMN scope_type TEXT;

      ALTER TABLE audit_events ADD COLUMN previous_state TEXT;
      ALTER TABLE audit_events ADD COLUMN new_state TEXT;
      ALTER TABLE audit_events ADD COLUMN revision_number INTEGER;
      ALTER TABLE audit_events ADD COLUMN decision TEXT;
      ALTER TABLE audit_events ADD COLUMN justification TEXT;
      ALTER TABLE audit_events ADD COLUMN workflow_definition_id TEXT;
      ALTER TABLE audit_events ADD COLUMN workflow_version TEXT;

      ALTER TABLE notifications ADD COLUMN event_type TEXT NOT NULL DEFAULT 'ALERT';
      ALTER TABLE notifications ADD COLUMN actor_user_id TEXT;
      ALTER TABLE notifications ADD COLUMN workflow_version TEXT;
      ALTER TABLE notifications ADD COLUMN confidentiality TEXT NOT NULL DEFAULT 'PUBLIC_INTERNAL';

      CREATE TABLE IF NOT EXISTS workflow_definitions (
        id TEXT PRIMARY KEY,
        policy_code TEXT NOT NULL,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE_AUTHORIZED', 'DRAFT_NOT_ACTIVATED', 'DRAFT_REQUIRES_INSTITUTIONAL_APPROVAL', 'RETIRED')),
        is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
        production_activation_allowed INTEGER NOT NULL DEFAULT 0 CHECK (production_activation_allowed IN (0, 1)),
        auto_approve_allowed INTEGER NOT NULL DEFAULT 0 CHECK (auto_approve_allowed = 0),
        authorization_ref TEXT NOT NULL,
        blocking_decisions_json TEXT NOT NULL DEFAULT '[]',
        definition_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        CHECK (
          (policy_code != 'BQQU-5-TIER-DEFAULT-2026-12' AND policy_code != 'BQQU-POST-CLOSURE-REOPEN-2026')
          OR (is_active = 0 AND production_activation_allowed = 0)
        )
      );

      CREATE TABLE IF NOT EXISTS workflow_delegations (
        id TEXT PRIMARY KEY,
        delegator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        delegate_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        delegate_role TEXT NOT NULL,
        scope_type TEXT NOT NULL CHECK (scope_type IN ('INSTITUTION', 'DEPARTMENT', 'ORG_UNIT', 'GEOGRAPHIC', 'ASSIGNMENT')),
        scope_location_id TEXT NOT NULL,
        scope_department_id TEXT,
        reason TEXT NOT NULL,
        effective_from INTEGER NOT NULL,
        effective_to INTEGER NOT NULL,
        authorized_by_admin_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
        created_at INTEGER NOT NULL,
        revoked_at INTEGER,
        revoke_reason TEXT,
        CHECK (delegator_user_id != delegate_user_id),
        CHECK (effective_to > effective_from)
      );

      CREATE TABLE IF NOT EXISTS workflow_escalations (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        entity_revision INTEGER NOT NULL DEFAULT 1,
        workflow_definition_id TEXT NOT NULL,
        escalated_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        escalated_to_role TEXT NOT NULL,
        reason TEXT NOT NULL,
        overdue_days INTEGER NOT NULL DEFAULT 0 CHECK (overdue_days >= 0),
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_approvals_wf_def ON approvals(workflow_definition_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(entity_type, entity_id, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_delegations_delegate ON workflow_delegations(delegate_user_id, status);
      CREATE INDEX IF NOT EXISTS idx_escalations_entity ON workflow_escalations(entity_type, entity_id, status);

      CREATE TRIGGER IF NOT EXISTS trg_audit_events_immutable_update
      BEFORE UPDATE ON audit_events
      BEGIN
        SELECT RAISE(ABORT, 'audit_events ledger is strictly append-only and immutable');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_audit_events_immutable_delete
      BEFORE DELETE ON audit_events
      BEGIN
        SELECT RAISE(ABORT, 'audit_events records cannot be deleted');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_approvals_immutable_update
      BEFORE UPDATE ON approvals
      BEGIN
        SELECT RAISE(ABORT, 'approvals decision ledger is strictly append-only and immutable');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_approvals_immutable_delete
      BEFORE DELETE ON approvals
      BEGIN
        SELECT RAISE(ABORT, 'approvals decision records cannot be deleted');
      END;
    `,
    downSql: `
      DROP TRIGGER IF EXISTS trg_approvals_immutable_delete;
      DROP TRIGGER IF EXISTS trg_approvals_immutable_update;
      DROP TRIGGER IF EXISTS trg_audit_events_immutable_delete;
      DROP TRIGGER IF EXISTS trg_audit_events_immutable_update;
      DROP INDEX IF EXISTS idx_escalations_entity;
      DROP INDEX IF EXISTS idx_delegations_delegate;
      DROP INDEX IF EXISTS idx_audit_entity;
      DROP INDEX IF EXISTS idx_approvals_wf_def;
      DROP TABLE IF EXISTS workflow_escalations;
      DROP TABLE IF EXISTS workflow_delegations;
      DROP TABLE IF EXISTS workflow_definitions;
      ALTER TABLE notifications DROP COLUMN confidentiality;
      ALTER TABLE notifications DROP COLUMN workflow_version;
      ALTER TABLE notifications DROP COLUMN actor_user_id;
      ALTER TABLE notifications DROP COLUMN event_type;
      ALTER TABLE audit_events DROP COLUMN workflow_version;
      ALTER TABLE audit_events DROP COLUMN workflow_definition_id;
      ALTER TABLE audit_events DROP COLUMN justification;
      ALTER TABLE audit_events DROP COLUMN decision;
      ALTER TABLE audit_events DROP COLUMN revision_number;
      ALTER TABLE audit_events DROP COLUMN new_state;
      ALTER TABLE audit_events DROP COLUMN previous_state;
      ALTER TABLE approvals DROP COLUMN scope_type;
      ALTER TABLE approvals DROP COLUMN delegation_id;
      ALTER TABLE approvals DROP COLUMN on_behalf_of_user_id;
      ALTER TABLE approvals DROP COLUMN justification;
      ALTER TABLE approvals DROP COLUMN decision;
      ALTER TABLE approvals DROP COLUMN workflow_version;
      ALTER TABLE approvals DROP COLUMN workflow_definition_id;
      ALTER TABLE approvals DROP COLUMN entity_revision;
      ALTER TABLE indicators DROP COLUMN version_number;
      ALTER TABLE assignments DROP COLUMN version_number;
      ALTER TABLE implementation_records DROP COLUMN version_number;
    `,
  },
  {
    version: 7,
    name: '007_parent_module_consolidation',
    description:
      'Add module_parents (PM1-PM3) and module_hierarchy_map (M01-M15) reference tables plus indexed parent_module_code columns and deterministic backfills across implementation_records, plans, assignments, documents, reports, and activities while preserving all original module IDs, records, workflows, and FKs.',
    upSql: `
      CREATE TABLE IF NOT EXISTS module_parents (
        id TEXT PRIMARY KEY CHECK (id IN ('PM1', 'PM2', 'PM3')),
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        description TEXT NOT NULL,
        route_key TEXT NOT NULL UNIQUE,
        display_order INTEGER NOT NULL,
        active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS module_hierarchy_map (
        module_code TEXT PRIMARY KEY,
        parent_module_id TEXT REFERENCES module_parents(id) ON DELETE SET NULL,
        sub_module_code TEXT NOT NULL,
        sub_module_name TEXT NOT NULL,
        legacy_module_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        is_consolidated INTEGER NOT NULL DEFAULT 0 CHECK (is_consolidated IN (0, 1)),
        updated_at INTEGER NOT NULL
      );

      INSERT OR IGNORE INTO module_parents (id, code, name, short_name, description, route_key, display_order, active, created_at, updated_at)
      VALUES
        ('PM1', 'PM1', 'Farmer, Extension and Agricultural Capacity Development', 'Farmers & Extension', 'Consolidated parent module for Farmer Registration & Land Cadastre (M01), Agricultural Extension & GIS Visits (M02), and Agricultural Training & Technology Adoption (M03).', 'pm1', 1, 1, 1796500000000, 1796500000000),
        ('PM2', 'PM2', 'Irrigation Infrastructure, Investment and Water Users Governance', 'Irrigation & WUA', 'Consolidated parent module for Irrigation Scheme & Water Infrastructure (M05), Agricultural Construction, Contract & Payment Management (M06), and Water Users Association & Irrigation O&M Governance (M07).', 'pm2', 2, 1, 1796500000000, 1796500000000),
        ('PM3', 'PM3', 'Watershed, Natural Resource Conservation and Forestry Management', 'Watershed & Forestry', 'Consolidated parent module for Watershed Development, Soil & Water Conservation and Terracing (M08) and Forestry, Nursery & Seedling Management (M09).', 'pm3', 3, 1, 1796500000000, 1796500000000);

      INSERT OR IGNORE INTO module_hierarchy_map (module_code, parent_module_id, sub_module_code, sub_module_name, legacy_module_id, sort_order, is_consolidated, updated_at)
      VALUES
        ('M01', 'PM1', '1.1', 'Farmer Registration and Agricultural Land Cadastre Management', 'M01', 1, 1, 1796500000000),
        ('M02', 'PM1', '1.2', 'Agricultural Extension and GIS Field Visit Management', 'M02', 2, 1, 1796500000000),
        ('M03', 'PM1', '1.3', 'Agricultural Training and Technology Adoption Management', 'M03', 3, 1, 1796500000000),
        ('M04', NULL, 'M04', 'Input Stock Ledger', 'M04', 4, 0, 1796500000000),
        ('M05', 'PM2', '2.1', 'Irrigation Scheme and Water Infrastructure Management', 'M05', 5, 1, 1796500000000),
        ('M06', 'PM2', '2.2', 'Agricultural Construction, Contract and Payment Management', 'M06', 6, 1, 1796500000000),
        ('M07', 'PM2', '2.3', 'Water Users Association and Irrigation O&M Governance', 'M07', 7, 1, 1796500000000),
        ('M08', 'PM3', '3.1', 'Watershed Development, Soil and Water Conservation and Terracing Management', 'M08', 8, 1, 1796500000000),
        ('M09', 'PM3', '3.2', 'Forestry, Nursery and Seedling Management', 'M09', 9, 1, 1796500000000),
        ('M10', NULL, 'M10', 'Crop Harvest & Aggregation', 'M10', 10, 0, 1796500000000),
        ('M11', NULL, 'M11', 'Value Chain QR Traceability', 'M11', 11, 0, 1796500000000),
        ('M12', NULL, 'M12', 'Livestock & Herds', 'M12', 12, 0, 1796500000000),
        ('M13', NULL, 'M13', 'Food Security / PSNP', 'M13', 13, 0, 1796500000000),
        ('M14', NULL, 'M14', 'Monitoring & Evaluation', 'M14', 14, 0, 1796500000000),
        ('M15', NULL, 'M15', 'Confidential Grievance', 'M15', 15, 0, 1796500000000);

      ALTER TABLE implementation_records ADD COLUMN parent_module_code TEXT;
      ALTER TABLE plans ADD COLUMN parent_module_code TEXT;
      ALTER TABLE assignments ADD COLUMN parent_module_code TEXT;
      ALTER TABLE documents ADD COLUMN parent_module_code TEXT;
      ALTER TABLE reports ADD COLUMN parent_module_code TEXT;
      ALTER TABLE activities ADD COLUMN parent_module_code TEXT;

      UPDATE implementation_records
      SET parent_module_code = CASE
        WHEN module IN ('M01', 'M02', 'M03') THEN 'PM1'
        WHEN module IN ('M05', 'M06', 'M07') THEN 'PM2'
        WHEN module IN ('M08', 'M09') THEN 'PM3'
        ELSE NULL
      END;

      UPDATE plans
      SET parent_module_code = CASE
        WHEN module IN ('M01', 'M02', 'M03') THEN 'PM1'
        WHEN module IN ('M05', 'M06', 'M07') THEN 'PM2'
        WHEN module IN ('M08', 'M09') THEN 'PM3'
        ELSE NULL
      END;

      UPDATE assignments
      SET parent_module_code = CASE
        WHEN module IN ('M01', 'M02', 'M03') THEN 'PM1'
        WHEN module IN ('M05', 'M06', 'M07') THEN 'PM2'
        WHEN module IN ('M08', 'M09') THEN 'PM3'
        ELSE NULL
      END;

      UPDATE documents
      SET parent_module_code = CASE
        WHEN module IN ('M01', 'M02', 'M03') THEN 'PM1'
        WHEN module IN ('M05', 'M06', 'M07') THEN 'PM2'
        WHEN module IN ('M08', 'M09') THEN 'PM3'
        ELSE NULL
      END;

      UPDATE reports
      SET parent_module_code = CASE
        WHEN module_scope IN ('M01', 'M02', 'M03') THEN 'PM1'
        WHEN module_scope IN ('M05', 'M06', 'M07') THEN 'PM2'
        WHEN module_scope IN ('M08', 'M09') THEN 'PM3'
        ELSE NULL
      END;

      UPDATE activities
      SET parent_module_code = CASE
        WHEN bqqu_module IN ('M01', 'M02', 'M03') THEN 'PM1'
        WHEN bqqu_module IN ('M05', 'M06', 'M07') THEN 'PM2'
        WHEN bqqu_module IN ('M08', 'M09') THEN 'PM3'
        ELSE NULL
      END;

      CREATE INDEX IF NOT EXISTS idx_module_hierarchy_parent ON module_hierarchy_map(parent_module_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_impl_records_parent_mod ON implementation_records(parent_module_code, module);
      CREATE INDEX IF NOT EXISTS idx_plans_parent_mod ON plans(parent_module_code, module);
      CREATE INDEX IF NOT EXISTS idx_assignments_parent_mod ON assignments(parent_module_code, module);
      CREATE INDEX IF NOT EXISTS idx_documents_parent_mod ON documents(parent_module_code, module);
      CREATE INDEX IF NOT EXISTS idx_reports_parent_mod ON reports(parent_module_code, module_scope);
      CREATE INDEX IF NOT EXISTS idx_activities_parent_mod ON activities(parent_module_code, bqqu_module);
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_activities_parent_mod;
      DROP INDEX IF EXISTS idx_reports_parent_mod;
      DROP INDEX IF EXISTS idx_documents_parent_mod;
      DROP INDEX IF EXISTS idx_assignments_parent_mod;
      DROP INDEX IF EXISTS idx_plans_parent_mod;
      DROP INDEX IF EXISTS idx_impl_records_parent_mod;
      DROP INDEX IF EXISTS idx_module_hierarchy_parent;
      ALTER TABLE activities DROP COLUMN parent_module_code;
      ALTER TABLE reports DROP COLUMN parent_module_code;
      ALTER TABLE documents DROP COLUMN parent_module_code;
      ALTER TABLE assignments DROP COLUMN parent_module_code;
      ALTER TABLE plans DROP COLUMN parent_module_code;
      ALTER TABLE implementation_records DROP COLUMN parent_module_code;
      DROP TABLE IF EXISTS module_hierarchy_map;
      DROP TABLE IF EXISTS module_parents;
    `,
  },
  {
    version: 8,
    name: '008_universal_forms_and_table_management',
    description:
      'Universal table management registry, column metadata, schema migration ledger, and dynamic custom table rows.',
    upSql: `
      CREATE TABLE IF NOT EXISTS table_registry (
        id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        module_code TEXT NOT NULL DEFAULT 'CUSTOM',
        application_area TEXT NOT NULL DEFAULT 'FA-06 · Administration & Analytics',
        entity_type TEXT NOT NULL DEFAULT 'CUSTOM_RECORD',
        primary_key_column TEXT NOT NULL DEFAULT 'id',
        confidentiality TEXT NOT NULL DEFAULT 'PUBLIC_INTERNAL' CHECK (confidentiality IN ('PUBLIC_INTERNAL', 'RESTRICTED_OPERATIONAL', 'CONFIDENTIAL_HR', 'CONFIDENTIAL_M15')),
        is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
        read_only_data INTEGER NOT NULL DEFAULT 0 CHECK (read_only_data IN (0, 1)),
        read_only_schema INTEGER NOT NULL DEFAULT 0 CHECK (read_only_schema IN (0, 1)),
        allow_add_record INTEGER NOT NULL DEFAULT 1 CHECK (allow_add_record IN (0, 1)),
        allow_edit_record INTEGER NOT NULL DEFAULT 1 CHECK (allow_edit_record IN (0, 1)),
        allow_archive_record INTEGER NOT NULL DEFAULT 1 CHECK (allow_archive_record IN (0, 1)),
        visible_in_centre INTEGER NOT NULL DEFAULT 1 CHECK (visible_in_centre IN (0, 1)),
        default_sort_column TEXT NOT NULL DEFAULT 'id',
        default_sort_direction TEXT NOT NULL DEFAULT 'ASC' CHECK (default_sort_direction IN ('ASC', 'DESC')),
        searchable_columns_json TEXT NOT NULL DEFAULT '[]',
        form_schema_id TEXT,
        schema_version INTEGER NOT NULL DEFAULT 1,
        created_by_user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS column_registry (
        id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL REFERENCES table_registry(table_name) ON DELETE CASCADE ON UPDATE CASCADE,
        column_name TEXT NOT NULL,
        display_name TEXT NOT NULL,
        data_type TEXT NOT NULL,
        sqlite_type TEXT NOT NULL CHECK (sqlite_type IN ('TEXT', 'INTEGER', 'REAL', 'BLOB')),
        nullable INTEGER NOT NULL DEFAULT 1 CHECK (nullable IN (0, 1)),
        default_value_json TEXT,
        is_primary_key INTEGER NOT NULL DEFAULT 0 CHECK (is_primary_key IN (0, 1)),
        is_foreign_key INTEGER NOT NULL DEFAULT 0 CHECK (is_foreign_key IN (0, 1)),
        references_table TEXT,
        references_column TEXT,
        is_unique INTEGER NOT NULL DEFAULT 0 CHECK (is_unique IN (0, 1)),
        is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
        searchable INTEGER NOT NULL DEFAULT 1 CHECK (searchable IN (0, 1)),
        sortable INTEGER NOT NULL DEFAULT 1 CHECK (sortable IN (0, 1)),
        visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
        display_order INTEGER NOT NULL DEFAULT 1,
        options_json TEXT,
        min_val REAL,
        max_val REAL,
        max_length INTEGER,
        validation_regex TEXT,
        previous_column_name TEXT,
        UNIQUE(table_name, column_name)
      );

      CREATE INDEX IF NOT EXISTS idx_col_reg_table ON column_registry(table_name, display_order);

      CREATE TABLE IF NOT EXISTS table_schema_migrations (
        id TEXT PRIMARY KEY,
        table_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        action TEXT NOT NULL,
        summary TEXT NOT NULL,
        sql_statements_json TEXT NOT NULL,
        before_snapshot_json TEXT NOT NULL,
        after_snapshot_json TEXT NOT NULL,
        integrity_check_result TEXT NOT NULL,
        foreign_key_check_count INTEGER NOT NULL DEFAULT 0,
        backup_snapshot_path TEXT,
        reversible INTEGER NOT NULL DEFAULT 1 CHECK (reversible IN (0, 1)),
        rolled_back INTEGER NOT NULL DEFAULT 0 CHECK (rolled_back IN (0, 1)),
        rolled_back_at INTEGER,
        actor_user_id TEXT NOT NULL,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        executed_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tbl_mig_ts ON table_schema_migrations(executed_at DESC);

      CREATE TABLE IF NOT EXISTS custom_table_records (
        id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
        location_id TEXT,
        confidentiality TEXT NOT NULL DEFAULT 'PUBLIC_INTERNAL',
        data_json TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL,
        updated_by_user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        archived_at INTEGER,
        archived_by_user_id TEXT,
        UNIQUE(table_name, record_id)
      );
    `,
    downSql: `
      DROP TABLE IF EXISTS custom_table_records;
      DROP INDEX IF EXISTS idx_tbl_mig_ts;
      DROP TABLE IF EXISTS table_schema_migrations;
      DROP INDEX IF EXISTS idx_col_reg_table;
      DROP TABLE IF EXISTS column_registry;
      DROP TABLE IF EXISTS table_registry;
    `,
  },
  {
    version: 9,
    name: '009_phase4_reporting_and_document_control',
    description: 'Phase 4 institutional report templates, O4 templates, and versioned document distribution logs',
    upSql: `
      CREATE TABLE IF NOT EXISTS document_distributions (
        id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        doc_code TEXT NOT NULL,
        doc_title TEXT NOT NULL,
        doc_version INTEGER NOT NULL DEFAULT 1,
        linked_report_id TEXT,
        doc_confidentiality TEXT NOT NULL DEFAULT 'PUBLIC_INTERNAL',
        recipient_names_json TEXT NOT NULL DEFAULT '[]',
        recipient_role_codes_json TEXT NOT NULL DEFAULT '[]',
        channel TEXT NOT NULL DEFAULT 'LOCAL_DISPATCH_LOG',
        note TEXT NOT NULL DEFAULT '',
        dispatched_by_user_id TEXT NOT NULL,
        dispatched_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_doc_dist_doc_id ON document_distributions(doc_id);
      CREATE INDEX IF NOT EXISTS idx_doc_dist_ts ON document_distributions(dispatched_at DESC);

      CREATE TABLE IF NOT EXISTS report_templates (
        id TEXT PRIMARY KEY,
        template_code TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        module_scope TEXT NOT NULL DEFAULT 'ALL',
        current_version INTEGER NOT NULL DEFAULT 1,
        default_confidentiality TEXT NOT NULL DEFAULT 'PUBLIC_INTERNAL',
        payload_json TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_rep_tpl_code ON report_templates(template_code);

      CREATE TABLE IF NOT EXISTS o4_templates (
        id TEXT PRIMARY KEY,
        template_code TEXT NOT NULL,
        name TEXT NOT NULL,
        official_reference_status TEXT NOT NULL DEFAULT 'AWAITING_OFFICIAL_SPECIFICATION',
        awaiting_official_confirmation INTEGER NOT NULL DEFAULT 1,
        current_version INTEGER NOT NULL DEFAULT 1,
        default_confidentiality TEXT NOT NULL DEFAULT 'PUBLIC_INTERNAL',
        payload_json TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_o4_tpl_code ON o4_templates(template_code);
    `,
    downSql: `
      DROP INDEX IF EXISTS idx_o4_tpl_code;
      DROP TABLE IF EXISTS o4_templates;
      DROP INDEX IF EXISTS idx_rep_tpl_code;
      DROP TABLE IF EXISTS report_templates;
      DROP INDEX IF EXISTS idx_doc_dist_ts;
      DROP INDEX IF EXISTS idx_doc_dist_doc_id;
      DROP TABLE IF EXISTS document_distributions;
    `,
  },
  {
    version: 10,
    name: '010_trilingual_amharic_localization_bundle',
    description: 'Extends localization_bundles CHECK constraint to support en, om, and am and seeds the Amharic (am) localization bundle.',
    upSql: `
      CREATE TABLE IF NOT EXISTS localization_bundles_v10 (
        lang_code TEXT PRIMARY KEY CHECK (lang_code IN ('en', 'om', 'am')),
        bundle_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      INSERT OR IGNORE INTO localization_bundles_v10 (lang_code, bundle_json, updated_at)
      SELECT lang_code, bundle_json, updated_at FROM localization_bundles;

      DROP TABLE IF EXISTS localization_bundles;
      ALTER TABLE localization_bundles_v10 RENAME TO localization_bundles;

      INSERT OR IGNORE INTO localization_bundles (lang_code, bundle_json, updated_at)
      VALUES (
        'am',
        '{"lang":"am","appName":"BQQU Smart","institution":"የኦሮሚያ ግብርና ቢሮ","destinations":["መነሻ","የእኔ ተግባራት","ዕቅድ እና ሪፖርት","ማጽደቂያዎች","አፈጻጸም"],"calendarSystem":"የኢትዮጵያ በጀት ዓመት (EFY) / ግሪጎሪያን ድብልቅ"}',
        strftime('%s', 'now') * 1000
      );
    `,
    downSql: `
      CREATE TABLE IF NOT EXISTS localization_bundles_v2 (
        lang_code TEXT PRIMARY KEY CHECK (lang_code IN ('en', 'om')),
        bundle_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      INSERT OR IGNORE INTO localization_bundles_v2 (lang_code, bundle_json, updated_at)
      SELECT lang_code, bundle_json, updated_at
      FROM localization_bundles
      WHERE lang_code IN ('en', 'om');

      DROP TABLE IF EXISTS localization_bundles;
      ALTER TABLE localization_bundles_v2 RENAME TO localization_bundles;
    `,
  },
];

function migrationChecksum(m: SqliteMigration): string {
  return crypto
    .createHash('sha256')
    .update(`${m.version}:${m.name}:${m.upSql}`)
    .digest('hex');
}

export interface MigrationExecutionReport {
  appliedVersions: number[];
  skippedVersions: number[];
  currentVersion: number;
}

export function runDatabaseMigrations(
  db: DatabaseSync,
  maxVersion?: number
): MigrationExecutionReport {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL,
      checksum TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version, checksum FROM schema_migrations ORDER BY version ASC')
    .all() as Array<{ version: number; checksum: string }>;

  const appliedMap = new Map(appliedRows.map((r) => [r.version, r.checksum]));
  const appliedVersions: number[] = [];
  const skippedVersions: number[] = [];

  for (const mig of CONSOLIDATED_MIGRATIONS) {
    if (typeof maxVersion === 'number' && mig.version > maxVersion) {
      continue;
    }
    const sum = migrationChecksum(mig);
    const existing = appliedMap.get(mig.version);
    if (existing) {
      if (existing !== sum) {
        throw new Error(
          `Migration v${mig.version} (${mig.name}) checksum drift detected. Aborting unsafe schema modification.`
        );
      }
      skippedVersions.push(mig.version);
      continue;
    }

    runInTransaction(db, () => {
      db.exec(mig.upSql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at, checksum) VALUES (?, ?, ?, ?)'
      ).run(mig.version, mig.name, Date.now(), sum);
    });
    appliedVersions.push(mig.version);
  }

  const latestRow = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS ver FROM schema_migrations')
    .get() as { ver: number };

  return {
    appliedVersions,
    skippedVersions,
    currentVersion: latestRow.ver,
  };
}

export function rollbackMigrationsToVersion(
  db: DatabaseSync,
  targetVersion: number
): { rolledBackVersions: number[]; currentVersion: number } {
  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations WHERE version > ? ORDER BY version DESC')
    .all(targetVersion) as Array<{ version: number }>;

  const migByVersion = new Map(CONSOLIDATED_MIGRATIONS.map((m) => [m.version, m]));
  const rolledBackVersions: number[] = [];

  for (const row of appliedRows) {
    const mig = migByVersion.get(row.version);
    if (!mig) {
      throw new Error(`Missing down migration definition for schema version ${row.version}`);
    }
    runInTransaction(db, () => {
      db.exec(mig.downSql);
      db.prepare('DELETE FROM schema_migrations WHERE version = ?').run(row.version);
    });
    rolledBackVersions.push(row.version);
  }

  const latestRow = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS ver FROM schema_migrations')
    .get() as { ver: number };

  return {
    rolledBackVersions,
    currentVersion: latestRow.ver,
  };
}
