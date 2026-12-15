import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../data/seedData';
import { I18nProvider } from '../i18n';
import { canMutateTaskRecord, canTransitionTask } from '../lib/permissions';
import { OperationsBoardPage } from '../components/operations/OperationsBoardPage';
import { TaskDetailDrawer } from '../components/operations/TaskDetailDrawer';
import { PlanningManagementWorkspace } from '../components/PlanningManagementWorkspace';
import type { DocumentRecord, TaskRecord } from '../types/bqqu';

const noopAsync = async () => ({ ok: true as const });

describe('Phase 3 — Operations Board & Task Detail Drawer', () => {
  it('renders 6 distinct WF-04 Kanban lanes with Task IDs, locations, and keeps APPROVED strictly separate from COMPLETED', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    const tasks: TaskRecord[] = [
      { ...state.tasks[0], id: 'tsk-lane-open', title: 'Lane Open Task', status: 'OPEN', module: 'M01' },
      { ...state.tasks[0], id: 'tsk-lane-prog', title: 'Lane Progress Task', status: 'IN_PROGRESS', module: 'M01' },
      { ...state.tasks[0], id: 'tsk-lane-ret', title: 'Lane Returned Task', status: 'RETURNED', returnReason: 'Need GPS proof', module: 'M01' },
      { ...state.tasks[0], id: 'tsk-lane-sub', title: 'Lane Review Task', status: 'SUBMITTED', module: 'M01' },
      { ...state.tasks[0], id: 'tsk-lane-app', title: 'Lane Approved Ready Task', status: 'APPROVED', module: 'M01' },
      { ...state.tasks[0], id: 'tsk-lane-cmp', title: 'Lane Completed Task', status: 'COMPLETED', completionPct: 100, module: 'M01' },
    ];

    const html = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: supervisor,
        scopedTasks: tasks,
        scopedPlannedActivities: state.plannedActivities,
        viewMode: 'board',
        onChangeViewMode: () => {},
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: () => {},
        onSaveTask: noopAsync,
      })
    );

    expect(html).toContain('operations-kanban-board');
    expect(html).toContain('Planned');
    expect(html).toContain('In Progress');
    expect(html).toContain('Returned');
    expect(html).toContain('Needs Review');
    expect(html).toContain('Approved (Ready to Close)');
    expect(html).toContain('Completed');

    // Task IDs displayed explicitly on Kanban cards
    expect(html).toContain('tsk-lane-open');
    expect(html).toContain('tsk-lane-app');

    // Completion Rate reflects strictly 1 of 6 (17%), never 2 of 6
    expect(html).toContain('1 of 6 completed · 1 approved (pending closeout)');
    expect(html).toContain('17%');
  });

  it('displays honest "—" completion rate when scopedTasks is empty and isolates M15 tasks from non-M15 users', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const caseOfficer = state.users.find((u) => u.roleCode === 'CASE_OFFICER')!;

    const m15Task: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-m15-secret',
      title: 'Confidential Safeguard Field Visit',
      module: 'M15',
      status: 'OPEN',
    };

    const supervisorHtml = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: supervisor,
        scopedTasks: [m15Task],
        scopedPlannedActivities: [],
        viewMode: 'board',
        onChangeViewMode: () => {},
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: () => {},
        onSaveTask: noopAsync,
      })
    );
    expect(supervisorHtml).not.toContain('Confidential Safeguard Field Visit');
    expect(supervisorHtml).toContain('0 of 0 completed');
    expect(supervisorHtml).toContain('—');

    const caseOfficerHtml = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: caseOfficer,
        scopedTasks: [m15Task],
        scopedPlannedActivities: [],
        viewMode: 'board',
        onChangeViewMode: () => {},
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: () => {},
        onSaveTask: noopAsync,
      })
    );
    expect(caseOfficerHtml).toContain('Confidential Safeguard Field Visit');
  });

  it('renders interactive Monthly Calendar grid and Timeline schedule deadline tracks', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    const scheduledTasks: TaskRecord[] = [
      {
        ...state.tasks[0],
        id: 'tsk-cal-1',
        title: 'Irrigated Wheat Canal Check',
        dueDate: '2026-12-14',
        status: 'IN_PROGRESS',
        completionPct: 45,
      },
      {
        ...state.tasks[0],
        id: 'tsk-cal-unsched',
        title: 'Seed Reserve Contingency Prep',
        dueDate: '',
        status: 'OPEN',
        completionPct: 0,
      },
    ];

    const calendarHtml = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: supervisor,
        scopedTasks: scheduledTasks,
        scopedPlannedActivities: state.plannedActivities,
        viewMode: 'calendar',
        onChangeViewMode: () => {},
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: () => {},
        onSaveTask: noopAsync,
      })
    );

    expect(calendarHtml).toContain('operations-calendar-view');
    expect(calendarHtml).toContain('Operations Schedule Calendar — December 2026');
    expect(calendarHtml).toContain('tsk-cal-1');
    expect(calendarHtml).toContain('Irrigated Wheat Canal Check');
    expect(calendarHtml).toContain('Other Months &amp; Unscheduled Tasks');
    expect(calendarHtml).toContain('tsk-cal-unsched');

    const timelineHtml = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: supervisor,
        scopedTasks: scheduledTasks,
        scopedPlannedActivities: state.plannedActivities,
        viewMode: 'timeline',
        onChangeViewMode: () => {},
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: () => {},
        onSaveTask: noopAsync,
      })
    );

    expect(timelineHtml).toContain('operations-timeline-view');
    expect(timelineHtml).toContain('Operational Task Schedule &amp; Deadline Tracks');
    expect(timelineHtml).toContain('Due 2026-12-14 · 45%');
  });

  it('supports location, reporting-period, and department context filtering plus deep-link initialTaskId auto-open', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const targetLoc = state.locations.find((l) => l.level === 'WOREDA') || state.locations[0];
    const otherLoc = state.locations.find((l) => l.id !== targetLoc.id && l.level === 'ZONE') || state.locations[0];

    const matchingTask: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-ctx-match',
      title: 'Scoped Q4 Irrigation Audit',
      module: 'M05',
      locationId: targetLoc.id,
      dueDate: '2026-11-18',
      status: 'OPEN',
    };
    const outsidePeriodTask: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-ctx-q1',
      title: 'Early Q1 Baseline Survey',
      module: 'M05',
      locationId: targetLoc.id,
      dueDate: '2026-02-10',
      status: 'OPEN',
    };
    const outsideLocTask: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-ctx-other-loc',
      title: 'Other Jurisdiction Check',
      module: 'M05',
      locationId: otherLoc.id,
      dueDate: '2026-11-20',
      status: 'OPEN',
    };

    const html = renderToStaticMarkup(
      React.createElement(OperationsBoardPage, {
        state,
        currentUser: supervisor,
        scopedTasks: [matchingTask, outsidePeriodTask, outsideLocTask],
        scopedPlannedActivities: [],
        viewMode: 'board',
        onChangeViewMode: () => {},
        workQueueFilter: 'ALL',
        onChangeWorkQueueFilter: () => {},
        initialDepartmentCode: 'D03',
        initialLocationId: targetLoc.id,
        initialPeriod: '2026-Q4',
        initialTaskId: 'tsk-ctx-match',
        onSaveTask: noopAsync,
        onNavigate: () => {},
      })
    );

    expect(html).toContain('Scoped Q4 Irrigation Audit');
    expect(html).toContain('D03 Command Center');
    expect(html).not.toContain('Early Q1 Baseline Survey');
    // initialTaskId opens TaskDetailDrawer immediately
    expect(html).toContain('task-accountability-panel');
    expect(html).toContain('Location &amp; Evidence Center');
  });

  it('renders TaskDetailDrawer with Accountability panel, full location path, SoD guard, linked SHA-256 evidence, and audit timeline', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const officer = state.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;

    const selfSubmittedTask: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-sod-self',
      title: 'Soil Conservation Check',
      status: 'SUBMITTED',
      createdByUserId: supervisor.id,
      assigneeUserId: officer.id,
      supportingDocIds: ['doc-task-tsk-sod-self'],
    };

    const evidenceDoc: DocumentRecord = {
      ...state.documents[0],
      id: 'doc-task-tsk-sod-self',
      docCode: 'EVD-SOD1',
      title: 'Field Evidence — Soil Conservation Check',
      linkedRecordId: 'tsk-sod-self',
      module: 'M01',
      confidentiality: 'PUBLIC_INTERNAL',
      attachments: [
        {
          id: 'att-evd-1',
          docId: 'doc-task-tsk-sod-self',
          fileName: 'terrace-photo.png',
          mimeType: 'image/png',
          sizeBytes: 24576,
          checksum: 'abcdef1234567890abcdef1234567890',
          confidential: false,
          source: 'UPLOAD',
          addedAt: Date.now(),
          addedByUserId: supervisor.id,
        },
      ],
    };

    const enrichedState = {
      ...state,
      documents: [evidenceDoc, ...state.documents],
    };

    // SoD check: creator cannot approve own submitted task, and direct OPEN -> COMPLETED skip is rejected
    expect(canTransitionTask(supervisor, selfSubmittedTask, 'APPROVED').allowed).toBe(false);
    expect(
      canTransitionTask(supervisor, { ...selfSubmittedTask, status: 'OPEN' }, 'COMPLETED').allowed
    ).toBe(false);
    expect(
      canMutateTaskRecord(
        { ...officer, readOnlyMode: true },
        selfSubmittedTask,
        false,
        selfSubmittedTask,
        state.locations,
        false
      ).allowed
    ).toBe(false);

    const drawerHtml = renderToStaticMarkup(
      React.createElement(TaskDetailDrawer, {
        task: selfSubmittedTask,
        open: true,
        onClose: () => {},
        state: enrichedState,
        currentUser: supervisor,
        onSaveTask: noopAsync,
        onSaveDocument: noopAsync,
        onNavigate: () => {},
      })
    );

    expect(drawerHtml).toContain('tsk-sod-self');
    expect(drawerHtml).toContain('Jurisdiction Path:');
    expect(drawerHtml).toContain('task-accountability-panel');
    expect(drawerHtml).toContain('Assignment &amp; Accountability');
    expect(drawerHtml).toContain('Save Accountability &amp; Deadline');
    expect(drawerHtml).toContain('Segregation of Duties');
    expect(drawerHtml).toContain('terrace-photo.png');
    expect(drawerHtml).toContain('abcdef1234567890');
    expect(drawerHtml).toContain('Return Reason (required, min 4 chars for Return)');
    expect(drawerHtml).toContain('Task Audit Timeline');
  });

  it('restricts task ownership reassignment controls for non-supervisor non-creator officers', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const officer = state.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;

    const supervisorCreatedTask: TaskRecord = {
      ...state.tasks[0],
      id: 'tsk-owned-sup',
      title: 'Regional Verification Spot Check',
      createdByUserId: supervisor.id,
      assigneeUserId: officer.id,
      status: 'IN_PROGRESS',
    };

    const officerDrawerHtml = renderToStaticMarkup(
      React.createElement(TaskDetailDrawer, {
        task: supervisorCreatedTask,
        open: true,
        onClose: () => {},
        state,
        currentUser: officer,
        onSaveTask: noopAsync,
      })
    );

    expect(officerDrawerHtml).toContain('Reassignment requires supervisor/planner authority or task creator privilege.');
    expect(officerDrawerHtml).not.toContain('Save Accountability &amp; Deadline');
  });

  it('defaults PlanningManagementWorkspace to Operations Kanban Board when routeMode is "tasks"', () => {
    const state = createInitialSeedState();
    const supervisor = state.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    const tasksModeHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: () => {},
        children: React.createElement(PlanningManagementWorkspace, {
          state,
          currentUser: supervisor,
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

    expect(tasksModeHtml).toContain('operations-kanban-board');
    expect(tasksModeHtml).toContain('Operations Execution Progress');
    expect(tasksModeHtml).toContain('Overdue');
    expect(tasksModeHtml).toContain('Returned');
  });
});
