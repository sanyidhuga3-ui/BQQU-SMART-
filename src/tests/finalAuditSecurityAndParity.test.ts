import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createBackendApp, type BackendAppInstance } from '../../server/app';
import {
  listDocumentDistributions,
  listUnifiedApprovals,
  recordUnifiedApproval,
} from '../../server/services/evidenceAndGovernanceService';
import { getDepartmentWorkspaceServer } from '../../server/services/monitoringAndReportingService';
import { listHrStaffRestricted } from '../../server/services/organizationAndGeoService';
import {
  createDynamicTableServer,
  queryTableRecordsServer,
  saveCustomTableRecordServer,
} from '../../server/services/tableManagementService';
import {
  escalateWorkflowItemServer,
  listEscalationsServer,
} from '../../server/services/workflowGovernanceService';
import { createInitialSeedState } from '../data/seedData';
import { I18nProvider, TRANSLATION_CATALOG } from '../i18n';
import { extractRowsForTable, getTableDefinitionByName } from '../lib/tableRegistry';
import { HomeScreen } from '../components/HomeScreen';
import type { AuditEntry, CentralAppState, StandardizedReportInstance, UserAccount } from '../types/bqqu';

describe('Final Audit Security, Confidentiality & Workspace Parity Fixes', () => {
  let instance: BackendAppInstance;
  let tempUploadDir = '';
  let adminUser: UserAccount;
  let daAdaaUser: UserAccount;
  let supervisorAdaaUser: UserAccount;
  let caseOfficerUser: UserAccount;
  let hrScopedUser: UserAccount;

  beforeAll(() => {
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-final-audit-'));
    instance = createBackendApp({
      dbPath: ':memory:',
      uploadDir: tempUploadDir,
    });

    const users = instance.db
      .prepare('SELECT id, name, email, role_code, organization_unit_id, department_id, institutional_department_code, assigned_location_id, active, last_active_at FROM users')
      .all() as Array<Record<string, unknown>>;

    const toAccount = (r: Record<string, unknown>): UserAccount => ({
      id: String(r.id),
      name: String(r.name),
      email: String(r.email),
      roleCode: String(r.role_code) as UserAccount['roleCode'],
      organizationUnitId: String(r.organization_unit_id),
      departmentId: (r.institutional_department_code as string | null) ?? (r.department_id as string | null) ?? undefined,
      assignedLocationId: String(r.assigned_location_id),
      active: Number(r.active) === 1,
      lastActiveAt: Number(r.last_active_at || Date.now()),
    });

    adminUser = { ...toAccount(users.find((u) => u.role_code === 'ADMIN')!), scopeType: 'INSTITUTION' };
    daAdaaUser = {
      ...toAccount(users.find((u) => u.id === 'usr-da-01')!),
      assignedLocationId: 'loc-wr-adaa',
      scopeType: 'GEOGRAPHIC',
    };
    supervisorAdaaUser = {
      ...toAccount(users.find((u) => u.role_code === 'SUPERVISOR')!),
      assignedLocationId: 'loc-wr-adaa',
      scopeType: 'GEOGRAPHIC',
    };
    caseOfficerUser = {
      ...toAccount(users.find((u) => u.role_code === 'CASE_OFFICER')!),
      scopeType: 'INSTITUTION',
    };
    const seedHr = users.find((u) => u.role_code === 'HR_MANAGER');
    hrScopedUser = seedHr
      ? {
          ...toAccount(seedHr),
          assignedLocationId: 'loc-wr-adaa',
          scopeType: 'GEOGRAPHIC',
        }
      : {
          id: 'usr-hr-scoped-adaa',
          name: 'Scoped HR Officer',
          email: 'hr.adaa@bqqu.oromia.gov.et',
          roleCode: 'HR_MANAGER',
          organizationUnitId: 'org-oromia-bqqu',
          assignedLocationId: 'loc-wr-adaa',
          scopeType: 'GEOGRAPHIC',
          active: true,
          lastActiveAt: Date.now(),
        };
  });

  afterAll(() => {
    instance.close();
    if (tempUploadDir && fs.existsSync(tempUploadDir)) {
      fs.rmSync(tempUploadDir, { recursive: true, force: true });
    }
  });

  it('1. Enforces multi-table confidentiality & geographic scoping in listUnifiedApprovals and listDocumentDistributions', () => {
    const db = instance.db;
    const now = Date.now();
    const secretRepId = 'rep-secret-audit-01';
    const arsiPlanId = 'pln-arsi-audit-01';

    db.prepare(
      `INSERT INTO reports (
        id, report_kind, report_code, title, category, template_id, module_scope, reporting_period_id,
        reporting_period_label, location_id, department_name, status, confidentiality, version_number, body_json,
        organization_unit_id, created_by_user_id, created_at, updated_at
      ) VALUES (?, 'STANDARDIZED', 'SR-CONF-01', 'Safeguard Case Summary', 'WEEKLY_CHECKLIST', 'tpl-std-weekly', 'M15', '2026-Q4',
                'EFY 2018 Q4', 'loc-oromia', 'Safeguards', 'SUBMITTED', 'CONFIDENTIAL_M15', 1, ?, 'org-oromia-bqqu', ?, ?, ?)`
    ).run(
      secretRepId,
      JSON.stringify({ id: secretRepId, confidentiality: 'CONFIDENTIAL_M15', locationId: 'loc-oromia' }),
      caseOfficerUser.id,
      now,
      now
    );

    db.prepare(
      `INSERT INTO plans (
        id, tier, plan_code, title, fiscal_year_label, ethiopian_fiscal_year, module, department_name,
        location_id, status, version_number, payload_json, organization_unit_id,
        created_by_user_id, created_at, updated_at
      ) VALUES (?, 'ANNUAL', 'PLN-ARSI-99', 'Arsi Crop Plan', '2025/2026', 'EFY 2018', 'M01', 'Agricultural Development',
                'loc-zn-arsi', 'SUBMITTED', 1, ?, 'org-oromia-bqqu', ?, ?, ?)`
    ).run(
      arsiPlanId,
      JSON.stringify({ id: arsiPlanId, planCode: 'PLN-ARSI-99', module: 'M01', locationId: 'loc-zn-arsi' }),
      adminUser.id,
      now,
      now
    );

    recordUnifiedApproval(db, {
      entityType: 'STANDARDIZED_REPORT',
      entityId: secretRepId,
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      action: 'SUBMIT',
      actorUserId: caseOfficerUser.id,
      actorName: caseOfficerUser.name,
      actorRole: caseOfficerUser.roleCode,
      comment: 'Confidential report submitted',
      createdByUserId: caseOfficerUser.id,
    });

    recordUnifiedApproval(db, {
      entityType: 'PLAN',
      entityId: arsiPlanId,
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      action: 'SUBMIT',
      actorUserId: adminUser.id,
      actorName: adminUser.name,
      actorRole: adminUser.roleCode,
      comment: 'Arsi plan submitted',
      createdByUserId: adminUser.id,
    });

    const supApprovals = listUnifiedApprovals(db, supervisorAdaaUser);
    expect(supApprovals.some((a) => a.entityId === secretRepId)).toBe(false);
    expect(supApprovals.some((a) => a.entityId === arsiPlanId)).toBe(false);

    const caseApprovals = listUnifiedApprovals(db, caseOfficerUser);
    expect(caseApprovals.some((a) => a.entityId === secretRepId)).toBe(true);

    // Document distributions location isolation
    const arsiDocId = 'doc-arsi-dist-test-01';
    const arsiDistId = 'dist-arsi-test-01';
    db.prepare(
      `INSERT INTO documents (
        id, doc_code, title, summary, template_type, module, location_id, reporting_period, confidentiality,
        status, content, current_version, payload_json, organization_unit_id, created_by_user_id, created_at, updated_at
      ) VALUES (?, 'DOC-ARSI-01', 'Arsi Dispatch Circular', 'Arsi circular', 'CIRCULAR', 'M01', 'loc-zn-arsi', '2026-Q4',
                'PUBLIC_INTERNAL', 'DISTRIBUTED', 'Dispatch text', 1, ?, 'org-oromia-bqqu', ?, ?, ?)`
    ).run(
      arsiDocId,
      JSON.stringify({ id: arsiDocId, docCode: 'DOC-ARSI-01', title: 'Arsi Dispatch Circular', module: 'M01', locationId: 'loc-zn-arsi', confidentiality: 'PUBLIC_INTERNAL', status: 'DISTRIBUTED' }),
      adminUser.id,
      now,
      now
    );
    db.prepare(
      `INSERT INTO document_distributions (
        id, doc_id, doc_code, doc_title, doc_version, doc_confidentiality,
        recipient_names_json, recipient_role_codes_json, channel, note, dispatched_by_user_id, dispatched_at
      ) VALUES (?, ?, 'DOC-ARSI-01', 'Arsi Dispatch Circular', 1, 'PUBLIC_INTERNAL', '["Arsi Focal"]', '["SUPERVISOR"]', 'DIGITAL', 'Arsi dispatch', ?, ?)`
    ).run(arsiDistId, arsiDocId, adminUser.id, now);

    const adaaDists = listDocumentDistributions(db, supervisorAdaaUser);
    expect(adaaDists.some((d) => d.id === arsiDistId)).toBe(false);

    const adminDists = listDocumentDistributions(db, adminUser);
    expect(adminDists.some((d) => d.id === arsiDistId)).toBe(true);
  });

  it('2. Enforces entity confidentiality & geographic location scope on workflow escalations', () => {
    const db = instance.db;
    const secretRepId = 'rep-secret-audit-01';
    const arsiPlanId = 'pln-arsi-audit-01';

    // Non-M15 user cannot escalate M15 report even if 'm15' is absent from entityId
    expect(() =>
      escalateWorkflowItemServer(db, supervisorAdaaUser, {
        entityType: 'STANDARDIZED_REPORT',
        entityId: secretRepId,
        reason: 'Trying to escalate confidential report without clearance',
      })
    ).toThrow(/Confidentiality|clearance|forbidden/i);

    // Out-of-scope user cannot escalate Arsi plan
    expect(() =>
      escalateWorkflowItemServer(db, supervisorAdaaUser, {
        entityType: 'PLAN',
        entityId: arsiPlanId,
        reason: 'Trying to escalate Arsi plan outside Adaa jurisdiction',
      })
    ).toThrow(/jurisdiction|scope|forbidden/i);

    // Authorized CASE_OFFICER can escalate M15 report, and non-M15 supervisor must NOT see it in listEscalationsServer
    const esc = escalateWorkflowItemServer(db, caseOfficerUser, {
      entityType: 'STANDARDIZED_REPORT',
      entityId: secretRepId,
      reason: 'Safeguard follow-up SLA escalation',
    });
    expect(esc.autoApproved).toBe(false);

    const supEscalations = listEscalationsServer(db, supervisorAdaaUser);
    expect(supEscalations.some((e) => e.entityId === secretRepId)).toBe(false);
    expect(supEscalations.some((e) => e.entityId === arsiPlanId)).toBe(false);

    const caseEscalations = listEscalationsServer(db, caseOfficerUser);
    expect(caseEscalations.some((e) => e.entityId === secretRepId)).toBe(true);
  });

  it('3. Enforces geographic location jurisdiction on listHrStaffRestricted when strict scope is enabled', () => {
    const db = instance.db;
    const now = Date.now();

    db.prepare(
      `INSERT OR IGNORE INTO hr_staff (
        id, staff_code, full_name, role_code, job_title, duty_location_id, employment_type,
        active, confidentiality, organization_unit_id, created_by_user_id, created_at, updated_at
      ) VALUES
        ('hr-test-adaa', 'STF-ADAA-1', 'Tola Adaa Expert', 'EXTENSION_OFFICER', 'DA Crop', 'loc-wr-adaa', 'PERMANENT', 1, 'CONFIDENTIAL_HR', 'org-oromia-bqqu', 'usr-admin-01', ?, ?),
        ('hr-test-arsi', 'STF-ARSI-1', 'Bonsa Arsi Expert', 'EXTENSION_OFFICER', 'DA Soil', 'loc-zn-arsi', 'PERMANENT', 1, 'CONFIDENTIAL_HR', 'org-oromia-bqqu', 'usr-admin-01', ?, ?)`
    ).run(now, now, now, now);

    const scopedHrList = listHrStaffRestricted(db, hrScopedUser);
    expect(scopedHrList.some((s) => s.id === 'hr-test-adaa')).toBe(true);
    expect(scopedHrList.some((s) => s.id === 'hr-test-arsi')).toBe(false);

    const adminHrList = listHrStaffRestricted(db, adminUser);
    expect(adminHrList.some((s) => s.id === 'hr-test-arsi')).toBe(true);
  });

  it('4. Applies locationId & reportingPeriod filters across all datasets in getDepartmentWorkspaceServer', () => {
    const db = instance.db;
    const wsAdaa = getDepartmentWorkspaceServer(db, adminUser, 'D01', {
      locationId: 'loc-wr-adaa',
      reportingPeriod: '2026-Q4',
    });
    const wsArsi = getDepartmentWorkspaceServer(db, adminUser, 'D01', {
      locationId: 'loc-zn-arsi',
      reportingPeriod: '2025-Q1',
    });

    // Arsi items must never leak into Adaa-filtered workspace
    expect(wsAdaa.plans.annual.some((p) => p.id === 'pln-arsi-audit-01')).toBe(false);
    expect(wsAdaa.tasks.every((t) => t.locationId === 'loc-wr-adaa' || t.locationId.startsWith('loc-kb-'))).toBe(true);
    expect(wsAdaa.documents.some((d) => d.id === 'doc-arsi-dist-test-01')).toBe(false);

    // Every plan/indicator in period-filtered Arsi Q1 2025 workspace must not contain Q4 2026 records
    expect(wsArsi.records.every((r) => r.reportingPeriod === '2025-Q1')).toBe(true);
    expect(wsArsi.indicators.every((i) => i.reportingPeriod === '2025-Q1')).toBe(true);
  });

  it('5. Hardens TableRegistry & TableManagementService (user secrets, audit RBAC, approval location scope, safe regex)', () => {
    const state = createInitialSeedState();

    // Inject an Arsi audit-derived approval event into auditLog to confirm geographic isolation
    const arsiAudit: AuditEntry = {
      id: 'aud-arsi-approval-99',
      timestamp: Date.now(),
      userId: 'usr-sup-01',
      userName: 'Zone Approver',
      roleCode: 'SUPERVISOR',
      action: 'APPROVE_PLAN',
      entityType: 'PLAN',
      entityId: state.annualPlans.find((p) => p.locationId !== 'loc-wr-adaa')?.id || 'pln-arsi-external',
      confidentiality: 'PUBLIC_INTERNAL',
      summary: 'Approved regional/zonal plan',
      decision: 'APPROVE',
      newState: 'APPROVED',
    };
    const augmentedState: CentralAppState = {
      ...state,
      annualPlans: [
        ...state.annualPlans,
        {
          ...(state.annualPlans[0] || ({} as CentralAppState['annualPlans'][number])),
          id: 'pln-arsi-external',
          locationId: 'loc-zn-arsi',
        },
      ],
      auditLog: [arsiAudit, ...state.auditLog],
    };

    const usersDef = getTableDefinitionByName(augmentedState, 'users')!;
    const daUsersRows = extractRowsForTable(usersDef, augmentedState, daAdaaUser);
    expect(daUsersRows.length).toBe(1);
    expect(daUsersRows[0].id).toBe(daAdaaUser.id);
    expect(daUsersRows[0].data).not.toHaveProperty('passcodeHash');
    expect(daUsersRows[0].data).not.toHaveProperty('passcodeSalt');
    expect(daUsersRows[0].raw as Record<string, unknown>).not.toHaveProperty('passcodeHash');
    expect(daUsersRows[0].raw as Record<string, unknown>).not.toHaveProperty('passcodeSalt');

    const adminUsersRows = extractRowsForTable(usersDef, augmentedState, adminUser);
    expect(adminUsersRows.length).toBeGreaterThan(1);
    for (const r of adminUsersRows) {
      expect(r.data).not.toHaveProperty('passcodeHash');
      expect(r.data).not.toHaveProperty('passcodeSalt');
    }

    // Safe validationRegex handling in saveCustomTableRecordServer (no unhandled SyntaxError / ReDoS crash)
    createDynamicTableServer(instance.db, adminUser, {
      tableName: 'regex_safety_checks',
      displayName: 'Regex Safety Checks',
      description: 'Validates unsafe or invalid column regexes gracefully',
      moduleCode: 'M01',
      applicationArea: 'FA-01 · Agricultural Development',
      confidentiality: 'PUBLIC_INTERNAL',
      columns: [
        {
          columnName: 'bad_rx_col',
          displayName: 'Bad Regex Column',
          dataType: 'TEXT',
          nullable: true,
          validationRegex: '[unclosed(',
        },
        {
          columnName: 'redos_rx_col',
          displayName: 'ReDoS Column',
          dataType: 'TEXT',
          nullable: true,
          validationRegex: '(a+)+$',
        },
      ],
    });

    // audit_events blocked for non-auditors on both client & server (createDynamicTableServer above emits an audit row)
    const auditDef = getTableDefinitionByName(augmentedState, 'audit_events')!;
    expect(extractRowsForTable(auditDef, augmentedState, daAdaaUser)).toEqual([]);
    expect(() => queryTableRecordsServer(instance.db, daAdaaUser, 'audit_events', {})).toThrow(/not authorized/i);
    expect(queryTableRecordsServer(instance.db, adminUser, 'audit_events', {}).rows.length).toBeGreaterThan(0);

    // approvals derived from auditLog respect entity locationId scope
    const approvalsDef = getTableDefinitionByName(augmentedState, 'approvals')!;
    const daApprovals = extractRowsForTable(approvalsDef, augmentedState, daAdaaUser);
    expect(daApprovals.some((r) => r.data.entityId === 'pln-arsi-external')).toBe(false);

    expect(() =>
      saveCustomTableRecordServer(
        instance.db,
        adminUser,
        'regex_safety_checks',
        { bad_rx_col: 'abc' },
        true
      )
    ).toThrow(/invalid regular expression/i);
    expect(() =>
      saveCustomTableRecordServer(
        instance.db,
        adminUser,
        'regex_safety_checks',
        { redos_rx_col: 'aaaa' },
        true
      )
    ).toThrow(/unsafe or overly complex/i);
  });

  it('6. Uses scoped report count in HomeScreen and preserves full 3-language i18n key parity', () => {
    const baseState = createInitialSeedState();
    const outOfScopeReport: StandardizedReportInstance = {
      ...(baseState.standardizedReports[0] as StandardizedReportInstance),
      id: 'sr-out-of-scope-arsi-99',
      reportCode: 'SR-ARSI-99',
      locationId: 'loc-zn-arsi',
    };
    const scopedState: CentralAppState = {
      ...baseState,
      standardizedReports: [...baseState.standardizedReports, outOfScopeReport],
    };
    const adaaHtml = renderToStaticMarkup(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(HomeScreen, {
          state: scopedState,
          currentUser: daAdaaUser,
          onNavigate: () => {},
          onUpdatePeriodFilter: () => {},
        })
      )
    );
    expect(adaaHtml).not.toContain(`${scopedState.standardizedReports.length} reports`);

    const enKeys = Object.keys(TRANSLATION_CATALOG.en).sort();
    const omKeys = Object.keys(TRANSLATION_CATALOG.om).sort();
    const amKeys = Object.keys(TRANSLATION_CATALOG.am).sort();
    expect(omKeys).toEqual(enKeys);
    expect(amKeys).toEqual(enKeys);
  });
});
