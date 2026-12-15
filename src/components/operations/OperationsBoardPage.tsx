import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Filter,
  MapPin,
  Paperclip,
  RotateCcw,
  Search,
  User,
} from 'lucide-react';
import {
  APPROVED_DEPARTMENTS_18,
  DEPARTMENT_MODULE_RELATIONS,
} from '../../data/approvedBaseline/referenceRegisters';
import { getLocationPath } from '../../lib/locationHierarchy';
import type { NavigationPrefillContext } from '../../lib/navigation';
import { canTransitionTask, getRoleProfile, isReadOnlyAccount } from '../../lib/permissions';
import { MODULE_METADATA } from '../../lib/validation';
import type {
  CentralAppState,
  DocumentAttachmentMeta,
  DocumentRecord,
  ModuleCode,
  PlannedActivity,
  RouteKey,
  SaveOperationResult,
  TaskRecord,
  UserAccount,
} from '../../types/bqqu';
import {
  Button,
  EmptyState,
  StandardInput,
  StandardSelect,
  StatusBadge,
} from '../ui';
import { TaskDetailDrawer } from './TaskDetailDrawer';

export type WorkQueueFilterKey =
  | 'ALL'
  | 'MY_TASKS'
  | 'ASSIGNED'
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'RETURNED'
  | 'APPROVED'
  | 'COMPLETED'
  | 'OVERDUE'
  | 'DUE_SOON';

export type OperationsViewMode = 'list' | 'board' | 'calendar' | 'timeline';

export interface OperationsBoardPageProps {
  state: CentralAppState;
  currentUser: UserAccount;
  scopedTasks: TaskRecord[];
  scopedPlannedActivities: PlannedActivity[];
  viewMode: OperationsViewMode;
  onChangeViewMode: (mode: OperationsViewMode) => void;
  workQueueFilter: WorkQueueFilterKey;
  onChangeWorkQueueFilter: (filter: WorkQueueFilterKey) => void;
  initialDepartmentCode?: string;
  initialLocationId?: string;
  initialPeriod?: string;
  initialTaskId?: string;
  onSaveTask: (task: TaskRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onSaveDocument?: (doc: DocumentRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onAttachmentSaved?: (
    doc: DocumentRecord,
    meta: DocumentAttachmentMeta
  ) => Promise<SaveOperationResult> | void;
  onFeedback?: (fb: { type: 'ok' | 'err'; text: string }) => void;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
}

const BOARD_LANES: Array<{
  status: TaskRecord['status'];
  label: string;
  accentClass: string;
}> = [
  { status: 'OPEN', label: 'Planned', accentClass: 'border-t-slate-400' },
  { status: 'IN_PROGRESS', label: 'In Progress', accentClass: 'border-t-sky-600' },
  { status: 'RETURNED', label: 'Returned', accentClass: 'border-t-amber-600' },
  { status: 'SUBMITTED', label: 'Needs Review', accentClass: 'border-t-indigo-600' },
  { status: 'APPROVED', label: 'Approved (Ready to Close)', accentClass: 'border-t-emerald-600' },
  { status: 'COMPLETED', label: 'Completed', accentClass: 'border-t-[#15803D]' },
];

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function taskMatchesPeriodFilter(
  task: TaskRecord,
  periodFilter: string,
  state: CentralAppState
): boolean {
  if (!periodFilter || periodFilter === 'ALL') return true;
  const due = (task.dueDate || '').slice(0, 10);
  if (task.parentPlanId) {
    const monthly = state.monthlyPlans.find((m) => m.id === task.parentPlanId);
    if (monthly && (monthly.monthLabel === periodFilter || monthly.monthLabel.startsWith(periodFilter.slice(0, 4)))) {
      if (periodFilter.length === 4 || monthly.monthLabel === periodFilter) return true;
    }
    const quarterly = state.quarterlyPlans.find((q) => q.id === task.parentPlanId);
    if (quarterly && `${quarterly.fiscalYearLabel}-${quarterly.quarter}` === periodFilter) {
      return true;
    }
    const annual = state.annualPlans.find((a) => a.id === task.parentPlanId);
    if (annual && annual.fiscalYearLabel === periodFilter) return true;
  }
  const quarterMatch = /^(\d{4})-Q([1-4])$/.exec(periodFilter);
  if (quarterMatch) {
    if (!due) return true;
    const yr = quarterMatch[1];
    const q = Number(quarterMatch[2]);
    if (!due.startsWith(yr)) return false;
    const mo = Number(due.slice(5, 7));
    const qStart = (q - 1) * 3 + 1;
    return mo >= qStart && mo <= qStart + 2;
  }
  if (/^\d{4}-\d{2}$/.test(periodFilter)) {
    return due.startsWith(periodFilter);
  }
  if (/^\d{4}$/.test(periodFilter)) {
    return due.startsWith(periodFilter);
  }
  return due.includes(periodFilter);
}

function resolveDefaultCalendarMonth(tasks: TaskRecord[]): { year: number; month: number } {
  const dated = tasks
    .map((t) => t.dueDate)
    .filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)))
    .sort();
  const seedDate = dated[0] || new Date().toISOString().slice(0, 10);
  const yr = Number(seedDate.slice(0, 4)) || 2026;
  const mo = (Number(seedDate.slice(5, 7)) || 12) - 1;
  return { year: yr, month: mo };
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const dt = new Date(Date.UTC(year, month + delta, 1));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() };
}

export const OperationsBoardPage: React.FC<OperationsBoardPageProps> = ({
  state,
  currentUser,
  scopedTasks,
  scopedPlannedActivities,
  viewMode,
  onChangeViewMode,
  workQueueFilter,
  onChangeWorkQueueFilter,
  initialDepartmentCode = 'ALL',
  initialLocationId = 'ALL',
  initialPeriod = 'ALL',
  initialTaskId,
  onSaveTask,
  onSaveDocument,
  onAttachmentSaved,
  onFeedback,
  onNavigate,
}) => {
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const isReadOnly = isReadOnlyAccount(currentUser);

  const [deptFilter, setDeptFilter] = useState<string>(initialDepartmentCode || 'ALL');
  const [locationFilter, setLocationFilter] = useState<string>(initialLocationId || 'ALL');
  const [periodFilter, setPeriodFilter] = useState<string>(initialPeriod || 'ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [horizonFilter, setHorizonFilter] = useState<'ALL' | TaskRecord['horizon']>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TaskRecord['priority']>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(initialTaskId || null);

  const [calendarCursor, setCalendarCursor] = useState<{ year: number; month: number }>(() =>
    resolveDefaultCalendarMonth(scopedTasks)
  );

  const [taskReturnReasons, setTaskReturnReasons] = useState<Record<string, string>>({});
  const [taskProgressEdits, setTaskProgressEdits] = useState<Record<string, number>>({});

  useEffect(() => {
    if (initialDepartmentCode) {
      setDeptFilter(initialDepartmentCode);
    }
  }, [initialDepartmentCode]);

  useEffect(() => {
    if (initialLocationId) {
      setLocationFilter(initialLocationId);
    }
  }, [initialLocationId]);

  useEffect(() => {
    if (initialPeriod) {
      setPeriodFilter(initialPeriod);
    }
  }, [initialPeriod]);

  useEffect(() => {
    if (initialTaskId) {
      setSelectedTaskId(initialTaskId);
    }
  }, [initialTaskId]);

  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const leadDays = Math.max(1, Number(state.preferences?.reminderLeadDays ?? 3));

  const isOverdue = (tk: TaskRecord): boolean =>
    tk.status !== 'COMPLETED' &&
    tk.status !== 'APPROVED' &&
    Boolean(tk.dueDate) &&
    tk.dueDate < todayIso;

  const isDueSoon = (tk: TaskRecord): boolean => {
    if (tk.status === 'COMPLETED' || tk.status === 'APPROVED' || !tk.dueDate) return false;
    const dMs = Date.parse(`${tk.dueDate.slice(0, 10)}T00:00:00Z`);
    const diff = Math.round((dMs - todayMs) / 86400000);
    return diff >= 0 && diff <= leadDays;
  };

  const deadlineDeltaDays = (dueDate?: string): number | null => {
    if (!dueDate || !/^\d{4}-\d{2}-\d{2}/.test(dueDate)) return null;
    const dMs = Date.parse(`${dueDate.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(dMs)) return null;
    return Math.round((dMs - todayMs) / 86400000);
  };

  // M15 isolation + attribute filters (department, location subtree, reporting period, assignee, horizon, priority, search)
  const visibleTasks = useMemo(() => {
    const allowedModulesForDept =
      deptFilter !== 'ALL'
        ? new Set<ModuleCode>(
            (DEPARTMENT_MODULE_RELATIONS[deptFilter] || []).filter((m) => m !== 'M15')
          )
        : null;
    const q = searchQuery.trim().toLowerCase();

    return scopedTasks.filter((t) => {
      if (t.module === 'M15' && !roleProfile.canAccessM15Confidential) return false;
      if (allowedModulesForDept && !allowedModulesForDept.has(t.module)) return false;
      if (locationFilter !== 'ALL') {
        const path = getLocationPath(t.locationId, state.locations);
        const matchesLoc = t.locationId === locationFilter || path.some((u) => u.id === locationFilter);
        if (!matchesLoc) return false;
      }
      if (!taskMatchesPeriodFilter(t, periodFilter, state)) return false;
      if (assigneeFilter !== 'ALL' && t.assigneeUserId !== assigneeFilter) return false;
      if (horizonFilter !== 'ALL' && t.horizon !== horizonFilter) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (q) {
        const assigneeName = userMap.get(t.assigneeUserId)?.name || '';
        const locName = locMap.get(t.locationId)?.name || '';
        const haystack = `${t.id} ${t.title} ${t.description} ${t.module} ${t.activityCategory || ''} ${t.assignedTeam || ''} ${assigneeName} ${locName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedTasks,
    roleProfile.canAccessM15Confidential,
    deptFilter,
    locationFilter,
    periodFilter,
    assigneeFilter,
    horizonFilter,
    priorityFilter,
    searchQuery,
    userMap,
    locMap,
    state,
  ]);

  const workQueueOptions: Array<{ id: WorkQueueFilterKey; label: string; count: number }> = [
    { id: 'ALL', label: 'All Tasks', count: visibleTasks.length },
    {
      id: 'MY_TASKS',
      label: 'My Tasks',
      count: visibleTasks.filter((t) => t.assigneeUserId === currentUser.id).length,
    },
    {
      id: 'ASSIGNED',
      label: 'Assigned',
      count: visibleTasks.filter((t) => Boolean(t.assigneeUserId)).length,
    },
    { id: 'OPEN', label: 'Open', count: visibleTasks.filter((t) => t.status === 'OPEN').length },
    {
      id: 'IN_PROGRESS',
      label: 'In Progress',
      count: visibleTasks.filter((t) => t.status === 'IN_PROGRESS').length,
    },
    {
      id: 'RETURNED',
      label: 'Returned',
      count: visibleTasks.filter((t) => t.status === 'RETURNED').length,
    },
    {
      id: 'APPROVED',
      label: 'Approved',
      count: visibleTasks.filter((t) => t.status === 'APPROVED').length,
    },
    {
      id: 'COMPLETED',
      label: 'Completed',
      count: visibleTasks.filter((t) => t.status === 'COMPLETED').length,
    },
    { id: 'OVERDUE', label: 'Overdue', count: visibleTasks.filter(isOverdue).length },
    { id: 'DUE_SOON', label: 'Due Soon', count: visibleTasks.filter(isDueSoon).length },
  ];

  const queueTasks = useMemo(() => {
    return visibleTasks.filter((t) => {
      if (workQueueFilter === 'MY_TASKS') return t.assigneeUserId === currentUser.id;
      if (workQueueFilter === 'ASSIGNED') return Boolean(t.assigneeUserId);
      if (workQueueFilter === 'OPEN') return t.status === 'OPEN';
      if (workQueueFilter === 'IN_PROGRESS') return t.status === 'IN_PROGRESS';
      if (workQueueFilter === 'RETURNED') return t.status === 'RETURNED';
      if (workQueueFilter === 'APPROVED') return t.status === 'APPROVED';
      if (workQueueFilter === 'COMPLETED') return t.status === 'COMPLETED';
      if (workQueueFilter === 'OVERDUE') return isOverdue(t);
      if (workQueueFilter === 'DUE_SOON') return isDueSoon(t);
      return true;
    });
  }, [visibleTasks, workQueueFilter, currentUser.id]);

  // Summary Metrics (never fold APPROVED into COMPLETED; '—' if total === 0)
  const totalCount = visibleTasks.length;
  const openCount = visibleTasks.filter((t) => t.status === 'OPEN' || t.status === 'RETURNED').length;
  const inProgressCount = visibleTasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const needsReviewCount = visibleTasks.filter((t) => t.status === 'SUBMITTED').length;
  const approvedCount = visibleTasks.filter((t) => t.status === 'APPROVED').length;
  const completedCount = visibleTasks.filter((t) => t.status === 'COMPLETED').length;
  const overdueCount = visibleTasks.filter(isOverdue).length;
  const completionRateLabel =
    totalCount > 0 ? `${Math.round((completedCount / totalCount) * 100)}%` : '—';

  const selectedTask = useMemo(() => {
    if (!selectedTaskId) return null;
    const match =
      visibleTasks.find((t) => t.id === selectedTaskId) ||
      scopedTasks.find((t) => t.id === selectedTaskId) ||
      null;
    if (match && match.module === 'M15' && !roleProfile.canAccessM15Confidential) {
      return null;
    }
    return match;
  }, [visibleTasks, scopedTasks, selectedTaskId, roleProfile.canAccessM15Confidential]);

  const availableLocations = useMemo(() => {
    const taskLocIds = new Set(scopedTasks.map((t) => t.locationId));
    return state.locations
      .filter((l) => l.level === 'REGION' || l.level === 'ZONE' || l.level === 'WOREDA' || taskLocIds.has(l.id))
      .slice(0, 120);
  }, [state.locations, scopedTasks]);

  const availablePeriods = useMemo(() => {
    const periods = new Set<string>();
    if (state.config.activeReportingPeriod) periods.add(state.config.activeReportingPeriod);
    for (const rp of state.reportingPeriods || []) {
      periods.add(rp.periodCode);
    }
    if (initialPeriod && initialPeriod !== 'ALL') periods.add(initialPeriod);
    return Array.from(periods);
  }, [state.config.activeReportingPeriod, state.reportingPeriods, initialPeriod]);

  const persistTaskTransition = async (updatedTask: TaskRecord, label: string) => {
    const saveRes = await onSaveTask(updatedTask, false);
    if (saveRes && saveRes.ok === false) {
      onFeedback?.({
        type: 'err',
        text: saveRes.error || 'Offline persistence failed. Task update was not saved.',
      });
      return;
    }
    onFeedback?.({ type: 'ok', text: label });
  };

  const countEvidenceDocsForTask = (task: TaskRecord): number => {
    const ids = new Set(task.supportingDocIds || []);
    for (const d of state.documents) {
      if (d.linkedRecordId === task.id) ids.add(d.id);
    }
    return ids.size;
  };

  const hasActiveFilter =
    deptFilter !== 'ALL' ||
    locationFilter !== 'ALL' ||
    periodFilter !== 'ALL' ||
    assigneeFilter !== 'ALL' ||
    horizonFilter !== 'ALL' ||
    priorityFilter !== 'ALL' ||
    Boolean(searchQuery.trim());

  const resetAllFilters = () => {
    setDeptFilter('ALL');
    setLocationFilter('ALL');
    setPeriodFilter('ALL');
    setAssigneeFilter('ALL');
    setHorizonFilter('ALL');
    setPriorityFilter('ALL');
    setSearchQuery('');
    onChangeWorkQueueFilter('ALL');
  };

  // Monthly calendar grid computation
  const calendarModel = useMemo(() => {
    const { year, month } = calendarCursor;
    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
    const firstDayUtc = new Date(Date.UTC(year, month, 1));
    // Convert JS getUTCDay() (0=Sun..6=Sat) to Mon=0..Sun=6
    const startWeekday = (firstDayUtc.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    const tasksByIso = new Map<string, TaskRecord[]>();
    const otherOrUnscheduled: TaskRecord[] = [];
    for (const t of queueTasks) {
      const iso = (t.dueDate || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && iso.startsWith(monthPrefix)) {
        const list = tasksByIso.get(iso) || [];
        list.push(t);
        tasksByIso.set(iso, list);
      } else {
        otherOrUnscheduled.push(t);
      }
    }

    const cells: Array<{ day: number | null; iso?: string; tasks: TaskRecord[] }> = [];
    for (let i = 0; i < startWeekday; i += 1) {
      cells.push({ day: null, tasks: [] });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = `${monthPrefix}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso, tasks: tasksByIso.get(iso) || [] });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, tasks: [] });
    }

    return {
      monthLabel: `${MONTH_NAMES[month]} ${year}`,
      monthPrefix,
      cells,
      otherOrUnscheduled,
      scheduledCountThisMonth: queueTasks.length - otherOrUnscheduled.length,
    };
  }, [calendarCursor, queueTasks]);

  return (
    <div className="space-y-4">
      {/* Plan Progress & Operational Summary Bar (aligned with 02_Operations_Board_Approved.png) */}
      <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#0F2942]">Operations Execution Progress</span>
            <span className="text-slate-600 font-mono">
              {completedCount} of {totalCount} completed · {approvedCount} approved (pending closeout)
            </span>
          </div>
          <span className="font-mono text-sm font-bold tabular-nums text-[#15803D]">
            {completionRateLabel}
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full bg-[#15803D] transition-all"
            style={{
              width: totalCount > 0 ? `${Math.round((completedCount / totalCount) * 100)}%` : '0%',
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-slate-500">Open / Returned</div>
            <div className="font-mono text-lg font-bold tabular-nums text-[#0F2942]">{openCount}</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-slate-500">In Progress</div>
            <div className="font-mono text-lg font-bold tabular-nums text-sky-700">
              {inProgressCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-slate-500">Needs Review</div>
            <div className="font-mono text-lg font-bold tabular-nums text-indigo-700">
              {needsReviewCount}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-3 py-2">
            <div className="text-[11px] text-emerald-800">Approved (Ready)</div>
            <div className="font-mono text-lg font-bold tabular-nums text-[#15803D]">
              {approvedCount}
            </div>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/40 px-3 py-2">
            <div className="text-[11px] text-rose-800">Overdue</div>
            <div className="font-mono text-lg font-bold tabular-nums text-rose-700">
              {overdueCount}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-slate-500">Completion Rate</div>
            <div className="font-mono text-lg font-bold tabular-nums text-[#15803D]">
              {completionRateLabel}
            </div>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <Filter className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
            <span>Board &amp; Queue Filters</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && deptFilter !== 'ALL' && (
              <Button
                variant="outline"
                size="sm"
                icon={<ArrowUpRight className="h-3.5 w-3.5 text-[#15803D]" />}
                onClick={() =>
                  onNavigate('department', deptFilter, {
                    departmentCode: deptFilter,
                    locationId: locationFilter !== 'ALL' ? locationFilter : undefined,
                    reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                  })
                }
              >
                {deptFilter} Command Center
              </Button>
            )}
            {hasActiveFilter && (
              <Button variant="ghost" size="sm" onClick={resetAllFilters}>
                Reset Filters
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 text-xs">
          <div className="relative xl:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <StandardInput
              type="search"
              aria-label="Search operations tasks"
              placeholder="Search task ID, title, teams, locations..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>
          <StandardSelect
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
          >
            <option value="ALL">All Departments (D01–D18)</option>
            {APPROVED_DEPARTMENTS_18.map((d) => (
              <option key={d.code} value={d.code}>
                {d.code} — {d.name}
              </option>
            ))}
          </StandardSelect>
          <StandardSelect
            aria-label="Filter by location"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
          >
            <option value="ALL">All Jurisdictions</option>
            {availableLocations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} ({loc.level})
              </option>
            ))}
          </StandardSelect>
          <StandardSelect
            aria-label="Filter by reporting period"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
          >
            <option value="ALL">All Periods</option>
            {availablePeriods.map((p) => (
              <option key={p} value={p}>
                Period: {p}
              </option>
            ))}
          </StandardSelect>
          <StandardSelect
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
          >
            <option value="ALL">All Assignees</option>
            {state.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.roleCode})
              </option>
            ))}
          </StandardSelect>
          <div className="grid grid-cols-2 gap-2">
            <StandardSelect
              aria-label="Filter by horizon"
              value={horizonFilter}
              onChange={(e) => setHorizonFilter(e.target.value as 'ALL' | TaskRecord['horizon'])}
            >
              <option value="ALL">Horizons</option>
              <option value="DAILY">DAILY</option>
              <option value="WEEKLY">WEEKLY</option>
              <option value="MONTHLY">MONTHLY</option>
              <option value="QUARTERLY">QUARTERLY</option>
              <option value="ANNUAL">ANNUAL</option>
            </StandardSelect>
            <StandardSelect
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | TaskRecord['priority'])}
            >
              <option value="ALL">Priority</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </StandardSelect>
          </div>
        </div>
      </div>

      {/* Work Queue Filter Strip + Quick View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Work queue views">
          {workQueueOptions.map((opt) => (
            <Button
              key={opt.id}
              size="sm"
              variant={workQueueFilter === opt.id ? 'primary' : 'outline'}
              onClick={() => onChangeWorkQueueFilter(opt.id)}
            >
              {opt.label} ({opt.count})
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs" role="group" aria-label="Operations view mode switcher">
          {(['board', 'list', 'calendar', 'timeline'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeViewMode(mode)}
              className={`min-h-[36px] rounded-md px-2.5 py-1 font-semibold capitalize cursor-pointer transition-colors ${
                viewMode === mode
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* ================= BOARD VIEW (6 DISTINCT WF-04 LANES — NO DIRECT DRAG MUTATION) ================= */}
      {viewMode === 'board' && (
        <div
          className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 text-xs"
          data-testid="operations-kanban-board"
        >
          {BOARD_LANES.map((lane) => {
            const colTasks = queueTasks.filter((t) => t.status === lane.status);
            return (
              <section
                key={lane.status}
                aria-label={`${lane.label} column`}
                className={`rounded-xl border border-slate-200 border-t-4 ${lane.accentClass} bg-[#F8FAFC] p-3 flex flex-col gap-2.5 min-h-[260px]`}
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-[#0F2942] truncate">{lane.label}</span>
                  </div>
                  <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F2942]">
                    {colTasks.length}
                  </span>
                </div>

                {colTasks.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-white/60 px-2.5 py-6 text-center text-[11px] text-slate-400">
                    No tasks in {lane.label}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {colTasks.map((t) => {
                      const assignee = userMap.get(t.assigneeUserId);
                      const assigneeName = assignee?.name || t.assigneeUserId;
                      const locationName = locMap.get(t.locationId)?.name || t.locationId;
                      const pct = t.completionPct ?? (t.status === 'COMPLETED' ? 100 : 0);
                      const overdueFlag = isOverdue(t);
                      const dueSoonFlag = isDueSoon(t);
                      const evCount = countEvidenceDocsForTask(t);
                      const modLabel = MODULE_METADATA[t.module]?.name || t.module;

                      return (
                        <article
                          key={t.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs hover:border-[#15803D] transition-colors space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono font-semibold text-slate-600">
                              {t.id}
                            </span>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                t.priority === 'CRITICAL'
                                  ? 'bg-rose-100 text-rose-800'
                                  : t.priority === 'HIGH'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {t.priority}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedTaskId(t.id)}
                            className="block w-full text-left font-bold text-[#0F2942] hover:text-[#15803D] leading-snug cursor-pointer"
                          >
                            {t.title}
                          </button>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-mono font-semibold text-[#15803D]">
                              {t.module} · {modLabel}
                            </span>
                            {overdueFlag && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-800">
                                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                                OVERDUE
                              </span>
                            )}
                            {!overdueFlag && dueSoonFlag && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">
                                DUE SOON
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 text-[10px] text-slate-500">
                            <MapPin className="h-3 w-3 shrink-0 text-[#15803D]" aria-hidden="true" />
                            <span className="truncate">{locationName}</span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F2942] font-mono text-[9px] font-bold text-white">
                                {getInitials(assigneeName)}
                              </span>
                              <span className="truncate">{assigneeName}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[10px] text-slate-500">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {t.dueDate || '—'}
                            </span>
                          </div>

                          {/* Slim progress indicator */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Paperclip className="h-3 w-3" aria-hidden="true" />
                                {evCount} evidence
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-[#0F2942]">
                                {pct}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full ${
                                  t.status === 'COMPLETED'
                                    ? 'bg-[#15803D]'
                                    : t.status === 'RETURNED'
                                      ? 'bg-amber-600'
                                      : 'bg-[#0F2942]'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                              />
                            </div>
                          </div>

                          <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-slate-400">{t.horizon}</span>
                            <button
                              type="button"
                              onClick={() => setSelectedTaskId(t.id)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                            >
                              <Eye className="h-3 w-3 text-[#15803D]" aria-hidden="true" />
                              Details &amp; Evidence
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* ================= LIST VIEW (WITH INLINE PROGRESS + WF-04 + DRAWER) ================= */}
      {viewMode === 'list' && (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 text-xs">
          {queueTasks.map((task) => {
            const pctValue =
              taskProgressEdits[task.id] ??
              task.completionPct ??
              (task.status === 'COMPLETED' ? 100 : 0);
            const overdueFlag = isOverdue(task);
            const dueSoonFlag = isDueSoon(task);
            const evCount = countEvidenceDocsForTask(task);

            return (
              <div
                key={task.id}
                className="py-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      {task.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTaskId(task.id)}
                      className="text-left font-bold text-[#0F2942] hover:text-[#15803D] hover:underline cursor-pointer"
                    >
                      {task.title}
                    </button>
                    {overdueFlag && (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                        OVERDUE
                      </span>
                    )}
                    {!overdueFlag && dueSoonFlag && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        DUE SOON
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      <Paperclip className="h-2.5 w-2.5" aria-hidden="true" /> {evCount}
                    </span>
                  </div>
                  <div className="text-slate-500">{task.description}</div>
                  {task.status === 'RETURNED' && task.returnReason && (
                    <div className="rounded bg-amber-50 border border-amber-200 px-2 py-1 text-[11px] text-amber-900">
                      Return Reason: {task.returnReason}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500">
                    {task.horizon} · {task.module} ·{' '}
                    {locMap.get(task.locationId)?.name || task.locationId} · Assignee:{' '}
                    {userMap.get(task.assigneeUserId)?.name || task.assigneeUserId} · Due{' '}
                    <span className="font-mono">{task.dueDate || '—'}</span> · Priority{' '}
                    <strong>{task.priority}</strong>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <label className="text-[11px] text-slate-600 font-medium">
                      Progress (%):
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={isReadOnly || task.status === 'COMPLETED'}
                        value={pctValue}
                        onChange={(e) =>
                          setTaskProgressEdits((prev) => ({
                            ...prev,
                            [task.id]: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                        className="ml-1.5 w-16 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-xs"
                      />
                    </label>
                    {taskProgressEdits[task.id] !== undefined &&
                      taskProgressEdits[task.id] !== task.completionPct && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            persistTaskTransition(
                              { ...task, completionPct: pctValue, updatedAt: Date.now() },
                              `Updated task progress to ${pctValue}%.`
                            )
                          }
                        >
                          Save %
                        </Button>
                      )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <StatusBadge status={task.status} />
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Eye className="h-3.5 w-3.5" />}
                    onClick={() => setSelectedTaskId(task.id)}
                  >
                    Inspect
                  </Button>
                  {(task.status === 'OPEN' || task.status === 'RETURNED') && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isReadOnly}
                      icon={task.status === 'RETURNED' ? <RotateCcw className="h-3 w-3" /> : undefined}
                      onClick={() => {
                        const chk = canTransitionTask(currentUser, task, 'IN_PROGRESS');
                        if (!chk.allowed) {
                          onFeedback?.({ type: 'err', text: chk.reason || 'Transition blocked.' });
                          return;
                        }
                        persistTaskTransition(
                          {
                            ...task,
                            status: 'IN_PROGRESS',
                            completionPct: Math.max(pctValue, 25),
                            updatedAt: Date.now(),
                          },
                          task.status === 'RETURNED'
                            ? `Resubmitted task "${task.title}" to IN_PROGRESS.`
                            : `Started task "${task.title}".`
                        );
                      }}
                    >
                      {task.status === 'RETURNED' ? 'Resubmit' : 'Start'}
                    </Button>
                  )}
                  {(task.status === 'OPEN' || task.status === 'IN_PROGRESS') && (
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={isReadOnly}
                      onClick={() => {
                        const chk = canTransitionTask(currentUser, task, 'SUBMITTED');
                        if (!chk.allowed) {
                          onFeedback?.({ type: 'err', text: chk.reason || 'Transition blocked.' });
                          return;
                        }
                        persistTaskTransition(
                          {
                            ...task,
                            status: 'SUBMITTED',
                            completionPct: Math.max(pctValue, 90),
                            updatedAt: Date.now(),
                          },
                          `Submitted task "${task.title}" for supervisor review.`
                        );
                      }}
                    >
                      Submit
                    </Button>
                  )}
                  {task.status === 'SUBMITTED' && (
                    <>
                      <StandardInput
                        type="text"
                        placeholder="Return reason (min 4 chars)..."
                        value={taskReturnReasons[task.id] || ''}
                        onChange={(e) =>
                          setTaskReturnReasons((prev) => ({
                            ...prev,
                            [task.id]: e.target.value,
                          }))
                        }
                        className="w-40 text-xs"
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isReadOnly}
                        onClick={() => {
                          const chk = canTransitionTask(currentUser, task, 'APPROVED');
                          if (!chk.allowed) {
                            onFeedback?.({ type: 'err', text: chk.reason || 'Blocked' });
                            return;
                          }
                          persistTaskTransition(
                            {
                              ...task,
                              status: 'APPROVED',
                              approvedByUserId: currentUser.id,
                              updatedAt: Date.now(),
                            },
                            `Approved task "${task.title}" (ready for final closeout).`
                          );
                        }}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isReadOnly}
                        onClick={() => {
                          const reason = (taskReturnReasons[task.id] || '').trim();
                          if (reason.length < 4) {
                            onFeedback?.({
                              type: 'err',
                              text: 'Enter a return reason (at least 4 characters) before returning a submitted task.',
                            });
                            return;
                          }
                          const chk = canTransitionTask(currentUser, task, 'RETURNED');
                          if (!chk.allowed) {
                            onFeedback?.({ type: 'err', text: chk.reason || 'Blocked' });
                            return;
                          }
                          persistTaskTransition(
                            {
                              ...task,
                              status: 'RETURNED',
                              returnReason: reason,
                              updatedAt: Date.now(),
                            },
                            `Returned task "${task.title}" with reason.`
                          );
                        }}
                      >
                        Return
                      </Button>
                    </>
                  )}
                  {task.status === 'APPROVED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isReadOnly}
                      icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => {
                        const chk = canTransitionTask(currentUser, task, 'COMPLETED');
                        if (!chk.allowed) {
                          onFeedback?.({ type: 'err', text: chk.reason || 'Blocked' });
                          return;
                        }
                        persistTaskTransition(
                          {
                            ...task,
                            status: 'COMPLETED',
                            completionPct: 100,
                            updatedAt: Date.now(),
                          },
                          `Completed task "${task.title}".`
                        );
                      }}
                    >
                      Complete
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {queueTasks.length === 0 && (
            <div className="py-4">
              <EmptyState
                title="No Tasks in Selected Work Queue"
                description="Adjust queue filters above or create a daily or weekly field work task."
              />
            </div>
          )}
        </div>
      )}

      {/* ================= CALENDAR VIEW (MONTHLY MATRIX + AGENDA FALLBACK) ================= */}
      {viewMode === 'calendar' && (
        <div className="space-y-4 text-xs" data-testid="operations-calendar-view">
          {queueTasks.length === 0 ? (
            <EmptyState
              title="No Scheduled Tasks in Calendar"
              description="Try widening filters or switching back to All Tasks."
            />
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                    <span className="text-sm font-bold text-[#0F2942]">
                      Operations Schedule Calendar — {calendarModel.monthLabel}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      {calendarModel.scheduledCountThisMonth} due this month
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="Previous calendar month"
                      icon={<ChevronLeft className="h-3.5 w-3.5" />}
                      onClick={() =>
                        setCalendarCursor((prev) => shiftMonth(prev.year, prev.month, -1))
                      }
                    >
                      Prev
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCalendarCursor(resolveDefaultCalendarMonth(queueTasks))}
                    >
                      Active Month
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label="Next calendar month"
                      onClick={() =>
                        setCalendarCursor((prev) => shiftMonth(prev.year, prev.month, 1))
                      }
                    >
                      Next <ChevronRight className="inline h-3.5 w-3.5 ml-0.5" />
                    </Button>
                  </div>
                </div>

                {/* Desktop & Tablet 7-column Mon–Sun Grid */}
                <div className="hidden md:block">
                  <div className="grid grid-cols-7 gap-1 text-center font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 pb-1.5">
                    {WEEKDAY_LABELS.map((wd) => (
                      <div key={wd} className="py-1">
                        {wd}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarModel.cells.map((cell, idx) => {
                      const isTodayCell = cell.iso === todayIso;
                      return (
                        <div
                          key={cell.iso || `empty-${idx}`}
                          className={`min-h-[104px] rounded-lg border p-1.5 space-y-1 ${
                            cell.day === null
                              ? 'border-slate-100 bg-slate-50/40'
                              : isTodayCell
                                ? 'border-[#15803D] bg-emerald-50/30'
                                : 'border-slate-200 bg-[#F8FAFC]'
                          }`}
                        >
                          {cell.day !== null && (
                            <div className="flex items-center justify-between font-mono text-[10px]">
                              <span
                                className={`font-bold ${
                                  isTodayCell ? 'text-[#15803D]' : 'text-[#0F2942]'
                                }`}
                              >
                                {cell.day}
                              </span>
                              {cell.tasks.length > 0 && (
                                <span className="rounded bg-white px-1 text-[9px] font-semibold text-slate-500 border border-slate-200">
                                  {cell.tasks.length}
                                </span>
                              )}
                            </div>
                          )}
                          {cell.tasks.map((t) => {
                            const overdueFlag = isOverdue(t);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setSelectedTaskId(t.id)}
                                className={`block w-full rounded border px-1.5 py-1 text-left text-[10px] leading-tight cursor-pointer transition-colors ${
                                  overdueFlag
                                    ? 'border-rose-200 bg-rose-50 text-rose-900 hover:border-rose-400'
                                    : t.status === 'COMPLETED'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-400'
                                      : 'border-slate-200 bg-white text-[#0F2942] hover:border-[#15803D]'
                                }`}
                              >
                                <div className="font-mono text-[9px] font-semibold text-slate-500 truncate">
                                  {t.id} · {t.module}
                                </div>
                                <div className="font-semibold truncate">{t.title}</div>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Mobile Agenda Fallback (<768px) */}
                <div className="space-y-2 md:hidden">
                  {Array.from(new Set(queueTasks.map((t) => t.dueDate || 'Unscheduled')))
                    .sort()
                    .map((dateKey) => (
                      <div
                        key={dateKey}
                        className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-2"
                      >
                        <div className="font-mono font-bold text-[#0F2942] flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                          {dateKey}
                        </div>
                        {queueTasks
                          .filter((t) => (t.dueDate || 'Unscheduled') === dateKey)
                          .map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setSelectedTaskId(t.id)}
                              className="flex w-full items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 text-left"
                            >
                              <div className="min-w-0">
                                <div className="font-mono text-[10px] text-slate-500">
                                  {t.id} · {t.module}
                                </div>
                                <div className="font-semibold text-[#0F2942] truncate">{t.title}</div>
                              </div>
                              <StatusBadge status={t.status} />
                            </button>
                          ))}
                      </div>
                    ))}
                </div>
              </div>

              {calendarModel.otherOrUnscheduled.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                  <div className="font-bold text-[#0F2942]">
                    Other Months &amp; Unscheduled Tasks ({calendarModel.otherOrUnscheduled.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {calendarModel.otherOrUnscheduled.map((t) => (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono text-[10px] text-slate-500">{t.id}</span>
                          <button
                            type="button"
                            onClick={() => setSelectedTaskId(t.id)}
                            className="text-left font-medium text-[#0F2942] hover:text-[#15803D] hover:underline cursor-pointer"
                          >
                            {t.title} <span className="font-mono text-slate-500">({t.module})</span>
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-500">
                            {t.dueDate || 'Unscheduled'}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <User className="h-3 w-3" aria-hidden="true" />
                            {userMap.get(t.assigneeUserId)?.name || t.assigneeUserId}
                          </span>
                          <StatusBadge status={t.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= TIMELINE VIEW ================= */}
      {viewMode === 'timeline' && (
        <div className="space-y-3 text-xs" data-testid="operations-timeline-view">
          {scopedPlannedActivities.map((act) => {
            const pct = act.progressPct ?? 0;
            return (
              <div key={act.id} className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-[#0F2942]">
                    {act.activityCode}: {act.title}
                  </span>
                  <span className="font-mono text-slate-500">
                    {act.startDate} → {act.endDate} ({pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full rounded bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-[#15803D]"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
              </div>
            );
          })}
          {queueTasks.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="font-bold text-[#0F2942]">
                Operational Task Schedule &amp; Deadline Tracks ({queueTasks.length})
              </div>
              <div className="space-y-2.5">
                {queueTasks.map((t) => {
                  const pct = t.completionPct ?? (t.status === 'COMPLETED' ? 100 : 0);
                  const dDelta = deadlineDeltaDays(t.dueDate);
                  const overdueFlag = isOverdue(t);
                  const ownerName = userMap.get(t.assigneeUserId)?.name || t.assigneeUserId;
                  return (
                    <div
                      key={t.id}
                      className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            {t.id}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedTaskId(t.id)}
                            className="text-left font-semibold text-[#0F2942] hover:text-[#15803D] hover:underline cursor-pointer"
                          >
                            {t.title}
                          </button>
                          <span className="font-mono text-[10px] text-slate-500">
                            {t.horizon} · {locMap.get(t.locationId)?.name || t.locationId}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] text-slate-600">{ownerName}</span>
                          {overdueFlag && dDelta !== null && (
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-800">
                              Overdue {Math.abs(dDelta)}d
                            </span>
                          )}
                          {!overdueFlag && dDelta !== null && t.status !== 'COMPLETED' && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                              {dDelta === 0 ? 'Due today' : `Due in ${dDelta}d`}
                            </span>
                          )}
                          <span className="font-mono text-[11px] text-slate-600">
                            Due {t.dueDate || '—'} · {pct}%
                          </span>
                          <StatusBadge status={t.status} />
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full ${
                            t.status === 'COMPLETED'
                              ? 'bg-[#15803D]'
                              : overdueFlag
                                ? 'bg-rose-600'
                                : 'bg-[#0F2942]'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Slide-over Task Detail, Accountability, Evidence & SoD Review Drawer */}
      <TaskDetailDrawer
        task={selectedTask}
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTaskId(null)}
        state={state}
        currentUser={currentUser}
        reportingPeriod={periodFilter !== 'ALL' ? periodFilter : state.config.activeReportingPeriod}
        onSaveTask={onSaveTask}
        onSaveDocument={onSaveDocument}
        onAttachmentSaved={onAttachmentSaved}
        onNavigate={onNavigate}
      />
    </div>
  );
};
