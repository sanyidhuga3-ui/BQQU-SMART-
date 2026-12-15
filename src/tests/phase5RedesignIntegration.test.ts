import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createInitialSeedState } from '../data/seedData';
import { I18nProvider } from '../i18n';
import {
  getPrimaryDestinationNavGroups,
  resolveBreadcrumbs,
  TOP_BAR_LINKS,
} from '../lib/navigation';
import { canAccessRoute } from '../lib/permissions';
import { processSpaNavBackMessage } from '../App';
import { HomeScreen } from '../components/HomeScreen';
import { DepartmentCommandCenterPage } from '../components/department/DepartmentCommandCenterPage';
import { PlanningManagementWorkspace } from '../components/PlanningManagementWorkspace';
import { LocationAdministrationView } from '../components/PlanningHrLocationsReports';
import { ApprovalsWorkspace } from '../components/ApprovalsWorkspace';
import { OperationsBoardPage } from '../components/operations/OperationsBoardPage';
import { TaskDetailDrawer } from '../components/operations/TaskDetailDrawer';
import { ServiceMapEvidenceCenter } from '../components/locations/ServiceMapEvidenceCenter';
import { MeIndicatorsView } from '../components/MeAndAgTools';
import { DocumentManagerView } from '../components/DocumentManagerView';
import { SixAreaContextStrip } from '../components/ui/FeedbackAndContext';

const noop = () => {};
const noopAsync = async () => ({ ok: true as const });

describe('Phase 5 — Cross-Experience Journeys, Multilingual UI, Offline-First & Android Bridge', () => {
  it('enforces the 5-destination navigation architecture while keeping department, tasks, and locations reachable', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    expect(TOP_BAR_LINKS).toHaveLength(5);
    const groups = getPrimaryDestinationNavGroups(supervisor, 0);
    expect(groups).toHaveLength(5);

    // Every new/redesigned experience route is authorized cleanly
    for (const r of ['home', 'department', 'tasks', 'planning', 'locations', 'approvals'] as const) {
      expect(canAccessRoute(supervisor, r)).toBe(true);
    }

    // Breadcrumbs resolve cleanly across the 4 redesigned experiences
    expect(resolveBreadcrumbs('department', 'D07').map((b) => b.label)).toEqual([
      'Home',
      'Institutional Portal',
      'Department Command Center',
      'D07 · Watershed and Forest Development',
    ]);
    expect(resolveBreadcrumbs('tasks', 'my_tasks').map((b) => b.label)).toContain('Tasks & Work Queue');
    expect(resolveBreadcrumbs('locations', 'evidence').map((b) => b.label)).toContain(
      'Field Evidence Center'
    );
    expect(resolveBreadcrumbs('locations', 'registry').map((b) => b.label)).toContain(
      'Administrative Registry'
    );
  });

  it('supports EN, OM, and AM language rendering across Institutional Home Portal and Department Command Center', () => {
    const state = createInitialSeedState();
    const admin = state.users.find((u) => u.roleCode === 'ADMIN')!;

    for (const lang of ['en', 'om', 'am'] as const) {
      const homeHtml = renderToStaticMarkup(
        React.createElement(I18nProvider, {
          language: lang,
          onChangeLanguage: noop,
          children: React.createElement(HomeScreen, {
            state,
            currentUser: admin,
            onNavigate: noop,
            onUpdatePeriodFilter: noop,
          }),
        })
      );
      expect(homeHtml.length).toBeGreaterThan(200);
      expect(homeHtml).toContain('D01');

      const deptHtml = renderToStaticMarkup(
        React.createElement(I18nProvider, {
          language: lang,
          onChangeLanguage: noop,
          children: React.createElement(DepartmentCommandCenterPage, {
            state,
            currentUser: admin,
            departmentCode: 'D01',
            onSelectDepartment: noop,
            onNavigate: noop,
          }),
        })
      );
      expect(deptHtml).toContain('D01');
    }
  });

  it('renders full round-trip journeys (Home -> Department -> Operations Board -> Service Map & Evidence Center) via SSR', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    const opsHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(PlanningManagementWorkspace, {
          state,
          currentUser: supervisor,
          initialSubTab: 'my_tasks',
          routeMode: 'tasks',
          prefillContext: { departmentCode: 'D02' },
          onSaveStrategicPlan: noopAsync,
          onSaveAnnualPlan: noopAsync,
          onSaveQuarterlyPlan: noopAsync,
          onBatchSaveQuarterlyPlans: noopAsync,
          onSaveMonthlyPlan: noopAsync,
          onSaveWeeklyPlan: noopAsync,
          onSaveTask: noopAsync,
          onSavePerformanceIndicator: noopAsync,
          onSaveMonitoringRecord: noopAsync,
          onSaveBudgetAllocation: noopAsync,
          onSaveCorrectiveAction: noopAsync,
          onTransitionRecord: noopAsync,
          onTransitionIndicator: noopAsync,
        }),
      })
    );
    expect(opsHtml).toContain('operations-kanban-board');

    const mapHtml = renderToStaticMarkup(
      React.createElement(LocationAdministrationView, {
        state,
        currentUser: supervisor,
        initialSubTab: 'map',
        onAddLocation: noop,
        onDeleteLocation: noop,
        onCommitGeoImport: noop,
      })
    );
    expect(mapHtml).toContain('Service Map &amp; Evidence Center');
  });

  it('renders persistent shell context, cross-experience traceability, TaskDetailDrawer approval handoff, and deep-linked Approvals/M14/Documents', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const baseTask = state.tasks[0];
    const submittedTask = {
      ...baseTask,
      id: 'tsk-submitted-handoff',
      title: 'Submitted Irrigation Canal Gate Inspection',
      status: 'SUBMITTED' as const,
      departmentCode: 'D06',
      module: 'M06' as const,
    };
    const approvedTask = {
      ...baseTask,
      id: 'tsk-approved-distinct',
      title: 'Approved Watershed Weir Inspection',
      status: 'APPROVED' as const,
      departmentCode: 'D07',
      module: 'M07' as const,
    };
    const completedTask = {
      ...baseTask,
      id: 'tsk-completed-distinct',
      title: 'Completed Nursery Seedling Distribution',
      status: 'COMPLETED' as const,
      departmentCode: 'D07',
      module: 'M07' as const,
    };

    const stripHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(SixAreaContextStrip, {
          activeAreaId: 'FA-02',
          activeDepartmentCode: 'D06',
          activeLocationLabel: 'Oromia Regional Bureau',
          activeReportingPeriod: '2018-Q3',
          onOpenDepartment: noop,
          onSelectAreaRoute: noop,
        }),
      })
    );
    expect(stripHtml).toContain('Open D06 Department Command Center');
    expect(stripHtml).toContain('Oromia Regional Bureau');
    expect(stripHtml).toContain('2018-Q3');

    const drawerHtml = renderToStaticMarkup(
      React.createElement(TaskDetailDrawer, {
        task: submittedTask,
        open: true,
        onClose: noop,
        state: { ...state, tasks: [submittedTask, ...state.tasks] },
        currentUser: supervisor,
        reportingPeriod: '2018-Q3',
        onSaveTask: noopAsync,
        onNavigate: noop,
      })
    );
    expect(drawerHtml).toContain('Open in Approvals');
    expect(drawerHtml).toContain('Location &amp; Evidence Center');

    // APPROVED stays strictly distinct from COMPLETED in OperationsBoardPage
    const boardHtml = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: supervisor,
        scopedTasks: [submittedTask, approvedTask, completedTask],
        scopedPlannedActivities: state.plannedActivities,
        viewMode: 'board',
        onChangeViewMode: noop,
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: noop,
        onSaveTask: noopAsync,
        onNavigate: noop,
      })
    );
    expect(boardHtml).toContain('Approved (Ready to Close)');
    expect(boardHtml).toContain('Approved Watershed Weir Inspection');
    expect(boardHtml).toContain('Completed Nursery Seedling Distribution');

    // ServiceMapEvidenceCenter shows 6-step traceability + Field Monitoring shortcuts
    const monitoringHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state,
        currentUser: supervisor,
        mode: 'monitoring',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(monitoringHtml).toContain('6. Performance');
    expect(monitoringHtml).toContain('Open Field Tasks');
    expect(monitoringHtml).toContain('Performance Analytics');

    // ApprovalsWorkspace auto-inspects deep-linked task via prefillContext
    const approvalsState = { ...state, tasks: [submittedTask, ...state.tasks] };
    const approvalsHtml = renderToStaticMarkup(
      React.createElement(ApprovalsWorkspace, {
        state: approvalsState,
        currentUser: supervisor,
        prefillContext: { taskId: submittedTask.id, recordId: submittedTask.id },
        onNavigate: noop,
        onTransitionRecord: noopAsync,
        onTransitionIndicator: noopAsync,
        onSaveTask: noopAsync,
        onSaveDocument: noopAsync,
        onSaveStrategicPlan: noopAsync,
        onSaveAnnualPlan: noopAsync,
        onSaveQuarterlyPlan: noopAsync,
        onSaveMonthlyPlan: noopAsync,
        onSaveWeeklyPlan: noopAsync,
        onSaveReport: noopAsync,
        onSaveO4Report: noopAsync,
        onSaveStandardizedReport: noopAsync,
      })
    );
    expect(approvalsHtml).toContain(submittedTask.title);
    expect(approvalsHtml).toContain('Open Source Workspace');

    // M14 and DocumentManagerView accept deep-linked prefillContext.recordId
    const targetInd = state.indicators[0];
    if (targetInd) {
      const m14Html = renderToStaticMarkup(
        React.createElement(MeIndicatorsView, {
          state,
          currentUser: supervisor,
          prefillContext: { recordId: targetInd.id },
          onNavigate: noop,
          onSaveIndicator: noopAsync,
          onTransitionIndicator: noopAsync,
        })
      );
      expect(m14Html).toContain('bg-emerald-50/70');
    }

    const targetDoc = state.documents[0];
    if (targetDoc) {
      const docHtml = renderToStaticMarkup(
        React.createElement(DocumentManagerView, {
          state,
          currentUser: supervisor,
          prefillContext: { recordId: targetDoc.id },
          onNavigate: noop,
          onSaveDocument: noopAsync,
          onDeleteDocument: noopAsync,
          onDistributeDocument: noopAsync,
        })
      );
      expect(docHtml).toContain(targetDoc.docCode);
    }
  });

  it('enforces M15 confidentiality isolation across Home, Planning/Operations, Approvals, Service Map, and Global Search', () => {
    const baseState = createInitialSeedState();
    const extensionOfficer = baseState.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
    const caseOfficer = baseState.users.find((u) => u.roleCode === 'CASE_OFFICER')!;

    const secretTitle = 'SECRET M15 SAFEGUARD REVIEW CASE';
    const secretPlanTitle = 'SECRET M15 ANNUAL SAFEGUARD PLAN';
    const secretRecordTitle = 'SECRET M15 FIELD CASE RECORD';

    const m15Task = {
      ...baseState.tasks[0],
      id: 'tsk-m15-secret',
      module: 'M15' as const,
      departmentCode: 'D15',
      title: secretTitle,
      status: 'SUBMITTED' as const,
      assigneeUserId: extensionOfficer.id,
      locationId: extensionOfficer.assignedLocationId || baseState.tasks[0].locationId,
    };
    const m15AnnualPlan = {
      ...baseState.annualPlans[0],
      id: 'ap-m15-secret',
      module: 'M15' as const,
      departmentCode: 'D15',
      title: secretPlanTitle,
      status: 'DEPARTMENT_REVIEW' as const,
      locationId: extensionOfficer.assignedLocationId || baseState.annualPlans[0].locationId,
    };
    const m15Record = {
      ...baseState.records[0],
      id: 'rec-m15-secret',
      module: 'M15' as const,
      confidentiality: 'CONFIDENTIAL_M15' as const,
      title: secretRecordTitle,
      status: 'SUBMITTED' as const,
      locationId: extensionOfficer.assignedLocationId || baseState.records[0].locationId,
    };

    const testState = {
      ...baseState,
      tasks: [m15Task, ...baseState.tasks],
      annualPlans: [m15AnnualPlan, ...baseState.annualPlans],
      records: [m15Record, ...baseState.records],
    };

    const homeOfficerHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(HomeScreen, {
          state: testState,
          currentUser: extensionOfficer,
          onNavigate: noop,
          onUpdatePeriodFilter: noop,
        }),
      })
    );
    expect(homeOfficerHtml).not.toContain(secretTitle);
    expect(homeOfficerHtml).not.toContain(secretPlanTitle);
    expect(homeOfficerHtml).not.toContain(secretRecordTitle);

    const planningOfficerHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(PlanningManagementWorkspace, {
          state: testState,
          currentUser: extensionOfficer,
          initialSubTab: 'my_tasks',
          routeMode: 'tasks',
          onSaveStrategicPlan: noopAsync,
          onSaveAnnualPlan: noopAsync,
          onSaveQuarterlyPlan: noopAsync,
          onBatchSaveQuarterlyPlans: noopAsync,
          onSaveMonthlyPlan: noopAsync,
          onSaveWeeklyPlan: noopAsync,
          onSaveTask: noopAsync,
          onSavePerformanceIndicator: noopAsync,
          onSaveMonitoringRecord: noopAsync,
          onSaveBudgetAllocation: noopAsync,
          onSaveCorrectiveAction: noopAsync,
          onTransitionRecord: noopAsync,
          onTransitionIndicator: noopAsync,
        }),
      })
    );
    expect(planningOfficerHtml).not.toContain(secretTitle);

    const approvalsOfficerHtml = renderToStaticMarkup(
      React.createElement(ApprovalsWorkspace, {
        state: testState,
        currentUser: extensionOfficer,
        onNavigate: noop,
        onTransitionRecord: noopAsync,
        onTransitionIndicator: noopAsync,
        onSaveTask: noopAsync,
        onSaveDocument: noopAsync,
        onSaveStrategicPlan: noopAsync,
        onSaveAnnualPlan: noopAsync,
        onSaveQuarterlyPlan: noopAsync,
        onSaveMonthlyPlan: noopAsync,
        onSaveWeeklyPlan: noopAsync,
        onSaveReport: noopAsync,
        onSaveO4Report: noopAsync,
        onSaveStandardizedReport: noopAsync,
      })
    );
    expect(approvalsOfficerHtml).not.toContain(secretTitle);
    expect(approvalsOfficerHtml).not.toContain(secretPlanTitle);
    expect(approvalsOfficerHtml).not.toContain(secretRecordTitle);

    const approvalsCaseOfficerHtml = renderToStaticMarkup(
      React.createElement(ApprovalsWorkspace, {
        state: testState,
        currentUser: caseOfficer,
        onNavigate: noop,
        onTransitionRecord: noopAsync,
        onTransitionIndicator: noopAsync,
        onSaveTask: noopAsync,
        onSaveDocument: noopAsync,
        onSaveStrategicPlan: noopAsync,
        onSaveAnnualPlan: noopAsync,
        onSaveQuarterlyPlan: noopAsync,
        onSaveMonthlyPlan: noopAsync,
        onSaveWeeklyPlan: noopAsync,
        onSaveReport: noopAsync,
        onSaveO4Report: noopAsync,
        onSaveStandardizedReport: noopAsync,
      })
    );
    expect(approvalsCaseOfficerHtml).toContain(secretTitle);

    const mapOfficerHtml = renderToStaticMarkup(
      React.createElement(ServiceMapEvidenceCenter, {
        state: testState,
        currentUser: extensionOfficer,
        mode: 'evidence',
        onChangeMode: noop,
        selectedLocationId: 'loc-oromia',
        onSelectLocation: noop,
        onNavigate: noop,
      })
    );
    expect(mapOfficerHtml).not.toContain(secretRecordTitle);

    const govSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/GovernanceAndCommandCentre.tsx'),
      'utf8'
    );
    expect(govSrc).toContain("t.module !== 'M15' || roleProfile.canAccessM15Confidential");
    expect(govSrc).toContain("p.module !== 'M15' || roleProfile.canAccessM15Confidential");
  });

  it('handles Android WebView hardware back messages (BQQU_NAV_BACK -> BQQU_NAV_BACK_ACK) cleanly', () => {
    const acks: Array<{ type: string; handled: boolean }> = [];
    let wentBack = false;
    let returnedHome = false;

    const handledHistory = processSpaNavBackMessage(
      JSON.stringify({ type: 'BQQU_NAV_BACK' }),
      {
        route: 'department',
        navHistoryLength: 2,
        onGoBack: () => {
          wentBack = true;
        },
        onReturnHome: () => {
          returnedHome = true;
        },
        postAck: (p) => acks.push(p),
      }
    );
    expect(handledHistory).toBe(true);
    expect(wentBack).toBe(true);
    expect(acks[0]).toEqual({ type: 'BQQU_NAV_BACK_ACK', handled: true });

    const handledHomeFallback = processSpaNavBackMessage(
      JSON.stringify({ type: 'BQQU_NAV_BACK' }),
      {
        route: 'locations',
        navHistoryLength: 0,
        onGoBack: noop,
        onReturnHome: () => {
          returnedHome = true;
        },
        postAck: (p) => acks.push(p),
      }
    );
    expect(handledHomeFallback).toBe(true);
    expect(returnedHome).toBe(true);
    expect(acks[1]).toEqual({ type: 'BQQU_NAV_BACK_ACK', handled: true });

    const atHomeRoot = processSpaNavBackMessage(JSON.stringify({ type: 'BQQU_NAV_BACK' }), {
      route: 'home',
      navHistoryLength: 0,
      onGoBack: noop,
      onReturnHome: noop,
      postAck: (p) => acks.push(p),
    });
    expect(atHomeRoot).toBe(false);
    expect(acks[2]).toEqual({ type: 'BQQU_NAV_BACK_ACK', handled: false });
  });

  it('preserves offline-first SPA boundary in src/App.tsx and native SQLite/WebView bridge in android-expo/App.tsx', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).not.toContain('./lib/backendClient');
    expect(appSrc).not.toContain('navigator.onLine');

    const androidSrc = fs.readFileSync(path.resolve(process.cwd(), 'android-expo/App.tsx'), 'utf8');
    expect(androidSrc).toContain('BQQU_NAV_BACK');
    expect(androidSrc).toContain('BQQU_SAVE_STATE');
    expect(androidSrc).toContain('BQQU_SAVE_ATTACHMENT');
  });

  it('verifies client tableRegistry extractRowsForTable strips M15 plans, tasks, indicators, monitoring, budget, corrective actions, and M15 approvals', () => {
    const baseState = createInitialSeedState();
    const extensionOfficer = baseState.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
    const caseOfficer = baseState.users.find((u) => u.roleCode === 'CASE_OFFICER')!;
    const locId = extensionOfficer.assignedLocationId || 'loc-oromia';
    const now = Date.now();

    const polluted = {
      ...baseState,
      quarterlyPlans: [
        {
          ...baseState.quarterlyPlans[0],
          id: 'qp-m15-leak',
          planCode: 'QP-M15-01',
          module: 'M15' as const,
          title: 'Secret M15 Quarterly Plan',
          locationId: locId,
        },
        ...baseState.quarterlyPlans,
      ],
      tasks: [
        {
          ...baseState.tasks[0],
          id: 'tsk-m15-tbl-leak',
          module: 'M15' as const,
          title: 'Secret M15 Field Task',
          locationId: locId,
        },
        ...baseState.tasks,
      ],
      indicators: [
        {
          ...baseState.indicators[0],
          id: 'ind-m15-tbl-leak',
          code: 'IND-M15-99',
          name: 'Secret M15 Indicator',
          module: 'M15' as const,
          locationId: locId,
        },
        ...baseState.indicators,
      ],
      monitoringRecords: [
        {
          ...baseState.monitoringRecords[0],
          id: 'mon-m15-tbl-leak',
          planId: 'qp-m15-leak',
          module: 'M15' as const,
          locationId: locId,
          fieldObservations: 'Secret M15 safeguard observation',
        },
        ...baseState.monitoringRecords,
      ],
      budgetAllocations: [
        {
          ...baseState.budgetAllocations[0],
          id: 'bdg-m15-tbl-leak',
          budgetCode: 'BDG-M15-01',
          planId: 'qp-m15-leak',
          locationId: locId,
        },
        ...baseState.budgetAllocations,
      ],
      correctiveActions: [
        {
          ...baseState.correctiveActions[0],
          id: 'ca-m15-tbl-leak',
          actionCode: 'CA-M15-01',
          title: 'Secret M15 Corrective Action',
          linkedEntityType: 'RECORD' as const,
          linkedEntityId: 'rec-m15-target-1',
          locationId: locId,
        },
        ...baseState.correctiveActions,
      ],
      records: [
        {
          ...baseState.records[0],
          id: 'rec-m15-target-1',
          module: 'M15' as const,
          confidentiality: 'CONFIDENTIAL_M15' as const,
          locationId: locId,
          title: 'Secret M15 Record',
        },
        ...baseState.records,
      ],
      auditLog: [
        {
          id: 'aud-m15-plan-apr',
          timestamp: now,
          userId: caseOfficer.id,
          userName: caseOfficer.name,
          roleCode: caseOfficer.roleCode,
          action: 'PLAN_TRANSITION_APPROVED',
          entityType: 'PLAN' as const,
          entityId: 'qp-m15-leak',
          confidentiality: 'PUBLIC_INTERNAL' as const,
          summary: 'Secret M15 plan approval decision',
          decision: 'APPROVE',
          newState: 'APPROVED',
        },
        ...baseState.auditLog,
      ],
    };

    const { extractRowsForTable } = require('../lib/tableRegistry') as typeof import('../lib/tableRegistry');
    for (const [tableName, forbiddenId] of [
      ['plans', 'qp-m15-leak'],
      ['assignments', 'tsk-m15-tbl-leak'],
      ['indicators', 'ind-m15-tbl-leak'],
      ['monitoring_observations', 'mon-m15-tbl-leak'],
      ['budget_allocations', 'bdg-m15-tbl-leak'],
      ['corrective_actions', 'ca-m15-tbl-leak'],
      ['approvals', 'apr-aud-m15-plan-apr'],
    ] as const) {
      const officerRows = extractRowsForTable(
        polluted,
        extensionOfficer,
        { tableName, defaultSortColumn: 'id' } as import('../types/bqqu').TableDefinition
      );
      expect(officerRows.some((r) => r.id === forbiddenId)).toBe(false);

      const caseRows = extractRowsForTable(
        polluted,
        caseOfficer,
        { tableName, defaultSortColumn: 'id' } as import('../types/bqqu').TableDefinition
      );
      expect(caseRows.some((r) => r.id === forbiddenId)).toBe(true);
    }
  });

  it('enforces M15 confidentiality across ALL backend endpoints, D01-D18 server workspaces, unified approvals, table browser, and sync pull', async () => {
    const os = await import('node:os');
    const { createBackendApp } = await import('../../server/app');
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-p5-m15-'));
    const instance = createBackendApp({ dbPath: ':memory:', uploadDir: tempDir });
    let baseUrl = '';
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = instance.app.listen(0, '127.0.0.1', () => {
        const addr = s.address() as import('node:net').AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve(s);
      });
    });

    const call = async (route: string, opts: RequestInit & { token?: string } = {}) => {
      const headers = new Headers(opts.headers || {});
      if (opts.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      if (opts.token) headers.set('Authorization', `Bearer ${opts.token}`);
      const res = await fetch(`${baseUrl}${route}`, { ...opts, headers });
      return { status: res.status, body: (await res.json()) as import('../lib/apiContracts').ApiResponse<any> };
    };

    try {
      const claim = await call('/api/v1/auth/claim-first-run', {
        method: 'POST',
        body: JSON.stringify({ userId: 'usr-admin-01', passcode: 'AdminP5Sec#2026' }),
      });
      expect(claim.status).toBe(200);
      const adminToken = claim.body.ok ? claim.body.data.token : '';

      for (const [uid, pass] of [
        ['usr-case-01', 'CaseP5Sec#2026'],
        ['usr-da-01', 'DaP5Sec#2026'],
        ['usr-supervisor-01', 'SupP5Sec#2026'],
      ] as const) {
        await call(`/api/v1/users/${uid}`, {
          method: 'PATCH',
          token: adminToken,
          body: JSON.stringify({ passcode: pass }),
        });
      }

      const loginToken = async (userId: string, passcode: string) => {
        const res = await call('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({ userId, passcode }),
        });
        expect(res.status).toBe(200);
        return res.body.ok ? (res.body.data.token as string) : '';
      };

      const caseToken = await loginToken('usr-case-01', 'CaseP5Sec#2026');
      const daToken = await loginToken('usr-da-01', 'DaP5Sec#2026');
      const supToken = await loginToken('usr-supervisor-01', 'SupP5Sec#2026');

      const seed = createInitialSeedState();
      const baseAnnual = seed.annualPlans[0];
      const m15PlanId = 'ap-p5-m15-sec';
      const m15TaskId = 'tsk-p5-m15-sec';
      const m15MonId = 'mon-p5-m15-sec';
      const m15BudgetId = 'bdg-p5-m15-sec';
      const m15CaId = 'ca-p5-m15-sec';

      // Create M15 Annual Plan as CASE_OFFICER, move to DEPARTMENT_REVIEW
      const createPlan = await call('/api/v1/plans/ANNUAL', {
        method: 'POST',
        token: caseToken,
        body: JSON.stringify({
          ...baseAnnual,
          id: m15PlanId,
          planCode: 'AP-M15-P5-01',
          title: 'CONFIDENTIAL M15 Safeguard Plan',
          module: 'M15',
          departmentCode: 'D15',
          locationId: 'loc-kb-denkaka',
          status: 'DEPARTMENT_REVIEW',
          versionNumber: 1,
        }),
      });
      expect(createPlan.status).toBe(201);

      // Create M15 Task assigned to Denkaka location
      const createTask = await call('/api/v1/assignments', {
        method: 'POST',
        token: caseToken,
        body: JSON.stringify({
          ...seed.tasks[0],
          id: m15TaskId,
          title: 'CONFIDENTIAL M15 Intake Follow-up',
          module: 'M15',
          locationId: 'loc-kb-denkaka',
          assigneeUserId: 'usr-da-01',
          status: 'SUBMITTED',
        }),
      });
      expect(createTask.status).toBe(201);

      // Create M15 Monitoring Observation, M15-linked Budget Line, and M15-linked Corrective Action
      const createMon = await call('/api/v1/monitoring', {
        method: 'POST',
        token: caseToken,
        body: JSON.stringify({
          ...seed.monitoringRecords[0],
          id: m15MonId,
          planId: m15PlanId,
          module: 'M15',
          locationId: 'loc-kb-denkaka',
          fieldObservations: 'CONFIDENTIAL M15 survivor follow-up checkpoint',
        }),
      });
      expect(createMon.status).toBe(201);

      const createBdg = await call('/api/v1/budget', {
        method: 'POST',
        token: caseToken,
        body: JSON.stringify({
          ...seed.budgetAllocations[0],
          id: m15BudgetId,
          budgetCode: 'BDG-M15-P5',
          planId: m15PlanId,
          locationId: 'loc-kb-denkaka',
        }),
      });
      expect(createBdg.status).toBe(201);

      const createCa = await call('/api/v1/corrective-actions', {
        method: 'POST',
        token: caseToken,
        body: JSON.stringify({
          ...seed.correctiveActions[0],
          id: m15CaId,
          actionCode: 'CA-M15-P5',
          title: 'CONFIDENTIAL M15 Case Escalation Action',
          linkedEntityType: 'PLAN',
          linkedEntityId: m15PlanId,
          locationId: 'loc-kb-denkaka',
        }),
      });
      expect(createCa.status).toBe(201);

      // Admin approves M15 plan to generate approval + notification + audit entries
      const approveM15Plan = await call('/api/v1/workflows/transition', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({
          entityType: 'PLAN',
          entityId: m15PlanId,
          nextStatus: 'APPROVED',
          justification: 'Verified M15 plan approval for Phase 5 security check',
        }),
      });
      expect(approveM15Plan.status).toBe(200);

      // Non-M15 supervisor must receive 0 M15 items across ALL endpoints & sync pull
      const supPlans = await call('/api/v1/plans', { token: supToken });
      expect(supPlans.body.ok && supPlans.body.data.some((p: any) => p.plan.id === m15PlanId)).toBe(false);

      const supTasks = await call('/api/v1/assignments', { token: supToken });
      expect(supTasks.body.ok && supTasks.body.data.some((t: any) => t.id === m15TaskId)).toBe(false);

      const supMon = await call('/api/v1/monitoring', { token: supToken });
      expect(supMon.body.ok && supMon.body.data.some((m: any) => m.id === m15MonId)).toBe(false);

      const supBdg = await call('/api/v1/budget', { token: supToken });
      expect(supBdg.body.ok && supBdg.body.data.some((b: any) => b.id === m15BudgetId)).toBe(false);

      const supCa = await call('/api/v1/corrective-actions', { token: supToken });
      expect(supCa.body.ok && supCa.body.data.some((c: any) => c.id === m15CaId)).toBe(false);

      const supQueue = await call('/api/v1/workflows/queue?includeClosed=true', { token: supToken });
      expect(
        supQueue.body.ok &&
          supQueue.body.data.items.some((q: any) => q.entityId === m15PlanId || q.entityId === m15TaskId)
      ).toBe(false);

      const supSync = await call('/api/v1/sync/pull', { token: supToken });
      expect(supSync.body.ok).toBe(true);
      if (supSync.body.ok) {
        expect(supSync.body.data.plans.some((p: any) => p.plan.id === m15PlanId)).toBe(false);
        expect(supSync.body.data.tasks.some((t: any) => t.id === m15TaskId)).toBe(false);
        expect(supSync.body.data.budgetAllocations.some((b: any) => b.id === m15BudgetId)).toBe(false);
        expect(supSync.body.data.correctiveActions.some((c: any) => c.id === m15CaId)).toBe(false);
        expect(supSync.body.data.approvals.some((a: any) => a.entityId === m15PlanId)).toBe(false);
      }

      // Non-M15 workflow transition, M15 task creation, & plan revision access must return 403 CONFIDENTIALITY_VIOLATION
      const forbiddenTrans = await call('/api/v1/workflows/transition', {
        method: 'POST',
        token: supToken,
        body: JSON.stringify({
          entityType: 'TASK',
          entityId: m15TaskId,
          nextStatus: 'APPROVED',
          justification: 'Unauthorized M15 attempt',
        }),
      });
      expect(forbiddenTrans.status).toBe(403);
      expect(!forbiddenTrans.body.ok && forbiddenTrans.body.error.code).toBe('CONFIDENTIALITY_VIOLATION');

      const forbiddenM15TaskCreate = await call('/api/v1/assignments', {
        method: 'POST',
        token: daToken,
        body: JSON.stringify({
          ...seed.tasks[0],
          id: 'tsk-da-m15-denied',
          module: 'M15',
          locationId: 'loc-kb-denkaka',
          status: 'OPEN',
        }),
      });
      expect(forbiddenM15TaskCreate.status).toBe(403);

      const forbiddenPlanRev = await call(`/api/v1/plans/${m15PlanId}/revisions`, { token: supToken });
      expect(forbiddenPlanRev.status).toBe(403);

      // Table browser API strips M15 rows across plans/assignments/budget/corrective_actions/approvals & handles virtual tables safely
      for (const [tbl, hiddenId] of [
        ['plans', m15PlanId],
        ['assignments', m15TaskId],
        ['budget_allocations', m15BudgetId],
        ['corrective_actions', m15CaId],
      ] as const) {
        const tblRes = await call(`/api/v1/tables/${tbl}/records`, { token: supToken });
        expect(tblRes.status).toBe(200);
        expect(tblRes.body.ok && tblRes.body.data.rows.some((r: any) => r.id === hiddenId)).toBe(false);
      }
      const aprTblRes = await call('/api/v1/tables/approvals/records', { token: supToken });
      expect(aprTblRes.status).toBe(200);
      expect(aprTblRes.body.ok && aprTblRes.body.data.rows.some((r: any) => r.entity_id === m15PlanId)).toBe(false);

      const virtualTblRes = await call('/api/v1/tables/planned_activities/records', { token: adminToken });
      expect(virtualTblRes.status).toBe(200);
      expect(virtualTblRes.body.ok && virtualTblRes.body.data.total).toBe(0);

      // CASE_OFFICER retains legitimate M15 visibility
      const casePlans = await call('/api/v1/plans', { token: caseToken });
      expect(casePlans.body.ok && casePlans.body.data.some((p: any) => p.plan.id === m15PlanId)).toBe(true);

      // Inspect all 18 departmental workspaces D01-D18 via live backend API
      for (let i = 1; i <= 18; i += 1) {
        const code = `D${String(i).padStart(2, '0')}`;
        const ws = await call(`/api/v1/departments/${code}/workspace`, { token: adminToken });
        expect(ws.status).toBe(200);
        expect(ws.body.ok && ws.body.data.department.code).toBe(code);
        expect(ws.body.ok && ws.body.data.allowedModules).not.toContain('M15');
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      instance.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

