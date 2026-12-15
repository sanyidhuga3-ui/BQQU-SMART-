import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createBackendApp, type BackendAppInstance } from '../../server/app';
import { APPROVED_DEPARTMENTS_18 } from '../data/approvedBaseline/referenceRegisters';
import { createInitialSeedState } from '../data/seedData';
import type { ApiResponse, AuthLoginResult } from '../lib/apiContracts';
import { PRIMARY_DESTINATIONS } from '../lib/informationArchitecture';
import {
  TOP_BAR_LINKS,
  getContextualDestinationTabs,
  getPrimaryDestinationNavGroups,
} from '../lib/navigation';
import { filterReadableIndicators } from '../lib/permissions';
import { HomeScreen } from '../components/HomeScreen';
import {
  DepartmentCommandCenterPage,
  type DepartmentWorkspaceSubTab,
} from '../components/department/DepartmentCommandCenterPage';
import { buildDepartmentCommandCenterData } from '../components/department/departmentAnalytics';
import type { DepartmentWorkspaceServerResponse } from '../../server/services/monitoringAndReportingService';
import type { IndicatorRecord, OperationalRecord } from '../types/bqqu';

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

describe('Departmental Workspace Consolidation & Background Module Integration', () => {
  const seed = createInitialSeedState();
  const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
  const supervisor = seed.users.find((u) => u.roleCode === 'SUPERVISOR')!;
  const da = seed.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
  const caseOfficer = seed.users.find((u) => u.roleCode === 'CASE_OFFICER')!;
  const hrManager = seed.users.find((u) => u.roleCode === 'HR_MANAGER')!;

  it('1. Preserves exactly 5 primary navigation destinations and removes ordinary-user module directories', () => {
    expect(PRIMARY_DESTINATIONS).toHaveLength(5);
    expect(TOP_BAR_LINKS.map((l) => l.label)).toEqual([
      'Home',
      'My Activities',
      'Planning & Reports',
      'Approvals',
      'Performance',
    ]);
    expect(TOP_BAR_LINKS.find((l) => l.destinationId === 'DEST-02')?.route).toBe('tasks');

    for (const actor of [da, supervisor, caseOfficer, hrManager, admin]) {
      const groups = getPrimaryDestinationNavGroups(actor, 3);
      const allGroupItems = groups.flatMap((g) => g.items);
      expect(allGroupItems.some((item) => item.id === 'nav-apps' || item.route === 'apps')).toBe(false);
      expect(allGroupItems.some((item) => /^pm[1-3]$/.test(item.route))).toBe(false);
      // M01-M13 and M15 remain background operational capabilities; only M14 (authoritative M&E) appears under Performance (DEST-05)
      expect(allGroupItems.some((item) => /^m(0[1-9]|1[0-35])$/.test(item.route))).toBe(false);
      const dest02Items = groups.find((g) => g.id === 'DEST-02')?.items || [];
      expect(dest02Items.some((item) => /^m(0[1-9]|1[0-5])$/.test(item.route))).toBe(false);

      const contextualOpsTabs = getContextualDestinationTabs('tasks', actor);
      expect(contextualOpsTabs.some((t) => t.route === 'apps')).toBe(false);
    }

    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeScreen, {
        state: seed,
        currentUser: da,
        onNavigate: () => {},
        onUpdatePeriodFilter: () => {},
      })
    );
    expect(homeHtml).toContain('Department Directory (D01–D18)');
    expect(homeHtml).toContain('Open Dept. Workspace');
    expect(homeHtml).not.toContain('My Activities &amp; Modules');
  });

  it('2. Renders integrated Command Center workspaces across all 18 departments (D01–D18) with sub-workspaces and honest conflicts', () => {
    expect(APPROVED_DEPARTMENTS_18).toHaveLength(18);

    for (const dept of APPROVED_DEPARTMENTS_18) {
      const data = buildDepartmentCommandCenterData(seed, admin, dept.code);
      expect(data.department?.code).toBe(dept.code);
      expect(data.allowedModules.length).toBeGreaterThanOrEqual(1);
      expect(data.allowedModules).not.toContain('M15');
      expect(Object.keys(data.kpis)).toHaveLength(7);
      expect(data.dataQualitySummary.unitsRequiringConfirmation).toBe(dept.unitsRequiringConfirmation);

      const html = renderToStaticMarkup(
        React.createElement(DepartmentCommandCenterPage, {
          state: seed,
          currentUser: admin,
          departmentCode: dept.code,
          onSelectDepartment: () => {},
          onNavigate: () => {},
        })
      );
      expect(html).toContain(dept.code);
      expect(html).toContain('Operations &amp; Forms');
      expect(html).toContain('Plans &amp; Budgets');
      expect(html).toContain('Tasks &amp; Follow-up');
      expect(html).toContain('M14, Evidence &amp; Sync');
      expect(html).toContain('Data Quality, Sync &amp; Governance Status');
    }

    // D06 surfaces authoritative CONFLICT-MAP-01 & CONFLICT-MAP-02 explicitly
    const d06Data = buildDepartmentCommandCenterData(seed, admin, 'D06');
    expect(d06Data.conflictNotices.some((n) => n.includes('CONFLICT-MAP-01'))).toBe(true);
    expect(d06Data.conflictNotices.some((n) => n.includes('CONFLICT-MAP-02'))).toBe(true);
  });

  it('3. Embeds background module forms, planning/budget ledgers, WF-04 task tracking, and M14 monitoring inside Department Workspace sub-tabs', () => {
    const subTabs: Array<{ tab: DepartmentWorkspaceSubTab; expectedText: string }> = [
      { tab: 'operations', expectedText: 'Operational Capabilities &amp; Field Forms' },
      { tab: 'plans_budgets', expectedText: 'Budget Allocation &amp; Expenditure Ledger' },
      { tab: 'tasks', expectedText: 'Operational Tasks &amp; WF-04 Execution Queue' },
      { tab: 'monitoring_evidence', expectedText: 'M14 Authoritative Indicators &amp; Monitoring' },
    ];

    for (const { tab, expectedText } of subTabs) {
      const html = renderToStaticMarkup(
        React.createElement(DepartmentCommandCenterPage, {
          state: seed,
          currentUser: admin,
          departmentCode: 'D01',
          initialSubTab: tab,
          onSelectDepartment: () => {},
          onNavigate: () => {},
          onSaveRecord: async () => ({ ok: true, id: 'rec-test', revision: 1, message: 'ok' }),
          onSaveTask: async () => ({ ok: true, id: 'tsk-test', revision: 1, message: 'ok' }),
        })
      );
      expect(html).toContain(expectedText);
    }

    // Embedded operations workspace includes inline record creation / module form capability
    const opsHtml = renderToStaticMarkup(
      React.createElement(DepartmentCommandCenterPage, {
        state: seed,
        currentUser: admin,
        departmentCode: 'D01',
        initialSubTab: 'operations',
        onSelectDepartment: () => {},
        onNavigate: () => {},
        onSaveRecord: async () => ({ ok: true, id: 'rec-test', revision: 1, message: 'ok' }),
      })
    );
    expect(opsHtml).toContain('M01');
    expect(opsHtml).toContain('New Entry');
    expect(opsHtml).toContain('Create Linked Document');
  });

  it('4. Enforces M15 & CONFIDENTIAL_HR isolation across indicators and departmental feeds', () => {
    const now = Date.now();
    const m15Indicator: IndicatorRecord = {
      id: 'ind-m15-test',
      code: 'IND-M15-01',
      name: 'Confidential Safeguard Indicator',
      module: 'M15',
      locationId: 'loc-oromia',
      reportingPeriod: '2026-Q4',
      unit: 'Cases',
      baseline: 0,
      target: 3,
      actual: 3,
      formula: '(actual / target) * 100',
      status: 'VERIFIED',
      organizationUnitId: 'org-oromia-bqqu',
      createdByUserId: caseOfficer.id,
      createdAt: now,
      updatedAt: now,
    };

    expect(filterReadableIndicators(supervisor, [m15Indicator], seed.locations)).toHaveLength(0);
    expect(filterReadableIndicators(da, [m15Indicator], seed.locations)).toHaveLength(0);
    expect(filterReadableIndicators(caseOfficer, [m15Indicator], seed.locations)).toHaveLength(1);
    expect(filterReadableIndicators(admin, [m15Indicator], seed.locations)).toHaveLength(1);

    const pollutedState = {
      ...seed,
      records: [
        ...seed.records,
        {
          id: 'rec-m15-leak-test',
          module: 'M15',
          referenceCode: 'M15-LEAK-01',
          title: 'Protected GBV/PSEA Case',
          summary: 'Must never appear inside D09 general department feed',
          status: 'VERIFIED',
          confidentiality: 'CONFIDENTIAL_M15',
          locationId: 'loc-oromia',
          reportingPeriod: '2026-Q4',
          organizationUnitId: 'org-oromia-bqqu',
          createdByUserId: caseOfficer.id,
          createdAt: now,
          updatedAt: now,
        } as OperationalRecord,
      ],
      notifications: [
        ...seed.notifications,
        {
          id: 'ntf-m15-leak',
          userId: admin.id,
          category: 'SECURITY' as const,
          title: 'D09 M15 safeguard alert',
          message: 'Confidential M15 alert that must stay isolated',
          severity: 'WARNING' as const,
          read: false,
          createdAt: now,
          confidentiality: 'CONFIDENTIAL_M15' as const,
        },
        {
          id: 'ntf-hr-leak',
          userId: admin.id,
          category: 'SECURITY' as const,
          title: 'D09 HR payroll confidential notice',
          message: 'CONFIDENTIAL_HR disciplinary notice',
          severity: 'WARNING' as const,
          read: false,
          createdAt: now,
          confidentiality: 'CONFIDENTIAL_HR' as const,
        },
      ],
    };

    const d09Data = buildDepartmentCommandCenterData(pollutedState, admin, 'D09');
    expect(d09Data.hasProtectedM15Stream).toBe(true);
    expect(d09Data.allowedModules).not.toContain('M15');
    expect(d09Data.records.some((r) => r.module === 'M15' || r.id === 'rec-m15-leak-test')).toBe(false);
    expect(d09Data.departmentNotifications.some((n) => n.id === 'ntf-m15-leak' || n.id === 'ntf-hr-leak')).toBe(false);
  });

  describe('5. Backend API /api/v1/departments/:code/workspace & departmentCode RBAC/Scope Enforcement', () => {
    let instance: BackendAppInstance;
    let baseUrl = '';
    let tempUploadDir = '';
    let adminToken = '';
    let deptOneToken = '';

    beforeAll(async () => {
      tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-dept-ws-'));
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

      const claim = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/claim-first-run', {
        method: 'POST',
        body: JSON.stringify({ userId: 'usr-admin-01', passcode: 'AdminDept#2026' }),
      });
      if (!claim.body.ok) throw new Error('Failed to claim admin session');
      adminToken = claim.body.data.token;

      // Provision a DEPARTMENT-scoped user bound strictly to D01
      const createDeptUser = await httpJson(baseUrl, '/api/v1/users', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({
          id: 'usr-dept-d01',
          name: 'D01 Crop Lead',
          email: 'd01lead@bqqu.gov.et',
          roleCode: 'SUPERVISOR',
          departmentId: 'D01',
          scopeType: 'DEPARTMENT',
          organizationUnitId: 'org-oromia-bqqu',
          assignedLocationId: 'loc-oromia',
          passcode: 'DeptLead#2026',
        }),
      });
      expect(createDeptUser.status).toBe(201);

      const loginDept = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ userId: 'usr-dept-d01', passcode: 'DeptLead#2026' }),
      });
      if (!loginDept.body.ok) throw new Error('Failed to login D01 user');
      deptOneToken = loginDept.body.data.token;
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

    it('Serves consolidated workspace aggregates & taskStatusBreakdown and strips M15/HR leaks on server', async () => {
      const d01Res = await httpJson<DepartmentWorkspaceServerResponse>(
        baseUrl,
        '/api/v1/departments/D01/workspace',
        { token: adminToken }
      );
      expect(d01Res.status).toBe(200);
      expect(d01Res.body.ok).toBe(true);
      if (d01Res.body.ok) {
        expect(d01Res.body.data.department.code).toBe('D01');
        expect(d01Res.body.data.allowedModules).not.toContain('M15');
        expect(d01Res.body.data.taskStatusBreakdown).toHaveProperty('approvedPendingCloseout');
        expect(d01Res.body.data.taskStatusBreakdown).toHaveProperty('completed');
      }

      const d09Res = await httpJson<DepartmentWorkspaceServerResponse>(
        baseUrl,
        '/api/v1/departments/D09/workspace',
        { token: adminToken }
      );
      expect(d09Res.status).toBe(200);
      if (d09Res.body.ok) {
        expect(d09Res.body.data.hasProtectedM15Stream).toBe(true);
        expect(d09Res.body.data.allowedModules).not.toContain('M15');
        expect(d09Res.body.data.records.some((r) => r.module === 'M15' || r.confidentiality === 'CONFIDENTIAL_M15')).toBe(false);
        expect(d09Res.body.data.documents.some((d) => d.module === 'M15' || d.confidentiality === 'CONFIDENTIAL_M15')).toBe(false);
      }
    });

    it('Enforces DEPARTMENT scope across /departments/:code/workspace, /records?departmentCode=, and /assignments?departmentCode=', async () => {
      const ownWs = await httpJson<DepartmentWorkspaceServerResponse>(
        baseUrl,
        '/api/v1/departments/D01/workspace',
        { token: deptOneToken }
      );
      expect(ownWs.status).toBe(200);

      const ownRecs = await httpJson(baseUrl, '/api/v1/records?departmentCode=D01', { token: deptOneToken });
      expect(ownRecs.status).toBe(200);

      const ownTasks = await httpJson(baseUrl, '/api/v1/assignments?departmentCode=D01', { token: deptOneToken });
      expect(ownTasks.status).toBe(200);

      const foreignWs = await httpJson(baseUrl, '/api/v1/departments/D07/workspace', { token: deptOneToken });
      expect(foreignWs.status).toBe(403);
      if (!foreignWs.body.ok) {
        expect(foreignWs.body.error.code).toBe('SCOPE_VIOLATION');
      }

      const foreignRecs = await httpJson(baseUrl, '/api/v1/records?departmentCode=D07', { token: deptOneToken });
      expect(foreignRecs.status).toBe(403);

      const foreignTasks = await httpJson(baseUrl, '/api/v1/assignments?departmentCode=D07', { token: deptOneToken });
      expect(foreignTasks.status).toBe(403);
    });
  });
});
