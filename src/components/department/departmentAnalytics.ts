import {
  APPROVED_DEPARTMENTS_18,
  DEPARTMENT_MODULE_RELATIONS,
  type ApprovedDepartmentBaseline,
} from '../../data/approvedBaseline/referenceRegisters';
import type { EvidenceAttachmentRecord } from '../../lib/apiContracts';
import {
  resolveUxProfile,
  type UxProfileId,
} from '../../lib/informationArchitecture';
import {
  canAccessDepartment,
  isWithinUserScope,
  resolveDepartmentBaseline,
} from '../../lib/permissions';
import { getDepartmentReportingConfig } from '../../lib/reportingEngine';
import { evaluateM14IndicatorFormula, MODULE_METADATA } from '../../lib/validation';
import type {
  AnnualPlan,
  BudgetAllocation,
  CentralAppState,
  ConfidentialityTier,
  CorrectiveAction,
  DocumentRecord,
  IndicatorRecord,
  LocationUnit,
  ModuleCode,
  MonitoringRecord,
  MonthlyPlan,
  NotificationAlert,
  O4Report,
  OperationalRecord,
  PerformanceIndicator,
  PlannedActivity,
  QuarterlyPlan,
  Report,
  RouteKey,
  StandardizedReportInstance,
  TaskRecord,
  UserAccount,
  WeeklyPlan,
} from '../../types/bqqu';

export type KpiAvailabilityStatus = 'AVAILABLE' | 'ZERO' | 'UNAVAILABLE';

export interface DepartmentContextContract {
  departmentCode: string;
  reportingPeriod: string;
  locationId: string;
  locationName: string;
  moduleFilter: ModuleCode | 'ALL';
  scopeType: UserAccount['scopeType'];
  uxProfileId: UxProfileId;
  uxProfileTitle: string;
  freshnessTimestamp: number;
  saveRevision: number;
}

export interface DepartmentKpiDictionaryEntry {
  code: string;
  label: string;
  formula: string;
  aggregation: 'COUNT' | 'RATIO_PCT' | 'MEAN_PCT';
  unit: string;
  source: string;
  owner: string;
  exclusionRules: string;
  missingZeroRule: string;
}

export interface DepartmentChartDictionaryEntry {
  chartId: string;
  title: string;
  chartType: 'LINE' | 'BAR' | 'RADIAL';
  source: string;
  formula: string;
  missingDataRule: string;
}

export const DEPARTMENT_KPI_DICTIONARY: DepartmentKpiDictionaryEntry[] = [
  {
    code: 'KPI-DEPT-01',
    label: 'Authorized Operational Records',
    formula: 'COUNT(scopedRecords excluding M15 & confidential tiers)',
    aggregation: 'COUNT',
    unit: 'Records',
    source: 'state.records',
    owner: 'Department Lead & Reporting Officer',
    exclusionRules: 'Strictly excludes M15, CONFIDENTIAL_M15, CONFIDENTIAL_HR, and out-of-scope locations.',
    missingZeroRule: 'Shows 0 (status ZERO) when 0 scoped records exist; verification % omitted when denominator is 0.',
  },
  {
    code: 'KPI-DEPT-02',
    label: 'Annual & Quarterly Plan Attainment',
    formula: 'SUM(quarterlyActual) / SUM(quarterlyTarget) × 100 (fallback plannedActivities)',
    aggregation: 'RATIO_PCT',
    unit: '%',
    source: 'state.quarterlyPlans / state.plannedActivities',
    owner: 'Planning & Budgeting Unit',
    exclusionRules: 'Excludes plan lines lacking numeric positive target or missing actualAchieved.',
    missingZeroRule: 'Returns null / "—" (UNAVAILABLE) when target <= 0 or validated actuals are unrecorded.',
  },
  {
    code: 'KPI-DEPT-03',
    label: 'Department Task Completion',
    formula: 'COMPLETED / totalDeptTasks × 100 (APPROVED tracked separately)',
    aggregation: 'RATIO_PCT',
    unit: '%',
    source: 'state.tasks',
    owner: 'Section Supervisor / Operations Coordinator',
    exclusionRules: 'Excludes M15 tasks and out-of-scope jurisdictions. Never merges APPROVED into COMPLETED.',
    missingZeroRule: 'Returns null / "—" (UNAVAILABLE) when 0 tasks exist in department scope.',
  },
  {
    code: 'KPI-DEPT-04',
    label: 'Budget Execution vs Allocation',
    formula: 'SUM(recorded actualExpenditureEtb) / SUM(allocatedAmountEtb) × 100',
    aggregation: 'RATIO_PCT',
    unit: '% / ETB',
    source: 'state.budgetAllocations',
    owner: 'Finance & Department Budget Desk',
    exclusionRules: 'Only lines with expenditureRecorded === true and numeric actualExpenditureEtb are summed.',
    missingZeroRule: 'Returns null / "—" (UNAVAILABLE) when expenditureRecorded is false or allocatedAmountEtb <= 0.',
  },
  {
    code: 'KPI-DEPT-05',
    label: 'Reporting Compliance',
    formula: 'COUNT(VERIFIED/APPROVED/ARCHIVED reports) / COUNT(totalDeptReports) × 100',
    aggregation: 'RATIO_PCT',
    unit: '%',
    source: 'state.standardizedReports / state.reports / state.o4Reports',
    owner: 'Department Reporting Focal',
    exclusionRules: 'Excludes M15 and CONFIDENTIAL_HR report bodies; excludes DRAFT/RETURNED from numerator.',
    missingZeroRule: 'Returns null / "—" (UNAVAILABLE) when 0 reports exist for department & filter context.',
  },
  {
    code: 'KPI-DEPT-06',
    label: 'M14 Indicator Attainment',
    formula: 'MEAN(evaluateM14IndicatorFormula(formula, inputs))',
    aggregation: 'MEAN_PCT',
    unit: '%',
    source: 'state.performanceIndicators / state.indicators',
    owner: 'M14 Monitoring & Evaluation Unit',
    exclusionRules: 'Excludes M15 indicators and any indicator with blank input or division by zero.',
    missingZeroRule: 'Returns null / "—" (UNAVAILABLE) when no indicators evaluate cleanly.',
  },
  {
    code: 'KPI-DEPT-07',
    label: 'Evidence & Document Verification',
    formula: '(APPROVED/DISTRIBUTED docs + verified SHA-256 attachments) / totalItems × 100',
    aggregation: 'RATIO_PCT',
    unit: '%',
    source: 'state.documents / state.evidenceAttachments',
    owner: 'Records & Field Verification Officer',
    exclusionRules: 'Strictly excludes M15, CONFIDENTIAL_M15, and CONFIDENTIAL_HR items.',
    missingZeroRule: 'Returns null / "—" (UNAVAILABLE) when 0 documents and 0 evidence attachments exist.',
  },
];

export const DEPARTMENT_CHART_DICTIONARY: DepartmentChartDictionaryEntry[] = [
  {
    chartId: 'CHART-DEPT-01',
    title: 'Quarterly Plan vs Actual Trajectory',
    chartType: 'LINE',
    source: 'state.quarterlyPlans',
    formula: 'Quarterly plannedTarget vs quarterlyActual chronologically ordered by EFY quarter',
    missingDataRule: 'Unrecorded quarterlyActual values remain null (gap in series, never coerced to 0).',
  },
  {
    chartId: 'CHART-DEPT-02',
    title: 'Module Delivery & Verification Mix',
    chartType: 'BAR',
    source: 'state.records / state.tasks',
    formula: 'Per-module count of Verified/Approved vs Pending/Returned records across allowedModules',
    missingDataRule: 'Only open authorized department modules (excluding M15) are charted.',
  },
  {
    chartId: 'CHART-DEPT-03',
    title: 'Annual Plan & Financial Execution Dial',
    chartType: 'RADIAL',
    source: 'state.quarterlyPlans / state.budgetAllocations / reports',
    formula: 'Displays Plan Attainment %, Budget Utilization %, and Reporting Compliance % side by side',
    missingDataRule: 'Progress bar remains at 0% width while numeric label explicitly reads "—".',
  },
];

export interface DepartmentKpiMetric {
  code: string;
  label: string;
  value: number | null;
  displayValue: string;
  detail: string;
  formula: string;
  numeratorDenominator: string;
  unit: string;
  period: string;
  source: string;
  aggregation: 'COUNT' | 'RATIO_PCT' | 'MEAN_PCT';
  owner: string;
  exclusionRules: string;
  freshnessTimestamp: number;
  status: KpiAvailabilityStatus;
}

export interface DepartmentIndicatorRow {
  id: string;
  code: string;
  name: string;
  module: ModuleCode;
  unit: string;
  baseline: number | null;
  target: number | null;
  actual: number | null;
  evaluatedValue: number | null;
  displayValue: string;
  status: string;
  errorNote?: string;
}

export interface DepartmentApprovalQueueItem {
  id: string;
  entityType: 'PLAN' | 'STANDARDIZED_REPORT' | 'REPORT' | 'O4_REPORT' | 'RECORD' | 'DOCUMENT' | 'INDICATOR';
  code: string;
  title: string;
  module: string;
  status: string;
  updatedAt: number;
}

export interface DepartmentReturnedItem {
  id: string;
  entityType:
    | 'PLAN'
    | 'STANDARDIZED_REPORT'
    | 'REPORT'
    | 'O4_REPORT'
    | 'RECORD'
    | 'TASK'
    | 'DOCUMENT'
    | 'INDICATOR';
  code: string;
  title: string;
  module: string;
  status: string;
  reason: string;
  updatedAt: number;
}

export interface DepartmentModuleMetricRow {
  moduleCode: ModuleCode;
  moduleLabel: string;
  totalRecords: number;
  verifiedRecords: number;
  pendingRecords: number;
  returnedRecords: number;
  activeTasks: number;
  completedTasks: number;
}

export interface DepartmentActivityItem {
  id: string;
  source: 'AUDIT' | 'RECORD' | 'REPORT' | 'TASK' | 'DOCUMENT';
  actionLabel: string;
  summary: string;
  actorName: string;
  module: string;
  timestamp: number;
  status?: string;
}

export interface DepartmentRoleGuidance {
  uxProfileId: UxProfileId;
  uxProfileTitle: string;
  roleCode: UserAccount['roleCode'];
  focusHeading: string;
  focusDescription: string;
  prioritizedRoutes: RouteKey[];
}

export interface DepartmentPlanVsActualPoint {
  periodLabel: string;
  planned: number | null;
  actual: number | null;
  attainmentPct: number | null;
  unit: string;
}

export interface DepartmentDocumentBreakdownRow {
  key: string;
  label: string;
  verifiedCount: number;
  totalCount: number;
  pct: number | null;
}

export interface DepartmentDataQualitySummary {
  unitsRequiringConfirmation: number;
  pendingExpenditureLines: number;
  unverifiedLocationsCount: number;
  quarantinedCount: number;
  saveRevision: number;
  lastSavedAt: number;
}

export interface DepartmentCommandCenterData {
  authorized: boolean;
  denialReason?: string;
  contextContract: DepartmentContextContract;
  department: ApprovedDepartmentBaseline | null;
  allowedModules: ModuleCode[];
  hasProtectedM15Stream: boolean;
  appliedPeriod: string;
  appliedLocationId: string;
  appliedLocationName: string;
  appliedModule: ModuleCode | 'ALL';
  lastSavedAt: number;
  roleGuidance: DepartmentRoleGuidance;
  kpis: {
    operationalRecords: DepartmentKpiMetric;
    planAttainment: DepartmentKpiMetric;
    taskCompletion: DepartmentKpiMetric;
    budgetExecution: DepartmentKpiMetric;
    reportingCompliance: DepartmentKpiMetric;
    indicatorAttainment: DepartmentKpiMetric;
    evidenceVerification: DepartmentKpiMetric;
  };
  recordsSummary: {
    total: number;
    verifiedOrApproved: number;
    pendingReview: number;
    returned: number;
    draft: number;
  };
  tasksSummary: {
    totalActive: number;
    open: number;
    inProgress: number;
    submitted: number;
    returned: number;
    approvedPendingCloseout: number;
    completed: number;
    items: TaskRecord[];
  };
  planningSummary: {
    annualPlansCount: number;
    quarterlyPlansCount: number;
    monthlyPlansCount: number;
    weeklyPlansCount: number;
    activitiesCount: number;
    physicalTargetSum: number | null;
    physicalActualSum: number | null;
    attainmentPct: number | null;
    annualPlans: AnnualPlan[];
    quarterlyPlans: QuarterlyPlan[];
    monthlyPlans: MonthlyPlan[];
    weeklyPlans: WeeklyPlan[];
    plannedActivities: PlannedActivity[];
    series: DepartmentPlanVsActualPoint[];
  };
  budgetSummary: {
    allocatedEtb: number | null;
    committedEtb: number | null;
    utilizedEtb: number | null;
    utilizationPct: number | null;
    allocationLinesCount: number;
    expenditureRecordedLines: number;
    expenditurePendingLines: number;
    ceilingOnlyFromPlan: boolean;
    allocations: BudgetAllocation[];
  };
  reportingSummary: {
    totalReports: number;
    validatedReports: number;
    pendingReviewReports: number;
    returnedOrDraftReports: number;
    compliancePct: number | null;
  };
  indicatorsSummary: {
    totalCount: number;
    evaluatedCount: number;
    meanAttainmentPct: number | null;
    rows: DepartmentIndicatorRow[];
  };
  evidenceSummary: {
    totalDocsAndAttachments: number;
    verifiedCount: number;
    verificationPct: number | null;
    documentsCount: number;
    attachmentsCount: number;
    breakdown: DepartmentDocumentBreakdownRow[];
    recentDocuments: DocumentRecord[];
    recentAttachments: EvidenceAttachmentRecord[];
  };
  moduleBreakdown: DepartmentModuleMetricRow[];
  records: OperationalRecord[];
  departmentNotifications: NotificationAlert[];
  conflictNotices: string[];
  dataQualitySummary: DepartmentDataQualitySummary;
  approvalsAwaitingReview: DepartmentApprovalQueueItem[];
  returnedSubmissions: DepartmentReturnedItem[];
  recentActivity: DepartmentActivityItem[];
  correctiveActions: CorrectiveAction[];
  monitoringRecords: MonitoringRecord[];
}

const LEGACY_DEPARTMENT_NAME_TO_CODE: Record<string, string> = {
  'agricultural extension & gis': 'D01',
  'extension & gis directorate': 'D01',
  'agricultural extension': 'D01',
  'value chain & cooperatives': 'D03',
  'crop production & protection': 'D03',
  'input logistics & warehousing': 'D04',
  'natural resources & watershed': 'D07',
  'forestry & nursery': 'D07',
  'food security & psnp': 'D09',
  'livestock & animal health': 'D11',
  'irrigation & watershed engineering': 'D14',
  'irrigation & schemes': 'D14',
  'wua & o&m governance': 'D16',
};

const VALIDATED_REPORT_STATUSES = new Set(['VERIFIED', 'APPROVED', 'ARCHIVED']);
const PENDING_APPROVAL_STATUSES = new Set([
  'SUBMITTED',
  'UNDER_REVIEW',
  'DEPARTMENT_REVIEW',
  'SUPERVISOR_REVIEW',
  'BUDGET_REVIEW',
  'VALIDATED',
]);
const RETURNED_STATUSES = new Set([
  'RETURNED',
  'REJECTED',
  'RETURNED_FOR_REVISION',
  'RETURNED_FOR_CORRECTION',
]);

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function isNonConfidentialDepartmentTier(tier?: ConfidentialityTier | null): boolean {
  return tier !== 'CONFIDENTIAL_M15' && tier !== 'CONFIDENTIAL_HR';
}

export function resolveExplicitDepartmentCode(
  departmentCode?: string | null,
  departmentLabel?: string | null
): string | null {
  if (departmentCode) {
    const base = resolveDepartmentBaseline(departmentCode);
    if (base) return base.code;
  }
  if (departmentLabel) {
    const trimmed = departmentLabel.trim();
    if (!trimmed) return null;
    const direct = resolveDepartmentBaseline(trimmed);
    if (direct) return direct.code;
    const repCfg = getDepartmentReportingConfig(trimmed);
    if (repCfg) return repCfg.code;
    const mapped = LEGACY_DEPARTMENT_NAME_TO_CODE[trimmed.toLowerCase()];
    if (mapped) return mapped;
  }
  return null;
}

function matchesDepartmentEntity(
  entity: {
    departmentCode?: string | null;
    department?: string | null;
    module?: ModuleCode | 'ALL' | null;
    planId?: string | null;
  },
  targetDeptCode: string,
  deptModulesSet: Set<ModuleCode>,
  deptPlanIds?: Set<string>
): boolean {
  if (entity.module === 'M15') return false;
  if (entity.planId && deptPlanIds && deptPlanIds.has(entity.planId)) {
    return true;
  }
  const explicitCode = resolveExplicitDepartmentCode(entity.departmentCode, entity.department);
  if (explicitCode) {
    return explicitCode === targetDeptCode;
  }
  if (entity.module && entity.module !== 'ALL') {
    return deptModulesSet.has(entity.module);
  }
  return false;
}

function matchesPeriodFilter(
  periodFilter: string,
  periodCandidates: Array<string | undefined | null>,
  periodMetaById: Map<string, { periodCode: string; label: string; gregorianYear: string }>
): boolean {
  if (!periodFilter || periodFilter === 'ALL') return true;
  const target = periodFilter.trim().toLowerCase();
  const meta = periodMetaById.get(periodFilter);
  const aliases = new Set<string>([target]);
  if (meta) {
    aliases.add(meta.periodCode.toLowerCase());
    aliases.add(meta.label.toLowerCase());
    aliases.add(meta.gregorianYear.toLowerCase());
  }
  for (const cand of periodCandidates) {
    if (!cand) continue;
    const lower = cand.trim().toLowerCase();
    if (aliases.has(lower)) return true;
    const candMeta = periodMetaById.get(cand);
    if (candMeta) {
      if (aliases.has(candMeta.periodCode.toLowerCase())) return true;
    }
    for (const alias of aliases) {
      if (alias.length >= 4 && (lower.includes(alias) || alias.includes(lower))) {
        return true;
      }
    }
  }
  return false;
}

function buildRoleGuidance(user: UserAccount): DepartmentRoleGuidance {
  const ux = resolveUxProfile(user.roleCode);
  if (ux.id === 'PROFILE_A_FIELD_EXPERT') {
    return {
      uxProfileId: ux.id,
      uxProfileTitle: ux.profileTitle,
      roleCode: user.roleCode,
      focusHeading: 'Field Execution & Submission Readiness',
      focusDescription:
        'Prioritize assigned operational logs, weekly/monthly tasks, rework returns, and verifiable field evidence in your assigned jurisdiction.',
      prioritizedRoutes: ['tasks', 'planning', 'reports', 'documents'],
    };
  }
  if (ux.id === 'PROFILE_B_TEAM_MANAGER') {
    return {
      uxProfileId: ux.id,
      uxProfileTitle: ux.profileTitle,
      roleCode: user.roleCode,
      focusHeading: 'Supervision, Verification & Task Closeout',
      focusDescription:
        'Verify team field submissions, clear approvals awaiting review (enforcing SoD), monitor overdue deliverables, and close APPROVED tasks.',
      prioritizedRoutes: ['approvals', 'tasks', 'reports', 'm14'],
    };
  }
  if (ux.id === 'PROFILE_C_DEPT_LEADERSHIP') {
    return {
      uxProfileId: ux.id,
      uxProfileTitle: ux.profileTitle,
      roleCode: user.roleCode,
      focusHeading:
        user.roleCode === 'CASE_OFFICER'
          ? 'Specialist Oversight & Safeguard Segregation'
          : 'Specialist Oversight & Workforce Governance',
      focusDescription:
        user.roleCode === 'CASE_OFFICER'
          ? 'Monitor general departmental approvals and M&E progress here; encrypted M15 grievance dossiers remain isolated in the Safeguard Vault.'
          : 'Track departmental planning, budget execution, and approvals here; confidential HR staffing PII remains isolated inside the HR Vault.',
      prioritizedRoutes:
        user.roleCode === 'CASE_OFFICER'
          ? ['approvals', 'm15', 'reports', 'm14']
          : ['approvals', 'hr', 'planning', 'reports'],
    };
  }
  return {
    uxProfileId: ux.id,
    uxProfileTitle: ux.profileTitle,
    roleCode: user.roleCode,
    focusHeading: 'Executive Governance, Audit & Department Oversight',
    focusDescription:
      'Oversee cross-department delivery, budget vs expenditure integrity, data quality blocks, and institution-wide compliance across D01–D18.',
    prioritizedRoutes: ['dashboard', 'approvals', 'planning', 'audit'],
  };
}

function buildLocationSubtreeChecker(
  selectedLocationId: string,
  locations: LocationUnit[]
): (locId: string) => boolean {
  if (!selectedLocationId || selectedLocationId === 'ALL') {
    return () => true;
  }
  const locMap = new Map(locations.map((l) => [l.id, l]));
  const selected = locMap.get(selectedLocationId);
  if (!selected || selected.level === 'REGION') {
    return () => true;
  }
  return (locId: string) => {
    if (locId === selectedLocationId) return true;
    let cursor = locMap.get(locId);
    const visited = new Set<string>();
    while (cursor) {
      if (cursor.id === selectedLocationId) return true;
      if (cursor.path?.includes(selectedLocationId)) return true;
      if (!cursor.parentId || visited.has(cursor.id)) break;
      visited.add(cursor.id);
      cursor = locMap.get(cursor.parentId);
    }
    return false;
  };
}

export function resolveDepartmentContext(
  user: UserAccount,
  state: CentralAppState,
  input?: {
    departmentCode?: string;
    reportingPeriod?: string;
    locationId?: string;
    moduleFilter?: ModuleCode | 'ALL';
  }
): {
  authorized: boolean;
  denialReason?: string;
  department: ApprovedDepartmentBaseline | null;
  allowedModules: ModuleCode[];
  hasProtectedM15Stream: boolean;
  contract: DepartmentContextContract;
} {
  const requestedDept =
    input?.departmentCode ||
    (state.preferences.activeDepartmentCode && state.preferences.activeDepartmentCode !== 'ALL'
      ? state.preferences.activeDepartmentCode
      : user.departmentId || 'D01');
  const access = canAccessDepartment(user, requestedDept);
  const resolvedCode = access.normalizedCode || requestedDept;
  const dept = APPROVED_DEPARTMENTS_18.find((d) => d.code === resolvedCode) || null;
  const rawModules = dept ? DEPARTMENT_MODULE_RELATIONS[dept.code] || [dept.primaryModule] : [];
  const hasProtectedM15Stream = rawModules.includes('M15');
  const allowedModules: ModuleCode[] = rawModules.filter((m) => m !== 'M15');

  const requestedMod = input?.moduleFilter || 'ALL';
  const appliedModule: ModuleCode | 'ALL' =
    requestedMod !== 'ALL' && allowedModules.includes(requestedMod) ? requestedMod : 'ALL';

  const strict = state.config.enforceStrictLocationScope;
  const locMap = new Map(state.locations.map((l) => [l.id, l]));
  const fallbackLocId =
    user.assignedLocationId && locMap.has(user.assignedLocationId)
      ? user.assignedLocationId
      : state.config.organizationUnitId || 'loc-oromia';
  const requestedLoc = input?.locationId;
  const appliedLocationId =
    requestedLoc &&
    locMap.has(requestedLoc) &&
    isWithinUserScope(user, requestedLoc, state.locations, strict)
      ? requestedLoc
      : fallbackLocId;
  const appliedLocationName = locMap.get(appliedLocationId)?.name || 'Oromia Regional Bureau';

  const ux = resolveUxProfile(user.roleCode);
  const appliedPeriod =
    input?.reportingPeriod || state.preferences.activeReportingPeriodFilter || 'ALL';

  return {
    authorized: Boolean(access.allowed && dept),
    denialReason: access.allowed ? undefined : access.reason || 'Department access restricted.',
    department: dept,
    allowedModules,
    hasProtectedM15Stream,
    contract: {
      departmentCode: dept?.code || resolvedCode,
      reportingPeriod: appliedPeriod,
      locationId: appliedLocationId,
      locationName: appliedLocationName,
      moduleFilter: appliedModule,
      scopeType: user.scopeType || (user.roleCode === 'ADMIN' ? 'INSTITUTION' : 'GEOGRAPHIC'),
      uxProfileId: ux.id,
      uxProfileTitle: ux.profileTitle,
      freshnessTimestamp: state.lastSavedAt || 0,
      saveRevision: state.saveRevision || 0,
    },
  };
}

export function buildDepartmentCommandCenterData(
  state: CentralAppState,
  currentUser: UserAccount,
  departmentCode: string,
  options?: {
    reportingPeriod?: string;
    locationId?: string;
    moduleFilter?: ModuleCode | 'ALL';
  }
): DepartmentCommandCenterData {
  const ctx = resolveDepartmentContext(currentUser, state, {
    departmentCode,
    reportingPeriod: options?.reportingPeriod ?? 'ALL',
    locationId: options?.locationId,
    moduleFilter: options?.moduleFilter,
  });
  const dept = ctx.department;
  const appliedPeriod = ctx.contract.reportingPeriod;
  const appliedLocationId = ctx.contract.locationId;
  const appliedLocationName = ctx.contract.locationName;
  const appliedModule = ctx.contract.moduleFilter;
  const allowedModules = ctx.allowedModules;
  const hasProtectedM15Stream = ctx.hasProtectedM15Stream;
  const roleGuidance = buildRoleGuidance(currentUser);
  const freshnessTimestamp = state.lastSavedAt || 0;

  const emptyKpi = (code: string): DepartmentKpiMetric => {
    const dict = DEPARTMENT_KPI_DICTIONARY.find((d) => d.code === code)!;
    return {
      code: dict.code,
      label: dict.label,
      value: null,
      displayValue: '—',
      detail: 'Unavailable',
      formula: dict.formula,
      numeratorDenominator: '—',
      unit: dict.unit,
      period: appliedPeriod,
      source: dict.source,
      aggregation: dict.aggregation,
      owner: dict.owner,
      exclusionRules: dict.exclusionRules,
      freshnessTimestamp,
      status: 'UNAVAILABLE',
    };
  };

  if (!ctx.authorized || !dept) {
    return {
      authorized: false,
      denialReason: ctx.denialReason || 'Department access restricted.',
      contextContract: ctx.contract,
      department: dept,
      allowedModules: [],
      hasProtectedM15Stream: false,
      appliedPeriod,
      appliedLocationId,
      appliedLocationName,
      appliedModule: 'ALL',
      lastSavedAt: freshnessTimestamp,
      roleGuidance,
      kpis: {
        operationalRecords: emptyKpi('KPI-DEPT-01'),
        planAttainment: emptyKpi('KPI-DEPT-02'),
        taskCompletion: emptyKpi('KPI-DEPT-03'),
        budgetExecution: emptyKpi('KPI-DEPT-04'),
        reportingCompliance: emptyKpi('KPI-DEPT-05'),
        indicatorAttainment: emptyKpi('KPI-DEPT-06'),
        evidenceVerification: emptyKpi('KPI-DEPT-07'),
      },
      recordsSummary: { total: 0, verifiedOrApproved: 0, pendingReview: 0, returned: 0, draft: 0 },
      tasksSummary: {
        totalActive: 0,
        open: 0,
        inProgress: 0,
        submitted: 0,
        returned: 0,
        approvedPendingCloseout: 0,
        completed: 0,
        items: [],
      },
      planningSummary: {
        annualPlansCount: 0,
        quarterlyPlansCount: 0,
        monthlyPlansCount: 0,
        weeklyPlansCount: 0,
        activitiesCount: 0,
        physicalTargetSum: null,
        physicalActualSum: null,
        attainmentPct: null,
        annualPlans: [],
        quarterlyPlans: [],
        monthlyPlans: [],
        weeklyPlans: [],
        plannedActivities: [],
        series: [],
      },
      budgetSummary: {
        allocatedEtb: null,
        committedEtb: null,
        utilizedEtb: null,
        utilizationPct: null,
        allocationLinesCount: 0,
        expenditureRecordedLines: 0,
        expenditurePendingLines: 0,
        ceilingOnlyFromPlan: false,
        allocations: [],
      },
      reportingSummary: {
        totalReports: 0,
        validatedReports: 0,
        pendingReviewReports: 0,
        returnedOrDraftReports: 0,
        compliancePct: null,
      },
      indicatorsSummary: { totalCount: 0, evaluatedCount: 0, meanAttainmentPct: null, rows: [] },
      evidenceSummary: {
        totalDocsAndAttachments: 0,
        verifiedCount: 0,
        verificationPct: null,
        documentsCount: 0,
        attachmentsCount: 0,
        breakdown: [],
        recentDocuments: [],
        recentAttachments: [],
      },
      moduleBreakdown: [],
      records: [],
      departmentNotifications: [],
      conflictNotices: [],
      dataQualitySummary: {
        unitsRequiringConfirmation: 0,
        pendingExpenditureLines: 0,
        unverifiedLocationsCount: 0,
        quarantinedCount: 0,
        saveRevision: state.saveRevision || 0,
        lastSavedAt: freshnessTimestamp,
      },
      approvalsAwaitingReview: [],
      returnedSubmissions: [],
      recentActivity: [],
      correctiveActions: [],
      monitoringRecords: [],
    };
  }

  const strict = state.config.enforceStrictLocationScope;
  const activeModuleSet = new Set<ModuleCode>(
    appliedModule === 'ALL' ? allowedModules : [appliedModule]
  );
  const fullOpenModuleSet = new Set<ModuleCode>(allowedModules);
  const periodMetaById = new Map(
    state.reportingPeriods.map((p) => [
      p.id,
      { periodCode: p.periodCode, label: p.label, gregorianYear: p.gregorianYear },
    ])
  );
  const matchesSelectedLocationFilter = buildLocationSubtreeChecker(appliedLocationId, state.locations);
  const inScopeLoc = (locId: string) =>
    isWithinUserScope(currentUser, locId, state.locations, strict) &&
    matchesSelectedLocationFilter(locId);

  const dictByCode = new Map(DEPARTMENT_KPI_DICTIONARY.map((d) => [d.code, d]));
  const metaOf = (code: string) => dictByCode.get(code)!;

  // 1. Operational Records (strictly excluding M15 and confidential tiers)
  const baseDeptRecordsForBreakdown: OperationalRecord[] = state.records.filter(
    (r) =>
      r.module !== 'M15' &&
      isNonConfidentialDepartmentTier(r.confidentiality) &&
      fullOpenModuleSet.has(r.module) &&
      inScopeLoc(r.locationId) &&
      matchesPeriodFilter(appliedPeriod, [r.reportingPeriod], periodMetaById)
  );
  const deptRecords: OperationalRecord[] = baseDeptRecordsForBreakdown.filter((r) =>
    activeModuleSet.has(r.module)
  );

  const verifiedOrApprovedRecords = deptRecords.filter(
    (r) => r.status === 'VERIFIED' || r.status === 'APPROVED'
  ).length;
  const pendingReviewRecords = deptRecords.filter(
    (r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW'
  ).length;
  const returnedRecords = deptRecords.filter(
    (r) => r.status === 'RETURNED' || r.status === 'REJECTED'
  ).length;
  const draftRecords = deptRecords.filter((r) => r.status === 'DRAFT').length;
  const recRate =
    deptRecords.length > 0 ? round1((verifiedOrApprovedRecords / deptRecords.length) * 100) : null;

  const operationalRecordsKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-01',
    label: metaOf('KPI-DEPT-01').label,
    value: deptRecords.length,
    displayValue: String(deptRecords.length),
    detail:
      recRate !== null
        ? `${verifiedOrApprovedRecords} verified (${recRate}%)`
        : '0 records in authorized scope',
    formula: metaOf('KPI-DEPT-01').formula,
    numeratorDenominator: `${verifiedOrApprovedRecords} / ${deptRecords.length}`,
    unit: metaOf('KPI-DEPT-01').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-01').source,
    aggregation: metaOf('KPI-DEPT-01').aggregation,
    owner: metaOf('KPI-DEPT-01').owner,
    exclusionRules: metaOf('KPI-DEPT-01').exclusionRules,
    freshnessTimestamp,
    status: deptRecords.length > 0 ? 'AVAILABLE' : 'ZERO',
  };

  // 2. Planning Hierarchy (Annual -> Quarterly -> Monthly -> Weekly -> PlannedActivities)
  const annualPlans = state.annualPlans.filter(
    (p) =>
      inScopeLoc(p.locationId) &&
      matchesDepartmentEntity(p, dept.code, activeModuleSet) &&
      matchesPeriodFilter(appliedPeriod, [p.fiscalYearLabel, p.ethiopianFiscalYear], periodMetaById)
  );
  const deptAnnualPlanIds = new Set(annualPlans.map((p) => p.id));

  const quarterlyPlans = state.quarterlyPlans.filter(
    (p) =>
      inScopeLoc(p.locationId) &&
      matchesDepartmentEntity(
        { departmentCode: p.departmentCode, department: p.department, module: p.module, planId: p.annualPlanId },
        dept.code,
        activeModuleSet,
        deptAnnualPlanIds
      ) &&
      matchesPeriodFilter(
        appliedPeriod,
        [p.quarter, `${p.fiscalYearLabel}-${p.quarter}`, p.fiscalYearLabel],
        periodMetaById
      )
  );
  const deptQuarterlyIds = new Set(quarterlyPlans.map((q) => q.id));
  const allDeptPlanIds = new Set<string>([...deptAnnualPlanIds, ...deptQuarterlyIds]);

  const monthlyPlans = state.monthlyPlans.filter(
    (p) =>
      inScopeLoc(p.locationId) &&
      matchesDepartmentEntity(
        { departmentCode: p.departmentCode, department: p.department, module: p.module, planId: p.quarterlyPlanId },
        dept.code,
        activeModuleSet,
        allDeptPlanIds
      ) &&
      matchesPeriodFilter(appliedPeriod, [p.monthLabel, p.ethiopianMonthLabel], periodMetaById)
  );
  monthlyPlans.forEach((m) => allDeptPlanIds.add(m.id));

  const weeklyPlans = state.weeklyPlans.filter(
    (p) =>
      inScopeLoc(p.locationId) &&
      matchesDepartmentEntity(
        { departmentCode: p.departmentCode, department: p.department, module: p.module, planId: p.monthlyPlanId },
        dept.code,
        activeModuleSet,
        allDeptPlanIds
      ) &&
      matchesPeriodFilter(appliedPeriod, [p.weekStartDate, p.weekEndDate], periodMetaById)
  );
  weeklyPlans.forEach((w) => allDeptPlanIds.add(w.id));

  const plannedActivities = state.plannedActivities.filter(
    (a) =>
      inScopeLoc(a.locationId) &&
      matchesDepartmentEntity(
        { departmentCode: a.departmentCode, department: a.department, module: a.module, planId: a.planId },
        dept.code,
        activeModuleSet,
        allDeptPlanIds
      )
  );

  // Compute Plan Attainment honestly
  const qWithActuals = quarterlyPlans.filter(
    (q) => typeof q.quarterlyTarget === 'number' && q.quarterlyTarget > 0 && typeof q.quarterlyActual === 'number'
  );
  const aWithActuals = plannedActivities.filter(
    (a) => typeof a.plannedTarget === 'number' && a.plannedTarget > 0 && typeof a.actualAchieved === 'number'
  );

  let physicalTargetSum: number | null = null;
  let physicalActualSum: number | null = null;
  let planAttainmentPct: number | null = null;
  let planFormula = metaOf('KPI-DEPT-02').formula;
  let planMissingDetail = 'No quarterly plan target or actuals recorded';

  if (qWithActuals.length > 0) {
    physicalTargetSum = qWithActuals.reduce((s, q) => s + (q.quarterlyTarget || 0), 0);
    physicalActualSum = qWithActuals.reduce((s, q) => s + (q.quarterlyActual || 0), 0);
    planAttainmentPct = physicalTargetSum > 0 ? round1((physicalActualSum / physicalTargetSum) * 100) : null;
  } else if (aWithActuals.length > 0) {
    physicalTargetSum = aWithActuals.reduce((s, a) => s + (a.plannedTarget || 0), 0);
    physicalActualSum = aWithActuals.reduce((s, a) => s + (a.actualAchieved || 0), 0);
    planAttainmentPct = physicalTargetSum > 0 ? round1((physicalActualSum / physicalTargetSum) * 100) : null;
    planFormula = 'SUM(activity.actualAchieved) / SUM(activity.plannedTarget) × 100';
  } else if (annualPlans.length > 0 || quarterlyPlans.length > 0 || plannedActivities.length > 0) {
    const targetOnly = quarterlyPlans.reduce((s, q) => s + (q.quarterlyTarget || 0), 0);
    physicalTargetSum = targetOnly > 0 ? targetOnly : null;
    planMissingDetail = 'Actuals pending — target exists without validated actuals';
  }

  const planSeries: DepartmentPlanVsActualPoint[] = [...quarterlyPlans]
    .sort((a, b) => `${a.fiscalYearLabel}-${a.quarter}`.localeCompare(`${b.fiscalYearLabel}-${b.quarter}`))
    .map((q) => {
      const att =
        typeof q.quarterlyTarget === 'number' && q.quarterlyTarget > 0 && typeof q.quarterlyActual === 'number'
          ? round1((q.quarterlyActual / q.quarterlyTarget) * 100)
          : null;
      return {
        periodLabel: `${q.fiscalYearLabel} ${q.quarter}`,
        planned: q.quarterlyTarget,
        actual: typeof q.quarterlyActual === 'number' ? q.quarterlyActual : null,
        attainmentPct: att,
        unit: q.targetUnit,
      };
    });

  const planAttainmentKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-02',
    label: metaOf('KPI-DEPT-02').label,
    value: planAttainmentPct,
    displayValue: planAttainmentPct !== null ? `${planAttainmentPct}%` : '—',
    detail:
      planAttainmentPct !== null
        ? `${physicalActualSum?.toLocaleString()} / ${physicalTargetSum?.toLocaleString()} across ${qWithActuals.length || aWithActuals.length} plan lines`
        : planMissingDetail,
    formula: planFormula,
    numeratorDenominator:
      physicalActualSum !== null && physicalTargetSum !== null
        ? `${physicalActualSum} / ${physicalTargetSum}`
        : 'Actuals or targets missing',
    unit: metaOf('KPI-DEPT-02').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-02').source,
    aggregation: metaOf('KPI-DEPT-02').aggregation,
    owner: metaOf('KPI-DEPT-02').owner,
    exclusionRules: metaOf('KPI-DEPT-02').exclusionRules,
    freshnessTimestamp,
    status: planAttainmentPct !== null ? 'AVAILABLE' : 'UNAVAILABLE',
  };

  // 3. Tasks (WF-04: never merge APPROVED into COMPLETED)
  const baseDeptTasksForBreakdown: TaskRecord[] = state.tasks
    .filter(
      (t) =>
        t.module !== 'M15' &&
        fullOpenModuleSet.has(t.module) &&
        inScopeLoc(t.locationId)
    )
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

  const deptTasks = baseDeptTasksForBreakdown.filter((t) => activeModuleSet.has(t.module));

  const openCount = deptTasks.filter((t) => t.status === 'OPEN').length;
  const inProgressCount = deptTasks.filter((t) => t.status === 'IN_PROGRESS').length;
  const submittedCount = deptTasks.filter((t) => t.status === 'SUBMITTED').length;
  const returnedCount = deptTasks.filter((t) => t.status === 'RETURNED').length;
  const approvedPendingCloseoutCount = deptTasks.filter((t) => t.status === 'APPROVED').length;
  const completedCount = deptTasks.filter((t) => t.status === 'COMPLETED').length;
  const taskCompletionPct =
    deptTasks.length > 0 ? round1((completedCount / deptTasks.length) * 100) : null;

  const taskCompletionKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-03',
    label: metaOf('KPI-DEPT-03').label,
    value: taskCompletionPct,
    displayValue: taskCompletionPct !== null ? `${taskCompletionPct}%` : '—',
    detail:
      deptTasks.length > 0
        ? `${completedCount} completed · ${approvedPendingCloseoutCount} approved (pending closeout) · ${submittedCount} review`
        : 'No tasks assigned to this department scope',
    formula: metaOf('KPI-DEPT-03').formula,
    numeratorDenominator: `${completedCount} / ${deptTasks.length}`,
    unit: metaOf('KPI-DEPT-03').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-03').source,
    aggregation: metaOf('KPI-DEPT-03').aggregation,
    owner: metaOf('KPI-DEPT-03').owner,
    exclusionRules: metaOf('KPI-DEPT-03').exclusionRules,
    freshnessTimestamp,
    status: taskCompletionPct !== null ? 'AVAILABLE' : 'UNAVAILABLE',
  };

  // Module breakdown for multi-module BarChart (strictly open authorized modules)
  const moduleBreakdown: DepartmentModuleMetricRow[] = allowedModules.map((mod) => {
    const modRecs = baseDeptRecordsForBreakdown.filter((r) => r.module === mod);
    const modTasks = baseDeptTasksForBreakdown.filter((t) => t.module === mod);
    return {
      moduleCode: mod,
      moduleLabel: `${mod} · ${MODULE_METADATA[mod]?.shortName || mod}`,
      totalRecords: modRecs.length,
      verifiedRecords: modRecs.filter((r) => r.status === 'VERIFIED' || r.status === 'APPROVED').length,
      pendingRecords: modRecs.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length,
      returnedRecords: modRecs.filter((r) => r.status === 'RETURNED' || r.status === 'REJECTED').length,
      activeTasks: modTasks.length,
      completedTasks: modTasks.filter((t) => t.status === 'COMPLETED').length,
    };
  });

  // 4. Budget Execution vs Allocation (Budget Honesty Guard: expenditureRecorded === true & actual !== null)
  const deptAllocations = state.budgetAllocations.filter(
    (b) =>
      inScopeLoc(b.locationId) &&
      matchesDepartmentEntity(
        { department: b.department, planId: b.planId },
        dept.code,
        activeModuleSet,
        allDeptPlanIds
      ) &&
      matchesPeriodFilter(appliedPeriod, [b.fiscalYearLabel, b.ethiopianFiscalYear], periodMetaById)
  );

  let allocatedEtb: number | null = null;
  let committedEtb: number | null = null;
  let utilizedEtb: number | null = null;
  let utilizationPct: number | null = null;
  let ceilingOnlyFromPlan = false;
  const recordedLines = deptAllocations.filter(
    (b) => b.expenditureRecorded === true && typeof b.actualExpenditureEtb === 'number'
  );
  const pendingLines = deptAllocations.length - recordedLines.length;

  if (deptAllocations.length > 0) {
    allocatedEtb = deptAllocations.reduce((s, b) => s + (b.allocatedAmountEtb || 0), 0);
    committedEtb = deptAllocations.reduce((s, b) => s + (b.committedAmountEtb || 0), 0);
    if (recordedLines.length > 0) {
      utilizedEtb = recordedLines.reduce((s, b) => s + (b.actualExpenditureEtb || 0), 0);
      if (allocatedEtb > 0) {
        utilizationPct = round1((utilizedEtb / allocatedEtb) * 100);
      }
    }
  } else if (annualPlans.length > 0) {
    const planBudget = annualPlans.reduce((s, p) => s + (p.totalBudgetEtb || 0), 0);
    if (planBudget > 0) {
      allocatedEtb = planBudget;
      ceilingOnlyFromPlan = true;
    }
  }

  const budgetExecutionKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-04',
    label: metaOf('KPI-DEPT-04').label,
    value: utilizationPct,
    displayValue: utilizationPct !== null ? `${utilizationPct}%` : '—',
    detail:
      utilizationPct !== null && allocatedEtb !== null && utilizedEtb !== null
        ? `${utilizedEtb.toLocaleString()} ETB utilized of ${allocatedEtb.toLocaleString()} ETB`
        : allocatedEtb !== null
          ? `${allocatedEtb.toLocaleString()} ETB ceiling · Expenditure ledger pending`
          : 'No budget allocation lines recorded',
    formula: metaOf('KPI-DEPT-04').formula,
    numeratorDenominator:
      utilizedEtb !== null && allocatedEtb !== null
        ? `${utilizedEtb.toLocaleString()} / ${allocatedEtb.toLocaleString()} ETB`
        : 'Expenditure ledger not recorded',
    unit: metaOf('KPI-DEPT-04').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-04').source,
    aggregation: metaOf('KPI-DEPT-04').aggregation,
    owner: metaOf('KPI-DEPT-04').owner,
    exclusionRules: metaOf('KPI-DEPT-04').exclusionRules,
    freshnessTimestamp,
    status: utilizationPct !== null ? 'AVAILABLE' : 'UNAVAILABLE',
  };

  // 5. Reporting Compliance (Standardized, Legacy, O4 Reports excluding confidential M15/HR)
  const scopedStdReports: StandardizedReportInstance[] = state.standardizedReports.filter((r) => {
    if (!isNonConfidentialDepartmentTier(r.confidentiality)) return false;
    if (!inScopeLoc(r.locationId)) return false;
    if (
      !matchesPeriodFilter(
        appliedPeriod,
        [r.reportingPeriodId, r.header?.reportingMonth],
        periodMetaById
      )
    ) {
      return false;
    }
    const rDept = resolveExplicitDepartmentCode(r.departmentCode, r.header?.departmentOrProcess);
    if (rDept) return rDept === dept.code;
    return false;
  });

  const scopedLegacyReports: Report[] = state.reports.filter((r) => {
    if (r.moduleScope === 'M15' || !isNonConfidentialDepartmentTier(r.confidentiality)) return false;
    if (!inScopeLoc(r.locationId)) return false;
    if (!matchesPeriodFilter(appliedPeriod, [r.reportingPeriodId], periodMetaById)) return false;
    return matchesDepartmentEntity(
      { departmentCode: r.departmentCode, department: r.department, module: r.moduleScope },
      dept.code,
      activeModuleSet
    );
  });

  const scopedO4Reports: O4Report[] = state.o4Reports.filter((r) => {
    if (!isNonConfidentialDepartmentTier(r.confidentiality)) return false;
    if (!inScopeLoc(r.locationId)) return false;
    if (!matchesPeriodFilter(appliedPeriod, [r.reportingPeriodId], periodMetaById)) return false;
    const rDept = resolveExplicitDepartmentCode(r.departmentCode, r.department);
    return rDept === dept.code;
  });

  const allDeptReports = [
    ...scopedStdReports.map((r) => ({ id: r.id, status: r.status })),
    ...scopedLegacyReports.map((r) => ({ id: r.id, status: r.status })),
    ...scopedO4Reports.map((r) => ({ id: r.id, status: r.status })),
  ];
  const validatedReportsCount = allDeptReports.filter((r) => VALIDATED_REPORT_STATUSES.has(r.status)).length;
  const pendingReviewReportsCount = allDeptReports.filter((r) => PENDING_APPROVAL_STATUSES.has(r.status)).length;
  const returnedOrDraftReportsCount =
    allDeptReports.length - validatedReportsCount - pendingReviewReportsCount;
  const compliancePct =
    allDeptReports.length > 0 ? round1((validatedReportsCount / allDeptReports.length) * 100) : null;

  const reportingComplianceKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-05',
    label: metaOf('KPI-DEPT-05').label,
    value: compliancePct,
    displayValue: compliancePct !== null ? `${compliancePct}%` : '—',
    detail:
      allDeptReports.length > 0
        ? `${validatedReportsCount} validated of ${allDeptReports.length} submitted/draft reports`
        : 'No department reports filed for period',
    formula: metaOf('KPI-DEPT-05').formula,
    numeratorDenominator: `${validatedReportsCount} / ${allDeptReports.length}`,
    unit: metaOf('KPI-DEPT-05').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-05').source,
    aggregation: metaOf('KPI-DEPT-05').aggregation,
    owner: metaOf('KPI-DEPT-05').owner,
    exclusionRules: metaOf('KPI-DEPT-05').exclusionRules,
    freshnessTimestamp,
    status: compliancePct !== null ? 'AVAILABLE' : 'UNAVAILABLE',
  };

  // 6. M14 Performance Indicators (Authoritative formula evaluation, never fabricating on blank/div0)
  const legacyIndicators: IndicatorRecord[] = state.indicators.filter(
    (ind) =>
      ind.module !== 'M15' &&
      activeModuleSet.has(ind.module) &&
      inScopeLoc(ind.locationId) &&
      matchesPeriodFilter(appliedPeriod, [ind.reportingPeriod], periodMetaById)
  );
  const planningIndicators: PerformanceIndicator[] = state.performanceIndicators.filter(
    (ind) =>
      ind.module !== 'M15' &&
      inScopeLoc(ind.locationId) &&
      matchesPeriodFilter(appliedPeriod, [ind.reportingPeriod], periodMetaById) &&
      matchesDepartmentEntity(
        { department: ind.department, module: ind.module, planId: ind.linkedPlanId },
        dept.code,
        activeModuleSet,
        allDeptPlanIds
      )
  );

  const indicatorRows: DepartmentIndicatorRow[] = [
    ...planningIndicators.map((ind) => {
      const ev = evaluateM14IndicatorFormula(ind.formula, {
        actual: ind.actual,
        target: ind.target,
        baseline: ind.baseline,
        previousActual: ind.previousActual,
      });
      return {
        id: ind.id,
        code: ind.code,
        name: ind.name,
        module: ind.module,
        unit: ind.unit,
        baseline: ind.baseline,
        target: ind.target,
        actual: ind.actual,
        evaluatedValue: ev.value,
        displayValue: ev.value !== null ? `${ev.value}%` : '—',
        status: ind.status,
        errorNote: ev.error,
      };
    }),
    ...legacyIndicators.map((ind) => {
      const ev = evaluateM14IndicatorFormula(ind.formula, {
        actual: ind.actual,
        target: ind.target,
        baseline: ind.baseline,
        previousActual: ind.previousActual,
      });
      return {
        id: ind.id,
        code: ind.code,
        name: ind.name,
        module: ind.module,
        unit: ind.unit,
        baseline: ind.baseline,
        target: ind.target,
        actual: ind.actual,
        evaluatedValue: ev.value,
        displayValue: ev.value !== null ? `${ev.value}%` : '—',
        status: ind.status,
        errorNote: ev.error,
      };
    }),
  ];

  const validIndicatorScores = indicatorRows
    .map((r) => r.evaluatedValue)
    .filter((v): v is number => v !== null);
  const meanIndicatorAttainment =
    validIndicatorScores.length > 0
      ? round1(validIndicatorScores.reduce((s, v) => s + v, 0) / validIndicatorScores.length)
      : null;

  const indicatorAttainmentKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-06',
    label: metaOf('KPI-DEPT-06').label,
    value: meanIndicatorAttainment,
    displayValue: meanIndicatorAttainment !== null ? `${meanIndicatorAttainment}%` : '—',
    detail:
      validIndicatorScores.length > 0
        ? `${validIndicatorScores.length} formula-evaluated KPI(s) in department scope`
        : 'No evaluated indicators with complete actual & target inputs',
    formula: metaOf('KPI-DEPT-06').formula,
    numeratorDenominator: `${validIndicatorScores.length} evaluated / ${indicatorRows.length} total`,
    unit: metaOf('KPI-DEPT-06').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-06').source,
    aggregation: metaOf('KPI-DEPT-06').aggregation,
    owner: metaOf('KPI-DEPT-06').owner,
    exclusionRules: metaOf('KPI-DEPT-06').exclusionRules,
    freshnessTimestamp,
    status: meanIndicatorAttainment !== null ? 'AVAILABLE' : 'UNAVAILABLE',
  };

  // 7. Evidence & Document Verification (strictly excluding M15, CONFIDENTIAL_M15, CONFIDENTIAL_HR)
  const deptDocs: DocumentRecord[] = state.documents.filter(
    (d) =>
      d.module !== 'M15' &&
      isNonConfidentialDepartmentTier(d.confidentiality) &&
      activeModuleSet.has(d.module) &&
      inScopeLoc(d.locationId) &&
      matchesPeriodFilter(appliedPeriod, [d.reportingPeriod], periodMetaById)
  );
  const deptAttachments: EvidenceAttachmentRecord[] = (state.evidenceAttachments || []).filter(
    (att) =>
      att.module !== 'M15' &&
      isNonConfidentialDepartmentTier(att.confidentiality) &&
      (att.module === 'ALL' ? false : activeModuleSet.has(att.module)) &&
      inScopeLoc(att.locationId)
  );

  const verifiedDocs = deptDocs.filter((d) => d.status === 'APPROVED' || d.status === 'DISTRIBUTED').length;
  const verifiedAtts = deptAttachments.filter((a) => Boolean(a.verifiedIntegrity && a.sha256Checksum)).length;
  const totalEvidenceItems = deptDocs.length + deptAttachments.length;
  const verifiedEvidenceItems = verifiedDocs + verifiedAtts;
  const evidencePct =
    totalEvidenceItems > 0 ? round1((verifiedEvidenceItems / totalEvidenceItems) * 100) : null;

  const docBreakdownMap = new Map<string, { label: string; verified: number; total: number }>();
  for (const d of deptDocs) {
    const cur = docBreakdownMap.get(d.templateType) || {
      label: d.templateType.replace(/_/g, ' '),
      verified: 0,
      total: 0,
    };
    cur.total += 1;
    if (d.status === 'APPROVED' || d.status === 'DISTRIBUTED') cur.verified += 1;
    docBreakdownMap.set(d.templateType, cur);
  }
  if (deptAttachments.length > 0) {
    docBreakdownMap.set('ATTACHMENTS', {
      label: 'SHA-256 Field Attachments',
      verified: verifiedAtts,
      total: deptAttachments.length,
    });
  }
  const evidenceBreakdown: DepartmentDocumentBreakdownRow[] = Array.from(docBreakdownMap.entries()).map(
    ([key, val]) => ({
      key,
      label: val.label,
      verifiedCount: val.verified,
      totalCount: val.total,
      pct: val.total > 0 ? round1((val.verified / val.total) * 100) : null,
    })
  );

  const evidenceVerificationKpi: DepartmentKpiMetric = {
    code: 'KPI-DEPT-07',
    label: metaOf('KPI-DEPT-07').label,
    value: evidencePct,
    displayValue: evidencePct !== null ? `${evidencePct}%` : '—',
    detail:
      totalEvidenceItems > 0
        ? `${verifiedEvidenceItems} of ${totalEvidenceItems} docs & checksummed evidence verified`
        : 'No documents or evidence items registered in scope',
    formula: metaOf('KPI-DEPT-07').formula,
    numeratorDenominator: `${verifiedEvidenceItems} / ${totalEvidenceItems}`,
    unit: metaOf('KPI-DEPT-07').unit,
    period: appliedPeriod,
    source: metaOf('KPI-DEPT-07').source,
    aggregation: metaOf('KPI-DEPT-07').aggregation,
    owner: metaOf('KPI-DEPT-07').owner,
    exclusionRules: metaOf('KPI-DEPT-07').exclusionRules,
    freshnessTimestamp,
    status: evidencePct !== null ? 'AVAILABLE' : 'UNAVAILABLE',
  };

  // 8. Scoped Approvals Awaiting Review across Plans, Reports, Records, Docs, Indicators
  const approvalsAwaitingReview: DepartmentApprovalQueueItem[] = [
    ...annualPlans
      .filter((p) => PENDING_APPROVAL_STATUSES.has(p.status))
      .map((p) => ({
        id: p.id,
        entityType: 'PLAN' as const,
        code: p.planCode,
        title: p.title,
        module: p.module,
        status: p.status,
        updatedAt: p.updatedAt,
      })),
    ...quarterlyPlans
      .filter((p) => PENDING_APPROVAL_STATUSES.has(p.status))
      .map((p) => ({
        id: p.id,
        entityType: 'PLAN' as const,
        code: p.planCode,
        title: p.title,
        module: p.module,
        status: p.status,
        updatedAt: p.updatedAt,
      })),
    ...scopedStdReports
      .filter((r) => PENDING_APPROVAL_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'STANDARDIZED_REPORT' as const,
        code: r.reportCode,
        title: r.header?.reportTitle || r.reportCode,
        module: r.departmentCode || 'REPORT',
        status: r.status,
        updatedAt: r.updatedAt,
      })),
    ...scopedLegacyReports
      .filter((r) => PENDING_APPROVAL_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'REPORT' as const,
        code: r.reportCode,
        title: r.title,
        module: r.moduleScope,
        status: r.status,
        updatedAt: r.updatedAt,
      })),
    ...scopedO4Reports
      .filter((r) => PENDING_APPROVAL_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'O4_REPORT' as const,
        code: r.o4ReportCode,
        title: r.title,
        module: dept.primaryModule,
        status: r.status,
        updatedAt: r.updatedAt,
      })),
    ...deptRecords
      .filter((r) => PENDING_APPROVAL_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'RECORD' as const,
        code: r.referenceCode,
        title: r.title,
        module: r.module,
        status: r.status,
        updatedAt: r.updatedAt,
      })),
    ...deptDocs
      .filter((d) => PENDING_APPROVAL_STATUSES.has(d.status))
      .map((d) => ({
        id: d.id,
        entityType: 'DOCUMENT' as const,
        code: d.docCode,
        title: d.title,
        module: d.module,
        status: d.status,
        updatedAt: d.updatedAt,
      })),
    ...legacyIndicators
      .filter((i) => PENDING_APPROVAL_STATUSES.has(i.status))
      .map((i) => ({
        id: i.id,
        entityType: 'INDICATOR' as const,
        code: i.code,
        title: i.name,
        module: i.module,
        status: i.status,
        updatedAt: i.updatedAt,
      })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);

  // 9. Returned / Rejected Submissions requiring departmental rework (M15/HR strictly excluded)
  const returnedSubmissions: DepartmentReturnedItem[] = [
    ...annualPlans
      .filter((p) => RETURNED_STATUSES.has(p.status))
      .map((p) => ({
        id: p.id,
        entityType: 'PLAN' as const,
        code: p.planCode,
        title: p.title,
        module: p.module,
        status: p.status,
        reason:
          p.returnReason ||
          p.approvals?.find((l) => l.comment)?.comment ||
          'Returned for plan revision',
        updatedAt: p.updatedAt,
      })),
    ...quarterlyPlans
      .filter((p) => RETURNED_STATUSES.has(p.status))
      .map((p) => ({
        id: p.id,
        entityType: 'PLAN' as const,
        code: p.planCode,
        title: p.title,
        module: p.module,
        status: p.status,
        reason:
          p.returnReason ||
          p.approvals?.find((l) => l.comment)?.comment ||
          'Returned for quarterly revision',
        updatedAt: p.updatedAt,
      })),
    ...scopedStdReports
      .filter((r) => RETURNED_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'STANDARDIZED_REPORT' as const,
        code: r.reportCode,
        title: r.header?.reportTitle || r.reportCode,
        module: r.departmentCode || 'REPORT',
        status: r.status,
        reason: r.returnReason || 'Returned for report correction',
        updatedAt: r.updatedAt,
      })),
    ...scopedLegacyReports
      .filter((r) => RETURNED_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'REPORT' as const,
        code: r.reportCode,
        title: r.title,
        module: r.moduleScope,
        status: r.status,
        reason: r.returnReason || 'Returned for report correction',
        updatedAt: r.updatedAt,
      })),
    ...scopedO4Reports
      .filter((r) => RETURNED_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'O4_REPORT' as const,
        code: r.o4ReportCode,
        title: r.title,
        module: dept.primaryModule,
        status: r.status,
        reason: r.returnReason || 'Returned for O4 report correction',
        updatedAt: r.updatedAt,
      })),
    ...deptRecords
      .filter((r) => RETURNED_STATUSES.has(r.status))
      .map((r) => ({
        id: r.id,
        entityType: 'RECORD' as const,
        code: r.referenceCode,
        title: r.title,
        module: r.module,
        status: r.status,
        reason: r.returnReason || 'Returned by verifier for field correction',
        updatedAt: r.updatedAt,
      })),
    ...deptTasks
      .filter((t) => RETURNED_STATUSES.has(t.status))
      .map((t) => ({
        id: t.id,
        entityType: 'TASK' as const,
        code: t.id,
        title: t.title,
        module: t.module,
        status: t.status,
        reason: t.returnReason || 'Returned by supervisor for rework',
        updatedAt: t.updatedAt,
      })),
    ...deptDocs
      .filter((d) => RETURNED_STATUSES.has(d.status))
      .map((d) => ({
        id: d.id,
        entityType: 'DOCUMENT' as const,
        code: d.docCode,
        title: d.title,
        module: d.module,
        status: d.status,
        reason: d.returnReason || 'Returned for document correction',
        updatedAt: d.updatedAt,
      })),
    ...legacyIndicators
      .filter((i) => RETURNED_STATUSES.has(i.status))
      .map((i) => ({
        id: i.id,
        entityType: 'INDICATOR' as const,
        code: i.code,
        title: i.name,
        module: i.module,
        status: i.status,
        reason: i.returnReason || 'Returned for M14 indicator verification',
        updatedAt: i.updatedAt,
      })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);

  // 10. Recent Departmental Activity (strictly scoped & stripped of M15/HR/Security)
  const deptEntityIds = new Set<string>([
    ...deptRecords.map((r) => r.id),
    ...deptTasks.map((t) => t.id),
    ...annualPlans.map((p) => p.id),
    ...quarterlyPlans.map((q) => q.id),
    ...scopedStdReports.map((r) => r.id),
    ...scopedLegacyReports.map((r) => r.id),
    ...scopedO4Reports.map((r) => r.id),
    ...deptDocs.map((d) => d.id),
    ...legacyIndicators.map((i) => i.id),
  ]);
  const userMap = new Map(state.users.map((u) => [u.id, u.name]));
  const protectedM15OrHrIds = new Set<string>([
    ...state.records
      .filter((r) => r.module === 'M15' || !isNonConfidentialDepartmentTier(r.confidentiality))
      .map((r) => r.id),
    ...state.documents
      .filter((d) => d.module === 'M15' || !isNonConfidentialDepartmentTier(d.confidentiality))
      .map((d) => d.id),
    ...state.tasks.filter((t) => t.module === 'M15').map((t) => t.id),
  ]);
  const moduleCodeRegex = new RegExp(`\\b(${allowedModules.join('|') || 'NONE'})\\b`);
  const recentAuditActivity: DepartmentActivityItem[] = (state.auditLog || [])
    .filter((entry) => {
      if (!isNonConfidentialDepartmentTier(entry.confidentiality)) return false;
      if (entry.entityType === 'HR' || entry.entityType === 'SECURITY') return false;
      if (protectedM15OrHrIds.has(entry.entityId)) return false;
      if (/\bM15\b|safeguard/i.test(entry.summary)) return false;
      if (deptEntityIds.has(entry.entityId)) return true;
      if (entry.summary.includes(dept.code) || entry.summary.toLowerCase().includes(dept.name.toLowerCase())) {
        return true;
      }
      if (allowedModules.length > 0 && moduleCodeRegex.test(entry.summary)) {
        return true;
      }
      return false;
    })
    .slice()
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 6)
    .map((entry) => ({
      id: `audit-${entry.id}`,
      source: 'AUDIT',
      actionLabel: entry.action.replace(/_/g, ' '),
      summary: entry.summary,
      actorName: entry.userName,
      module: entry.entityType,
      timestamp: entry.timestamp,
      status: entry.newState,
    }));

  const entityUpdatesActivity: DepartmentActivityItem[] = [
    ...deptRecords.slice(0, 4).map((r) => ({
      id: `rec-${r.id}`,
      source: 'RECORD' as const,
      actionLabel: `Record ${r.status}`,
      summary: `${r.referenceCode} · ${r.title}`,
      actorName: userMap.get(r.createdByUserId) || 'Department Officer',
      module: r.module,
      timestamp: r.updatedAt,
      status: r.status,
    })),
    ...deptTasks.slice(0, 4).map((t) => ({
      id: `task-${t.id}`,
      source: 'TASK' as const,
      actionLabel: `Task ${t.status}`,
      summary: `${t.id} · ${t.title}`,
      actorName: userMap.get(t.assigneeUserId || t.createdByUserId) || 'Assigned Officer',
      module: t.module,
      timestamp: t.updatedAt,
      status: t.status,
    })),
    ...scopedStdReports.slice(0, 3).map((r) => ({
      id: `std-${r.id}`,
      source: 'REPORT' as const,
      actionLabel: `Report ${r.status}`,
      summary: `${r.reportCode} · ${r.header?.reportTitle || r.templateCode || r.category}`,
      actorName: userMap.get(r.createdByUserId) || 'Reporting Officer',
      module: r.departmentCode || dept.code,
      timestamp: r.updatedAt,
      status: r.status,
    })),
    ...deptDocs.slice(0, 3).map((d) => ({
      id: `doc-${d.id}`,
      source: 'DOCUMENT' as const,
      actionLabel: `Document ${d.status}`,
      summary: `${d.docCode} · ${d.title}`,
      actorName: userMap.get(d.createdByUserId) || 'Records Officer',
      module: d.module,
      timestamp: d.updatedAt,
      status: d.status,
    })),
  ];

  const recentActivity = [...recentAuditActivity, ...entityUpdatesActivity]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 8);

  const correctiveActions = state.correctiveActions.filter(
    (c) =>
      inScopeLoc(c.locationId) &&
      matchesDepartmentEntity(
        { department: c.department, planId: c.linkedEntityType === 'PLAN' ? c.linkedEntityId : undefined },
        dept.code,
        activeModuleSet,
        allDeptPlanIds
      )
  );

  const monitoringRecords = state.monitoringRecords.filter(
    (m) =>
      m.module !== 'M15' &&
      inScopeLoc(m.locationId) &&
      activeModuleSet.has(m.module)
  );

  const departmentNotifications = (state.notifications || [])
    .filter((n) => {
      if (n.dismissed) return false;
      if (n.snoozedUntil && n.snoozedUntil >= Date.now()) return false;
      if (n.requiredRoles && !n.requiredRoles.includes(currentUser.roleCode)) return false;
      if (n.confidentiality && !isNonConfidentialDepartmentTier(n.confidentiality)) return false;
      const text = `${n.title} ${n.message}`;
      if (/\bM15\b|safeguard/i.test(text)) return false;
      if (n.targetEntityId && deptEntityIds.has(n.targetEntityId)) return true;
      if (text.includes(dept.code) || text.toLowerCase().includes(dept.name.toLowerCase())) return true;
      if (allowedModules.length > 0 && moduleCodeRegex.test(text)) return true;
      return false;
    })
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 8);

  const rawDeptModules = DEPARTMENT_MODULE_RELATIONS[dept.code] || [dept.primaryModule];
  const conflictNotices: string[] = [];
  if (!rawDeptModules.includes(dept.primaryModule)) {
    conflictNotices.push(
      `CONFLICT-MAP-01: Authoritative departments baseline designates ${dept.primaryModule} as primaryModule for ${dept.code}, while DEPARTMENT_MODULE_RELATIONS maps open modules [${allowedModules.join(', ')}]. Preserved without silent overwrite.`
    );
  }
  if (dept.code === 'D05' || dept.code === 'D06') {
    conflictNotices.push(
      `CONFLICT-MAP-02: Reporting category mapping assigns D05 -> B_CHU_EMPLOYMENT and D06 (${dept.sourceWorksheetName}) -> A_AG_LAND in reportingEngine.ts. Preserved pending institutional confirmation.`
    );
  }
  if (dept.unitsRequiringConfirmation > 0) {
    conflictNotices.push(
      `DEC-002 Unit Policy: ${dept.unitsRequiringConfirmation} canonical activity row(s) in ${dept.code} carry unresolved measurement units; auto-conversion remains disabled.`
    );
  }

  const unverifiedLocationsCount = state.locations.filter(
    (l) => inScopeLoc(l.id) && l.verificationStatus !== 'VERIFIED'
  ).length;

  const dataQualitySummary: DepartmentDataQualitySummary = {
    unitsRequiringConfirmation: dept.unitsRequiringConfirmation,
    pendingExpenditureLines: pendingLines,
    unverifiedLocationsCount,
    quarantinedCount: state.migrationReport?.quarantinedCount || 0,
    saveRevision: state.saveRevision || 0,
    lastSavedAt: freshnessTimestamp,
  };

  return {
    authorized: true,
    contextContract: ctx.contract,
    department: dept,
    allowedModules,
    hasProtectedM15Stream,
    appliedPeriod,
    appliedLocationId,
    appliedLocationName,
    appliedModule,
    lastSavedAt: freshnessTimestamp,
    roleGuidance,
    kpis: {
      operationalRecords: operationalRecordsKpi,
      planAttainment: planAttainmentKpi,
      taskCompletion: taskCompletionKpi,
      budgetExecution: budgetExecutionKpi,
      reportingCompliance: reportingComplianceKpi,
      indicatorAttainment: indicatorAttainmentKpi,
      evidenceVerification: evidenceVerificationKpi,
    },
    recordsSummary: {
      total: deptRecords.length,
      verifiedOrApproved: verifiedOrApprovedRecords,
      pendingReview: pendingReviewRecords,
      returned: returnedRecords,
      draft: draftRecords,
    },
    tasksSummary: {
      totalActive: deptTasks.length,
      open: openCount,
      inProgress: inProgressCount,
      submitted: submittedCount,
      returned: returnedCount,
      approvedPendingCloseout: approvedPendingCloseoutCount,
      completed: completedCount,
      items: deptTasks,
    },
    planningSummary: {
      annualPlansCount: annualPlans.length,
      quarterlyPlansCount: quarterlyPlans.length,
      monthlyPlansCount: monthlyPlans.length,
      weeklyPlansCount: weeklyPlans.length,
      activitiesCount: plannedActivities.length,
      physicalTargetSum,
      physicalActualSum,
      attainmentPct: planAttainmentPct,
      annualPlans,
      quarterlyPlans,
      monthlyPlans,
      weeklyPlans,
      plannedActivities,
      series: planSeries,
    },
    budgetSummary: {
      allocatedEtb,
      committedEtb,
      utilizedEtb,
      utilizationPct,
      allocationLinesCount: deptAllocations.length,
      expenditureRecordedLines: recordedLines.length,
      expenditurePendingLines: pendingLines,
      ceilingOnlyFromPlan,
      allocations: deptAllocations,
    },
    reportingSummary: {
      totalReports: allDeptReports.length,
      validatedReports: validatedReportsCount,
      pendingReviewReports: pendingReviewReportsCount,
      returnedOrDraftReports: returnedOrDraftReportsCount,
      compliancePct,
    },
    indicatorsSummary: {
      totalCount: indicatorRows.length,
      evaluatedCount: validIndicatorScores.length,
      meanAttainmentPct: meanIndicatorAttainment,
      rows: indicatorRows,
    },
    evidenceSummary: {
      totalDocsAndAttachments: totalEvidenceItems,
      verifiedCount: verifiedEvidenceItems,
      verificationPct: evidencePct,
      documentsCount: deptDocs.length,
      attachmentsCount: deptAttachments.length,
      breakdown: evidenceBreakdown,
      recentDocuments: deptDocs.slice(0, 6),
      recentAttachments: deptAttachments.slice(0, 6),
    },
    moduleBreakdown,
    records: deptRecords,
    departmentNotifications,
    conflictNotices,
    dataQualitySummary,
    approvalsAwaitingReview,
    returnedSubmissions,
    recentActivity,
    correctiveActions,
    monitoringRecords,
  };
}
