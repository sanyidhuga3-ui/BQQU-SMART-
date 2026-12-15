import * as XLSX from 'xlsx';
import activitiesJson from '../data/approvedBaseline/activities.json';
import {
  APPROVED_DEPARTMENTS_18,
  AUTHORITATIVE_BASELINE_TOTALS,
  CONFIRMED_DUPLICATE_GROUPS_264,
  DEPARTMENT_MODULE_RELATIONS,
  type ApprovedDepartmentBaseline,
  type CanonicalActivityBaseline,
} from '../data/approvedBaseline/referenceRegisters';
import type {
  AnnualPlan,
  BudgetAllocation,
  CentralAppState,
  CorrectiveAction,
  ImplementationProgress,
  ImprovementDirection,
  ModuleCode,
  MonthlyPlan,
  NotificationAlert,
  PerformanceIndicator,
  PlanRevision,
  PlanningLifecycleStatus,
  QuarterlyPlan,
  StrategicPlan,
  TaskRecord,
  UserAccount,
  WeeklyPlan,
} from '../types/bqqu';
import { CALENDAR_RULE_VERSION } from './institutionalConfig';
import { evaluateM14IndicatorFormula, triggerBinaryDownload, type ValidationOutcome } from './validation';

/**
 * Authoritative BQQU SMART Canonical Planning Engine (Phase 4 Consolidation)
 *
 * Consolidates planning math, 18-department planning configurations (D01-D18),
 * 3,256 canonical activity hierarchy helpers, field contract definitions,
 * 5-tier reconciliation (Strategic -> Annual -> Quarterly -> Monthly -> Weekly),
 * immutable historical plan protection, and SheetJS (.xlsx) contract export.
 *
 * Strictly enforces Zero-Invention Governance:
 * - Preserves 641 unresolved units verbatim (`Unit needs department confirmation`)
 * - Preserves 151 non-numeric historical markers (`"`, `>>`, ranges, `.1.5`, etc.)
 * - Distinguishes blank (`null`) from numeric zero (`0`)
 * - Never auto-converts unconfirmed measurement units
 */

export const APPROVED_CANONICAL_ACTIVITIES = activitiesJson as CanonicalActivityBaseline[];

const ACTIVITY_BY_ID = new Map<string, CanonicalActivityBaseline>(
  APPROVED_CANONICAL_ACTIVITIES.map((a) => [a.canonicalActivityId, a])
);

const CHILDREN_BY_PARENT_ID = new Map<string, CanonicalActivityBaseline[]>();
for (const act of APPROVED_CANONICAL_ACTIVITIES) {
  if (act.parentActivityId) {
    const arr = CHILDREN_BY_PARENT_ID.get(act.parentActivityId) || [];
    arr.push(act);
    CHILDREN_BY_PARENT_ID.set(act.parentActivityId, arr);
  }
}

export interface DepartmentPlanningConfig extends ApprovedDepartmentBaseline {
  orgUnitId: string;
  allowedModules: ModuleCode[];
  confirmedUnits: string[];
  nonNumericMarkersCount: number;
  parentActivitiesCount: number;
  subactivitiesCount: number;
  fiscalCalendarRuleVersion: string;
  workflowPolicyStatus: 'DRAFT_NOT_ACTIVATED';
  supportsTiers: Array<'STRATEGIC' | 'ANNUAL' | 'QUARTERLY' | 'MONTHLY' | 'WEEKLY'>;
}

export const DEPARTMENT_PLANNING_CONFIGS: DepartmentPlanningConfig[] = APPROVED_DEPARTMENTS_18.map((dept) => {
  const deptActivities = APPROVED_CANONICAL_ACTIVITIES.filter((a) => a.departmentCode === dept.code);
  const confirmedUnitSet = new Set<string>();
  let nonNumericMarkersCount = 0;
  let parentActivitiesCount = 0;
  let subactivitiesCount = 0;

  for (const act of deptActivities) {
    if (act.unitValidationStatus === 'Unit present' && act.measurementUnit) {
      confirmedUnitSet.add(act.measurementUnit);
    }
    if (act.isNonNumericHistoricalMarker) {
      nonNumericMarkersCount += 1;
    }
    if (act.parentActivityId) {
      subactivitiesCount += 1;
    } else {
      parentActivitiesCount += 1;
    }
  }

  return {
    ...dept,
    orgUnitId: `org-dept-${dept.code.toLowerCase()}`,
    allowedModules: DEPARTMENT_MODULE_RELATIONS[dept.code] || [dept.primaryModule],
    confirmedUnits: Array.from(confirmedUnitSet).sort(),
    nonNumericMarkersCount,
    parentActivitiesCount,
    subactivitiesCount,
    fiscalCalendarRuleVersion: CALENDAR_RULE_VERSION,
    workflowPolicyStatus: 'DRAFT_NOT_ACTIVATED',
    supportsTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
  };
});

const DEPT_CONFIG_BY_CODE = new Map<string, DepartmentPlanningConfig>(
  DEPARTMENT_PLANNING_CONFIGS.map((d) => [d.code, d])
);

export function getDepartmentPlanningConfig(departmentCodeOrName?: string | null): DepartmentPlanningConfig | null {
  if (!departmentCodeOrName || !departmentCodeOrName.trim()) return null;
  const trimmed = departmentCodeOrName.trim();
  const byCode = DEPT_CONFIG_BY_CODE.get(trimmed.toUpperCase());
  if (byCode) return byCode;
  const lower = trimmed.toLowerCase();
  return (
    DEPARTMENT_PLANNING_CONFIGS.find(
      (d) =>
        d.name.toLowerCase() === lower ||
        d.sourceWorksheetName.toLowerCase() === lower ||
        d.name.toLowerCase().includes(lower)
    ) || null
  );
}

// ==================== PLANNING FIELD CONTRACT REGISTRY ====================

export interface PlanningFieldContractEntry {
  contractId: string;
  section:
    | 'IDENTITY_HIERARCHY'
    | 'ORGANIZATIONAL_SCOPE'
    | 'CANONICAL_ACTIVITY'
    | 'PERIOD_CALENDAR'
    | 'TARGETS_ACTUALS'
    | 'BUDGET_FINANCE'
    | 'GOVERNANCE_AUDIT'
    | 'PROVENANCE_NOTES';
  fieldKey: string;
  labelEn: string;
  labelOm: string;
  dataType: 'string' | 'number | null' | 'boolean' | 'enum' | 'json';
  requiredTiers: Array<'STRATEGIC' | 'ANNUAL' | 'QUARTERLY' | 'MONTHLY' | 'WEEKLY'>;
  departmentApplicability: 'ALL_18_DEPARTMENTS';
  validationRule: string;
  sourceWorkbookMapping: string;
  dbColumn: string;
  excelHeader: string;
  calcAndExportBehavior: string;
  verificationStatus: 'VERIFIED_IN_SOURCE' | 'BLOCKED_BY_MISSING_DEPENDENCY';
}

export const PLANNING_FIELD_CONTRACT_REGISTRY: PlanningFieldContractEntry[] = [
  {
    contractId: 'PF-01',
    section: 'IDENTITY_HIERARCHY',
    fieldKey: 'id',
    labelEn: 'Plan Record ID',
    labelOm: 'Eenyummaa Karooraa',
    dataType: 'string',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Non-empty unique primary key',
    sourceWorkbookMapping: 'Generated institutional key',
    dbColumn: 'plans.id',
    excelHeader: 'Plan_ID',
    calcAndExportBehavior: 'Primary join key across plan_revisions and child tiers',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-02',
    section: 'IDENTITY_HIERARCHY',
    fieldKey: 'planCode',
    labelEn: 'Plan Code',
    labelOm: 'Koodii Karooraa',
    dataType: 'string',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Required & unique within plan tier',
    sourceWorkbookMapping: 'Unkaa / Departmental Plan Code',
    dbColumn: 'plans.plan_code',
    excelHeader: 'Plan_Code',
    calcAndExportBehavior: 'Duplicate-checked case-insensitively',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-03',
    section: 'IDENTITY_HIERARCHY',
    fieldKey: 'tier',
    labelEn: 'Planning Tier',
    labelOm: 'Sadarkaa Karooraa',
    dataType: 'enum',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'One of STRATEGIC | ANNUAL | QUARTERLY | MONTHLY | WEEKLY',
    sourceWorkbookMapping: 'BQQU 5-tier planning cascade',
    dbColumn: 'plans.tier',
    excelHeader: 'Planning_Tier',
    calcAndExportBehavior: 'Controls hierarchy parent link & period selector',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-04',
    section: 'IDENTITY_HIERARCHY',
    fieldKey: 'parentPlanId',
    labelEn: 'Parent Plan ID',
    labelOm: 'Karoora Ol-aanaa',
    dataType: 'string',
    requiredTiers: ['QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Quarterly->Annual, Monthly->Quarterly, Weekly->Monthly; optional Annual->Strategic',
    sourceWorkbookMapping: 'Tiered cascade reference',
    dbColumn: 'plans.parent_plan_id',
    excelHeader: 'Parent_Plan_ID',
    calcAndExportBehavior: 'Indexed hierarchy reconciliation rollup key',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-05',
    section: 'IDENTITY_HIERARCHY',
    fieldKey: 'title',
    labelEn: 'Plan Title / Activity Description',
    labelOm: 'Mata Duree Karooraa',
    dataType: 'string',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Minimum 3 characters; can prefill from canonical activity wording',
    sourceWorkbookMapping: 'canonical_activities.source_wording / Unkaa Activity',
    dbColumn: 'plans.title',
    excelHeader: 'Plan_Title',
    calcAndExportBehavior: 'Searchable & displayed in reports/PDF/Excel',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-06',
    section: 'ORGANIZATIONAL_SCOPE',
    fieldKey: 'departmentCode',
    labelEn: 'Department Code (D01-D18)',
    labelOm: 'Koodii Kutaa (D01-D18)',
    dataType: 'enum',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Must match one of 18 approved department codes D01..D18 when assigned',
    sourceWorkbookMapping: 'departments.json -> code (D01..D18)',
    dbColumn: 'plans.department_code',
    excelHeader: 'Department_Code',
    calcAndExportBehavior: 'Drives canonical activity catalog & allowed module filtering',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-07',
    section: 'ORGANIZATIONAL_SCOPE',
    fieldKey: 'department',
    labelEn: 'Department Name',
    labelOm: 'Maqaa Kutaa Hojii',
    dataType: 'string',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Preserves institutional worksheet department title',
    sourceWorkbookMapping: 'departments.json -> name / sourceWorksheetName',
    dbColumn: 'plans.department_name',
    excelHeader: 'Department_Name',
    calcAndExportBehavior: 'Grouped in departmental planning summaries',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-08',
    section: 'ORGANIZATIONAL_SCOPE',
    fieldKey: 'orgUnitId',
    labelEn: 'Organizational Unit ID',
    labelOm: 'Eenyummaa Caasaa',
    dataType: 'string',
    requiredTiers: ['ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Linked to org_units (org-dept-dXX); DEC-007 directorates uninvented',
    sourceWorkbookMapping: 'org_units.id',
    dbColumn: 'plans.org_unit_id',
    excelHeader: 'Org_Unit_ID',
    calcAndExportBehavior: 'Used by 5-scope ORG_UNIT authorization guard',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-09',
    section: 'ORGANIZATIONAL_SCOPE',
    fieldKey: 'module',
    labelEn: 'Domain Module (M01-M15)',
    labelOm: 'Mooduulii Tajaajilaa',
    dataType: 'enum',
    requiredTiers: ['ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Must be in M01..M15; M15 enforces CONFIDENTIAL_M15 clearance',
    sourceWorkbookMapping: 'DEPARTMENT_MODULE_RELATIONS',
    dbColumn: 'plans.module',
    excelHeader: 'Module_Code',
    calcAndExportBehavior: 'Enforces module-level RBAC access boundaries',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-10',
    section: 'ORGANIZATIONAL_SCOPE',
    fieldKey: 'locationId',
    labelEn: 'Geographic Jurisdiction',
    labelOm: 'Daangaa Bulchiinsaa',
    dataType: 'string',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Valid Region -> Zone -> Woreda -> Kebele node within caller scope',
    sourceWorkbookMapping: 'locations.id',
    dbColumn: 'plans.location_id',
    excelHeader: 'Location_ID',
    calcAndExportBehavior: 'Enforces server & client geographic scoping',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-11',
    section: 'ORGANIZATIONAL_SCOPE',
    fieldKey: 'responsibleOfficerId',
    labelEn: 'Responsible Officer / Expert',
    labelOm: 'Ogeessa Itti Gaafatamaa',
    dataType: 'string',
    requiredTiers: ['WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Active operator or assignee reference; required on Weekly plans',
    sourceWorkbookMapping: 'ASSIGNMENT scope owner / officer',
    dbColumn: 'plans.responsible_officer_id',
    excelHeader: 'Responsible_Officer_ID',
    calcAndExportBehavior: 'Supports ASSIGNMENT scope matching',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-12',
    section: 'CANONICAL_ACTIVITY',
    fieldKey: 'canonicalActivityId',
    labelEn: 'Canonical Activity ID',
    labelOm: 'Koodii Hojii Bu\'uuraa',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Must exist in canonical_activities (3,256 rows) & match departmentCode when specified',
    sourceWorkbookMapping: 'activities.json -> canonicalActivityId',
    dbColumn: 'plans.canonical_activity_id',
    excelHeader: 'Canonical_Activity_ID',
    calcAndExportBehavior: 'Prefills wording, unit, historical ref & parent linkage',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-13',
    section: 'CANONICAL_ACTIVITY',
    fieldKey: 'subactivityId',
    labelEn: 'Subactivity ID',
    labelOm: 'Koodii Hojii Xiqqaa',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Child row whose parentActivityId references canonicalActivityId when selected',
    sourceWorkbookMapping: 'activities.json -> parentActivityId hierarchy',
    dbColumn: 'plans.subactivity_id',
    excelHeader: 'Subactivity_ID',
    calcAndExportBehavior: 'Enables subactivity-to-parent aggregation diagnostics',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-14',
    section: 'PERIOD_CALENDAR',
    fieldKey: 'ethiopianFiscalYear',
    labelEn: 'Ethiopian Fiscal Period Label',
    labelOm: 'Bara Baajataa (EFY)',
    dataType: 'string',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'EFY label aligned with Hamle–Sene calendar fixture pending DEC-001',
    sourceWorkbookMapping: 'Bara Baajataa / ethiopianCalendar.ts',
    dbColumn: 'plans.ethiopian_fiscal_year',
    excelHeader: 'Ethiopian_Fiscal_Year',
    calcAndExportBehavior: 'Calendar filtering & fiscal period lock checks',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-15',
    section: 'PERIOD_CALENDAR',
    fieldKey: 'fiscalYearLabel',
    labelEn: 'Gregorian Year Label',
    labelOm: 'Bara Faranjii',
    dataType: 'string',
    requiredTiers: ['ANNUAL', 'QUARTERLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Required non-empty Gregorian reference year',
    sourceWorkbookMapping: 'Gregorian calendar crosswalk',
    dbColumn: 'plans.fiscal_year_label',
    excelHeader: 'Gregorian_Fiscal_Year',
    calcAndExportBehavior: 'Cross-period grouping & sorting',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-16',
    section: 'PERIOD_CALENDAR',
    fieldKey: 'quarter',
    labelEn: 'Quarter (Q1-Q4)',
    labelOm: 'Kurmaana (Q1-Q4)',
    dataType: 'enum',
    requiredTiers: ['QUARTERLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Q1 | Q2 | Q3 | Q4 (Adoolessa-Fulbaana, Onkololeessa-Mudde, Amajjii-Bitootessa, Ebla-Waxabajjii)',
    sourceWorkbookMapping: 'Unkaa Kurmaana',
    dbColumn: 'plans.quarter',
    excelHeader: 'Quarter',
    calcAndExportBehavior: 'Equal-split & quarterly rollup reconciliation',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-17',
    section: 'PERIOD_CALENDAR',
    fieldKey: 'monthLabel',
    labelEn: 'Monthly Period / EFY Month',
    labelOm: 'Ji\'a Karooraa',
    dataType: 'string',
    requiredTiers: ['MONTHLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Non-empty month identifier (YYYY-MM / Afaan Oromo month)',
    sourceWorkbookMapping: 'Unkaa Ji\'a',
    dbColumn: 'plans.month_label',
    excelHeader: 'Month_Label',
    calcAndExportBehavior: 'Monthly rollup against parent Quarterly target',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-18',
    section: 'PERIOD_CALENDAR',
    fieldKey: 'weekStartDate',
    labelEn: 'Week Start / End Window',
    labelOm: 'Torban Karooraa',
    dataType: 'string',
    requiredTiers: ['WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'ISO date weekStartDate <= weekEndDate',
    sourceWorkbookMapping: 'Weekly operational workplan window',
    dbColumn: 'plans.week_start_date / week_end_date',
    excelHeader: 'Week_Start_Date / Week_End_Date',
    calcAndExportBehavior: 'Weekly execution rollup to parent Monthly plan',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-19',
    section: 'TARGETS_ACTUALS',
    fieldKey: 'targetValue',
    labelEn: 'Planned Target (Blank != Zero)',
    labelOm: 'Karoora (Duwwaa != Zeeroo)',
    dataType: 'number | null',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Finite >= 0 or explicit null when blank; never coerce blank to 0',
    sourceWorkbookMapping: 'annualTargetTotal / quarterlyTarget / monthlyTarget / weeklyTarget',
    dbColumn: 'plans.target_total',
    excelHeader: 'Planned_Target',
    calcAndExportBehavior: 'Null omitted from sums rather than treated as 0',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-20',
    section: 'TARGETS_ACTUALS',
    fieldKey: 'actualValue',
    labelEn: 'Achieved Actual (Blank != Zero)',
    labelOm: 'Raawwii',
    dataType: 'number | null',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Finite >= 0 or explicit null when unrecorded',
    sourceWorkbookMapping: 'quarterlyActual / monthlyActual / weeklyActual',
    dbColumn: 'plans.actual_total',
    excelHeader: 'Actual_Achieved',
    calcAndExportBehavior: 'Zero target produces null achievement pct (DEC-003/DEC-004)',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-21',
    section: 'TARGETS_ACTUALS',
    fieldKey: 'targetUnit',
    labelEn: 'Measurement Unit',
    labelOm: 'Safartuu',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'No silent unit conversion across unconfirmed or differing units (DEC-002)',
    sourceWorkbookMapping: 'canonical_activities.measurement_unit',
    dbColumn: 'plans.target_unit',
    excelHeader: 'Measurement_Unit',
    calcAndExportBehavior: 'Blocked from auto-conversion if Unit needs department confirmation',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-22',
    section: 'PROVENANCE_NOTES',
    fieldKey: 'measurementUnitSourceStatus',
    labelEn: 'Unit Verification Status',
    labelOm: 'Haala Mirkanaa\'ina Safartuu',
    dataType: 'enum',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Unit present | Unit needs department confirmation (641 baseline items)',
    sourceWorkbookMapping: 'activities.json -> unitValidationStatus',
    dbColumn: 'payload_json.measurementUnitSourceStatus',
    excelHeader: 'Unit_Verification_Status',
    calcAndExportBehavior: 'Warns planners when unit awaits DEC-002 department sign-off',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-23',
    section: 'PROVENANCE_NOTES',
    fieldKey: 'historicalTargetMarker',
    labelEn: 'Historical Target Ref & Marker',
    labelOm: 'Ragaalee Bara Darbee',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Preserves 151 non-numeric markers (", >>, .1.5) verbatim as reference only',
    sourceWorkbookMapping: 'activities.json -> historicalAnnualTargetSourceValue',
    dbColumn: 'payload_json.historicalTargetMarker',
    excelHeader: 'Historical_Marker_Ref',
    calcAndExportBehavior: 'Display-only historical context; excluded from numeric formulas',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-24',
    section: 'BUDGET_FINANCE',
    fieldKey: 'totalBudgetEtb',
    labelEn: 'Planned Budget (ETB)',
    labelOm: 'Baajata Karoorfame (ETB)',
    dataType: 'number | null',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Finite >= 0 or null when unfunded / unallocated',
    sourceWorkbookMapping: 'Sheet1 Budget -> Baajata Bara',
    dbColumn: 'plans.total_budget_etb',
    excelHeader: 'Allocated_Budget_ETB',
    calcAndExportBehavior: 'Aggregated across linked child quarters when present',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-25',
    section: 'BUDGET_FINANCE',
    fieldKey: 'budgetReferenceCode',
    labelEn: 'Budget / Gulantaa Reference Code',
    labelOm: 'Koodii Gulantaa Baajataa',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Optional Gulantaa / Treasury allocation code string',
    sourceWorkbookMapping: 'Sheet1 -> Gulantaa + budget_source',
    dbColumn: 'plans.budget_reference_code / plans.budget_source',
    excelHeader: 'Budget_Ref_Code',
    calcAndExportBehavior: 'Links operational plans to treasury budget lines',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-26',
    section: 'GOVERNANCE_AUDIT',
    fieldKey: 'status',
    labelEn: 'Lifecycle Workflow Status',
    labelOm: 'Sadarkaa Mirkaneessaa',
    dataType: 'enum',
    requiredTiers: ['STRATEGIC', 'ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY'],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: '13-stage PlanningLifecycleStatus; SoD enforced on review/approve/return',
    sourceWorkbookMapping: 'Draft Policy v0.4 (DRAFT_NOT_ACTIVATED)',
    dbColumn: 'plans.status',
    excelHeader: 'Lifecycle_Status',
    calcAndExportBehavior: 'APPROVED / CLOSED / ARCHIVED become immutable to direct target overwrite',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-27',
    section: 'GOVERNANCE_AUDIT',
    fieldKey: 'revisionOfPlanId',
    labelEn: 'Revision Parent Plan ID & Version',
    labelOm: 'Seenaa Fooyya\'iinsaa',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Set when cloning an immutable APPROVED historical plan into a new DRAFT revision',
    sourceWorkbookMapping: 'Institutional audit retention rule',
    dbColumn: 'plans.revision_of_plan_id / plans.version_number',
    excelHeader: 'Revision_Of_Plan_ID',
    calcAndExportBehavior: 'Preserves historical approved snapshots verbatim',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
  {
    contractId: 'PF-28',
    section: 'PROVENANCE_NOTES',
    fieldKey: 'notes',
    labelEn: 'Notes, Assumptions & Justification',
    labelOm: 'Yaada fi Sababa',
    dataType: 'string',
    requiredTiers: [],
    departmentApplicability: 'ALL_18_DEPARTMENTS',
    validationRule: 'Required when returning a plan or requesting revision revision draft',
    sourceWorkbookMapping: 'Unkaa Ibsa / Revision justification',
    dbColumn: 'payload_json.notes / justification',
    excelHeader: 'Notes_And_Justification',
    calcAndExportBehavior: 'Exported to Excel contract workbook and revision history',
    verificationStatus: 'VERIFIED_IN_SOURCE',
  },
];

export const PLANNING_FIELD_CONTRACT_GAPS = {
  external86ColumnMasterWorkbookPresent: false,
  status: 'BLOCKED_BY_MISSING_DEPENDENCY' as const,
  note:
    'No external 86-column planning Excel master sheet exists in the verified repository archive. All 28 canonical fields above are verified from actual source schemas, activities.json, and reporting fixtures without inventing unverified columns.',
};

// ==================== CANONICAL ACTIVITY HIERARCHY HELPERS ====================

export function listDepartmentCanonicalActivities(
  departmentCode?: string | null,
  options?: { search?: string; onlyParents?: boolean; parentActivityId?: string; limit?: number }
): CanonicalActivityBaseline[] {
  let rows = APPROVED_CANONICAL_ACTIVITIES;
  if (departmentCode && departmentCode !== 'ALL') {
    const code = departmentCode.trim().toUpperCase();
    rows = rows.filter((a) => a.departmentCode === code);
  }
  if (options?.parentActivityId) {
    rows = rows.filter((a) => a.parentActivityId === options.parentActivityId);
  } else if (options?.onlyParents) {
    rows = rows.filter((a) => !a.parentActivityId);
  }
  if (options?.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    rows = rows.filter(
      (a) =>
        a.canonicalActivityId.toLowerCase().includes(q) ||
        a.sourceWording.toLowerCase().includes(q) ||
        (a.measurementUnit || '').toLowerCase().includes(q)
    );
  }
  if (options?.limit && options.limit > 0) {
    return rows.slice(0, options.limit);
  }
  return rows;
}

export function getCanonicalActivityById(canonicalActivityId?: string | null): CanonicalActivityBaseline | null {
  if (!canonicalActivityId) return null;
  return ACTIVITY_BY_ID.get(canonicalActivityId) || null;
}

export function getCanonicalActivityHierarchyContext(canonicalActivityId: string): {
  activity: CanonicalActivityBaseline | null;
  parentActivity: CanonicalActivityBaseline | null;
  subactivities: CanonicalActivityBaseline[];
  duplicateGroups: typeof CONFIRMED_DUPLICATE_GROUPS_264;
} {
  const activity = getCanonicalActivityById(canonicalActivityId);
  const parentActivity = activity?.parentActivityId
    ? getCanonicalActivityById(activity.parentActivityId)
    : null;
  const subactivities = activity
    ? CHILDREN_BY_PARENT_ID.get(activity.canonicalActivityId) || []
    : [];
  const duplicateGroups = activity
    ? CONFIRMED_DUPLICATE_GROUPS_264.filter(
        (g) => g.canonicalActivityId === activity.canonicalActivityId
      )
    : [];
  return { activity, parentActivity, subactivities, duplicateGroups };
}

export interface ActivityPlanPrefill {
  departmentCode: string;
  departmentName: string;
  orgUnitId: string;
  module: ModuleCode;
  canonicalActivityId: string;
  subactivityId?: string;
  title: string;
  targetUnit: string;
  measurementUnitSourceStatus: 'Unit present' | 'Unit needs department confirmation';
  historicalTargetRef: number | null;
  historicalTargetMarker: string | null;
  isNonNumericHistoricalRef: boolean;
  notes: string;
}

export function buildPlanPrefillFromCanonicalActivity(
  canonicalActivityId: string,
  subactivityId?: string | null
): ActivityPlanPrefill | null {
  const chosenId = subactivityId || canonicalActivityId;
  const act = getCanonicalActivityById(chosenId);
  if (!act) return null;
  const rootAct = act.parentActivityId ? getCanonicalActivityById(act.parentActivityId) || act : act;
  const deptCfg = getDepartmentPlanningConfig(act.departmentCode);
  const unitStatus: 'Unit present' | 'Unit needs department confirmation' =
    act.unitValidationStatus === 'Unit present'
      ? 'Unit present'
      : 'Unit needs department confirmation';

  const markerStr =
    act.historicalAnnualTargetSourceValue === null || act.historicalAnnualTargetSourceValue === undefined
      ? null
      : String(act.historicalAnnualTargetSourceValue);

  return {
    departmentCode: act.departmentCode,
    departmentName: deptCfg?.name || act.departmentName,
    orgUnitId: deptCfg?.orgUnitId || `org-dept-${act.departmentCode.toLowerCase()}`,
    module: deptCfg?.primaryModule || 'M14',
    canonicalActivityId: rootAct.canonicalActivityId,
    ...(act.parentActivityId ? { subactivityId: act.canonicalActivityId } : {}),
    title: act.sourceWording,
    targetUnit: act.measurementUnit || '',
    measurementUnitSourceStatus: unitStatus,
    historicalTargetRef:
      typeof act.historicalAnnualTargetRef === 'number' && Number.isFinite(act.historicalAnnualTargetRef)
        ? act.historicalAnnualTargetRef
        : null,
    historicalTargetMarker: markerStr,
    isNonNumericHistoricalRef: Boolean(act.isNonNumericHistoricalMarker),
    notes:
      unitStatus === 'Unit needs department confirmation'
        ? `Canonical unit unresolved in source workbook (${act.primarySourceWorkbook} row ${act.primarySourceRow}); awaiting department confirmation (DEC-002).`
        : '',
  };
}

// ==================== CANONICAL PLANNING & MONITORING MATH ====================

export function computeImplementationProgress(params: {
  plannedQty: number | null;
  actualQty: number | null;
  plannedBudgetEtb: number | null;
  actualExpenditureEtb: number | null;
  expenditureLedgerAvailable: boolean;
  startDate: string;
  dueDate: string;
  referenceDate?: string;
}): ImplementationProgress {
  const {
    plannedQty,
    actualQty,
    plannedBudgetEtb,
    actualExpenditureEtb,
    expenditureLedgerAvailable,
    startDate,
    dueDate,
    referenceDate,
  } = params;

  let physicalProgressPct: number | null = null;
  let varianceAmount: number | null = null;
  let variancePct: number | null = null;

  if (plannedQty !== null && actualQty !== null) {
    varianceAmount = Number((actualQty - plannedQty).toFixed(2));
    if (plannedQty > 0) {
      physicalProgressPct = Number(((actualQty / plannedQty) * 100).toFixed(1));
      variancePct = Number((((actualQty - plannedQty) / plannedQty) * 100).toFixed(1));
    } else if (plannedQty === 0) {
      physicalProgressPct = actualQty === 0 ? 100 : null;
      variancePct = null;
    }
  }

  let financialProgressPct: number | null = null;
  if (
    expenditureLedgerAvailable &&
    plannedBudgetEtb !== null &&
    actualExpenditureEtb !== null &&
    plannedBudgetEtb > 0
  ) {
    financialProgressPct = Number(((actualExpenditureEtb / plannedBudgetEtb) * 100).toFixed(1));
  }

  let timeElapsedPct: number | null = null;
  let delayDays: number | null = null;
  const startMs = Date.parse(startDate);
  const dueMs = Date.parse(dueDate);
  const refMs = Date.parse(referenceDate || new Date().toISOString().slice(0, 10));

  if (!Number.isNaN(startMs) && !Number.isNaN(dueMs) && !Number.isNaN(refMs)) {
    const span = dueMs - startMs;
    if (span > 0) {
      const clamped = Math.max(0, Math.min(span, refMs - startMs));
      timeElapsedPct = Number(((clamped / span) * 100).toFixed(1));
    } else if (dueMs === startMs) {
      timeElapsedPct = refMs >= dueMs ? 100 : 0;
    }
    const diffDays = Math.round((refMs - dueMs) / 86400000);
    if (physicalProgressPct !== null && physicalProgressPct >= 100) {
      delayDays = 0;
    } else {
      delayDays = diffDays > 0 ? diffDays : 0;
    }
  }

  let ragStatus: ImplementationProgress['ragStatus'] = 'DATA_UNAVAILABLE';
  if (physicalProgressPct !== null) {
    if (physicalProgressPct >= 80 && (delayDays === null || delayDays === 0)) {
      ragStatus = 'ON_TRACK';
    } else if (physicalProgressPct >= 50 && (delayDays === null || delayDays <= 14)) {
      ragStatus = 'WARNING';
    } else {
      ragStatus = 'CRITICAL';
    }
  }

  return {
    physicalProgressPct,
    financialProgressPct,
    timeElapsedPct,
    varianceAmount,
    variancePct,
    delayDays,
    ragStatus,
  };
}

export function computeIndicatorAchievement(params: {
  baseline: number | null;
  target: number | null;
  actual: number | null;
  direction: ImprovementDirection;
}): {
  achievementPct: number | null;
  variance: number | null;
  statusFlag: 'ACHIEVED' | 'ON_TRACK' | 'BELOW_TARGET' | 'DATA_UNAVAILABLE';
} {
  const { baseline, target, actual, direction } = params;
  if (target === null || actual === null) {
    return { achievementPct: null, variance: null, statusFlag: 'DATA_UNAVAILABLE' };
  }

  const variance = Number((actual - target).toFixed(2));
  let achievementPct: number | null = null;

  if (direction === 'HIGHER_IS_BETTER') {
    if (target > 0) {
      achievementPct = Number(((actual / target) * 100).toFixed(1));
    } else if (target === 0) {
      achievementPct = actual >= 0 ? 100 : 0;
    }
  } else if (direction === 'LOWER_IS_BETTER') {
    if (actual <= target) {
      achievementPct = 100;
    } else if (baseline !== null && baseline > target) {
      const progress = ((baseline - actual) / (baseline - target)) * 100;
      achievementPct = Number(Math.max(0, Math.min(100, progress)).toFixed(1));
    } else if (actual > 0) {
      achievementPct = Number(((target / actual) * 100).toFixed(1));
    }
  } else if (direction === 'TARGET_EXACT') {
    const tolerance = Math.abs(target) * 0.05;
    const diff = Math.abs(actual - target);
    if (diff <= tolerance) {
      achievementPct = 100;
    } else if (target !== 0) {
      achievementPct = Number(Math.max(0, 100 - (diff / Math.abs(target)) * 100).toFixed(1));
    }
  }

  let statusFlag: 'ACHIEVED' | 'ON_TRACK' | 'BELOW_TARGET' | 'DATA_UNAVAILABLE' = 'DATA_UNAVAILABLE';
  if (achievementPct !== null) {
    if (achievementPct >= 100) statusFlag = 'ACHIEVED';
    else if (achievementPct >= 75) statusFlag = 'ON_TRACK';
    else statusFlag = 'BELOW_TARGET';
  }

  return { achievementPct, variance, statusFlag };
}

export function allocateAnnualEqualSplit(
  annualTotal: number | null
): [number | null, number | null, number | null, number | null] {
  if (annualTotal === null || !Number.isFinite(annualTotal)) {
    return [null, null, null, null];
  }
  const qVal = Number((annualTotal / 4).toFixed(2));
  const lastVal = Number((annualTotal - qVal * 3).toFixed(2));
  return [qVal, qVal, qVal, lastVal];
}

export interface TierReconciliationResult {
  parentId: string;
  parentCode: string;
  childCount: number;
  numericChildrenCount: number;
  sumChildTarget: number | null;
  sumChildActual: number | null;
  parentTarget: number | null;
  targetVariance: number | null;
  isReconciled: boolean;
  unitConflictWarning: string | null;
  sumAllocatedBudgetEtb: number | null;
  budgetVarianceEtb: number | null;
}

function unitsCompatible(parentUnit: string, childUnit: string): boolean {
  const a = parentUnit.trim().toLowerCase();
  const b = childUnit.trim().toLowerCase();
  if (!a || !b) return true;
  return a === b;
}

export function reconcileQuarterlyToAnnual(
  annualPlan: AnnualPlan,
  quarterlyPlans: QuarterlyPlan[]
): {
  linkedQuartersCount: number;
  sumQuarterlyTarget: number;
  sumQuarterlyActual: number;
  annualTarget: number | null;
  targetVariance: number | null;
  isReconciled: boolean;
  sumAllocatedBudgetEtb: number;
  budgetVarianceEtb: number | null;
  unitConflictWarning: string | null;
} {
  const linked = quarterlyPlans.filter((q) => q.annualPlanId === annualPlan.id);
  const mismatchedUnits = linked.filter((q) => !unitsCompatible(annualPlan.targetUnit, q.targetUnit));
  const unresolvedWarning =
    annualPlan.measurementUnitSourceStatus === 'Unit needs department confirmation'
      ? 'Measurement unit awaits department confirmation (DEC-002); automatic conversion blocked.'
      : mismatchedUnits.length > 0
        ? `Unit mismatch across ${mismatchedUnits.length} quarterly allocation(s) vs annual unit "${annualPlan.targetUnit}"; unapproved conversion blocked.`
        : null;

  const sumQuarterlyTarget = linked.reduce((s, q) => s + (q.quarterlyTarget ?? 0), 0);
  const sumQuarterlyActual = linked.reduce((s, q) => s + (q.quarterlyActual ?? 0), 0);
  const sumAllocatedBudgetEtb = linked.reduce((s, q) => s + (q.allocatedBudgetEtb ?? 0), 0);

  const annualTarget = annualPlan.annualTargetTotal;
  const targetVariance = annualTarget !== null ? Number((sumQuarterlyTarget - annualTarget).toFixed(2)) : null;
  const isReconciled =
    unresolvedWarning === null &&
    (targetVariance !== null ? Math.abs(targetVariance) < 0.01 : linked.length === 0);
  const budgetVarianceEtb =
    annualPlan.totalBudgetEtb !== null ? Number((sumAllocatedBudgetEtb - annualPlan.totalBudgetEtb).toFixed(2)) : null;

  return {
    linkedQuartersCount: linked.length,
    sumQuarterlyTarget: Number(sumQuarterlyTarget.toFixed(2)),
    sumQuarterlyActual: Number(sumQuarterlyActual.toFixed(2)),
    annualTarget,
    targetVariance,
    isReconciled,
    sumAllocatedBudgetEtb: Number(sumAllocatedBudgetEtb.toFixed(2)),
    budgetVarianceEtb,
    unitConflictWarning: unresolvedWarning,
  };
}

export function reconcileMonthlyToQuarterly(
  quarterlyPlan: QuarterlyPlan,
  monthlyPlans: MonthlyPlan[]
): TierReconciliationResult {
  const linked = monthlyPlans.filter((m) => m.quarterlyPlanId === quarterlyPlan.id);
  const numericChildren = linked.filter((m) => m.monthlyTarget !== null && Number.isFinite(m.monthlyTarget));
  const mismatched = linked.filter((m) => !unitsCompatible(quarterlyPlan.targetUnit, m.targetUnit));
  const unitConflictWarning =
    mismatched.length > 0
      ? `Unit mismatch in ${mismatched.length} monthly plan(s) vs quarter unit "${quarterlyPlan.targetUnit}".`
      : null;

  const sumChildTarget =
    numericChildren.length > 0
      ? Number(numericChildren.reduce((s, m) => s + (m.monthlyTarget ?? 0), 0).toFixed(2))
      : null;
  const numericActuals = linked.filter((m) => m.monthlyActual !== null && Number.isFinite(m.monthlyActual));
  const sumChildActual =
    numericActuals.length > 0
      ? Number(numericActuals.reduce((s, m) => s + (m.monthlyActual ?? 0), 0).toFixed(2))
      : null;
  const budgetItems = linked.filter((m) => m.allocatedBudgetEtb !== null && Number.isFinite(m.allocatedBudgetEtb));
  const sumAllocatedBudgetEtb =
    budgetItems.length > 0
      ? Number(budgetItems.reduce((s, m) => s + (m.allocatedBudgetEtb ?? 0), 0).toFixed(2))
      : null;

  const parentTarget = quarterlyPlan.quarterlyTarget;
  const targetVariance =
    parentTarget !== null && sumChildTarget !== null
      ? Number((sumChildTarget - parentTarget).toFixed(2))
      : null;
  const isReconciled =
    unitConflictWarning === null &&
    (linked.length === 0 || targetVariance === null || Math.abs(targetVariance) < 0.01);
  const budgetVarianceEtb =
    quarterlyPlan.allocatedBudgetEtb !== null && sumAllocatedBudgetEtb !== null
      ? Number((sumAllocatedBudgetEtb - quarterlyPlan.allocatedBudgetEtb).toFixed(2))
      : null;

  return {
    parentId: quarterlyPlan.id,
    parentCode: quarterlyPlan.planCode,
    childCount: linked.length,
    numericChildrenCount: numericChildren.length,
    sumChildTarget,
    sumChildActual,
    parentTarget,
    targetVariance,
    isReconciled,
    unitConflictWarning,
    sumAllocatedBudgetEtb,
    budgetVarianceEtb,
  };
}

export function reconcileWeeklyToMonthly(
  monthlyPlan: MonthlyPlan,
  weeklyPlans: WeeklyPlan[]
): TierReconciliationResult {
  const linked = weeklyPlans.filter((w) => w.monthlyPlanId === monthlyPlan.id);
  const numericChildren = linked.filter((w) => w.weeklyTarget !== null && Number.isFinite(w.weeklyTarget));
  const mismatched = linked.filter((w) => !unitsCompatible(monthlyPlan.targetUnit, w.targetUnit));
  const unitConflictWarning =
    mismatched.length > 0
      ? `Unit mismatch in ${mismatched.length} weekly plan(s) vs monthly unit "${monthlyPlan.targetUnit}".`
      : null;

  const sumChildTarget =
    numericChildren.length > 0
      ? Number(numericChildren.reduce((s, w) => s + (w.weeklyTarget ?? 0), 0).toFixed(2))
      : null;
  const numericActuals = linked.filter((w) => w.weeklyActual !== null && Number.isFinite(w.weeklyActual));
  const sumChildActual =
    numericActuals.length > 0
      ? Number(numericActuals.reduce((s, w) => s + (w.weeklyActual ?? 0), 0).toFixed(2))
      : null;

  const parentTarget = monthlyPlan.monthlyTarget;
  const targetVariance =
    parentTarget !== null && sumChildTarget !== null
      ? Number((sumChildTarget - parentTarget).toFixed(2))
      : null;
  const isReconciled =
    unitConflictWarning === null &&
    (linked.length === 0 || targetVariance === null || Math.abs(targetVariance) < 0.01);

  return {
    parentId: monthlyPlan.id,
    parentCode: monthlyPlan.planCode,
    childCount: linked.length,
    numericChildrenCount: numericChildren.length,
    sumChildTarget,
    sumChildActual,
    parentTarget,
    targetVariance,
    isReconciled,
    unitConflictWarning,
    sumAllocatedBudgetEtb: null,
    budgetVarianceEtb: null,
  };
}

export interface FullPlanningReconciliationReport {
  checkedAt: number;
  quarterlyToAnnual: Array<ReturnType<typeof reconcileQuarterlyToAnnual> & { annualPlanId: string; planCode: string }>;
  monthlyToQuarterly: TierReconciliationResult[];
  weeklyToMonthly: TierReconciliationResult[];
  mismatchCount: number;
  unitConflictCount: number;
}

export function reconcileFullPlanningHierarchy(params: {
  annualPlans: AnnualPlan[];
  quarterlyPlans: QuarterlyPlan[];
  monthlyPlans: MonthlyPlan[];
  weeklyPlans: WeeklyPlan[];
}): FullPlanningReconciliationReport {
  const quarterlyToAnnual = params.annualPlans.map((a) => ({
    annualPlanId: a.id,
    planCode: a.planCode,
    ...reconcileQuarterlyToAnnual(a, params.quarterlyPlans),
  }));
  const monthlyToQuarterly = params.quarterlyPlans.map((q) =>
    reconcileMonthlyToQuarterly(q, params.monthlyPlans)
  );
  const weeklyToMonthly = params.monthlyPlans.map((m) =>
    reconcileWeeklyToMonthly(m, params.weeklyPlans)
  );

  const mismatchCount =
    quarterlyToAnnual.filter((r) => r.linkedQuartersCount > 0 && !r.isReconciled).length +
    monthlyToQuarterly.filter((r) => r.childCount > 0 && !r.isReconciled).length +
    weeklyToMonthly.filter((r) => r.childCount > 0 && !r.isReconciled).length;

  const unitConflictCount =
    quarterlyToAnnual.filter((r) => r.unitConflictWarning !== null).length +
    monthlyToQuarterly.filter((r) => r.unitConflictWarning !== null).length +
    weeklyToMonthly.filter((r) => r.unitConflictWarning !== null).length;

  return {
    checkedAt: Date.now(),
    quarterlyToAnnual,
    monthlyToQuarterly,
    weeklyToMonthly,
    mismatchCount,
    unitConflictCount,
  };
}

// ==================== VALIDATION, IMMUTABILITY & REVISIONS ====================

export const IMMUTABLE_PLAN_STATUSES: PlanningLifecycleStatus[] = [
  'APPROVED',
  'ACTIVE',
  'IN_IMPLEMENTATION',
  'MONITORING',
  'EVALUATED',
  'CLOSED',
  'ARCHIVED',
];

export function isPlanImmutableStatus(status: PlanningLifecycleStatus): boolean {
  return IMMUTABLE_PLAN_STATUSES.includes(status);
}

export function hasDuplicateCode<T extends { id: string }>(
  items: T[],
  candidateId: string,
  codeGetter: (item: T) => string,
  candidateCode: string
): boolean {
  const norm = candidateCode.trim().toLowerCase();
  if (!norm) return false;
  return items.some((it) => it.id !== candidateId && codeGetter(it).trim().toLowerCase() === norm);
}

function appendCanonicalMetadataValidation(
  plan: {
    departmentCode?: string;
    canonicalActivityId?: string;
    subactivityId?: string;
    targetUnit?: string;
    measurementUnitSourceStatus?: string;
  },
  errors: string[],
  warnings: string[]
): void {
  if (plan.departmentCode) {
    const cfg = getDepartmentPlanningConfig(plan.departmentCode);
    if (!cfg) {
      errors.push(`Unknown institutional department code "${plan.departmentCode}". Expected D01-D18.`);
    }
  }
  if (plan.canonicalActivityId) {
    const act = getCanonicalActivityById(plan.canonicalActivityId);
    if (!act) {
      errors.push(`Canonical activity ID "${plan.canonicalActivityId}" not found in baseline catalog.`);
    } else if (plan.departmentCode && act.departmentCode !== plan.departmentCode.toUpperCase()) {
      errors.push(
        `Canonical activity "${plan.canonicalActivityId}" belongs to department ${act.departmentCode}, not ${plan.departmentCode}.`
      );
    } else if (act.unitValidationStatus === 'Unit needs department confirmation') {
      warnings.push(
        `Activity unit "${act.measurementUnit || '(blank)'}" requires department confirmation (DEC-002); automatic conversion is disabled.`
      );
    }
  }
  if (plan.subactivityId) {
    const sub = getCanonicalActivityById(plan.subactivityId);
    if (!sub) {
      errors.push(`Subactivity ID "${plan.subactivityId}" not found in canonical activity catalog.`);
    } else if (plan.canonicalActivityId && sub.parentActivityId && sub.parentActivityId !== plan.canonicalActivityId) {
      warnings.push(
        `Selected subactivity "${plan.subactivityId}" rolls up to parent "${sub.parentActivityId}" rather than "${plan.canonicalActivityId}".`
      );
    }
  }
  if (plan.measurementUnitSourceStatus === 'Unit needs department confirmation') {
    warnings.push('Unit awaits department head confirmation under DEC-002.');
  }
}

export function validateStrategicPlan(
  plan: StrategicPlan,
  existing: StrategicPlan[]
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!plan.planCode.trim()) errors.push('Strategic plan code is required.');
  if (hasDuplicateCode(existing, plan.id, (p) => p.planCode, plan.planCode)) {
    errors.push(`Duplicate strategic plan code "${plan.planCode}".`);
  }
  if (plan.title.trim().length < 3) errors.push('Strategic plan title must be at least 3 characters.');
  if (!plan.vision.trim() || !plan.mission.trim()) {
    errors.push('Institutional Vision and Mission statements are required.');
  }
  if (!plan.locationId) errors.push('Geographic jurisdiction is required.');
  if (plan.objectives.length === 0) {
    warnings.push('No strategic objectives defined yet.');
  }
  appendCanonicalMetadataValidation(plan, errors, warnings);
  return { valid: errors.length === 0, errors, warnings };
}

export interface HierarchyValidationContext {
  strategicPlans?: StrategicPlan[];
  annualPlans?: AnnualPlan[];
  quarterlyPlans?: QuarterlyPlan[];
  monthlyPlans?: MonthlyPlan[];
  weeklyPlans?: WeeklyPlan[];
}

export function validateAnnualPlan(
  plan: AnnualPlan,
  existing: AnnualPlan[],
  context?: HierarchyValidationContext
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!plan.planCode.trim()) errors.push('Annual plan code is required.');
  if (hasDuplicateCode(existing, plan.id, (p) => p.planCode, plan.planCode)) {
    errors.push(`Duplicate annual plan code "${plan.planCode}".`);
  }
  if (plan.title.trim().length < 3) errors.push('Annual plan title must be at least 3 characters.');
  if (!plan.fiscalYearLabel.trim() || !plan.ethiopianFiscalYear.trim()) {
    errors.push('Both Gregorian fiscal year and Ethiopian Fiscal Year (EFY) labels are required.');
  }
  if (plan.startDate && plan.endDate && plan.startDate > plan.endDate) {
    errors.push('Annual plan start date cannot be later than end date.');
  }
  if (plan.annualTargetTotal !== null && plan.annualTargetTotal < 0) {
    errors.push('Annual target cannot be negative.');
  }
  if (plan.totalBudgetEtb !== null && plan.totalBudgetEtb < 0) {
    errors.push('Total budget cannot be negative.');
  }
  if (!plan.strategicPlanId) {
    warnings.push('Annual plan is not linked to a Strategic Plan objective.');
  } else if (context?.strategicPlans && context.strategicPlans.length > 0) {
    const parentStrategic = context.strategicPlans.find((s) => s.id === plan.strategicPlanId);
    if (!parentStrategic) {
      errors.push(`Linked Strategic Plan "${plan.strategicPlanId}" does not exist.`);
    } else if (
      parentStrategic.horizonStartYear &&
      parentStrategic.horizonEndYear &&
      /^\d{4}$/.test(plan.fiscalYearLabel.trim().slice(0, 4))
    ) {
      const fy = Number(plan.fiscalYearLabel.trim().slice(0, 4));
      const startY = Number(parentStrategic.horizonStartYear);
      const endY = Number(parentStrategic.horizonEndYear);
      if (Number.isFinite(fy) && Number.isFinite(startY) && Number.isFinite(endY) && (fy < startY || fy > endY)) {
        warnings.push(
          `Fiscal year ${plan.fiscalYearLabel} falls outside Strategic Plan horizon (${startY}-${endY}).`
        );
      }
    }
  }
  if (plan.annualTargetTotal === null) {
    warnings.push('Annual target is blank (preserved as null; distinct from 0).');
  }
  appendCanonicalMetadataValidation(plan, errors, warnings);
  return { valid: errors.length === 0, errors, warnings };
}

export function validateQuarterlyPlan(
  plan: QuarterlyPlan,
  existing: QuarterlyPlan[],
  context?: HierarchyValidationContext
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!plan.planCode.trim()) errors.push('Quarterly plan code is required.');
  if (hasDuplicateCode(existing, plan.id, (p) => p.planCode, plan.planCode)) {
    errors.push(`Duplicate quarterly plan code "${plan.planCode}".`);
  }
  if (!plan.annualPlanId) {
    errors.push('Quarterly plan must link to an Annual Plan.');
  } else if (context?.annualPlans && context.annualPlans.length > 0) {
    const parentAnnual = context.annualPlans.find((a) => a.id === plan.annualPlanId);
    if (!parentAnnual) {
      errors.push(`Parent Annual Plan "${plan.annualPlanId}" does not exist.`);
    } else {
      const siblings = existing.filter((q) => q.id !== plan.id && q.annualPlanId === plan.annualPlanId);
      const dupQuarter = siblings.find((q) => q.quarter === plan.quarter);
      if (dupQuarter) {
        warnings.push(`Quarter ${plan.quarter} already has an allocation (${dupQuarter.planCode}) under ${parentAnnual.planCode}.`);
      }
      if (parentAnnual.annualTargetTotal !== null && plan.quarterlyTarget !== null) {
        const projectedSum = siblings.reduce((s, q) => s + (q.quarterlyTarget ?? 0), 0) + plan.quarterlyTarget;
        if (projectedSum > parentAnnual.annualTargetTotal + 0.01) {
          warnings.push(
            `Combined quarterly targets (${projectedSum.toLocaleString()}) exceed annual target (${parentAnnual.annualTargetTotal.toLocaleString()}).`
          );
        }
      }
      if (parentAnnual.totalBudgetEtb !== null && plan.allocatedBudgetEtb !== null) {
        const projectedBudget = siblings.reduce((s, q) => s + (q.allocatedBudgetEtb ?? 0), 0) + plan.allocatedBudgetEtb;
        if (projectedBudget > parentAnnual.totalBudgetEtb + 0.01) {
          warnings.push(
            `Combined quarterly budget (${projectedBudget.toLocaleString()} ETB) exceeds annual budget (${parentAnnual.totalBudgetEtb.toLocaleString()} ETB).`
          );
        }
      }
    }
  }
  if (plan.startDate && plan.endDate && plan.startDate > plan.endDate) {
    errors.push('Quarterly plan start date cannot be later than end date.');
  }
  if (plan.quarterlyTarget !== null && plan.quarterlyTarget < 0) {
    errors.push('Quarterly target cannot be negative.');
  }
  if (plan.quarterlyActual !== null && plan.quarterlyActual < 0) {
    errors.push('Quarterly actual cannot be negative.');
  }
  if (plan.allocatedBudgetEtb !== null && plan.allocatedBudgetEtb < 0) {
    errors.push('Quarterly allocated budget cannot be negative.');
  }
  appendCanonicalMetadataValidation(plan, errors, warnings);
  return { valid: errors.length === 0, errors, warnings };
}

export function validateMonthlyPlan(
  plan: MonthlyPlan,
  existing: MonthlyPlan[],
  context?: HierarchyValidationContext
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!plan.planCode.trim()) errors.push('Monthly plan code is required.');
  if (hasDuplicateCode(existing, plan.id, (p) => p.planCode, plan.planCode)) {
    errors.push(`Duplicate monthly plan code "${plan.planCode}".`);
  }
  if (!plan.quarterlyPlanId) {
    errors.push('Monthly plan must link to a Quarterly Plan.');
  } else if (context?.quarterlyPlans && context.quarterlyPlans.length > 0) {
    const parentQuarter = context.quarterlyPlans.find((q) => q.id === plan.quarterlyPlanId);
    if (!parentQuarter) {
      errors.push(`Parent Quarterly Plan "${plan.quarterlyPlanId}" does not exist.`);
    } else {
      const siblings = existing.filter((m) => m.id !== plan.id && m.quarterlyPlanId === plan.quarterlyPlanId);
      if (parentQuarter.quarterlyTarget !== null && plan.monthlyTarget !== null) {
        const projectedSum = siblings.reduce((s, m) => s + (m.monthlyTarget ?? 0), 0) + plan.monthlyTarget;
        if (projectedSum > parentQuarter.quarterlyTarget + 0.01) {
          warnings.push(
            `Combined monthly targets (${projectedSum.toLocaleString()}) exceed quarterly target (${parentQuarter.quarterlyTarget.toLocaleString()}).`
          );
        }
      }
      if (parentQuarter.startDate && parentQuarter.endDate && /^\d{4}-\d{2}$/.test(plan.monthLabel.trim())) {
        const monthStart = `${plan.monthLabel.trim()}-01`;
        if (monthStart < parentQuarter.startDate.slice(0, 7) + '-01' || monthStart > parentQuarter.endDate) {
          warnings.push(`Month ${plan.monthLabel} lies outside parent quarter date window (${parentQuarter.startDate} to ${parentQuarter.endDate}).`);
        }
      }
    }
  }
  if (!plan.monthLabel.trim()) errors.push('Monthly period label is required.');
  if (plan.startDate && plan.endDate && plan.startDate > plan.endDate) {
    errors.push('Monthly plan start date cannot be later than end date.');
  }
  if (plan.monthlyTarget !== null && plan.monthlyTarget < 0) {
    errors.push('Monthly target cannot be negative.');
  }
  if (plan.monthlyActual !== null && plan.monthlyActual < 0) {
    errors.push('Monthly actual cannot be negative.');
  }
  if (plan.allocatedBudgetEtb !== null && plan.allocatedBudgetEtb < 0) {
    errors.push('Monthly allocated budget cannot be negative.');
  }
  appendCanonicalMetadataValidation(plan, errors, warnings);
  return { valid: errors.length === 0, errors, warnings };
}

export function validateWeeklyPlan(
  plan: WeeklyPlan,
  existing: WeeklyPlan[],
  context?: HierarchyValidationContext
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!plan.planCode.trim()) errors.push('Weekly plan code is required.');
  if (hasDuplicateCode(existing, plan.id, (p) => p.planCode, plan.planCode)) {
    errors.push(`Duplicate weekly plan code "${plan.planCode}".`);
  }
  if (plan.title.trim().length < 3) errors.push('Weekly plan title must be at least 3 characters.');
  if (!plan.monthlyPlanId) {
    errors.push('Weekly plan must link to a Monthly Plan.');
  } else if (context?.monthlyPlans && context.monthlyPlans.length > 0) {
    const parentMonthly = context.monthlyPlans.find((m) => m.id === plan.monthlyPlanId);
    if (!parentMonthly) {
      errors.push(`Parent Monthly Plan "${plan.monthlyPlanId}" does not exist.`);
    } else {
      if (
        /^\d{4}-\d{2}$/.test(parentMonthly.monthLabel.trim()) &&
        plan.weekStartDate &&
        !plan.weekStartDate.startsWith(parentMonthly.monthLabel.trim()) &&
        !plan.weekEndDate.startsWith(parentMonthly.monthLabel.trim())
      ) {
        warnings.push(
          `Week dates (${plan.weekStartDate} to ${plan.weekEndDate}) fall outside parent month ${parentMonthly.monthLabel}.`
        );
      }
      const siblings = existing.filter((w) => w.id !== plan.id && w.monthlyPlanId === plan.monthlyPlanId);
      const overlapping = siblings.find(
        (w) =>
          plan.weekStartDate &&
          plan.weekEndDate &&
          w.weekStartDate <= plan.weekEndDate &&
          w.weekEndDate >= plan.weekStartDate
      );
      if (overlapping) {
        warnings.push(
          `Week date range overlaps existing weekly plan "${overlapping.planCode}" (${overlapping.weekStartDate} to ${overlapping.weekEndDate}).`
        );
      }
    }
  }
  if (!plan.weekStartDate || !plan.weekEndDate) {
    errors.push('Week start and end dates are required.');
  } else if (plan.weekStartDate > plan.weekEndDate) {
    errors.push('Week start date cannot be later than week end date.');
  }
  if (!plan.responsibleOfficerId.trim()) {
    errors.push('Responsible officer / expert is required for weekly plans.');
  }
  if (plan.weeklyTarget !== null && plan.weeklyTarget < 0) {
    errors.push('Weekly target cannot be negative.');
  }
  if (plan.weeklyActual !== null && plan.weeklyActual < 0) {
    errors.push('Weekly actual cannot be negative.');
  }
  appendCanonicalMetadataValidation(plan, errors, warnings);
  return { valid: errors.length === 0, errors, warnings };
}

export function planEqualSplitWithGuard(
  annualPlan: AnnualPlan,
  existingQuarterlyPlans: QuarterlyPlan[]
): {
  hasExistingQuarters: boolean;
  existingCount: number;
  manualEditsCount: number;
  immutableCount: number;
  splitTargets: [number | null, number | null, number | null, number | null];
  splitBudgets: [number | null, number | null, number | null, number | null];
  warning?: string;
} {
  const existing = existingQuarterlyPlans.filter((q) => q.annualPlanId === annualPlan.id);
  const manualEditsCount = existing.filter((q) => q.allocationMethod === 'MANUAL').length;
  const immutableCount = existing.filter((q) => isPlanImmutableStatus(q.status)).length;
  const splitTargets = allocateAnnualEqualSplit(annualPlan.annualTargetTotal);
  const splitBudgets = allocateAnnualEqualSplit(annualPlan.totalBudgetEtb);
  let warning: string | undefined;
  if (immutableCount > 0) {
    warning = `${immutableCount} existing quarterly allocation(s) are already approved/locked and will not be overwritten.`;
  } else if (manualEditsCount > 0) {
    warning = `${manualEditsCount} manually edited quarterly allocation(s) exist for ${annualPlan.planCode}; confirm before overwriting manual values.`;
  } else if (existing.length > 0) {
    warning = `${existing.length} quarterly allocation(s) already exist for ${annualPlan.planCode}.`;
  }
  return {
    hasExistingQuarters: existing.length > 0,
    existingCount: existing.length,
    manualEditsCount,
    immutableCount,
    splitTargets,
    splitBudgets,
    warning,
  };
}

export function validatePerformanceIndicator(
  ind: PerformanceIndicator,
  existing: PerformanceIndicator[] = []
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!ind.code.trim()) errors.push('Performance indicator code is required.');
  if (hasDuplicateCode(existing, ind.id, (i) => i.code, ind.code)) {
    errors.push(`Duplicate performance indicator code "${ind.code}".`);
  }
  if (ind.name.trim().length < 3) errors.push('Performance indicator name must be at least 3 characters.');
  if (!ind.locationId) errors.push('Location scope is required.');
  if (!ind.unit.trim()) errors.push('Measurement unit is required.');
  if (ind.formula.trim()) {
    const ev = evaluateM14IndicatorFormula(ind.formula, {
      actual: ind.actual,
      target: ind.target,
      baseline: ind.baseline,
      previousActual: ind.previousActual,
    });
    if (ev.error) {
      if (ev.blankInput || ev.divisionByZero) {
        warnings.push(ev.error);
      } else {
        errors.push(ev.error);
      }
    }
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function computeBudgetLineVariance(budget: BudgetAllocation): {
  allocated: number | null;
  committed: number | null;
  expenditure: number | null;
  remainingBalanceEtb: number | null;
  utilizationPct: number | null;
  statusFlag: 'WITHIN_BUDGET' | 'NEAR_LIMIT' | 'OVER_ALLOCATED' | 'LEDGER_UNAVAILABLE';
} {
  const allocated = budget.allocatedAmountEtb;
  const committed = budget.committedAmountEtb;
  const expenditure = budget.expenditureRecorded ? budget.actualExpenditureEtb : null;
  if (allocated === null) {
    return {
      allocated,
      committed,
      expenditure,
      remainingBalanceEtb: null,
      utilizationPct: null,
      statusFlag: 'LEDGER_UNAVAILABLE',
    };
  }
  if (!budget.expenditureRecorded || expenditure === null) {
    const remainingCommitted = committed !== null ? Number((allocated - committed).toFixed(2)) : allocated;
    return {
      allocated,
      committed,
      expenditure: null,
      remainingBalanceEtb: remainingCommitted,
      utilizationPct: null,
      statusFlag: 'LEDGER_UNAVAILABLE',
    };
  }
  const remainingBalanceEtb = Number((allocated - expenditure).toFixed(2));
  const utilizationPct = allocated > 0 ? Number(((expenditure / allocated) * 100).toFixed(1)) : expenditure === 0 ? 0 : null;
  const statusFlag =
    expenditure > allocated
      ? 'OVER_ALLOCATED'
      : utilizationPct !== null && utilizationPct >= 85
        ? 'NEAR_LIMIT'
        : 'WITHIN_BUDGET';
  return {
    allocated,
    committed,
    expenditure,
    remainingBalanceEtb,
    utilizationPct,
    statusFlag,
  };
}

export function validateBudgetAllocation(
  budget: BudgetAllocation,
  existing: BudgetAllocation[] = []
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!budget.budgetCode.trim()) errors.push('Budget code is required.');
  if (hasDuplicateCode(existing, budget.id, (b) => b.budgetCode, budget.budgetCode)) {
    errors.push(`Duplicate budget code "${budget.budgetCode}".`);
  }
  if (!budget.planId.trim()) errors.push('Linked Plan ID is required.');
  if (!budget.locationId.trim()) errors.push('Location scope is required.');
  if (budget.allocatedAmountEtb !== null && budget.allocatedAmountEtb < 0) {
    errors.push('Allocated budget cannot be negative.');
  }
  if (budget.committedAmountEtb !== null && budget.committedAmountEtb < 0) {
    errors.push('Committed budget cannot be negative.');
  }
  if (budget.actualExpenditureEtb !== null && budget.actualExpenditureEtb < 0) {
    errors.push('Actual expenditure cannot be negative.');
  }
  if (
    budget.allocatedAmountEtb !== null &&
    budget.committedAmountEtb !== null &&
    budget.committedAmountEtb > budget.allocatedAmountEtb
  ) {
    warnings.push('Committed amount exceeds allocated budget.');
  }
  if (
    budget.expenditureRecorded &&
    budget.allocatedAmountEtb !== null &&
    budget.actualExpenditureEtb !== null &&
    budget.actualExpenditureEtb > budget.allocatedAmountEtb
  ) {
    warnings.push('Actual expenditure exceeds allocated budget (overrun variance).');
  }
  if (!budget.expenditureRecorded) {
    warnings.push('Expenditure ledger not recorded; financial progress remains unavailable rather than 0%.');
  }
  return { valid: errors.length === 0, errors, warnings };
}

export const CORRECTIVE_ACTION_TRANSITIONS: Record<CorrectiveAction['status'], CorrectiveAction['status'][]> = {
  OPEN: ['IN_PROGRESS'],
  IN_PROGRESS: ['IMPLEMENTED'],
  IMPLEMENTED: ['VERIFIED', 'IN_PROGRESS'],
  VERIFIED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
};

export function canTransitionCorrectiveActionStatus(
  fromStatus: CorrectiveAction['status'],
  toStatus: CorrectiveAction['status']
): boolean {
  return CORRECTIVE_ACTION_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export function validateCorrectiveAction(
  action: CorrectiveAction,
  existing: CorrectiveAction[] = []
): ValidationOutcome {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!action.actionCode.trim()) errors.push('Corrective action code is required.');
  if (hasDuplicateCode(existing, action.id, (a) => a.actionCode, action.actionCode)) {
    errors.push(`Duplicate corrective action code "${action.actionCode}".`);
  }
  if (action.title.trim().length < 3) errors.push('Corrective action title is required.');
  if (!action.rootCause.trim() || !action.correctiveActionPlan.trim()) {
    errors.push('Root cause and corrective action plan are required.');
  }
  if (!action.targetResolutionDate) errors.push('Target resolution date is required.');
  if (
    (action.status === 'VERIFIED' || action.status === 'CLOSED') &&
    (!action.evidenceAttachmentIds || action.evidenceAttachmentIds.length === 0) &&
    !(action.verificationNotes || '').trim()
  ) {
    errors.push('Verification or closure of a corrective action requires verification notes or attached evidence.');
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function syncPlanningAndTaskNotifications(
  state: CentralAppState,
  currentUser: UserAccount,
  referenceDateIso?: string
): NotificationAlert[] {
  if (state.preferences?.remindersEnabled === false) {
    return state.notifications;
  }

  const todayIso = (referenceDateIso || new Date().toISOString()).slice(0, 10);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const leadDays = Math.max(1, Number(state.preferences?.reminderLeadDays ?? 3));
  const dismissed = new Set(state.preferences?.dismissedAlertIds || []);
  const existingById = new Map(state.notifications.map((n) => [n.id, n]));
  const generated: NotificationAlert[] = [];

  const registerAlert = (alert: NotificationAlert) => {
    if (dismissed.has(alert.id)) return;
    if (existingById.has(alert.id)) {
      // Refresh message/severity while preserving readAt/snoozedUntil state
      const prev = existingById.get(alert.id)!;
      existingById.set(alert.id, {
        ...prev,
        title: alert.title,
        message: alert.message,
        severity: alert.severity,
      });
      return;
    }
    generated.push(alert);
    existingById.set(alert.id, alert);
  };

  // 1. Task reminders (Assigned, Due Soon, Overdue, Returned)
  for (const t of state.tasks) {
    if (t.module === 'M15' && currentUser.roleCode !== 'ADMIN' && currentUser.roleCode !== 'CASE_OFFICER') {
      continue;
    }
    const isMine = t.assigneeUserId === currentUser.id;
    const isCompleted = t.status === 'COMPLETED' || t.status === 'APPROVED';

    if (t.status === 'RETURNED' && (isMine || t.createdByUserId === currentUser.id)) {
      registerAlert({
        id: `notif-task-returned-${t.id}`,
        title: `Returned task needs revision: ${t.title}`,
        message: t.returnReason
          ? `Reason: ${t.returnReason}`
          : 'A supervisor returned this task for correction and resubmission.',
        severity: 'WARNING',
        category: 'APPROVAL',
        eventType: 'WORKFLOW_RETURNED',
        targetRoute: 'planning',
        targetEntityId: t.id,
        confidentiality: t.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
        actorUserId: t.assigneeUserId,
        createdAt: t.updatedAt || Date.now(),
      });
    }

    if (!isCompleted && isMine && t.status === 'OPEN') {
      registerAlert({
        id: `notif-task-assigned-${t.id}`,
        title: `Assigned task: ${t.title}`,
        message: `Due ${t.dueDate} (${t.horizon} · ${t.module}).`,
        severity: 'INFO',
        category: 'DEADLINE',
        eventType: 'WORKFLOW_ASSIGNED',
        targetRoute: 'planning',
        targetEntityId: t.id,
        confidentiality: t.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
        actorUserId: t.assigneeUserId,
        createdAt: t.createdAt || Date.now(),
      });
    }

    if (!isCompleted && t.dueDate && !Number.isNaN(todayMs)) {
      const dueMs = Date.parse(`${t.dueDate.slice(0, 10)}T00:00:00Z`);
      if (!Number.isNaN(dueMs)) {
        const daysRemaining = Math.round((dueMs - todayMs) / 86400000);
        if (daysRemaining < 0) {
          registerAlert({
            id: `notif-task-overdue-${t.id}`,
            title: `Overdue task (${Math.abs(daysRemaining)}d): ${t.title}`,
            message: `Task due date was ${t.dueDate}. Status is ${t.status}.`,
            severity: 'CRITICAL',
            category: 'DEADLINE',
            eventType: 'ALERT',
            targetRoute: 'planning',
            targetEntityId: t.id,
            confidentiality: t.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
            actorUserId: t.assigneeUserId,
            createdAt: Date.now(),
          });
        } else if (daysRemaining <= leadDays && isMine) {
          registerAlert({
            id: `notif-task-duesoon-${t.id}`,
            title: `Task due ${daysRemaining === 0 ? 'today' : `in ${daysRemaining}d`}: ${t.title}`,
            message: `Scheduled due date is ${t.dueDate}. Progress: ${t.completionPct ?? 0}%.`,
            severity: 'WARNING',
            category: 'DEADLINE',
            eventType: 'ALERT',
            targetRoute: 'planning',
            targetEntityId: t.id,
            confidentiality: t.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
            actorUserId: t.assigneeUserId,
            createdAt: Date.now(),
          });
        }
      }
    }
  }

  // 2. Corrective Actions due/overdue
  for (const ca of state.correctiveActions) {
    if (ca.status === 'CLOSED') continue;
    if (ca.targetResolutionDate && !Number.isNaN(todayMs)) {
      const dueMs = Date.parse(`${ca.targetResolutionDate.slice(0, 10)}T00:00:00Z`);
      if (!Number.isNaN(dueMs)) {
        const daysRemaining = Math.round((dueMs - todayMs) / 86400000);
        if (daysRemaining < 0) {
          registerAlert({
            id: `notif-capa-overdue-${ca.id}`,
            title: `Overdue Corrective Action: ${ca.actionCode}`,
            message: `${ca.title} target resolution (${ca.targetResolutionDate}) has passed.`,
            severity: 'CRITICAL',
            category: 'DEADLINE',
            eventType: 'ALERT',
            targetRoute: 'planning',
            targetEntityId: ca.id,
            actorUserId: ca.responsibleOfficerId,
            createdAt: Date.now(),
          });
        } else if (daysRemaining <= leadDays && ca.responsibleOfficerId === currentUser.id) {
          registerAlert({
            id: `notif-capa-duesoon-${ca.id}`,
            title: `Corrective Action due soon: ${ca.actionCode}`,
            message: `${ca.title} target resolution is ${ca.targetResolutionDate}.`,
            severity: 'WARNING',
            category: 'DEADLINE',
            eventType: 'ALERT',
            targetRoute: 'planning',
            targetEntityId: ca.id,
            actorUserId: ca.responsibleOfficerId,
            createdAt: Date.now(),
          });
        }
      }
    }
  }

  // 3. Returned planning tiers
  const allPlans: Array<{ id: string; planCode: string; title: string; status: PlanningLifecycleStatus; createdByUserId: string; returnReason?: string }> = [
    ...state.strategicPlans,
    ...state.annualPlans,
    ...state.quarterlyPlans,
    ...state.monthlyPlans,
    ...state.weeklyPlans,
  ];
  for (const p of allPlans) {
    if (p.status === 'RETURNED_FOR_REVISION' && p.createdByUserId === currentUser.id) {
      registerAlert({
        id: `notif-plan-returned-${p.id}`,
        title: `Plan returned for revision: ${p.planCode}`,
        message: p.returnReason ? `${p.title} — ${p.returnReason}` : `${p.title} requires revision.`,
        severity: 'WARNING',
        category: 'APPROVAL',
        eventType: 'WORKFLOW_RETURNED',
        targetRoute: 'planning',
        targetEntityId: p.id,
        actorUserId: p.createdByUserId,
        createdAt: Date.now(),
      });
    }
  }

  // 4. Open reporting period submission deadlines
  for (const period of state.reportingPeriods) {
    if (period.status !== 'OPEN' && period.status !== 'GRACE_PERIOD') continue;
    const subMs = Date.parse(`${period.submissionDeadline.slice(0, 10)}T00:00:00Z`);
    if (!Number.isNaN(subMs) && !Number.isNaN(todayMs)) {
      const daysRemaining = Math.round((subMs - todayMs) / 86400000);
      if (daysRemaining >= 0 && daysRemaining <= leadDays) {
        registerAlert({
          id: `notif-period-deadline-${period.id}`,
          title: `Reporting period deadline approaching: ${period.periodCode}`,
          message: `${period.label} submission deadline is ${period.submissionDeadline}.`,
          severity: 'WARNING',
          category: 'DEADLINE',
          eventType: 'ALERT',
          targetRoute: 'reports',
          targetEntityId: period.id,
          createdAt: Date.now(),
        });
      }
    }
  }

  if (generated.length === 0 && existingById.size === state.notifications.length) {
    // Check if any existing alert message refreshed
    const refreshed = Array.from(existingById.values());
    const changed = refreshed.some((n, idx) => n !== state.notifications[idx]);
    return changed ? refreshed : state.notifications;
  }

  return Array.from(existingById.values()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 120);
}

/**
 * Clones an immutable APPROVED/CLOSED/ARCHIVED plan into a mutable DRAFT revision,
 * preserving historical snapshot auditability without altering the original approved record.
 */
export function createRevisionDraftFromApprovedPlan<
  T extends StrategicPlan | AnnualPlan | QuarterlyPlan | MonthlyPlan | WeeklyPlan
>(plan: T, actor: UserAccount, reason: string): T {
  const now = Date.now();
  const nextVer = (plan.versionNumber || 1) + 1;
  const revId = `${plan.id}-rev-v${nextVer}`;
  const cleanCode = `${plan.planCode}-R${nextVer}`;
  const targetStr =
    'annualTargetTotal' in plan
      ? String(plan.annualTargetTotal ?? 'Blank')
      : 'quarterlyTarget' in plan
        ? String(plan.quarterlyTarget ?? 'Blank')
        : 'monthlyTarget' in plan
          ? String(plan.monthlyTarget ?? 'Blank')
          : 'weeklyTarget' in plan
            ? String(plan.weeklyTarget ?? 'Blank')
            : `${plan.objectives.length} objectives`;

  const revisionEntry: PlanRevision = {
    versionNumber: nextVer,
    savedAt: now,
    savedByUserId: actor.id,
    savedByName: actor.name,
    reason: reason.trim() || `Revision draft created from approved ${plan.planCode}`,
    summarySnapshot: `${plan.title} (revised from ${plan.planCode} v${plan.versionNumber})`,
    targetSnapshot: targetStr,
  };

  return {
    ...plan,
    id: revId,
    planCode: cleanCode,
    status: 'DRAFT',
    versionNumber: nextVer,
    revisionOfPlanId: plan.id,
    approvedByUserId: undefined,
    returnReason: undefined,
    approvals: [],
    revisions: [...(plan.revisions || []), revisionEntry],
    createdByUserId: actor.id,
    createdAt: now,
    updatedAt: now,
  };
}

// ==================== CANONICAL EXCEL (.XLSX) CONTRACT EXPORT ====================

export interface CanonicalPlanningWorkbookRow {
  Tier: 'STRATEGIC' | 'ANNUAL' | 'QUARTERLY' | 'MONTHLY' | 'WEEKLY';
  Plan_ID: string;
  Plan_Code: string;
  Plan_Title: string;
  Department_Code: string;
  Department_Name: string;
  Org_Unit_ID: string;
  Canonical_Activity_ID: string;
  Subactivity_ID: string;
  Module_Code: ModuleCode;
  Parent_Plan_ID: string;
  Ethiopian_Fiscal_Year: string;
  Gregorian_Fiscal_Year: string;
  Quarter: string;
  Month_Label: string;
  Week_Start_Date: string;
  Week_End_Date: string;
  Planned_Target: number | '';
  Actual_Achieved: number | '';
  Measurement_Unit: string;
  Unit_Verification_Status: string;
  Historical_Ref: number | '';
  Historical_Marker_Ref: string;
  Allocated_Budget_ETB: number | '';
  Budget_Source: string;
  Budget_Ref_Code: string;
  Responsible_Officer_ID: string;
  Location_ID: string;
  Lifecycle_Status: PlanningLifecycleStatus;
  Version: number;
  Revision_Of_Plan_ID: string;
  Notes_And_Justification: string;
}

export function buildCanonicalPlanningExcelWorkbook(params: {
  state: Pick<
    CentralAppState,
    'strategicPlans' | 'annualPlans' | 'quarterlyPlans' | 'monthlyPlans' | 'weeklyPlans'
  >;
  departmentFilter?: string;
  actorName?: string;
}): {
  workbook: XLSX.WorkBook;
  rowsCount: number;
  reconciliation: FullPlanningReconciliationReport;
} {
  const deptFilter =
    params.departmentFilter && params.departmentFilter !== 'ALL'
      ? params.departmentFilter.trim().toUpperCase()
      : null;

  const matchesDept = (p: { departmentCode?: string; department?: string }): boolean => {
    if (!deptFilter) return true;
    const cfg = getDepartmentPlanningConfig(p.departmentCode || p.department);
    return (p.departmentCode || cfg?.code || '').toUpperCase() === deptFilter;
  };

  const strategic = params.state.strategicPlans.filter(matchesDept);
  const annual = params.state.annualPlans.filter(matchesDept);
  const quarterly = params.state.quarterlyPlans.filter(matchesDept);
  const monthly = params.state.monthlyPlans.filter(matchesDept);
  const weekly = params.state.weeklyPlans.filter(matchesDept);

  const numOrBlank = (val: number | null | undefined): number | '' =>
    typeof val === 'number' && Number.isFinite(val) ? val : '';

  const rows: CanonicalPlanningWorkbookRow[] = [];

  for (const s of strategic) {
    const deptCfg = getDepartmentPlanningConfig(s.departmentCode || s.department);
    rows.push({
      Tier: 'STRATEGIC',
      Plan_ID: s.id,
      Plan_Code: s.planCode,
      Plan_Title: s.title,
      Department_Code: s.departmentCode || deptCfg?.code || '',
      Department_Name: s.department || deptCfg?.name || '',
      Org_Unit_ID: s.orgUnitId || deptCfg?.orgUnitId || s.organizationUnitId,
      Canonical_Activity_ID: s.canonicalActivityId || '',
      Subactivity_ID: s.subactivityId || '',
      Module_Code: deptCfg?.primaryModule || 'M14',
      Parent_Plan_ID: '',
      Ethiopian_Fiscal_Year: s.ethiopianHorizonLabel,
      Gregorian_Fiscal_Year: `${s.horizonStartYear}-${s.horizonEndYear}`,
      Quarter: '',
      Month_Label: '',
      Week_Start_Date: '',
      Week_End_Date: '',
      Planned_Target: '',
      Actual_Achieved: '',
      Measurement_Unit: '',
      Unit_Verification_Status: '',
      Historical_Ref: '',
      Historical_Marker_Ref: '',
      Allocated_Budget_ETB: '',
      Budget_Source: '',
      Budget_Ref_Code: s.budgetReferenceCode || '',
      Responsible_Officer_ID: s.responsibleOfficerId || '',
      Location_ID: s.locationId,
      Lifecycle_Status: s.status,
      Version: s.versionNumber,
      Revision_Of_Plan_ID: s.revisionOfPlanId || '',
      Notes_And_Justification: s.notes || s.mandateAlignment || '',
    });
  }

  for (const a of annual) {
    const deptCfg = getDepartmentPlanningConfig(a.departmentCode || a.department);
    rows.push({
      Tier: 'ANNUAL',
      Plan_ID: a.id,
      Plan_Code: a.planCode,
      Plan_Title: a.title,
      Department_Code: a.departmentCode || deptCfg?.code || '',
      Department_Name: a.department || deptCfg?.name || '',
      Org_Unit_ID: a.orgUnitId || deptCfg?.orgUnitId || a.organizationUnitId,
      Canonical_Activity_ID: a.canonicalActivityId || '',
      Subactivity_ID: a.subactivityId || '',
      Module_Code: a.module,
      Parent_Plan_ID: a.strategicPlanId || '',
      Ethiopian_Fiscal_Year: a.ethiopianFiscalYear,
      Gregorian_Fiscal_Year: a.fiscalYearLabel,
      Quarter: '',
      Month_Label: '',
      Week_Start_Date: '',
      Week_End_Date: '',
      Planned_Target: numOrBlank(a.annualTargetTotal),
      Actual_Achieved: numOrBlank(a.annualActualTotal),
      Measurement_Unit: a.targetUnit || '',
      Unit_Verification_Status: a.measurementUnitSourceStatus || '',
      Historical_Ref: numOrBlank(a.historicalTargetRef),
      Historical_Marker_Ref: a.historicalTargetMarker || '',
      Allocated_Budget_ETB: numOrBlank(a.totalBudgetEtb),
      Budget_Source: a.budgetSource || '',
      Budget_Ref_Code: a.budgetReferenceCode || '',
      Responsible_Officer_ID: a.responsibleOfficerId || '',
      Location_ID: a.locationId,
      Lifecycle_Status: a.status,
      Version: a.versionNumber,
      Revision_Of_Plan_ID: a.revisionOfPlanId || '',
      Notes_And_Justification: a.notes || a.summary || '',
    });
  }

  for (const q of quarterly) {
    const deptCfg = getDepartmentPlanningConfig(q.departmentCode || q.department);
    rows.push({
      Tier: 'QUARTERLY',
      Plan_ID: q.id,
      Plan_Code: q.planCode,
      Plan_Title: q.title,
      Department_Code: q.departmentCode || deptCfg?.code || '',
      Department_Name: q.department || deptCfg?.name || '',
      Org_Unit_ID: q.orgUnitId || deptCfg?.orgUnitId || q.organizationUnitId,
      Canonical_Activity_ID: q.canonicalActivityId || '',
      Subactivity_ID: q.subactivityId || '',
      Module_Code: q.module,
      Parent_Plan_ID: q.annualPlanId,
      Ethiopian_Fiscal_Year: q.ethiopianQuarterLabel,
      Gregorian_Fiscal_Year: q.fiscalYearLabel,
      Quarter: q.quarter,
      Month_Label: '',
      Week_Start_Date: '',
      Week_End_Date: '',
      Planned_Target: numOrBlank(q.quarterlyTarget),
      Actual_Achieved: numOrBlank(q.quarterlyActual),
      Measurement_Unit: q.targetUnit || '',
      Unit_Verification_Status: q.measurementUnitSourceStatus || '',
      Historical_Ref: numOrBlank(q.historicalTargetRef),
      Historical_Marker_Ref: q.historicalTargetMarker || '',
      Allocated_Budget_ETB: numOrBlank(q.allocatedBudgetEtb),
      Budget_Source: '',
      Budget_Ref_Code: q.budgetReferenceCode || '',
      Responsible_Officer_ID: q.responsibleOfficerId || '',
      Location_ID: q.locationId,
      Lifecycle_Status: q.status,
      Version: q.versionNumber,
      Revision_Of_Plan_ID: q.revisionOfPlanId || '',
      Notes_And_Justification: q.notes || q.carryForwardNote || '',
    });
  }

  for (const m of monthly) {
    const deptCfg = getDepartmentPlanningConfig(m.departmentCode || m.department);
    rows.push({
      Tier: 'MONTHLY',
      Plan_ID: m.id,
      Plan_Code: m.planCode,
      Plan_Title: m.title,
      Department_Code: m.departmentCode || deptCfg?.code || '',
      Department_Name: m.department || deptCfg?.name || '',
      Org_Unit_ID: m.orgUnitId || deptCfg?.orgUnitId || m.organizationUnitId,
      Canonical_Activity_ID: m.canonicalActivityId || '',
      Subactivity_ID: m.subactivityId || '',
      Module_Code: m.module,
      Parent_Plan_ID: m.quarterlyPlanId,
      Ethiopian_Fiscal_Year: m.ethiopianMonthLabel,
      Gregorian_Fiscal_Year: m.monthLabel.slice(0, 4),
      Quarter: '',
      Month_Label: m.monthLabel,
      Week_Start_Date: '',
      Week_End_Date: '',
      Planned_Target: numOrBlank(m.monthlyTarget),
      Actual_Achieved: numOrBlank(m.monthlyActual),
      Measurement_Unit: m.targetUnit || '',
      Unit_Verification_Status: m.measurementUnitSourceStatus || '',
      Historical_Ref: numOrBlank(m.historicalTargetRef),
      Historical_Marker_Ref: m.historicalTargetMarker || '',
      Allocated_Budget_ETB: numOrBlank(m.allocatedBudgetEtb),
      Budget_Source: '',
      Budget_Ref_Code: m.budgetReferenceCode || '',
      Responsible_Officer_ID: m.responsibleOfficerId || m.responsibleUnit || '',
      Location_ID: m.locationId,
      Lifecycle_Status: m.status,
      Version: m.versionNumber,
      Revision_Of_Plan_ID: m.revisionOfPlanId || '',
      Notes_And_Justification: m.notes || m.justification || '',
    });
  }

  for (const w of weekly) {
    const deptCfg = getDepartmentPlanningConfig(w.departmentCode || w.department);
    rows.push({
      Tier: 'WEEKLY',
      Plan_ID: w.id,
      Plan_Code: w.planCode,
      Plan_Title: w.title,
      Department_Code: w.departmentCode || deptCfg?.code || '',
      Department_Name: w.department || deptCfg?.name || '',
      Org_Unit_ID: w.orgUnitId || deptCfg?.orgUnitId || w.organizationUnitId,
      Canonical_Activity_ID: w.canonicalActivityId || '',
      Subactivity_ID: w.subactivityId || '',
      Module_Code: w.module,
      Parent_Plan_ID: w.monthlyPlanId,
      Ethiopian_Fiscal_Year: '',
      Gregorian_Fiscal_Year: w.weekStartDate.slice(0, 4),
      Quarter: '',
      Month_Label: w.weekStartDate.slice(0, 7),
      Week_Start_Date: w.weekStartDate,
      Week_End_Date: w.weekEndDate,
      Planned_Target: numOrBlank(w.weeklyTarget),
      Actual_Achieved: numOrBlank(w.weeklyActual),
      Measurement_Unit: w.targetUnit || '',
      Unit_Verification_Status: w.measurementUnitSourceStatus || '',
      Historical_Ref: numOrBlank(w.historicalTargetRef),
      Historical_Marker_Ref: w.historicalTargetMarker || '',
      Allocated_Budget_ETB: numOrBlank(w.allocatedBudgetEtb),
      Budget_Source: '',
      Budget_Ref_Code: w.budgetReferenceCode || '',
      Responsible_Officer_ID: w.responsibleOfficerId,
      Location_ID: w.locationId,
      Lifecycle_Status: w.status,
      Version: w.versionNumber,
      Revision_Of_Plan_ID: w.revisionOfPlanId || '',
      Notes_And_Justification: w.notes || w.justification || '',
    });
  }

  const reconciliation = reconcileFullPlanningHierarchy({
    annualPlans: annual,
    quarterlyPlans: quarterly,
    monthlyPlans: monthly,
    weeklyPlans: weekly,
  });

  const deptRows = DEPARTMENT_PLANNING_CONFIGS.filter((d) => !deptFilter || d.code === deptFilter).map((d) => ({
    Code: d.code,
    Department_Name: d.name,
    Worksheet_Name: d.sourceWorksheetName,
    Org_Unit_ID: d.orgUnitId,
    Primary_Module: d.primaryModule,
    Allowed_Modules: d.allowedModules.join(', '),
    Source_Rows: d.sourceRegisterRows,
    Canonical_Activities: d.canonicalActivitiesCount,
    Parent_Activities: d.parentActivitiesCount,
    Subactivities: d.subactivitiesCount,
    Confirmed_Duplicates: d.duplicateGroupsConfirmed,
    Redundant_Consolidated: d.redundantRecordsConsolidated,
    Unresolved_Units: d.unitsRequiringConfirmation,
    Non_Numeric_Markers: d.nonNumericMarkersCount,
    Head_Validation_Status: d.headValidationStatus,
    Workflow_Policy_Status: d.workflowPolicyStatus,
  }));

  const referencedActivityIds = new Set<string>();
  for (const r of rows) {
    if (r.Canonical_Activity_ID) referencedActivityIds.add(r.Canonical_Activity_ID);
    if (r.Subactivity_ID) referencedActivityIds.add(r.Subactivity_ID);
  }
  const activityList =
    referencedActivityIds.size > 0
      ? APPROVED_CANONICAL_ACTIVITIES.filter((a) => referencedActivityIds.has(a.canonicalActivityId))
      : listDepartmentCanonicalActivities(deptFilter, { limit: 150 });

  const activityRows = activityList.map((a) => ({
    Canonical_Activity_ID: a.canonicalActivityId,
    Department_Code: a.departmentCode,
    Parent_Activity_ID: a.parentActivityId || '',
    Hierarchy_Level: a.hierarchyLevel,
    Record_Type: a.recordType,
    Source_Wording: a.sourceWording,
    Measurement_Unit: a.measurementUnit || '',
    Unit_Validation_Status: a.unitValidationStatus,
    Historical_Annual_Target_Ref: numOrBlank(a.historicalAnnualTargetRef),
    Historical_Target_Source_Value:
      a.historicalAnnualTargetSourceValue === null || a.historicalAnnualTargetSourceValue === undefined
        ? ''
        : String(a.historicalAnnualTargetSourceValue),
    Is_Non_Numeric_Marker: a.isNonNumericHistoricalMarker ? 'YES' : 'NO',
    Primary_Source_Workbook: a.primarySourceWorkbook,
    Primary_Source_Row: a.primarySourceRow,
    Head_Validation_Status: a.headValidationStatus,
  }));

  const reconRows = [
    ...reconciliation.quarterlyToAnnual.map((r) => ({
      Relation: 'Quarterly -> Annual',
      Parent_Plan_ID: r.annualPlanId,
      Parent_Code: r.planCode,
      Child_Count: r.linkedQuartersCount,
      Parent_Target: numOrBlank(r.annualTarget),
      Children_Sum_Target: r.sumQuarterlyTarget,
      Variance: numOrBlank(r.targetVariance),
      Reconciled: r.isReconciled ? 'RECONCILED' : 'VARIANCE_OR_CONFLICT',
      Unit_Warning: r.unitConflictWarning || '',
    })),
    ...reconciliation.monthlyToQuarterly.map((r) => ({
      Relation: 'Monthly -> Quarterly',
      Parent_Plan_ID: r.parentId,
      Parent_Code: r.parentCode,
      Child_Count: r.childCount,
      Parent_Target: numOrBlank(r.parentTarget),
      Children_Sum_Target: numOrBlank(r.sumChildTarget),
      Variance: numOrBlank(r.targetVariance),
      Reconciled: r.isReconciled ? 'RECONCILED' : 'VARIANCE_OR_CONFLICT',
      Unit_Warning: r.unitConflictWarning || '',
    })),
    ...reconciliation.weeklyToMonthly.map((r) => ({
      Relation: 'Weekly -> Monthly',
      Parent_Plan_ID: r.parentId,
      Parent_Code: r.parentCode,
      Child_Count: r.childCount,
      Parent_Target: numOrBlank(r.parentTarget),
      Children_Sum_Target: numOrBlank(r.sumChildTarget),
      Variance: numOrBlank(r.targetVariance),
      Reconciled: r.isReconciled ? 'RECONCILED' : 'VARIANCE_OR_CONFLICT',
      Unit_Warning: r.unitConflictWarning || '',
    })),
  ];

  const metaRows = [
    { Property: 'Institution', Value: 'Oromia Bureau of Agriculture — BQQU SMART' },
    { Property: 'Engine Version', Value: 'Phase 4 Canonical Planning Engine (src/lib/planningEngine.ts)' },
    { Property: 'Generated At', Value: new Date().toISOString() },
    { Property: 'Generated By', Value: params.actorName || 'Authenticated Operator' },
    { Property: 'Department Scope Filter', Value: deptFilter || 'ALL_18_DEPARTMENTS' },
    { Property: 'Authoritative Canonical Activities', Value: AUTHORITATIVE_BASELINE_TOTALS.canonicalActivitiesCount },
    { Property: 'Confirmed Duplicate Groups', Value: AUTHORITATIVE_BASELINE_TOTALS.duplicateGroupsConfirmed },
    { Property: 'Unresolved Units Preserved', Value: AUTHORITATIVE_BASELINE_TOTALS.unresolvedMeasurementUnits },
    { Property: 'Non-Numeric Markers Preserved', Value: AUTHORITATIVE_BASELINE_TOTALS.historicalNonNumericMarkers },
    { Property: 'External 86-Col Planning Master Status', Value: PLANNING_FIELD_CONTRACT_GAPS.status },
    { Property: 'Governance Policy Status', Value: 'DRAFT_NOT_ACTIVATED (v0.4)' },
  ];

  const sanitizeSheetCell = (val: unknown): unknown => {
    if (typeof val !== 'string') return val;
    const cleaned = val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
    return /^[=+\-@\t\r]/.test(cleaned) ? `'${cleaned}` : cleaned;
  };
  const sanitizeSheetRows = <T extends Record<string, unknown>>(items: T[]): T[] =>
    items.map((item) => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(item)) {
        out[k] = sanitizeSheetCell(v);
      }
      return out as T;
    });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sanitizeSheetRows(rows as unknown as Record<string, unknown>[])), 'Planning_Registry');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sanitizeSheetRows(deptRows)), 'Dept_Configs_D01_D18');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sanitizeSheetRows(activityRows)), 'Canonical_Activities');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sanitizeSheetRows(reconRows)), 'Hierarchy_Reconciliation');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sanitizeSheetRows(metaRows)), 'Field_Contract_Metadata');

  return { workbook, rowsCount: rows.length, reconciliation };
}

export function exportCanonicalPlanningExcelWorkbook(params: {
  fileNameBase: string;
  state: Pick<
    CentralAppState,
    'strategicPlans' | 'annualPlans' | 'quarterlyPlans' | 'monthlyPlans' | 'weeklyPlans'
  >;
  departmentFilter?: string;
  actorName?: string;
}): { ok: boolean; fileName: string; rowsCount: number } {
  const { workbook, rowsCount } = buildCanonicalPlanningExcelWorkbook(params);
  const fileName = `${params.fileNameBase.replace(/[^a-zA-Z0-9._-]/g, '_')}.xlsx`;
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const uint8 = new Uint8Array(bytes);
  triggerBinaryDownload(
    fileName,
    uint8,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  return { ok: true, fileName, rowsCount };
}
