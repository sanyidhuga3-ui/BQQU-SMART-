import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Database,
  FileCheck2,
  FileText,
  FolderKanban,
  Gauge,
  Layers,
  Lock,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { APPROVED_DEPARTMENTS_18 } from '../../data/approvedBaseline/referenceRegisters';
import type { NavigationPrefillContext } from '../../lib/navigation';
import {
  canAccessRoute,
  canTransitionTask,
  getRoleProfile,
  isWithinUserScope,
  resolveUserAuthorizedDepartments,
} from '../../lib/permissions';
import { MODULE_METADATA } from '../../lib/validation';
import type {
  CentralAppState,
  ModuleCode,
  OperationalRecord,
  RecordVerificationStatus,
  RouteKey,
  SaveOperationResult,
  TaskRecord,
  UserAccount,
} from '../../types/bqqu';
import { ModuleWorkspace } from '../ActivityViews';
import {
  Button,
  Card,
  EmptyState,
  InlineAlert,
  MetricCard,
  PageHeader,
  SectionHeader,
  StatusBadge,
} from '../ui';
import {
  buildDepartmentCommandCenterData,
  DEPARTMENT_CHART_DICTIONARY,
  DEPARTMENT_KPI_DICTIONARY,
} from './departmentAnalytics';

export type DepartmentWorkspaceSubTab =
  | 'overview'
  | 'operations'
  | 'plans_budgets'
  | 'tasks'
  | 'monitoring_evidence';

export interface DepartmentCommandCenterPageProps {
  state: CentralAppState;
  currentUser: UserAccount;
  departmentCode: string;
  initialPeriod?: string;
  initialLocationId?: string;
  initialSubTab?: DepartmentWorkspaceSubTab;
  onSelectDepartment: (departmentCode: string) => void;
  onUpdatePeriodFilter?: (period: string) => void;
  onUpdateLocationFilter?: (locationId: string) => void;
  onNavigate: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
  onSaveRecord?: (record: OperationalRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onDeleteRecord?: (recordId: string) => Promise<SaveOperationResult> | void;
  onTransitionRecord?: (
    recordId: string,
    nextStatus: RecordVerificationStatus,
    reason?: string
  ) => Promise<SaveOperationResult> | void;
  onCreateLinkedDocument?: (record: OperationalRecord) => void;
  onSaveTask?: (task: TaskRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
}

function formatEtb(value: number | null): string {
  if (value === null) return '—';
  return `${value.toLocaleString()} ETB`;
}

function formatFreshness(ts: number): string {
  if (!ts) return 'Local seed snapshot';
  try {
    return new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  } catch {
    return 'Current session';
  }
}

export const DepartmentCommandCenterPage: React.FC<DepartmentCommandCenterPageProps> = ({
  state,
  currentUser,
  departmentCode,
  initialPeriod,
  initialLocationId,
  initialSubTab = 'overview',
  onSelectDepartment,
  onUpdatePeriodFilter,
  onUpdateLocationFilter,
  onNavigate,
  onSaveRecord,
  onDeleteRecord,
  onTransitionRecord,
  onCreateLinkedDocument,
  onSaveTask,
}) => {
  const [periodFilter, setPeriodFilter] = useState<string>(
    initialPeriod || state.preferences.activeReportingPeriodFilter || 'ALL'
  );
  const [locationFilter, setLocationFilter] = useState<string>(
    initialLocationId ||
      currentUser.assignedLocationId ||
      state.preferences.defaultLocationId ||
      state.config.organizationUnitId ||
      'loc-oromia'
  );
  const [moduleFilter, setModuleFilter] = useState<ModuleCode | 'ALL'>('ALL');
  const [workspaceTab, setWorkspaceTab] = useState<DepartmentWorkspaceSubTab>(initialSubTab);
  const [selectedOpsModule, setSelectedOpsModule] = useState<ModuleCode | null>(null);
  const [taskActionFeedback, setTaskActionFeedback] = useState<string | null>(null);
  const [chartTab, setChartTab] = useState<'trajectory' | 'modules'>('trajectory');
  const [approvalTab, setApprovalTab] = useState<'pending' | 'returned'>('pending');
  const [showDictionary, setShowDictionary] = useState<boolean>(false);

  useEffect(() => {
    setWorkspaceTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialPeriod !== undefined) {
      setPeriodFilter(initialPeriod || 'ALL');
    }
  }, [initialPeriod]);

  useEffect(() => {
    if (initialLocationId) {
      setLocationFilter(initialLocationId);
    }
  }, [initialLocationId]);

  const authorizedDeptCodes = useMemo(
    () => resolveUserAuthorizedDepartments(currentUser),
    [currentUser]
  );

  const authorizedDepartments = useMemo(
    () => APPROVED_DEPARTMENTS_18.filter((d) => authorizedDeptCodes.includes(d.code)),
    [authorizedDeptCodes]
  );

  const authorizedLocationOptions = useMemo(() => {
    const strict = state.config.enforceStrictLocationScope;
    const priorityUnits = state.locations.filter(
      (loc) =>
        loc.active &&
        (loc.level === 'REGION' ||
          loc.level === 'ZONE' ||
          loc.level === 'WOREDA' ||
          loc.id === currentUser.assignedLocationId) &&
        isWithinUserScope(currentUser, loc.id, state.locations, strict)
    );
    const levelOrder: Record<string, number> = { REGION: 0, ZONE: 1, WOREDA: 2, KEBELE: 3 };
    return priorityUnits
      .slice()
      .sort((a, b) => {
        const diff = (levelOrder[a.level] ?? 9) - (levelOrder[b.level] ?? 9);
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      });
  }, [state.locations, state.config.enforceStrictLocationScope, currentUser]);

  const data = useMemo(
    () =>
      buildDepartmentCommandCenterData(state, currentUser, departmentCode, {
        reportingPeriod: periodFilter,
        locationId: locationFilter,
        moduleFilter,
      }),
    [state, currentUser, departmentCode, periodFilter, locationFilter, moduleFilter]
  );

  const roleProfile = useMemo(() => getRoleProfile(currentUser.roleCode), [currentUser.roleCode]);

  const handlePeriodChange = (nextPeriod: string) => {
    setPeriodFilter(nextPeriod);
    onUpdatePeriodFilter?.(nextPeriod);
  };

  const handleLocationChange = (nextLocationId: string) => {
    setLocationFilter(nextLocationId);
    onUpdateLocationFilter?.(nextLocationId);
  };

  if (!data.authorized || !data.department) {
    const fallbackDept = authorizedDepartments[0];
    return (
      <div className="space-y-4">
        <InlineAlert
          tone="danger"
          title="Department Access Restricted"
          action={
            <div className="flex flex-wrap gap-2">
              {fallbackDept && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onSelectDepartment(fallbackDept.code)}
                >
                  Open {fallbackDept.code}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => onNavigate('home')}>
                Return to Institutional Home
              </Button>
            </div>
          }
        >
          {data.denialReason || 'Selected department is outside your authorized scope.'}
        </InlineAlert>
      </div>
    );
  }

  const dept = data.department;
  const primaryModuleMeta = MODULE_METADATA[dept.primaryModule];
  const primaryModuleRoute = (
    dept.primaryModule === 'M15' ? 'apps' : dept.primaryModule.toLowerCase()
  ) as RouteKey;

  const navContext: NavigationPrefillContext = {
    departmentCode: dept.code,
    locationId: data.appliedLocationId,
    reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
    moduleCode: data.appliedModule !== 'ALL' ? data.appliedModule : undefined,
  };

  const radialPct =
    data.planningSummary.attainmentPct !== null
      ? Math.max(0, Math.min(100, data.planningSummary.attainmentPct))
      : 0;
  const radialCircumference = 2 * Math.PI * 44;
  const radialOffset = radialCircumference * (1 - radialPct / 100);

  // Role-aware Quick Actions derived strictly from UX Profile + verified permissions
  const roleQuickActions: Array<{
    id: string;
    label: string;
    route: RouteKey;
    subTab?: string;
    variant: 'primary' | 'outline';
  }> = [];

  if (data.roleGuidance.uxProfileId === 'PROFILE_A_FIELD_EXPERT') {
    if (canAccessRoute(currentUser, primaryModuleRoute)) {
      roleQuickActions.push({
        id: 'qa-primary-mod',
        label: `Log ${dept.primaryModule} Field Activity`,
        route: primaryModuleRoute,
        variant: 'primary',
      });
    }
    roleQuickActions.push({
      id: 'qa-tasks',
      label: `My Work Queue (${data.tasksSummary.open + data.tasksSummary.inProgress + data.tasksSummary.returned})`,
      route: 'tasks',
      variant: 'outline',
    });
    roleQuickActions.push({
      id: 'qa-reports',
      label: 'Prepare Monthly Report',
      route: 'reports',
      variant: 'outline',
    });
    roleQuickActions.push({
      id: 'qa-evidence',
      label: 'Attach Field Evidence',
      route: 'locations',
      subTab: 'evidence',
      variant: 'outline',
    });
  } else if (data.roleGuidance.uxProfileId === 'PROFILE_B_TEAM_MANAGER') {
    roleQuickActions.push({
      id: 'qa-approvals',
      label: `Review Approvals (${data.approvalsAwaitingReview.length})`,
      route: 'approvals',
      variant: 'primary',
    });
    roleQuickActions.push({
      id: 'qa-tasks',
      label: `Close Approved Tasks (${data.tasksSummary.approvedPendingCloseout})`,
      route: 'tasks',
      variant: 'outline',
    });
    roleQuickActions.push({
      id: 'qa-m14',
      label: 'Verify M14 Indicators',
      route: 'm14',
      variant: 'outline',
    });
    roleQuickActions.push({
      id: 'qa-planning',
      label: 'Plan & Budget Review',
      route: 'planning',
      variant: 'outline',
    });
  } else if (data.roleGuidance.uxProfileId === 'PROFILE_C_DEPT_LEADERSHIP') {
    roleQuickActions.push({
      id: 'qa-approvals',
      label: `Department Approvals (${data.approvalsAwaitingReview.length})`,
      route: 'approvals',
      variant: 'primary',
    });
    if (roleProfile.canAccessM15Confidential && canAccessRoute(currentUser, 'm15')) {
      roleQuickActions.push({
        id: 'qa-m15-vault',
        label: 'M15 Safeguard Vault (Isolated)',
        route: 'm15',
        variant: 'outline',
      });
    }
    if (roleProfile.canAccessHrPii && canAccessRoute(currentUser, 'hr')) {
      roleQuickActions.push({
        id: 'qa-hr-vault',
        label: 'HR Staffing Vault (Isolated)',
        route: 'hr',
        variant: 'outline',
      });
    }
    roleQuickActions.push({
      id: 'qa-reports',
      label: 'Department Reporting Console',
      route: 'reports',
      variant: 'outline',
    });
  } else {
    roleQuickActions.push({
      id: 'qa-approvals',
      label: `Governance Approvals (${data.approvalsAwaitingReview.length})`,
      route: 'approvals',
      variant: 'primary',
    });
    roleQuickActions.push({
      id: 'qa-planning',
      label: 'Planning & Budget Ceiling',
      route: 'planning',
      variant: 'outline',
    });
    roleQuickActions.push({
      id: 'qa-m14',
      label: 'M14 Indicator Registry',
      route: 'm14',
      variant: 'outline',
    });
    if (roleProfile.canViewAudit && canAccessRoute(currentUser, 'audit')) {
      roleQuickActions.push({
        id: 'qa-audit',
        label: 'Audit Trail',
        route: 'audit',
        variant: 'outline',
      });
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. Department Identity Header & Context Continuity Controls */}
      <PageHeader
        eyebrow={`${dept.code} · ${dept.sourceWorksheetName} · Primary ${dept.primaryModule}`}
        title={`${dept.name} — Department Command Center`}
        subtitle="Unified departmental operational oversight: plans, budget execution, work queue, M14 indicators, approvals, returned submissions, and verified evidence."
        meta={
          <>
            <span>
              Canonical Activities:{' '}
              <strong className="font-mono tabular-nums text-[#0F2942]">
                {dept.canonicalActivitiesCount.toLocaleString()}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Jurisdiction:{' '}
              <strong className="text-[#0F2942]">{data.appliedLocationName}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Role View:{' '}
              <strong className="text-slate-800">{data.roleGuidance.uxProfileTitle}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Data Freshness:{' '}
              <strong className="font-mono text-slate-700">
                {formatFreshness(data.lastSavedAt)}
              </strong>{' '}
              (Rev {data.contextContract.saveRevision})
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => onNavigate('tasks', undefined, navContext)}
            >
              Operations Board
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => onNavigate('planning', undefined, navContext)}
            >
              Planning & Budgets
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => onNavigate('reports', undefined, navContext)}
            >
              Reports
            </Button>
            {canAccessRoute(currentUser, 'dashboard') && (
              <Button
                variant="outline"
                size="sm"
                className="whitespace-nowrap shrink-0"
                onClick={() => onNavigate('dashboard', undefined, navContext)}
              >
                Institution-Wide Performance
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => onNavigate('home', undefined, navContext)}
            >
              Institutional Home
            </Button>
          </div>
        }
      />

      {/* Multi-Dimensional Context Bar: Department · Period · Location · Open Module */}
      <Card padding="sm" className="bg-[#F8FAFC]">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="dept-cmd-switcher"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
            >
              Department Switcher (D01–D18)
            </label>
            <select
              id="dept-cmd-switcher"
              value={dept.code}
              onChange={(e) => {
                setModuleFilter('ALL');
                onSelectDepartment(e.target.value);
              }}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F2942] focus-visible:outline-2 focus-visible:outline-[#0F2942]"
            >
              {authorizedDepartments.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.code} · {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dept-cmd-period"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
            >
              Reporting Period
            </label>
            <select
              id="dept-cmd-period"
              value={periodFilter}
              onChange={(e) => handlePeriodChange(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-[#0F2942]"
            >
              <option value="ALL">All Reporting Periods</option>
              {state.reportingPeriods.map((rp) => (
                <option key={rp.id} value={rp.id}>
                  {rp.periodCode} · {rp.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dept-cmd-location"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
            >
              Authorized Location Scope
            </label>
            <select
              id="dept-cmd-location"
              value={data.appliedLocationId}
              onChange={(e) => handleLocationChange(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-[#0F2942]"
            >
              {authorizedLocationOptions.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.level} · {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dept-cmd-module"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
            >
              Authorized Module Scope
            </label>
            <select
              id="dept-cmd-module"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value as ModuleCode | 'ALL')}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-[#0F2942]"
            >
              <option value="ALL">
                All Open Modules ({data.allowedModules.join(', ') || 'None'})
              </option>
              {data.allowedModules.map((mod) => (
                <option key={mod} value={mod}>
                  {mod} · {MODULE_METADATA[mod]?.shortName || mod}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Role-Aware Workspace Strip & Quick Actions + Formula Dictionary Drawer */}
      <Card padding="sm" className="border-slate-200 bg-white">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
              {data.roleGuidance.uxProfileTitle} · {roleProfile.label}
            </div>
            <h2 className="text-sm font-bold text-[#0F2942] mt-0.5">
              {data.roleGuidance.focusHeading}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 max-w-3xl">
              {data.roleGuidance.focusDescription}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {roleQuickActions.map((act) => (
              <Button
                key={act.id}
                variant={act.variant}
                size="sm"
                className="min-h-[44px] whitespace-nowrap shrink-0"
                onClick={() => onNavigate(act.route, act.subTab, navContext)}
              >
                {act.label}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              icon={<BookOpen className="h-3.5 w-3.5" />}
              className="min-h-[44px] whitespace-nowrap shrink-0"
              aria-expanded={showDictionary}
              onClick={() => setShowDictionary((v) => !v)}
            >
              {showDictionary ? 'Hide Data Dictionary' : 'KPI & Chart Dictionary'}
            </Button>
          </div>
        </div>

        {showDictionary && (
          <div className="mt-4 border-t border-slate-200 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold text-[#0F2942]">
                Authoritative Department KPI & Chart Traceability Dictionary
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                Context: {data.contextContract.departmentCode} · {data.contextContract.reportingPeriod} ·{' '}
                {data.appliedLocationName}
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">KPI Code</th>
                    <th className="px-3 py-2 font-semibold">Metric</th>
                    <th className="px-3 py-2 font-semibold">Formula</th>
                    <th className="px-3 py-2 font-semibold">Numerator / Denominator</th>
                    <th className="px-3 py-2 font-semibold">Source & Aggregation</th>
                    <th className="px-3 py-2 font-semibold">Exclusion & Missing Rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {Object.values(data.kpis).map((metric) => {
                    const dict = DEPARTMENT_KPI_DICTIONARY.find((d) => d.code === metric.code);
                    return (
                      <tr key={metric.code} className="align-top">
                        <td className="px-3 py-2 font-mono font-bold text-[#0F2942] whitespace-nowrap">
                          {metric.code}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-slate-900">{metric.label}</div>
                          <div className="font-mono tabular-nums text-[#15803D] mt-0.5">
                            Current: {metric.displayValue} ({metric.status})
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                          {metric.formula}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] tabular-nums text-slate-700">
                          {metric.numeratorDenominator}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-600">
                          <div>{metric.source}</div>
                          <div className="font-mono text-slate-500">
                            {metric.aggregation} · {metric.owner}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-600">
                          <div>{metric.exclusionRules}</div>
                          {dict && (
                            <div className="text-slate-500 mt-0.5">{dict.missingZeroRule}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {DEPARTMENT_CHART_DICTIONARY.map((ch) => (
                <div
                  key={ch.chartId}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="font-mono font-bold text-[#0F2942]">
                    {ch.chartId} · {ch.chartType}
                  </div>
                  <div className="font-semibold text-slate-900 mt-0.5">{ch.title}</div>
                  <div className="text-[11px] text-slate-600 mt-1">{ch.formula}</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Source: {ch.source} · {ch.missingDataRule}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {data.hasProtectedM15Stream && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700"
        >
          <Lock className="h-4 w-4 shrink-0 text-[#0F2942] mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-semibold text-[#0F2942]">Safeguard Privacy Isolation Active:</span>{' '}
            Confidential M15 grievance records associated with {dept.code} are isolated inside the
            protected safeguard vault and excluded from general departmental counts, approvals,
            returned items, activity logs, and evidence feeds.
          </div>
        </div>
      )}

      {/* Consolidated In-Department Workspace Switcher */}
      <nav
        aria-label={`${dept.code} sub-workspaces`}
        className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 bqqu-scroll"
      >
        {(
          [
            { id: 'overview', label: 'Overview & KPIs' },
            { id: 'operations', label: `Operations & Forms (${data.recordsSummary.total})` },
            {
              id: 'plans_budgets',
              label: `Plans & Budgets (${data.planningSummary.annualPlansCount + data.planningSummary.quarterlyPlansCount})`,
            },
            { id: 'tasks', label: `Tasks & Follow-up (${data.tasksSummary.totalActive})` },
            {
              id: 'monitoring_evidence',
              label: `M14, Evidence & Sync (${data.indicatorsSummary.totalCount})`,
            },
          ] as Array<{ id: DepartmentWorkspaceSubTab; label: string }>
        ).map((tab) => {
          const active = workspaceTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setWorkspaceTab(tab.id)}
              className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#0F2942] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F2942]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {workspaceTab === 'overview' && (
        <>
      {/* 2. Top 4 KPI Summary Cards (Zero-Fabrication Rule Enforced) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label={data.kpis.operationalRecords.label}
          value={data.kpis.operationalRecords.displayValue}
          detail={data.kpis.operationalRecords.detail}
          definition={`${data.kpis.operationalRecords.code} · ${data.kpis.operationalRecords.numeratorDenominator}`}
          statusLabel={primaryModuleMeta?.shortName || dept.primaryModule}
          tone="navy"
          icon={<Building2 className="h-4 w-4" />}
          onClick={() => onNavigate(primaryModuleRoute, undefined, navContext)}
        />

        <MetricCard
          label={data.kpis.taskCompletion.label}
          value={data.kpis.taskCompletion.displayValue}
          detail={data.kpis.taskCompletion.detail}
          definition={`${data.kpis.taskCompletion.code} · ${data.tasksSummary.totalActive} active · ${data.tasksSummary.approvedPendingCloseout} approved (pending closeout)`}
          statusLabel={`${data.tasksSummary.submitted} Needs Review`}
          tone={data.tasksSummary.returned > 0 ? 'warning' : 'green'}
          icon={<ClipboardList className="h-4 w-4" />}
          onClick={() => onNavigate('tasks', undefined, navContext)}
        />

        <MetricCard
          label={data.kpis.planAttainment.label}
          value={data.kpis.planAttainment.displayValue}
          detail={data.kpis.planAttainment.detail}
          definition={`${data.kpis.planAttainment.code} · ${data.kpis.planAttainment.formula}`}
          statusLabel={`${data.planningSummary.annualPlansCount} Annual · ${data.planningSummary.quarterlyPlansCount} Quarterly`}
          tone={data.kpis.planAttainment.status === 'AVAILABLE' ? 'green' : 'default'}
          icon={<Gauge className="h-4 w-4" />}
          onClick={() => onNavigate('planning', undefined, navContext)}
        />

        <MetricCard
          label={data.kpis.reportingCompliance.label}
          value={data.kpis.reportingCompliance.displayValue}
          detail={`${data.approvalsAwaitingReview.length} awaiting approval · ${data.returnedSubmissions.length} returned · ${data.kpis.reportingCompliance.detail}`}
          definition={`${data.kpis.reportingCompliance.code} · ${data.kpis.reportingCompliance.numeratorDenominator}`}
          statusLabel={`${data.approvalsAwaitingReview.length} Pending Approvals`}
          tone={
            data.approvalsAwaitingReview.length > 0 || data.returnedSubmissions.length > 0
              ? 'warning'
              : 'default'
          }
          icon={<ClipboardCheck className="h-4 w-4" />}
          onClick={() => onNavigate('approvals', undefined, navContext)}
        />
      </div>

      {/* 3. Main Command Center Analytical Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Task Queue (4 cols) */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <SectionHeader
              title="Department Work Queue"
              subtitle="WF-04 status breakdown (Approved kept distinct from Completed)"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('tasks', undefined, navContext)}
                >
                  View All <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              }
            />

            {/* Status Ledger Strip */}
            <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2 text-center text-[11px]">
              <div>
                <div className="font-mono font-bold text-[#0F2942] tabular-nums">
                  {data.tasksSummary.open + data.tasksSummary.inProgress}
                </div>
                <div className="text-slate-500">In Flight</div>
              </div>
              <div>
                <div className="font-mono font-bold text-amber-700 tabular-nums">
                  {data.tasksSummary.submitted + data.tasksSummary.returned}
                </div>
                <div className="text-slate-500">Review / Rework</div>
              </div>
              <div>
                <div className="font-mono font-bold text-[#15803D] tabular-nums">
                  {data.tasksSummary.approvedPendingCloseout} / {data.tasksSummary.completed}
                </div>
                <div className="text-slate-500">Appr. / Closed</div>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              {data.tasksSummary.items.length === 0 ? (
                <EmptyState
                  title="No tasks in this department scope"
                  description="Tasks assigned to authorized modules in this department will appear here."
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate('tasks', undefined, navContext)}
                    >
                      Open Operations Board
                    </Button>
                  }
                />
              ) : (
                data.tasksSummary.items.slice(0, 6).map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onNavigate('tasks', undefined, { ...navContext, taskId: task.id })}
                    className="w-full min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left hover:border-[#0F2942] hover:bg-slate-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0F2942] line-clamp-1">
                        {task.title}
                      </span>
                      <StatusBadge status={task.status} size="sm" />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-mono">
                        {task.module} · {task.horizon}
                      </span>
                      <span className="font-mono tabular-nums">
                        Due {task.dueDate || '—'} · {task.priority}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </Card>

        {/* Center: Annual & Quarterly Plan Progress & Budget Execution (4 cols) */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <SectionHeader
              title="Annual & Quarterly Plan Execution"
              subtitle="Physical plan progress vs recorded expenditure ledger"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('planning', undefined, navContext)}
                >
                  Open Plans <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              }
            />

            <div className="mt-4 flex items-center gap-4 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
              <div className="relative h-24 w-24 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90" aria-hidden="true">
                  <circle
                    cx="50"
                    cy="50"
                    r="44"
                    fill="none"
                    stroke="#E2E8F0"
                    strokeWidth="9"
                  />
                  {data.planningSummary.attainmentPct !== null && (
                    <circle
                      cx="50"
                      cy="50"
                      r="44"
                      fill="none"
                      stroke="#15803D"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={radialCircumference}
                      strokeDashoffset={radialOffset}
                    />
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-lg font-bold font-mono tabular-nums text-[#0F2942]">
                    {data.kpis.planAttainment.displayValue}
                  </span>
                  <span className="text-[10px] text-slate-500">Plan Progress</span>
                </div>
              </div>

              <div className="flex-1 min-w-0 space-y-2.5 text-xs">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">Physical Attainment</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F2942]">
                      {data.kpis.planAttainment.displayValue}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#15803D]"
                      style={{
                        width: `${Math.min(100, data.planningSummary.attainmentPct ?? 0)}%`,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">Budget Utilization</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F2942]">
                      {data.kpis.budgetExecution.displayValue}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0F2942]"
                      style={{
                        width: `${Math.min(100, data.budgetSummary.utilizationPct ?? 0)}%`,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">Reporting Compliance</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F2942]">
                      {data.kpis.reportingCompliance.displayValue}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-600"
                      style={{
                        width: `${Math.min(100, data.reportingSummary.compliancePct ?? 0)}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Annual & Quarterly Plan Cascade Summary */}
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F2942]">
                  Cascading Plan Progress ({data.planningSummary.annualPlansCount} Annual ·{' '}
                  {data.planningSummary.quarterlyPlansCount} Quarterly)
                </span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {data.planningSummary.monthlyPlansCount}M · {data.planningSummary.weeklyPlansCount}W
                </span>
              </div>
              {data.planningSummary.series.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {data.planningSummary.series.slice(-4).map((pt) => (
                    <div
                      key={pt.periodLabel}
                      className="rounded-lg border border-slate-200 bg-white p-2 text-[11px]"
                    >
                      <div className="font-mono font-semibold text-slate-600 truncate">
                        {pt.periodLabel}
                      </div>
                      <div className="mt-0.5 font-mono font-bold tabular-nums text-[#0F2942]">
                        {pt.attainmentPct !== null ? `${pt.attainmentPct}%` : '—'}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {pt.actual ?? '—'} / {pt.planned ?? '—'}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  {data.planningSummary.annualPlansCount > 0
                    ? `${data.planningSummary.annualPlansCount} annual plan(s) recorded; quarterly breakdown pending.`
                    : 'No annual or quarterly plans linked to this department context.'}
                </div>
              )}
            </div>

            {/* Budget Ledger Breakdown */}
            <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942]">
                  <Wallet className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                  Budget Allocation Ledger
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {data.budgetSummary.allocationLinesCount} line(s)
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                <div className="rounded-lg bg-slate-50 p-2">
                  <div className="text-slate-500">Allocated</div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-[#0F2942]">
                    {formatEtb(data.budgetSummary.allocatedEtb)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <div className="text-slate-500">Committed</div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-800">
                    {formatEtb(data.budgetSummary.committedEtb)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-2">
                  <div className="text-slate-500">Recorded Spend</div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-[#15803D]">
                    {formatEtb(data.budgetSummary.utilizedEtb)}
                  </div>
                </div>
              </div>

              {data.budgetSummary.utilizationPct === null && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {data.budgetSummary.allocatedEtb !== null
                      ? 'Expenditure ledger is pending or unrecorded; utilization % displays as "—" rather than assuming zero spend.'
                      : 'No budget allocation lines recorded for this department scope.'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* Right: Performance Indicators (M14) & Multi-Chart Switcher (4 cols) */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <SectionHeader
              title="Performance Indicators (M14) & Charts"
              subtitle="Authoritative formula evaluation, quarterly trajectory & module mix"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('m14', undefined, navContext)}
                >
                  Open M14 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              }
            />

            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  M14 Mean
                </div>
                <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-[#0F2942]">
                  {data.kpis.indicatorAttainment.displayValue}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Budget Util.
                </div>
                <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-[#0F2942]">
                  {data.kpis.budgetExecution.displayValue}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-slate-500">
                  Evidence Ver.
                </div>
                <div className="mt-0.5 text-base font-bold font-mono tabular-nums text-[#15803D]">
                  {data.kpis.evidenceVerification.displayValue}
                </div>
              </div>
            </div>

            {/* Chart Mode Toggle */}
            <div
              className="mt-4 inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs"
              role="tablist"
              aria-label="Department chart view"
            >
              <button
                type="button"
                role="tab"
                aria-selected={chartTab === 'trajectory'}
                onClick={() => setChartTab('trajectory')}
                className={`min-h-[36px] rounded-md px-3 py-1 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  chartTab === 'trajectory'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Plan vs Actual
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartTab === 'modules'}
                onClick={() => setChartTab('modules')}
                className={`min-h-[36px] rounded-md px-3 py-1 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  chartTab === 'modules'
                    ? 'bg-white text-[#0F2942] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Module Delivery
                </span>
              </button>
            </div>

            {chartTab === 'trajectory' ? (
              data.planningSummary.series.length > 0 ? (
                <div className="mt-2.5">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                    Quarterly Plan vs Actual Trajectory
                  </div>
                  <div className="h-40 w-full rounded-lg border border-slate-200 bg-white p-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={data.planningSummary.series}
                        margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="periodLabel" tick={{ fontSize: 10, fill: '#475569' }} />
                        <YAxis tick={{ fontSize: 10, fill: '#475569' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line
                          type="monotone"
                          dataKey="planned"
                          name="Planned"
                          stroke="#0F2942"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="actual"
                          name="Actual"
                          stroke="#15803D"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          dot={{ r: 3 }}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="mt-3">
                  <EmptyState
                    title="No Plan vs Actual time series yet"
                    description="Quarterly plan targets and recorded actuals for this department will chart here."
                  />
                </div>
              )
            ) : data.moduleBreakdown.length > 0 ? (
              <div className="mt-2.5">
                <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                  Module Delivery & Verification Mix ({data.allowedModules.join(', ')})
                </div>
                <div className="h-40 w-full rounded-lg border border-slate-200 bg-white p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.moduleBreakdown}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="moduleCode" tick={{ fontSize: 10, fill: '#475569' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#475569' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        dataKey="verifiedRecords"
                        name="Verified"
                        stackId="rec"
                        fill="#15803D"
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="pendingRecords"
                        name="Pending"
                        stackId="rec"
                        fill="#0F2942"
                        isAnimationActive={false}
                      />
                      <Bar
                        dataKey="activeTasks"
                        name="Tasks"
                        fill="#D97706"
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <EmptyState
                  title="No module records to chart"
                  description="Open department module metrics will appear when operational records are logged."
                />
              </div>
            )}

            {/* Top M14 Indicators List */}
            {data.indicatorsSummary.rows.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {data.indicatorsSummary.rows.slice(0, 3).map((ind) => (
                  <div
                    key={ind.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F2942] truncate">{ind.name}</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {ind.code} · {ind.module} · Actual {ind.actual ?? '—'} / Target{' '}
                        {ind.target ?? '—'}
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#15803D] shrink-0">
                      {ind.displayValue}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* 4. Bottom Grid: Approvals/Returned Submissions · Evidence & Docs · Workstreams & Activity */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Approvals Awaiting Review & Returned Submissions (4 cols) */}
        <Card className="lg:col-span-4">
          <SectionHeader
            title="Approvals & Rework Queue"
            subtitle="Scoped submissions awaiting review or returned for correction"
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onNavigate('approvals', undefined, navContext)}
              >
                Review All <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            }
          />

          <div
            className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs"
            role="tablist"
            aria-label="Approvals and returned submissions"
          >
            <button
              type="button"
              role="tab"
              aria-selected={approvalTab === 'pending'}
              onClick={() => setApprovalTab('pending')}
              className={`min-h-[38px] rounded-md px-2 py-1 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                approvalTab === 'pending'
                  ? 'bg-white text-[#0F2942] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pending Review ({data.approvalsAwaitingReview.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={approvalTab === 'returned'}
              onClick={() => setApprovalTab('returned')}
              className={`min-h-[38px] rounded-md px-2 py-1 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                approvalTab === 'returned'
                  ? 'bg-white text-[#0F2942] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Returned ({data.returnedSubmissions.length})
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {approvalTab === 'pending' ? (
              data.approvalsAwaitingReview.length === 0 ? (
                <EmptyState
                  title="No approvals awaiting review"
                  description="All submitted plans, reports, records, and documents in this department are cleared."
                />
              ) : (
                data.approvalsAwaitingReview.slice(0, 6).map((item) => (
                  <button
                    key={`${item.entityType}-${item.id}`}
                    type="button"
                    onClick={() => onNavigate('approvals', undefined, navContext)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-left hover:border-[#0F2942] hover:bg-slate-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0F2942] truncate">
                        {item.title}
                      </span>
                      <StatusBadge status={item.status} size="sm" />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                      <span>
                        {item.code} · {item.entityType.replace(/_/g, ' ')}
                      </span>
                      <span>{item.module}</span>
                    </div>
                  </button>
                ))
              )
            ) : data.returnedSubmissions.length === 0 ? (
              <EmptyState
                title="No returned submissions"
                description="Returned tasks, plans, records, or reports requiring rework will appear here with supervisor reasons."
              />
            ) : (
              data.returnedSubmissions.slice(0, 6).map((ret) => {
                const targetRoute: RouteKey =
                  ret.entityType === 'TASK'
                    ? 'tasks'
                    : ret.entityType === 'PLAN'
                      ? 'planning'
                      : ret.entityType === 'DOCUMENT'
                        ? 'documents'
                        : ret.entityType === 'INDICATOR'
                          ? 'm14'
                          : ret.entityType === 'RECORD'
                            ? 'approvals'
                            : 'reports';
                return (
                  <button
                    key={`ret-${ret.entityType}-${ret.id}`}
                    type="button"
                    onClick={() => onNavigate(targetRoute, undefined, navContext)}
                    className="w-full min-h-[44px] rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2 text-left hover:border-amber-400 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2942] truncate">
                        <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                        <span className="truncate">{ret.title}</span>
                      </span>
                      <StatusBadge status={ret.status} size="sm" />
                    </div>
                    <div className="mt-1 text-[11px] text-amber-900 line-clamp-2">
                      Reason: {ret.reason}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                      <span>
                        {ret.code} · {ret.entityType.replace(/_/g, ' ')}
                      </span>
                      <span>{ret.module}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Evidence / Document Verification Status (4 cols) */}
        <Card className="lg:col-span-4">
          <SectionHeader
            title="Evidence & Document Status"
            subtitle="Verified deliverables & SHA-256 checksummed attachments"
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onNavigate('documents', undefined, navContext)}
              >
                Documents <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            }
          />

          <div className="mt-3 space-y-2.5">
            {data.evidenceSummary.breakdown.length === 0 ? (
              <EmptyState
                title="No evidence or documents registered"
                description="Non-confidential department memos, IPC sheets, and verified SHA-256 attachments will summarize here."
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('locations', 'evidence', navContext)}
                  >
                    Open Evidence Center
                  </Button>
                }
              />
            ) : (
              <>
                {data.evidenceSummary.breakdown.map((row) => (
                  <div key={row.key} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700 flex items-center gap-1.5">
                        <FileCheck2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                        {row.label}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#0F2942]">
                        {row.verifiedCount} / {row.totalCount} (
                        {row.pct !== null ? `${row.pct}%` : '—'})
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#15803D]"
                        style={{ width: `${row.pct ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}

                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  {data.evidenceSummary.recentDocuments.slice(0, 3).map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{doc.title}</span>
                      </span>
                      <StatusBadge status={doc.status} size="sm" />
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </Card>

        {/* Department Workstreams & Recent Departmental Activity (4 cols) */}
        <Card className="lg:col-span-4 space-y-4">
          <div>
            <SectionHeader
              title="Department Workstreams & Activity"
              subtitle="Authorized open modules, corrective actions & recent activity"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setWorkspaceTab('operations')}
                >
                  Open Operations <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              }
            />

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {data.allowedModules.map((mod) => {
                const meta = MODULE_METADATA[mod];
                const modRow = data.moduleBreakdown.find((m) => m.moduleCode === mod);
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => {
                      setSelectedOpsModule(mod);
                      setWorkspaceTab('operations');
                    }}
                    className="min-h-[44px] flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-left hover:border-[#15803D] hover:bg-emerald-50/30 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-bold text-[#0F2942]">
                        {mod}{' '}
                        {modRow ? (
                          <span className="text-slate-500 font-normal tabular-nums">
                            ({modRow.totalRecords}R · {modRow.activeTasks}T)
                          </span>
                        ) : null}
                      </div>
                      <div className="text-xs font-medium text-slate-700 truncate">
                        {meta?.shortName || mod}
                      </div>
                    </div>
                    <Layers className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#0F2942] flex items-center gap-1.5">
                <FolderKanban className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                Corrective Actions & Monitoring
              </span>
              <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                {data.correctiveActions.length} CA · {data.monitoringRecords.length} Mon
              </span>
            </div>
            {data.correctiveActions.length > 0 ? (
              <div className="space-y-1.5">
                {data.correctiveActions.slice(0, 2).map((ca) => (
                  <div
                    key={ca.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5"
                  >
                    <span className="truncate text-slate-700 font-medium">{ca.title}</span>
                    <StatusBadge status={ca.status} size="sm" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                <span>No open corrective action bottlenecks in current scope.</span>
              </div>
            )}
          </div>

          {/* Recent Departmental Activity Feed */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#0F2942] flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-[#0F2942]" aria-hidden="true" />
                Recent Departmental Activity
              </span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {data.recentActivity.length} event(s)
              </span>
            </div>
            {data.recentActivity.length === 0 ? (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>No recent non-confidential updates in current department context.</span>
              </div>
            ) : (
              <div className="space-y-1.5">
                {data.recentActivity.slice(0, 4).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F2942] truncate">
                        {ev.actionLabel}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">
                        {ev.module}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate mt-0.5">{ev.summary}</div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mt-0.5">
                      <span>{ev.actorName}</span>
                      <span className="font-mono">{formatFreshness(ev.timestamp)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {data.hasProtectedM15Stream && (
              <div className="flex items-center gap-1.5 pt-1 text-[10px] text-slate-500">
                <ShieldAlert className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>M15 & HR audit entries excluded from departmental activity feed.</span>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* 5. Overview Strip: Departmental Notifications, Data Quality & Sync Status, and Honest Conflict Disclosures */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-6 space-y-3">
          <SectionHeader
            title="Departmental Notices & Reminders"
            subtitle="Scoped alerts and workflow notices (confidential M15 & HR excluded)"
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onNavigate('notifications', undefined, navContext)}
              >
                All Notices <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            }
          />
          {data.departmentNotifications.length === 0 ? (
            <EmptyState
              title="No active departmental notices"
              description="Deadline, approval return, or stock alerts matching this department scope will appear here."
            />
          ) : (
            <div className="space-y-2">
              {data.departmentNotifications.slice(0, 4).map((note) => (
                <div
                  key={note.id}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942]">
                      <Bell className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                      {note.title}
                    </span>
                    <StatusBadge status={note.severity} size="sm" />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600">{note.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-6 space-y-3">
          <SectionHeader
            title="Data Quality, Sync & Governance Status"
            subtitle="Offline vault durability, unresolved measurement units & authoritative baseline disclosures"
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setWorkspaceTab('monitoring_evidence')}
              >
                Diagnostics <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            }
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Unresolved Units</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#0F2942]">
                {data.dataQualitySummary.unitsRequiringConfirmation}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Pending Spend</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#0F2942]">
                {data.dataQualitySummary.pendingExpenditureLines}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Unverified Geo</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#0F2942]">
                {data.dataQualitySummary.unverifiedLocationsCount}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-[10px] font-semibold uppercase text-slate-500">Sync Revision</div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#15803D]">
                #{data.dataQualitySummary.saveRevision}
              </div>
            </div>
          </div>

          {data.conflictNotices.length > 0 && (
            <div className="space-y-1.5">
              {data.conflictNotices.map((notice, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
        </>
      )}

      {workspaceTab === 'operations' && (() => {
        const activeOpsModule =
          selectedOpsModule && data.allowedModules.includes(selectedOpsModule)
            ? selectedOpsModule
            : data.allowedModules[0];
        const noopSave = (): void => undefined;
        return (
          <div className="space-y-4">
            <Card padding="sm">
              <SectionHeader
                title={`${dept.code} Operational Capabilities & Field Forms`}
                subtitle="Execute underlying module workflows within this department workspace without leaving your departmental context."
              />
              <div className="mt-3 flex flex-wrap gap-2">
                {data.allowedModules.map((mod) => {
                  const meta = MODULE_METADATA[mod];
                  const selected = activeOpsModule === mod;
                  return (
                    <Button
                      key={mod}
                      variant={selected ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => setSelectedOpsModule(mod)}
                    >
                      {mod} · {meta?.shortName || mod}
                    </Button>
                  );
                })}
              </div>
            </Card>

            {activeOpsModule ? (
              <ModuleWorkspace
                embeddedInParent
                moduleCode={activeOpsModule}
                state={state}
                currentUser={currentUser}
                prefillContext={{ ...navContext, moduleCode: activeOpsModule }}
                onNavigate={onNavigate}
                onSaveRecord={onSaveRecord || noopSave}
                onDeleteRecord={onDeleteRecord || noopSave}
                onTransitionRecord={onTransitionRecord || noopSave}
                onCreateLinkedDocument={onCreateLinkedDocument || (() => {})}
                onCreateFollowUpTask={onSaveTask ? (tk) => onSaveTask(tk, true) : undefined}
              />
            ) : (
              <EmptyState
                title="No open operational modules in this department view"
                description="Protected safeguard modules remain isolated inside their authorized vault."
              />
            )}
          </div>
        );
      })()}

      {workspaceTab === 'plans_budgets' && (
        <div className="space-y-5">
          <Card>
            <SectionHeader
              title={`${dept.code} Multi-Tier Plans (Annual · Quarterly · Monthly · Weekly)`}
              subtitle="Verified departmental targets, actuals, and unresolved measurement unit flags."
              actions={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onNavigate('planning', undefined, navContext)}
                >
                  Open Planning Wizard <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              }
            />
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Annual Plans</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.planningSummary.annualPlansCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Quarterly Plans</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.planningSummary.quarterlyPlansCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Monthly Plans</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.planningSummary.monthlyPlansCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Weekly Plans</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.planningSummary.weeklyPlansCount}
                </div>
              </div>
            </div>

            {data.planningSummary.annualPlans.length === 0 &&
            data.planningSummary.quarterlyPlans.length === 0 ? (
              <EmptyState
                className="mt-4"
                title="No annual or quarterly plans in current filter"
                description="Create or filter departmental plans in the Planning & Budgeting workspace."
              />
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Tier & Code</th>
                      <th className="px-3 py-2 font-semibold">Plan Title</th>
                      <th className="px-3 py-2 font-semibold">Target / Actual</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.planningSummary.annualPlans.map((ap) => (
                      <tr key={ap.id}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0F2942]">
                          ANNUAL · {ap.planCode}
                        </td>
                        <td className="px-3 py-2">{ap.title}</td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {ap.annualActualTotal ?? '—'} / {ap.annualTargetTotal} {ap.targetUnit}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={ap.status} size="sm" />
                        </td>
                      </tr>
                    ))}
                    {data.planningSummary.quarterlyPlans.map((qp) => (
                      <tr key={qp.id}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0F2942]">
                          {qp.quarter} · {qp.planCode}
                        </td>
                        <td className="px-3 py-2">{qp.title}</td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {qp.quarterlyActual ?? '—'} / {qp.quarterlyTarget} {qp.targetUnit}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={qp.status} size="sm" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <SectionHeader
              title="Budget Allocation & Expenditure Ledger"
              subtitle="Recorded expenditure vs unrecorded expenditure ledger lines (zero-fabrication enforced)."
            />
            {data.budgetSummary.allocations.length === 0 ? (
              <EmptyState
                className="mt-3"
                title="No budget allocation lines recorded"
                description="Departmental treasury allocations and expenditure records will list here."
              />
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Budget Code</th>
                      <th className="px-3 py-2 font-semibold">Category & Source</th>
                      <th className="px-3 py-2 font-semibold">Allocated</th>
                      <th className="px-3 py-2 font-semibold">Committed</th>
                      <th className="px-3 py-2 font-semibold">Actual Spend</th>
                      <th className="px-3 py-2 font-semibold">Ledger State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.budgetSummary.allocations.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0F2942]">
                          {b.budgetCode}
                        </td>
                        <td className="px-3 py-2">
                          {b.budgetCategory} · {b.fundingSource}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {formatEtb(b.allocatedAmountEtb)}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {formatEtb(b.committedAmountEtb)}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-[#15803D]">
                          {b.expenditureRecorded ? formatEtb(b.actualExpenditureEtb) : 'Pending'}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={b.status} size="sm" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {workspaceTab === 'tasks' && (
        <Card className="space-y-4">
          <SectionHeader
            title={`${dept.code} Operational Tasks & WF-04 Execution Queue`}
            subtitle="APPROVED deliverables remain distinct from supervisor-closed COMPLETED tasks."
            actions={
              <Button
                variant="primary"
                size="sm"
                onClick={() => onNavigate('tasks', 'my_tasks', navContext)}
              >
                Open Operations Board <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            }
          />
          {taskActionFeedback && (
            <InlineAlert tone="info" title="Task Workflow Update">
              {taskActionFeedback}
            </InlineAlert>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6 text-center text-xs">
            {[
              { label: 'Open', count: data.tasksSummary.open },
              { label: 'In Progress', count: data.tasksSummary.inProgress },
              { label: 'Submitted', count: data.tasksSummary.submitted },
              { label: 'Returned', count: data.tasksSummary.returned },
              { label: 'Approved', count: data.tasksSummary.approvedPendingCloseout },
              { label: 'Completed', count: data.tasksSummary.completed },
            ].map((st) => (
              <div key={st.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="font-mono text-base font-bold text-[#0F2942] tabular-nums">
                  {st.count}
                </div>
                <div className="text-[11px] text-slate-600">{st.label}</div>
              </div>
            ))}
          </div>

          {data.tasksSummary.items.length === 0 ? (
            <EmptyState
              title="No departmental tasks in current filter"
              description="Open the Operations Board to create or filter work assignments."
            />
          ) : (
            <div className="space-y-2">
              {data.tasksSummary.items.map((tk) => {
                const candidateTransitions: Array<{
                  next: TaskRecord['status'];
                  label: string;
                }> = [
                  { next: 'IN_PROGRESS', label: 'Start' },
                  { next: 'SUBMITTED', label: 'Submit' },
                  { next: 'APPROVED', label: 'Approve' },
                  { next: 'RETURNED', label: 'Return' },
                  { next: 'COMPLETED', label: 'Close Task' },
                ];
                const allowedNext = onSaveTask
                  ? candidateTransitions.filter((c) => canTransitionTask(currentUser, tk, c.next).allowed)
                  : [];
                return (
                  <div
                    key={tk.id}
                    className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#0F2942]">{tk.title}</span>
                        <StatusBadge status={tk.status} size="sm" />
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 font-mono">
                        {tk.module} · {tk.horizon} · Due {tk.dueDate || '—'} · Priority {tk.priority}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {allowedNext.map((tr) => (
                        <Button
                          key={tr.next}
                          variant={tr.next === 'APPROVED' || tr.next === 'COMPLETED' ? 'primary' : 'outline'}
                          size="sm"
                          onClick={async () => {
                            if (!onSaveTask) return;
                            const nextTask: TaskRecord = {
                              ...tk,
                              status: tr.next,
                              returnReason:
                                tr.next === 'RETURNED'
                                  ? 'Returned from Department Command Center for revision'
                                  : tk.returnReason,
                              approvedByUserId:
                                tr.next === 'APPROVED' ? currentUser.id : tk.approvedByUserId,
                              updatedAt: Date.now(),
                            };
                            const res = await onSaveTask(nextTask, false);
                            if (res && !res.ok) {
                              setTaskActionFeedback(res.error || 'Task workflow transition blocked.');
                            } else {
                              setTaskActionFeedback(`Task "${tk.title}" transitioned to ${tr.next}.`);
                            }
                          }}
                        >
                          {tr.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {workspaceTab === 'monitoring_evidence' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="space-y-3">
              <SectionHeader
                title="M14 Authoritative Indicators & Monitoring"
                subtitle="Locked formula evaluation and field corrective actions"
                actions={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('m14', undefined, navContext)}
                  >
                    Open M14 Registry
                  </Button>
                }
              />
              {data.indicatorsSummary.rows.length === 0 ? (
                <EmptyState
                  title="No M14 indicators linked to current filter"
                  description="Department indicators will display evaluated formulas here."
                />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Indicator</th>
                        <th className="px-3 py-2 font-semibold">Actual / Target</th>
                        <th className="px-3 py-2 font-semibold">Score</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.indicatorsSummary.rows.map((ind) => (
                        <tr key={ind.id}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-[#0F2942]">{ind.name}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {ind.code} · {ind.module}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums">
                            {ind.actual ?? '—'} / {ind.target ?? '—'} {ind.unit}
                          </td>
                          <td className="px-3 py-2 font-mono font-bold text-[#15803D]">
                            {ind.displayValue}
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={ind.status} size="sm" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="space-y-3">
              <SectionHeader
                title="Evidence Center, Documents & Notifications"
                subtitle="SHA-256 verified field attachments and departmental notices"
                actions={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onNavigate('locations', 'evidence', navContext)}
                  >
                    Open Evidence Center
                  </Button>
                }
              />
              <div className="space-y-2 text-xs">
                {data.evidenceSummary.recentAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F2942] truncate">{att.fileName}</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {att.entityType} · {att.verifiedIntegrity ? 'SHA-256 Verified' : 'Integrity Pending'}
                      </div>
                    </div>
                    <StatusBadge status={att.verifiedIntegrity ? 'VERIFIED' : 'DRAFT'} size="sm" />
                  </div>
                ))}
                {data.evidenceSummary.recentAttachments.length === 0 &&
                  data.evidenceSummary.recentDocuments.length === 0 && (
                    <EmptyState
                      title="No non-confidential evidence files yet"
                      description="Upload field evidence or versioned documents for this department."
                    />
                  )}
              </div>
            </Card>
          </div>

          <Card className="space-y-3">
            <SectionHeader
              title="Department Data Quality, Offline Vault & Sync Status"
              subtitle="Live reconciliation with local encrypted SQLite/IndexedDB persistence"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Database className="h-3.5 w-3.5" />}
                  onClick={() => onNavigate('storage', undefined, navContext)}
                >
                  Open Storage & Sync
                </Button>
              }
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Unresolved Units</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.dataQualitySummary.unitsRequiringConfirmation}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Pending Spend Lines</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.dataQualitySummary.pendingExpenditureLines}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Unverified Geo Units</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.dataQualitySummary.unverifiedLocationsCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Quarantined Items</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#0F2942]">
                  {data.dataQualitySummary.quarantinedCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Local Save Revision</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#15803D]">
                  Rev #{data.dataQualitySummary.saveRevision}
                </div>
              </div>
            </div>
            {data.conflictNotices.map((notice, idx) => (
              <div
                key={idx}
                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
};
