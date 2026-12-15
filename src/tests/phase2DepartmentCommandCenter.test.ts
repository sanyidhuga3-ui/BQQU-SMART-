import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createInitialSeedState } from '../data/seedData';
import { I18nProvider } from '../i18n';
import {
  buildDepartmentCommandCenterData,
  DEPARTMENT_CHART_DICTIONARY,
  DEPARTMENT_KPI_DICTIONARY,
  resolveDepartmentContext,
} from '../components/department/departmentAnalytics';
import { DepartmentCommandCenterPage } from '../components/department/DepartmentCommandCenterPage';
import { DashboardView } from '../components/DashboardView';
import type { UserAccount } from '../types/bqqu';

describe('Phase 2 — Department Command Center Analytics & UI', () => {
  it('computes D01 KPIs strictly from seed state with valid plan attainment and recorded budget execution', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const data = buildDepartmentCommandCenterData(state, supervisor, 'D01');

    expect(data.authorized).toBe(true);
    expect(data.department?.code).toBe('D01');
    expect(data.allowedModules).toEqual(['M01', 'M02', 'M03', 'M14']);
    expect(data.hasProtectedM15Stream).toBe(false);

    // Quarterly plans for D01 in seed: 980+1015+910+640 = 3545 / 4000 = 88.6%
    expect(data.kpis.planAttainment.status).toBe('AVAILABLE');
    expect(data.kpis.planAttainment.value).toBe(88.6);
    expect(data.kpis.planAttainment.displayValue).toBe('88.6%');

    // Budget for D01 in seed: 3,560,000 / 4,800,000 = 74.2% (expenditureRecorded: true)
    expect(data.kpis.budgetExecution.status).toBe('AVAILABLE');
    expect(data.kpis.budgetExecution.value).toBe(74.2);
    expect(data.kpis.budgetExecution.displayValue).toBe('74.2%');

    // WF-04 task status separation: tsk-004 is APPROVED and must NOT be counted as COMPLETED
    expect(data.tasksSummary.approvedPendingCloseout).toBeGreaterThanOrEqual(1);
    expect(data.tasksSummary.completed).toBe(0);
    expect(data.kpis.taskCompletion.value).toBe(0);

    // Formal KPI dictionary metadata attached to each computed metric
    expect(DEPARTMENT_KPI_DICTIONARY).toHaveLength(7);
    expect(DEPARTMENT_CHART_DICTIONARY).toHaveLength(3);
    for (const metric of Object.values(data.kpis)) {
      expect(metric.aggregation).toBeTruthy();
      expect(metric.owner).toBeTruthy();
      expect(metric.exclusionRules).toBeTruthy();
      expect(metric.freshnessTimestamp).toBe(state.lastSavedAt || 0);
    }
  });

  it('enforces budget honesty guard (returns null and "—" when expenditureRecorded is false)', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;
    // D07 (Watershed and Forest Development) has bdg-002 with expenditureRecorded: false & actualExpenditureEtb: null
    const d07 = buildDepartmentCommandCenterData(state, admin, 'D07');

    expect(d07.authorized).toBe(true);
    expect(d07.budgetSummary.allocatedEtb).toBe(3200000);
    expect(d07.budgetSummary.utilizedEtb).toBeNull();
    expect(d07.budgetSummary.utilizationPct).toBeNull();
    expect(d07.kpis.budgetExecution.status).toBe('UNAVAILABLE');
    expect(d07.kpis.budgetExecution.displayValue).toBe('—');
    expect(d07.budgetSummary.expenditurePendingLines).toBe(1);
  });

  it('distinguishes unavailable "—" from zero "0" when department has no plans, tasks, or records', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;
    const emptyState = {
      ...state,
      records: state.records.filter((r) => !['M08', 'M12'].includes(r.module)),
      tasks: [],
      annualPlans: [],
      quarterlyPlans: [],
      plannedActivities: [],
      budgetAllocations: [],
      standardizedReports: [],
      reports: [],
      o4Reports: [],
      indicators: [],
      performanceIndicators: [],
      documents: [],
      evidenceAttachments: [],
    };
    const d13 = buildDepartmentCommandCenterData(emptyState, admin, 'D13');

    expect(d13.authorized).toBe(true);
    expect(d13.kpis.operationalRecords.value).toBe(0);
    expect(d13.kpis.operationalRecords.displayValue).toBe('0');
    expect(d13.kpis.operationalRecords.status).toBe('ZERO');

    expect(d13.kpis.planAttainment.value).toBeNull();
    expect(d13.kpis.planAttainment.displayValue).toBe('—');
    expect(d13.kpis.taskCompletion.value).toBeNull();
    expect(d13.kpis.taskCompletion.displayValue).toBe('—');
    expect(d13.kpis.budgetExecution.value).toBeNull();
    expect(d13.kpis.budgetExecution.displayValue).toBe('—');
    expect(d13.kpis.reportingCompliance.value).toBeNull();
    expect(d13.kpis.reportingCompliance.displayValue).toBe('—');
    expect(d13.kpis.indicatorAttainment.value).toBeNull();
    expect(d13.kpis.indicatorAttainment.displayValue).toBe('—');
    expect(d13.kpis.evidenceVerification.value).toBeNull();
    expect(d13.kpis.evidenceVerification.displayValue).toBe('—');
  });

  it('denies unauthorized cross-department access when user has DEPARTMENT scopeType', () => {
    const state = createInitialSeedState();
    const deptScopedUser: UserAccount = {
      ...state.users[0],
      roleCode: 'EXTENSION_OFFICER',
      scopeType: 'DEPARTMENT',
      departmentId: 'D01',
    };

    const allowedD01 = buildDepartmentCommandCenterData(state, deptScopedUser, 'D01');
    expect(allowedD01.authorized).toBe(true);

    const deniedD07 = buildDepartmentCommandCenterData(state, deptScopedUser, 'D07');
    expect(deniedD07.authorized).toBe(false);
    expect(deniedD07.recordsSummary.total).toBe(0);
    expect(deniedD07.tasksSummary.totalActive).toBe(0);
    expect(deniedD07.approvalsAwaitingReview).toEqual([]);
    expect(deniedD07.returnedSubmissions).toEqual([]);
  });

  it('strictly isolates M15 safeguard and CONFIDENTIAL_HR items out of D09/D16/D17/D18 open department workspaces', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;

    for (const deptCode of ['D09', 'D16', 'D17', 'D18']) {
      const res = buildDepartmentCommandCenterData(state, admin, deptCode);
      expect(res.authorized).toBe(true);
      expect(res.hasProtectedM15Stream).toBe(true);
      expect(res.allowedModules).not.toContain('M15');
      expect(res.evidenceSummary.recentDocuments.some((d) => d.module === 'M15')).toBe(false);
      expect(res.approvalsAwaitingReview.some((a) => a.module === 'M15')).toBe(false);
      expect(res.returnedSubmissions.some((r) => r.module === 'M15')).toBe(false);
      expect(res.tasksSummary.items.some((t) => t.module === 'M15')).toBe(false);
      expect(res.recentActivity.some((a) => /\bM15\b|safeguard/i.test(a.summary))).toBe(false);
      expect(res.moduleBreakdown.some((m) => m.moduleCode === 'M15')).toBe(false);
    }
  });

  it('enforces location context contract & subtree filtering while ignoring out-of-scope location requests', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;
    const zoneUnit = state.locations.find((l) => l.level === 'ZONE')!;
    const otherZone = state.locations.find((l) => l.level === 'ZONE' && l.id !== zoneUnit.id)!;

    const scopedZoneData = buildDepartmentCommandCenterData(state, admin, 'D01', {
      locationId: zoneUnit.id,
      reportingPeriod: 'ALL',
    });
    expect(scopedZoneData.appliedLocationId).toBe(zoneUnit.id);
    expect(scopedZoneData.appliedLocationName).toBe(zoneUnit.name);
    expect(scopedZoneData.contextContract.locationId).toBe(zoneUnit.id);

    const restrictedZoneUser: UserAccount = {
      ...state.users[0],
      roleCode: 'SUPERVISOR',
      scopeType: 'GEOGRAPHIC',
      assignedLocationId: zoneUnit.id,
    };
    const resolved = resolveDepartmentContext(restrictedZoneUser, state, {
      departmentCode: 'D01',
      locationId: otherZone.id,
    });
    expect(resolved.contract.locationId).toBe(zoneUnit.id);
    expect(resolved.contract.locationName).toBe(zoneUnit.name);
  });

  it('surfaces returned submissions with explicit reasons and computes per-module delivery metrics & recent activity', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const targetRec = state.records.find((r) => r.module === 'M01')!;
    const targetTask = state.tasks.find((t) => t.module === 'M01' || t.module === 'M02')!;

    const modifiedState = {
      ...state,
      records: state.records.map((r) =>
        r.id === targetRec.id
          ? { ...r, status: 'RETURNED' as const, returnReason: 'Missing Kebele GPS polygon boundary' }
          : r
      ),
      tasks: state.tasks.map((t) =>
        t.id === targetTask.id
          ? { ...t, status: 'RETURNED' as const, returnReason: 'Attach signed field inspection sheet' }
          : t
      ),
      auditLog: [
        {
          id: 'aud-dept-d01',
          timestamp: Date.now() - 1000,
          userId: supervisor.id,
          userName: supervisor.name,
          roleCode: supervisor.roleCode,
          action: 'RECORD_RETURNED',
          entityType: 'RECORD' as const,
          entityId: targetRec.id,
          confidentiality: 'PUBLIC_INTERNAL' as const,
          summary: `D01 M01 record ${targetRec.referenceCode} returned for polygon fix`,
          newState: 'RETURNED',
        },
        {
          id: 'aud-secret-hr',
          timestamp: Date.now(),
          userId: supervisor.id,
          userName: supervisor.name,
          roleCode: supervisor.roleCode,
          action: 'HR_UPDATE',
          entityType: 'HR' as const,
          entityId: 'hr-secret-1',
          confidentiality: 'CONFIDENTIAL_HR' as const,
          summary: 'Confidential HR payroll review D01',
        },
        ...state.auditLog,
      ],
    };

    const data = buildDepartmentCommandCenterData(modifiedState, supervisor, 'D01');
    expect(data.returnedSubmissions.length).toBeGreaterThanOrEqual(2);
    expect(data.returnedSubmissions.some((r) => r.reason.includes('Missing Kebele GPS polygon boundary'))).toBe(true);
    expect(data.returnedSubmissions.some((r) => r.reason.includes('Attach signed field inspection sheet'))).toBe(true);
    expect(data.moduleBreakdown.map((m) => m.moduleCode)).toEqual(['M01', 'M02', 'M03', 'M14']);
    expect(data.recentActivity.some((a) => a.summary.includes('returned for polygon fix'))).toBe(true);
    expect(data.recentActivity.some((a) => a.summary.includes('Confidential HR payroll'))).toBe(false);
  });

  it('adapts roleGuidance and quick actions across all 4 UX profiles (Field Expert, Manager, Leadership, Admin)', () => {
    const state = createInitialSeedState();
    const fieldExpert = state.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
    const manager = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const caseOfficer = state.users.find((u) => u.roleCode === 'CASE_OFFICER')!;
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;

    expect(buildDepartmentCommandCenterData(state, fieldExpert, 'D01').roleGuidance.uxProfileId).toBe(
      'PROFILE_A_FIELD_EXPERT'
    );
    expect(buildDepartmentCommandCenterData(state, manager, 'D01').roleGuidance.uxProfileId).toBe(
      'PROFILE_B_TEAM_MANAGER'
    );
    expect(buildDepartmentCommandCenterData(state, caseOfficer, 'D09').roleGuidance.uxProfileId).toBe(
      'PROFILE_C_DEPT_LEADERSHIP'
    );
    expect(buildDepartmentCommandCenterData(state, admin, 'D01').roleGuidance.uxProfileId).toBe(
      'PROFILE_D_SYSTEM_ADMIN'
    );

    const caseHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: () => {},
        children: React.createElement(DepartmentCommandCenterPage, {
          state,
          currentUser: caseOfficer,
          departmentCode: 'D09',
          onSelectDepartment: () => {},
          onNavigate: () => {},
        }),
      })
    );
    expect(caseHtml).toContain('M15 Safeguard Vault (Isolated)');
    expect(caseHtml).toContain('KPI &amp; Chart Dictionary');
    expect(caseHtml).toContain('Recent Departmental Activity');
  });

  it('keeps institutional analytics separate in DashboardView while linking authorized departments to Department Command Center', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const html = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: () => {},
        children: React.createElement(DashboardView, {
          state,
          currentUser: supervisor,
          prefillContext: { departmentCode: 'D01' },
          onNavigate: () => {},
        }),
      })
    );
    expect(html).toContain('Institutional Analytics Dashboard');
    expect(html).toContain('Open D01 Command Center');
    expect(html).not.toContain('Department Work Queue');
  });

  it('renders DepartmentCommandCenterPage cleanly via SSR for authorized and denied states', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;
    const deptScopedUser: UserAccount = {
      ...state.users[0],
      roleCode: 'EXTENSION_OFFICER',
      scopeType: 'DEPARTMENT',
      departmentId: 'D01',
    };

    const d07Html = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: () => {},
        children: React.createElement(DepartmentCommandCenterPage, {
          state,
          currentUser: admin,
          departmentCode: 'D07',
          onSelectDepartment: () => {},
          onNavigate: () => {},
        }),
      })
    );
    expect(d07Html).toContain('D07');
    expect(d07Html).toContain('Watershed and Forest Development');
    expect(d07Html).toContain('Expenditure ledger is pending or unrecorded');
    expect(d07Html).toContain('Institution-Wide Performance');
    expect(d07Html).toContain('Authorized Location Scope');

    const deniedHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: () => {},
        children: React.createElement(DepartmentCommandCenterPage, {
          state,
          currentUser: deptScopedUser,
          departmentCode: 'D07',
          onSelectDepartment: () => {},
          onNavigate: () => {},
        }),
      })
    );
    expect(deniedHtml).toContain('Department Access Restricted');
    expect(deniedHtml).not.toContain('Watershed and Forest Development — Department Command Center');
  });
});
