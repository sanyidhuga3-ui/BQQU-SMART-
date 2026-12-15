import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBackendApp, type BackendAppInstance } from '../../server/app';
import { rollbackMigrationsToVersion, runDatabaseMigrations } from '../../server/db/migrations';
import { ensurePhase3BaselineSeeded } from '../../server/db/phase3SeedAndMigration';
import { ensureDatabaseSeeded } from '../../server/db/seed';
import { AutomatedFormGenerator } from '../components/forms/AutomatedFormGenerator';
import { TableManagementCentre } from '../components/tables/TableManagementCentre';
import { UniversalTableDataExplorer } from '../components/tables/UniversalTableToolbarAndEditor';
import { createInitialSeedState } from '../data/seedData';
import type { ApiResponse, AuthLoginResult } from '../lib/apiContracts';
import {
  FORM_REGISTRY,
  buildFormSchemaFromTableDefinition,
  evaluateFieldCondition,
  getFormSchema,
  getFormSchemaByModule,
  validateFormValues,
} from '../lib/formRegistry';
import {
  addTableColumnOffline,
  archiveUniversalTableRecordOffline,
  createCustomTableOffline,
  renameColumnOffline,
  renameTableOffline,
  rollbackTableMigrationOffline,
  updateTableMetadataOffline,
  upsertUniversalTableRecordOffline,
  validateSqlIdentifier,
} from '../lib/tableManagementClientService';
import {
  CORE_TABLE_DEFINITIONS,
  extractRowsForTable,
  getAllTableDefinitions,
  getTableDefinitionByName,
} from '../lib/tableRegistry';
import type { ModuleCode } from '../types/bqqu';

async function httpJson<T>(
  baseUrl: string,
  route: string,
  options: RequestInit & { token?: string } = {}
): Promise<{ status: number; body: ApiResponse<T> }> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers,
  });
  const body = (await res.json()) as ApiResponse<T>;
  return { status: res.status, body };
}

describe('Automated Data-Entry Forms & Universal Table Management (Offline + SQLite Backend)', () => {
  const seed = createInitialSeedState();
  const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
  const fieldOfficer = seed.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;

  it('1. Covers all M01-M15 modules, Planning tiers, HR, Locations, Documents, Reporting, Governance & AgTools in FORM_REGISTRY', () => {
    const modules: ModuleCode[] = [
      'M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08',
      'M09', 'M10', 'M11', 'M12', 'M13', 'M14', 'M15',
    ];
    for (const mod of modules) {
      const schema = getFormSchemaByModule(mod);
      expect(schema, `Missing form schema for ${mod}`).toBeDefined();
      expect(schema!.fields.length).toBeGreaterThan(2);
    }

    const requiredFormIds = [
      'form-m14-indicator',
      'form-m14-kpi',
      'form-strategic-plan',
      'form-annual-plan',
      'form-quarterly-plan',
      'form-monthly-plan',
      'form-weekly-plan',
      'form-monitoring-record',
      'form-budget-allocation',
      'form-corrective-action',
      'form-task',
      'form-hr-staff',
      'form-location-unit',
      'form-document',
      'form-reporting-period',
      'form-report',
      'form-o4-report',
      'form-standardized-report',
      'form-user-account',
      'form-organization-config',
      'form-workflow-delegation',
      'form-crop-calendar',
      'form-weather-cache',
    ];
    for (const id of requiredFormIds) {
      expect(getFormSchema(id), `Missing registry schema ${id}`).toBeDefined();
    }
    expect(FORM_REGISTRY.length).toBeGreaterThanOrEqual(34);
  });

  it('2. Executes 3-level validation (field rules, cross-field rules, domain stock check) and visibleWhen evaluation', () => {
    // Conditional field evaluation
    expect(evaluateFieldCondition({ field: 'movementType', equals: 'ISSUE' }, { movementType: 'ISSUE' })).toBe(true);
    expect(evaluateFieldCondition({ field: 'movementType', equals: 'ISSUE' }, { movementType: 'RECEIPT' })).toBe(false);
    expect(evaluateFieldCondition({ field: 'level', notEquals: 'REGION' }, { level: 'WOREDA' })).toBe(true);
    expect(evaluateFieldCondition({ field: 'level', notEquals: 'REGION' }, { level: 'REGION' })).toBe(false);

    // Level 1 required field validation
    const m01Schema = getFormSchema('form-m01')!;
    const invalidM01 = validateFormValues(m01Schema, { title: '', summary: '' }, seed, 'SUBMIT');
    expect(invalidM01.valid).toBe(false);
    expect(invalidM01.fieldErrors.title).toBeDefined();

    // Level 2 cross-field date range validation (Strategic & Weekly Plans + Delegation)
    const strSchema = getFormSchema('form-strategic-plan')!;
    const badYears = validateFormValues(
      strSchema,
      {
        planCode: 'STR-TEST',
        title: 'Invalid Year Order',
        startYear: 2030,
        endYear: 2026,
        visionSummary: 'Test vision alignment',
        locationId: 'loc-oromia',
      },
      seed,
      'SUBMIT'
    );
    expect(badYears.valid).toBe(false);
    expect(badYears.fieldErrors.endYear).toMatch(/End Year/i);

    const delSchema = getFormSchema('form-workflow-delegation')!;
    const selfDelegate = validateFormValues(
      delSchema,
      {
        fromUserId: admin.id,
        toUserId: admin.id,
        startDate: '2026-07-01',
        endDate: '2026-07-10',
        reason: 'Self delegation test',
      },
      seed,
      'SUBMIT'
    );
    expect(selfDelegate.valid).toBe(false);
    expect(selfDelegate.fieldErrors.toUserId).toBeDefined();

    // Level 3 M04 negative-stock block
    const m04Schema = getFormSchema('form-m04')!;
    const badIssue = validateFormValues(
      m04Schema,
      {
        title: 'Excess Urea Issue',
        referenceCode: 'M04-NEG-TEST',
        reportingPeriod: '2026-Q4',
        locationId: 'loc-oromia',
        unit: 'kg',
        quantity: 99999999,
        itemSku: 'SKU-UREA-NONEXISTENT',
        warehouse: 'Adama Central Store',
        movementType: 'ISSUE',
        summary: 'Attempt negative balance issue',
      },
      seed,
      'SUBMIT'
    );
    expect(badIssue.valid).toBe(false);
    expect(badIssue.errors.length).toBeGreaterThan(0);

    // Table schema -> Automated form schema generation
    const customSchema = buildFormSchemaFromTableDefinition(CORE_TABLE_DEFINITIONS[0]);
    expect(customSchema.fields.length).toBeGreaterThan(0);
  });

  it('3. Renders AutomatedFormGenerator, TableManagementCentre, and UniversalTableDataExplorer cleanly in SSR', () => {
    const noop = () => {};
    const m01Schema = getFormSchema('form-m01')!;
    const formHtml = renderToStaticMarkup(
      React.createElement(AutomatedFormGenerator, {
        schema: m01Schema,
        state: seed,
        currentUser: admin,
        onCancel: noop,
        onSubmit: noop,
      })
    );
    expect(formHtml).toContain('M01 · Farmer Registration');
    expect(formHtml).toContain('Submit M01 Record');

    const centreHtml = renderToStaticMarkup(
      React.createElement(TableManagementCentre, {
        state: seed,
        currentUser: admin,
        onUpdateState: noop,
        onNavigate: noop,
      })
    );
    expect(centreHtml).toContain('Table Management Centre');
    expect(centreHtml).toContain('implementation_records');

    const explorerHtml = renderToStaticMarkup(
      React.createElement(UniversalTableDataExplorer, {
        tableDef: getTableDefinitionByName(seed, 'locations')!,
        state: seed,
        currentUser: admin,
        onUpdateState: noop,
      })
    );
    expect(explorerHtml).toContain('locations');
    expect(explorerHtml).toContain('Export CSV');
  });

  it('4. Executes Offline Universal Table Management lifecycle, RBAC, immutability, confidentiality isolation, and rollback', () => {
    // Identifier sanitization rejects SQL injection & reserved SQL words
    expect(validateSqlIdentifier('valid_table_01', 'table').valid).toBe(true);
    expect(validateSqlIdentifier('foo; DROP TABLE users', 'table').valid).toBe(false);
    expect(validateSqlIdentifier('select', 'table').valid).toBe(false);
    expect(validateSqlIdentifier('123bad', 'column').valid).toBe(false);

    // Non-admin DDL rejected
    const nonAdminCreate = createCustomTableOffline(seed, fieldOfficer, {
      tableName: 'field_soil_tests',
      displayName: 'Field Soil Tests',
      description: 'Lab results',
      moduleCode: 'M02',
      applicationArea: 'FA-01 · Agricultural Development',
      columns: [{ columnName: 'ph_level', displayName: 'Soil pH', dataType: 'REAL', nullable: false, defaultValue: 6.5 }],
    });
    expect(nonAdminCreate.ok).toBe(false);
    expect(nonAdminCreate.error).toMatch(/ADMIN/i);

    // Admin creates custom table
    const created = createCustomTableOffline(seed, admin, {
      tableName: 'field_soil_tests',
      displayName: 'Field Soil Tests',
      description: 'Offline agronomic lab records',
      moduleCode: 'M02',
      applicationArea: 'FA-01 · Agricultural Development',
      columns: [
        { columnName: 'sample_code', displayName: 'Sample Code', dataType: 'TEXT', nullable: false },
        { columnName: 'ph_level', displayName: 'Soil pH', dataType: 'REAL', nullable: false, defaultValue: 6.5 },
      ],
    });
    expect(created.ok).toBe(true);
    let state = created.nextState!;
    expect(getAllTableDefinitions(state).some((t) => t.tableName === 'field_soil_tests')).toBe(true);

    // Insert custom record via Automated Form schema
    const tblDef = getTableDefinitionByName(state, 'field_soil_tests')!;
    const inserted = upsertUniversalTableRecordOffline(
      state,
      admin,
      tblDef,
      { sample_code: 'SOIL-ADA-001', ph_level: 6.8, locationId: 'loc-wr-adaa' },
      true
    );
    expect(inserted.ok).toBe(true);
    state = inserted.nextState!;
    const customRows = extractRowsForTable(getTableDefinitionByName(state, 'field_soil_tests')!, state, admin);
    expect(customRows.length).toBe(1);
    expect(customRows[0].data.sample_code).toBe('SOIL-ADA-001');

    // Non-empty NOT NULL addColumn without safe default fails
    const badCol = addTableColumnOffline(state, admin, {
      tableName: 'field_soil_tests',
      columnName: 'moisture_pct',
      displayName: 'Moisture %',
      dataType: 'PERCENTAGE',
      nullable: false,
      defaultValue: '',
    });
    expect(badCol.ok).toBe(false);

    // Add column with default populates existing row
    const addCol = addTableColumnOffline(state, admin, {
      tableName: 'field_soil_tests',
      columnName: 'moisture_pct',
      displayName: 'Moisture %',
      dataType: 'PERCENTAGE',
      nullable: false,
      defaultValue: 22.5,
    });
    expect(addCol.ok).toBe(true);
    state = addCol.nextState!;
    expect(state.customTableRows!['field_soil_tests'][0].data.moisture_pct).toBe(22.5);

    // Rename column preserves data under new key
    const renCol = renameColumnOffline(state, admin, {
      tableName: 'field_soil_tests',
      currentColumnName: 'moisture_pct',
      newColumnName: 'soil_moisture_pct',
      newDisplayName: 'Soil Moisture (%)',
    });
    expect(renCol.ok).toBe(true);
    state = renCol.nextState!;
    expect(state.customTableRows!['field_soil_tests'][0].data.soil_moisture_pct).toBe(22.5);

    // Cannot rename protected system table
    const badRenameSys = renameTableOffline(state, admin, {
      currentTableName: 'implementation_records',
      newTableName: 'records_v2',
    });
    expect(badRenameSys.ok).toBe(false);

    // Rename custom table & edit metadata
    const renTbl = renameTableOffline(state, admin, {
      currentTableName: 'field_soil_tests',
      newTableName: 'soil_lab_results',
      newDisplayName: 'Soil Lab Results Register',
    });
    expect(renTbl.ok).toBe(true);
    state = renTbl.nextState!;
    expect(state.customTableRows!['soil_lab_results']?.length).toBe(1);
    const renameMigrationId = renTbl.migration!.id;

    const metaUp = updateTableMetadataOffline(state, admin, {
      tableName: 'soil_lab_results',
      description: 'Updated agronomic soil diagnostics',
    });
    expect(metaUp.ok).toBe(true);
    state = metaUp.nextState!;

    // Rollback CREATE_TABLE blocked while rows exist; rollback RENAME_TABLE succeeds
    const createMig = state.tableMigrations!.find((m) => m.action === 'CREATE_TABLE' && m.tableName === 'field_soil_tests')!;
    const rbRename = rollbackTableMigrationOffline(state, admin, renameMigrationId);
    expect(rbRename.ok).toBe(true);
    state = rbRename.nextState!;
    expect(getTableDefinitionByName(state, 'field_soil_tests')).toBeDefined();

    // Soft-archive row cleanly (no hard-delete)
    const archived = archiveUniversalTableRecordOffline(
      state,
      admin,
      getTableDefinitionByName(state, 'field_soil_tests')!,
      inserted.recordId!,
      'Sample consolidated'
    );
    expect(archived.ok).toBe(true);
    state = archived.nextState!;
    expect(state.customTableRows!['field_soil_tests'][0].status).toBe('ARCHIVED');

    // Audit events & approvals are strictly immutable
    const auditTbl = getTableDefinitionByName(state, 'audit_events')!;
    expect(upsertUniversalTableRecordOffline(state, admin, auditTbl, { action: 'FORGE' }, true).ok).toBe(false);
    expect(archiveUniversalTableRecordOffline(state, admin, auditTbl, state.auditLog[0].id, 'tamper').ok).toBe(false);

    // Rollback CREATE_TABLE blocked while row record remains preserved
    expect(rollbackTableMigrationOffline(state, admin, createMig.id).ok).toBe(false);

    // Confidentiality isolation: fieldOfficer cannot read confidential HR or M15 rows
    const hrRowsForOfficer = extractRowsForTable(getTableDefinitionByName(state, 'hr_staff')!, state, fieldOfficer);
    expect(hrRowsForOfficer.length).toBe(0);
    const hrRowsForAdmin = extractRowsForTable(getTableDefinitionByName(state, 'hr_staff')!, state, admin);
    expect(hrRowsForAdmin.length).toBeGreaterThan(0);

    const m15RecsForOfficer = extractRowsForTable(getTableDefinitionByName(state, 'implementation_records')!, state, fieldOfficer);
    expect(m15RecsForOfficer.some((r) => r.confidentiality === 'CONFIDENTIAL_M15')).toBe(false);

    // Optional FK + Index column support emits REFERENCES & CREATE INDEX statements
    const fkIndexedRes = createCustomTableOffline(state, admin, {
      tableName: 'irrigation_gate_logs',
      displayName: 'Irrigation Gate Logs',
      description: 'Gate opening calibration with location FK and index',
      moduleCode: 'M05',
      applicationArea: 'FA-01 · Agricultural Development',
      columns: [
        {
          columnName: 'loc_ref',
          displayName: 'Location Reference',
          dataType: 'TEXT',
          nullable: false,
          isForeignKey: true,
          referencesTable: 'locations',
          indexed: true,
        },
        {
          columnName: 'gate_opening_cm',
          displayName: 'Gate Opening (cm)',
          dataType: 'REAL',
          nullable: false,
          defaultValue: 12,
        },
      ],
    });
    expect(fkIndexedRes.ok).toBe(true);
    expect(fkIndexedRes.table?.indexedColumns).toContain('loc_ref');
    expect(fkIndexedRes.table?.columns.find((c) => c.columnName === 'loc_ref')?.referencesTable).toBe('locations');
    expect(fkIndexedRes.migration?.sqlStatementsExecuted.some((s) => s.includes('REFERENCES locations(id)'))).toBe(true);
    expect(fkIndexedRes.migration?.sqlStatementsExecuted.some((s) => s.includes('CREATE INDEX IF NOT EXISTS idx_irrigation_gate_logs_loc_ref'))).toBe(true);

    // AutomatedFormGenerator keeps CONFIDENTIAL_M15 out of localStorage draft cache & renders revision history
    const m15Schema = getFormSchema('form-m15')!;
    const caseOfficer = seed.users.find((u) => u.roleCode === 'CASE_OFFICER')!;
    const m15FormHtml = renderToStaticMarkup(
      React.createElement(AutomatedFormGenerator, {
        schema: m15Schema,
        state: seed,
        currentUser: caseOfficer,
        mode: 'edit',
        editingId: seed.auditLog[0]?.entityId || 'rec-m15-01',
        onCancel: () => {},
        onSubmit: () => {},
      })
    );
    expect(m15FormHtml).toContain('Confidentiality Guard Active');
    expect(m15FormHtml).toContain('volatile memory');

    const m02Schema = getFormSchema('form-m02')!;
    const m02FormHtml = renderToStaticMarkup(
      React.createElement(AutomatedFormGenerator, {
        schema: m02Schema,
        state: seed,
        currentUser: admin,
        mode: 'edit',
        editingId: seed.auditLog[0]?.entityId,
        onCancel: () => {},
        onSubmit: () => {},
      })
    );
    expect(m02FormHtml).toContain('Record Revision History');
  });

  describe('5. SQLite Backend v8 Schema, Parameterized DDL/DML API (/api/v1/tables/*), and Integrity Checks', () => {
    let instance: BackendAppInstance;
    let baseUrl = '';
    let tempUploadDir = '';
    let adminToken = '';
    let daToken = '';

    beforeAll(async () => {
      tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-tables-v8-'));
      instance = createBackendApp({
        dbPath: ':memory:',
        uploadDir: tempUploadDir,
      });
      await new Promise<void>((resolve) => {
        const server = instance.app.listen(0, '127.0.0.1', () => {
          const addr = server.address() as AddressInfo;
          baseUrl = `http://127.0.0.1:${addr.port}`;
          (instance as unknown as { _httpServer: typeof server })._httpServer = server;
          resolve();
        });
      });

      // Claim admin first-run & provision field officer passcode
      const claim = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/claim-first-run', {
        method: 'POST',
        body: JSON.stringify({ userId: admin.id, passcode: 'AdminStrong#2026' }),
      });
      if (!claim.body.ok) throw new Error('Admin claim-first-run failed in test setup');
      adminToken = claim.body.data.token;

      await httpJson(baseUrl, `/api/v1/users/${fieldOfficer.id}`, {
        method: 'PATCH',
        token: adminToken,
        body: JSON.stringify({ passcode: 'FieldPass#2026' }),
      });
      const loginDa = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ userId: fieldOfficer.id, passcode: 'FieldPass#2026' }),
      });
      if (!loginDa.body.ok) throw new Error('DA login failed in test setup');
      daToken = loginDa.body.data.token;
    });

    afterAll(async () => {
      const httpServer = (instance as unknown as { _httpServer?: { close: (cb: () => void) => void } })._httpServer;
      if (httpServer) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
      instance.close();
      if (tempUploadDir && fs.existsSync(tempUploadDir)) {
        fs.rmSync(tempUploadDir, { recursive: true, force: true });
      }
    });

    it('creates physical SQLite tables, rejects SQL injection & non-ADMIN DDL, adds/renames columns & tables, queries records safely, and rolls back cleanly', async () => {
      // List seeded core tables
      const listRes = await httpJson<Array<{ tableName: string }>>(baseUrl, '/api/v1/tables', {
        token: adminToken,
      });
      expect(listRes.status).toBe(200);
      expect(listRes.body.ok).toBe(true);
      if (listRes.body.ok) {
        expect(listRes.body.data.length).toBeGreaterThanOrEqual(21);
      }

      // Non-ADMIN denied DDL
      const daDenied = await httpJson(baseUrl, '/api/v1/tables', {
        method: 'POST',
        token: daToken,
        body: JSON.stringify({
          tableName: 'da_attempt_table',
          displayName: 'DA Attempt',
          columns: [{ columnName: 'note', displayName: 'Note', dataType: 'TEXT', nullable: true }],
        }),
      });
      expect(daDenied.status).toBe(403);

      // SQL injection attempt blocked
      const sqliRes = await httpJson(baseUrl, '/api/v1/tables', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({
          tableName: 'foo; DROP TABLE users',
          displayName: 'SQLi Attempt',
          columns: [{ columnName: 'col1', displayName: 'Col 1', dataType: 'TEXT', nullable: true }],
        }),
      });
      expect(sqliRes.status).toBe(400);

      // Create real dynamic SQLite table
      const createRes = await httpJson<{ table: { tableName: string }; migration: { id: string } }>(
        baseUrl,
        '/api/v1/tables',
        {
          method: 'POST',
          token: adminToken,
          body: JSON.stringify({
            tableName: 'canal_water_gauges',
            displayName: 'Canal Water Gauges',
            description: 'Offline discharge readings',
            moduleCode: 'M05',
            applicationArea: 'FA-01 · Agricultural Development',
            columns: [
              { columnName: 'gauge_code', displayName: 'Gauge Code', dataType: 'TEXT', nullable: false },
              { columnName: 'flow_lps', displayName: 'Flow (L/s)', dataType: 'REAL', nullable: false, defaultValue: 0 },
            ],
          }),
        }
      );
      expect(createRes.status).toBe(201);
      expect(createRes.body.ok).toBe(true);

      // Verify physical table exists in sqlite_master
      const sqliteMasterRow = instance.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'canal_water_gauges'")
        .get() as { name?: string } | undefined;
      expect(sqliteMasterRow?.name).toBe('canal_water_gauges');

      // Insert record into physical SQLite table
      const insertRowRes = await httpJson<{ id: string; gauge_code: string }>(
        baseUrl,
        '/api/v1/tables/canal_water_gauges/records',
        {
          method: 'POST',
          token: adminToken,
          body: JSON.stringify({
            data: { gauge_code: 'GW-ADA-01', flow_lps: 145.5 },
            isNew: true,
          }),
        }
      );
      expect(insertRowRes.status).toBe(201);
      expect(insertRowRes.body.ok).toBe(true);
      const createdRowId = insertRowRes.body.ok ? insertRowRes.body.data.id : '';

      // Parameterized query + search
      const queryRes = await httpJson<{ rows: Array<{ gauge_code: string }>; total: number }>(
        baseUrl,
        '/api/v1/tables/canal_water_gauges/records?search=GW-ADA-01',
        { token: adminToken }
      );
      expect(queryRes.status).toBe(200);
      expect(queryRes.body.ok).toBe(true);
      if (queryRes.body.ok) {
        expect(queryRes.body.data.total).toBe(1);
        expect(queryRes.body.data.rows[0].gauge_code).toBe('GW-ADA-01');
      }

      // Add column safely with default value
      const addColRes = await httpJson<{ table: { columns: Array<{ columnName: string }> } }>(
        baseUrl,
        '/api/v1/tables/canal_water_gauges/columns',
        {
          method: 'POST',
          token: adminToken,
          body: JSON.stringify({
            columnName: 'turbidity_ntu',
            displayName: 'Turbidity (NTU)',
            dataType: 'REAL',
            nullable: false,
            defaultValue: 4.2,
          }),
        }
      );
      expect(addColRes.status).toBe(201);

      // Rename column
      const renColRes = await httpJson(
        baseUrl,
        '/api/v1/tables/canal_water_gauges/columns/rename',
        {
          method: 'POST',
          token: adminToken,
          body: JSON.stringify({
            currentColumnName: 'turbidity_ntu',
            newColumnName: 'clarity_ntu',
            newDisplayName: 'Water Clarity (NTU)',
          }),
        }
      );
      expect(renColRes.status).toBe(200);

      // Rename table
      const renTblRes = await httpJson<{ table: { tableName: string }; migration: { id: string } }>(
        baseUrl,
        '/api/v1/tables/canal_water_gauges/rename',
        {
          method: 'POST',
          token: adminToken,
          body: JSON.stringify({
            newTableName: 'scheme_water_gauges',
            newDisplayName: 'Scheme Water Gauges',
          }),
        }
      );
      expect(renTblRes.status).toBe(200);
      const renameMigId = renTblRes.body.ok ? renTblRes.body.data.migration.id : '';

      // Archive record (no hard delete)
      const archRes = await httpJson<{ archived: boolean }>(
        baseUrl,
        `/api/v1/tables/scheme_water_gauges/records/${createdRowId}/archive`,
        {
          method: 'POST',
          token: adminToken,
          body: JSON.stringify({ reason: 'Gauge decommissioned cleanly' }),
        }
      );
      expect(archRes.status).toBe(200);
      expect(archRes.body.ok && archRes.body.data.archived).toBe(true);

      // Rollback table rename migration
      const rbRes = await httpJson(
        baseUrl,
        `/api/v1/tables/migrations/${renameMigId}/rollback`,
        { method: 'POST', token: adminToken }
      );
      expect(rbRes.status).toBe(200);
      const revertedTbl = instance.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'canal_water_gauges'")
        .get() as { name?: string } | undefined;
      expect(revertedTbl?.name).toBe('canal_water_gauges');

      // Check SQLite database integrity & foreign keys
      const integrity = instance.db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      const fks = instance.db.prepare('PRAGMA foreign_key_check').all();
      expect(integrity.integrity_check).toBe('ok');
      expect(fks.length).toBe(0);

      // Verify clean v10 rollback & re-apply migration on isolated in-memory DB
      const isoDb = createBackendApp({ dbPath: ':memory:', uploadDir: tempUploadDir });
      try {
        ensureDatabaseSeeded(isoDb.db);
        ensurePhase3BaselineSeeded(isoDb.db);
        const rb8 = rollbackMigrationsToVersion(isoDb.db, 7);
        expect(rb8.rolledBackVersions).toEqual([10, 9, 8]);
        expect(rb8.currentVersion).toBe(7);
        const re8 = runDatabaseMigrations(isoDb.db);
        expect(re8.appliedVersions).toEqual([8, 9, 10]);
        expect(re8.currentVersion).toBe(10);
      } finally {
        isoDb.close();
      }
    });

    it('extracts authoritative workflow approval decisions for tbl-approvals rather than institutionalDecisions', () => {
      const seed = createInitialSeedState();
      const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
      const approvalsDef = getTableDefinitionByName(seed, 'approvals');
      expect(approvalsDef).toBeDefined();
      const rows = extractRowsForTable(approvalsDef!, seed, admin);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.some((r) => r.data.entityType === 'REPORT' && r.data.decision === 'APPROVED')).toBe(true);
      expect(
        rows.every(
          (r) => typeof r.data.id === 'string' && typeof r.data.entityId === 'string' && typeof r.data.actorName === 'string'
        )
      ).toBe(true);
      expect(rows.some((r) => String(r.data.entityId).startsWith('DEC-'))).toBe(false);
    });
  });
});
