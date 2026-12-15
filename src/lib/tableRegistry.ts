import type {
  CentralAppState,
  ConfidentialityTier,
  UserAccount,
} from '../types/bqqu';
import type {
  ColumnDataType,
  TableColumnSchema,
  TableDefinition,
} from '../types/tableAndForm';
import { getRoleProfile, isWithinUserScope } from './permissions';

function col(
  columnName: string,
  displayName: string,
  dataType: ColumnDataType,
  displayOrder: number,
  opts: Partial<TableColumnSchema> = {}
): TableColumnSchema {
  const sqliteType: TableColumnSchema['sqliteType'] =
    dataType === 'INTEGER' || dataType === 'BOOLEAN'
      ? 'INTEGER'
      : dataType === 'REAL' || dataType === 'CURRENCY_ETB' || dataType === 'PERCENTAGE'
        ? 'REAL'
        : 'TEXT';
  return {
    id: `col-${columnName}`,
    columnName,
    displayName,
    dataType,
    sqliteType,
    nullable: opts.nullable ?? true,
    defaultValue: opts.defaultValue ?? null,
    isPrimaryKey: opts.isPrimaryKey ?? columnName === 'id',
    isForeignKey: opts.isForeignKey ?? false,
    referencesTable: opts.referencesTable,
    referencesColumn: opts.referencesColumn,
    isUnique: opts.isUnique ?? false,
    isSystem: opts.isSystem ?? (columnName === 'id' || columnName === 'created_at' || columnName === 'updated_at'),
    searchable: opts.searchable ?? (dataType === 'TEXT' || dataType === 'SELECT'),
    sortable: opts.sortable ?? true,
    visible: opts.visible ?? true,
    displayOrder,
    options: opts.options,
    min: opts.min,
    max: opts.max,
    maxLength: opts.maxLength,
    validationRegex: opts.validationRegex,
  };
}

export const CORE_TABLE_DEFINITIONS: TableDefinition[] = [
  {
    id: 'tbl-implementation-records',
    tableName: 'implementation_records',
    displayName: 'M01–M15 Operational Records',
    description: 'Consolidated operational field records across all 14 operational modules (M01–M13, M15).',
    moduleCode: 'M01–M15',
    applicationArea: 'FA-01 · Agricultural Development',
    entityType: 'OPERATIONAL_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'updatedAt',
    defaultSortDirection: 'DESC',
    searchableColumns: ['referenceCode', 'title', 'module', 'summary', 'reportingPeriod'],
    formSchemaId: 'form-m01',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Record ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true, isUnique: true }),
      col('module', 'Module', 'SELECT', 2, { nullable: false, options: ['M01','M02','M03','M04','M05','M06','M07','M08','M09','M10','M11','M12','M13','M15'] }),
      col('referenceCode', 'Reference Code', 'TEXT', 3, { nullable: false, isUnique: true }),
      col('title', 'Title', 'TEXT', 4, { nullable: false }),
      col('locationId', 'Location ID', 'TEXT', 5, { nullable: false, isForeignKey: true, referencesTable: 'locations', referencesColumn: 'id' }),
      col('reportingPeriod', 'Period', 'TEXT', 6, { nullable: false }),
      col('quantity', 'Quantity', 'REAL', 7, { min: 0 }),
      col('unit', 'Unit', 'TEXT', 8),
      col('status', 'Workflow Status', 'SELECT', 9, { nullable: false, options: ['DRAFT','SUBMITTED','UNDER_REVIEW','VERIFIED','APPROVED','RETURNED','REJECTED'] }),
      col('confidentiality', 'Confidentiality', 'SELECT', 10, { options: ['PUBLIC_INTERNAL','CONFIDENTIAL_HR','CONFIDENTIAL_M15'] }),
      col('summary', 'Summary', 'TEXT', 11, { nullable: false }),
    ],
  },
  {
    id: 'tbl-locations',
    tableName: 'locations',
    displayName: 'Oromia Administrative Locations',
    description: '4-level Oromia administrative hierarchy (Region, Zone, Special Zone, Woreda, Town Admin, Kebele).',
    moduleCode: 'GEO',
    applicationArea: 'FA-06 · Administration & Analytics',
    entityType: 'LOCATION_UNIT',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'name',
    defaultSortDirection: 'ASC',
    searchableColumns: ['name', 'afaanOromoName', 'code', 'officialCode', 'level'],
    formSchemaId: 'form-location-unit',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Unit ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('name', 'English Name', 'TEXT', 2, { nullable: false }),
      col('afaanOromoName', 'Afaan Oromo Name', 'TEXT', 3),
      col('level', 'Level', 'SELECT', 4, { nullable: false, options: ['REGION','ZONE','WOREDA','KEBELE'] }),
      col('administrativeType', 'Admin Type', 'SELECT', 5, { options: ['REGION','ZONE','SPECIAL_ZONE','RURAL_WOREDA','TOWN_ADMINISTRATION','SPECIAL_WOREDA','RURAL_KEBELE','URBAN_KEBELE'] }),
      col('code', 'Code', 'TEXT', 6, { nullable: false }),
      col('officialCode', 'Official P-Code', 'TEXT', 7),
      col('parentId', 'Parent Unit ID', 'TEXT', 8, { isForeignKey: true, referencesTable: 'locations', referencesColumn: 'id' }),
      col('active', 'Active', 'BOOLEAN', 9, { defaultValue: true }),
    ],
  },
  {
    id: 'tbl-indicators',
    tableName: 'indicators',
    displayName: 'M14 M&E Indicators',
    description: 'Formula-evaluated M14 key performance indicators and verification baselines.',
    moduleCode: 'M14',
    applicationArea: 'FA-03 · Implementation Monitoring',
    entityType: 'INDICATOR_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'code',
    defaultSortDirection: 'ASC',
    searchableColumns: ['code', 'name', 'module', 'reportingPeriod'],
    formSchemaId: 'form-m14-indicator',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Indicator ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('code', 'Code', 'TEXT', 2, { nullable: false }),
      col('name', 'Indicator Name', 'TEXT', 3, { nullable: false }),
      col('module', 'Module', 'TEXT', 4, { nullable: false }),
      col('locationId', 'Location ID', 'TEXT', 5, { nullable: false }),
      col('reportingPeriod', 'Period', 'TEXT', 6, { nullable: false }),
      col('baseline', 'Baseline', 'REAL', 7),
      col('target', 'Target', 'REAL', 8, { nullable: false }),
      col('actual', 'Actual', 'REAL', 9),
      col('unit', 'Unit', 'TEXT', 10),
      col('formula', 'Formula', 'TEXT', 11),
      col('formulaLocked', 'Formula Locked', 'BOOLEAN', 12, { defaultValue: false }),
      col('status', 'Status', 'SELECT', 13, { options: ['DRAFT','SUBMITTED','UNDER_REVIEW','VERIFIED','APPROVED','RETURNED'] }),
    ],
  },
  {
    id: 'tbl-assignments',
    tableName: 'assignments',
    displayName: 'Field Tasks & Work Queue',
    description: 'Operational tasks across daily, weekly, monthly, and quarterly execution cycles.',
    moduleCode: 'TASKS',
    applicationArea: 'FA-03 · Implementation Monitoring',
    entityType: 'TASK_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'dueDate',
    defaultSortDirection: 'ASC',
    searchableColumns: ['title', 'module', 'horizon', 'priority', 'status', 'activityCategory'],
    formSchemaId: 'form-task',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Task ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('title', 'Task Title', 'TEXT', 2, { nullable: false }),
      col('module', 'Module', 'TEXT', 3, { nullable: false }),
      col('horizon', 'Horizon', 'SELECT', 4, { options: ['DAILY','WEEKLY','MONTHLY','QUARTERLY','ANNUAL'] }),
      col('priority', 'Priority', 'SELECT', 5, { options: ['LOW','MEDIUM','HIGH','CRITICAL'] }),
      col('dueDate', 'Due Date', 'DATE', 6, { nullable: false }),
      col('assigneeUserId', 'Assigned User', 'TEXT', 7, { isForeignKey: true, referencesTable: 'users', referencesColumn: 'id' }),
      col('parentPlanId', 'Parent Plan ID', 'TEXT', 8, { isForeignKey: true, referencesTable: 'plans', referencesColumn: 'id' }),
      col('completionPct', 'Completion %', 'PERCENTAGE', 9, { defaultValue: 0 }),
      col('locationId', 'Location ID', 'TEXT', 10, { nullable: false }),
      col('status', 'Status', 'SELECT', 11, { options: ['OPEN','IN_PROGRESS','SUBMITTED','APPROVED','RETURNED','COMPLETED'] }),
    ],
  },
  {
    id: 'tbl-planned-activities',
    tableName: 'planned_activities',
    displayName: 'Planned Activities & Targets',
    description: 'Cascaded annual/quarterly/monthly/weekly planned activity lines and budgets.',
    moduleCode: 'PLANNING',
    applicationArea: 'FA-02 · Planning & Budgeting',
    entityType: 'PLANNED_ACTIVITY',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'title',
    defaultSortDirection: 'ASC',
    searchableColumns: ['activityCode', 'title', 'module', 'planLevel', 'department', 'unit'],
    formSchemaId: 'form-planned-activity',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Activity ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('activityCode', 'Activity Code', 'TEXT', 2),
      col('planId', 'Plan ID', 'TEXT', 3, { isForeignKey: true, referencesTable: 'plans', referencesColumn: 'id' }),
      col('title', 'Activity Title', 'TEXT', 4, { nullable: false }),
      col('module', 'Module', 'TEXT', 5, { nullable: false }),
      col('planLevel', 'Plan Tier', 'SELECT', 6, { options: ['STRATEGIC','ANNUAL','QUARTERLY','MONTHLY','WEEKLY','DEPARTMENTAL'] }),
      col('plannedTarget', 'Planned Target', 'REAL', 7, { nullable: false }),
      col('actualAchieved', 'Actual Achieved', 'REAL', 8),
      col('unit', 'Unit', 'TEXT', 9),
      col('estimatedBudgetEtb', 'Est. Budget (ETB)', 'CURRENCY_ETB', 10),
      col('actualExpenditureEtb', 'Actual Exp. (ETB)', 'CURRENCY_ETB', 11),
      col('expenditureLedgerAvailable', 'Ledger Verified', 'BOOLEAN', 12, { defaultValue: false }),
      col('status', 'Status', 'SELECT', 13, { options: ['NOT_STARTED','IN_PROGRESS','AT_RISK','DELAYED','COMPLETED'] }),
      col('locationId', 'Location ID', 'TEXT', 14, { nullable: false }),
    ],
  },
  {
    id: 'tbl-plans',
    tableName: 'plans',
    displayName: '5-Tier Institutional Plans',
    description: 'Strategic (5-Year), Annual, Quarterly, Monthly, and Weekly cascaded workplans.',
    moduleCode: 'PLANNING',
    applicationArea: 'FA-02 · Planning & Budgeting',
    entityType: 'STRATEGIC_PLAN',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'updatedAt',
    defaultSortDirection: 'DESC',
    searchableColumns: ['planCode', 'title', 'tier', 'status', 'locationId'],
    formSchemaId: 'form-annual-plan',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Plan ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('planCode', 'Plan Code', 'TEXT', 2),
      col('tier', 'Plan Tier', 'SELECT', 3, { nullable: false, options: ['STRATEGIC','ANNUAL','QUARTERLY','MONTHLY','WEEKLY'] }),
      col('title', 'Plan Title', 'TEXT', 4, { nullable: false }),
      col('locationId', 'Location ID', 'TEXT', 5, { nullable: false }),
      col('status', 'Lifecycle Status', 'TEXT', 6, { nullable: false }),
    ],
  },
  {
    id: 'tbl-budget-allocations',
    tableName: 'budget_allocations',
    displayName: 'Budget Allocations & Treasury Lines',
    description: 'Treasury & partner budget lines with committed and expenditure ledger tracking.',
    moduleCode: 'PLANNING',
    applicationArea: 'FA-02 · Planning & Budgeting',
    entityType: 'BUDGET_ALLOCATION',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'budgetCode',
    defaultSortDirection: 'ASC',
    searchableColumns: ['budgetCode', 'planId', 'department', 'budgetCategory', 'fundingSource', 'fiscalYearLabel'],
    formSchemaId: 'form-budget-allocation',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Budget Line ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('budgetCode', 'Budget Code', 'TEXT', 2, { nullable: false }),
      col('planId', 'Plan ID', 'TEXT', 3, { isForeignKey: true, referencesTable: 'plans', referencesColumn: 'id' }),
      col('department', 'Department', 'TEXT', 4),
      col('budgetCategory', 'Category', 'SELECT', 5, { options: ['CAPITAL','RECURRENT','EXTENSION_INPUTS','INFRASTRUCTURE','OPERATIONS','TRAINING'] }),
      col('fundingSource', 'Funding Source', 'TEXT', 6),
      col('fiscalYearLabel', 'Fiscal Year', 'TEXT', 7),
      col('allocatedAmountEtb', 'Allocated (ETB)', 'CURRENCY_ETB', 8, { nullable: false }),
      col('committedAmountEtb', 'Committed (ETB)', 'CURRENCY_ETB', 9),
      col('actualExpenditureEtb', 'Spent (ETB)', 'CURRENCY_ETB', 10),
      col('expenditureRecorded', 'Ledger Recorded', 'BOOLEAN', 11, { defaultValue: false }),
      col('status', 'Status', 'SELECT', 12, { options: ['DRAFT','BUDGET_REVIEW','APPROVED','LOCKED'] }),
      col('locationId', 'Location ID', 'TEXT', 13),
    ],
  },
  {
    id: 'tbl-monitoring-observations',
    tableName: 'monitoring_observations',
    displayName: 'Implementation Monitoring Logs',
    description: 'Physical & financial monitoring observations across field checkpoints.',
    moduleCode: 'M14',
    applicationArea: 'FA-03 · Implementation Monitoring',
    entityType: 'MONITORING_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'monitoringDate',
    defaultSortDirection: 'DESC',
    searchableColumns: ['planId', 'module', 'reportingPeriod', 'fieldObservations', 'bottlenecks'],
    formSchemaId: 'form-monitoring-record',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Observation ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('planId', 'Plan ID', 'TEXT', 2, { isForeignKey: true, referencesTable: 'plans', referencesColumn: 'id' }),
      col('module', 'Module', 'TEXT', 3),
      col('reportingPeriod', 'Period', 'TEXT', 4),
      col('monitoringDate', 'Date', 'DATE', 5),
      col('plannedQty', 'Planned Qty', 'REAL', 6),
      col('actualQty', 'Actual Qty', 'REAL', 7),
      col('unit', 'Unit', 'TEXT', 8),
      col('plannedBudgetEtb', 'Planned Budget (ETB)', 'CURRENCY_ETB', 9),
      col('actualExpenditureEtb', 'Actual Exp. (ETB)', 'CURRENCY_ETB', 10),
      col('expenditureLedgerAvailable', 'Ledger Available', 'BOOLEAN', 11, { defaultValue: false }),
      col('verificationStatus', 'Verification', 'SELECT', 12, { options: ['PENDING_REVIEW','VERIFIED','FLAGGED'] }),
      col('locationId', 'Location ID', 'TEXT', 13),
      col('fieldObservations', 'Field Observations', 'TEXT', 14),
    ],
  },
  {
    id: 'tbl-corrective-actions',
    tableName: 'corrective_actions',
    displayName: 'Corrective Actions Register',
    description: 'Remediation actions tracking root causes, owners, deadlines, and closures.',
    moduleCode: 'M14',
    applicationArea: 'FA-03 · Implementation Monitoring',
    entityType: 'CORRECTIVE_ACTION',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'targetResolutionDate',
    defaultSortDirection: 'ASC',
    searchableColumns: ['actionCode', 'title', 'priority', 'status', 'rootCause', 'correctiveActionPlan'],
    formSchemaId: 'form-corrective-action',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Action ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('actionCode', 'Action Code', 'TEXT', 2),
      col('title', 'Issue / Action Title', 'TEXT', 3, { nullable: false }),
      col('priority', 'Priority', 'SELECT', 4, { options: ['LOW','MEDIUM','HIGH','CRITICAL'] }),
      col('targetResolutionDate', 'Due Date', 'DATE', 5),
      col('responsibleOfficerId', 'Responsible Owner', 'TEXT', 6),
      col('status', 'Status', 'SELECT', 7, { options: ['OPEN','IN_PROGRESS','IMPLEMENTED','VERIFIED','CLOSED'] }),
      col('locationId', 'Location ID', 'TEXT', 8),
      col('rootCause', 'Root Cause', 'TEXT', 9),
      col('correctiveActionPlan', 'Action Plan', 'TEXT', 10),
    ],
  },
  {
    id: 'tbl-hr-staff',
    tableName: 'hr_staff',
    displayName: 'HR Staffing Vault (Confidential)',
    description: 'Restricted institutional human resources registry. Accessible strictly to HR_MANAGER and ADMIN.',
    moduleCode: 'HR',
    applicationArea: 'FA-06 · Administration & Analytics',
    entityType: 'HR_STAFF_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: 'CONFIDENTIAL_HR',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'fullName',
    defaultSortDirection: 'ASC',
    searchableColumns: ['staffId', 'fullName', 'jobTitle', 'department', 'employmentStatus'],
    formSchemaId: 'form-hr-staff',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Record ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('staffId', 'Staff ID', 'TEXT', 2, { nullable: false, isUnique: true }),
      col('fullName', 'Full Name', 'TEXT', 3, { nullable: false }),
      col('jobTitle', 'Job Title', 'TEXT', 4, { nullable: false }),
      col('department', 'Department', 'TEXT', 5),
      col('employmentStatus', 'Status', 'SELECT', 6, { options: ['ACTIVE','ON_LEAVE','SECONDED','SUSPENDED','RETIRED'] }),
      col('locationId', 'Duty Station', 'TEXT', 7),
    ],
  },
  {
    id: 'tbl-documents',
    tableName: 'documents',
    displayName: 'Controlled Documents Register',
    description: 'Versioned official memos, IPC certificates, technical guidelines, and sealed M15 briefs.',
    moduleCode: 'DOCS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'DOCUMENT_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'docCode',
    defaultSortDirection: 'ASC',
    searchableColumns: ['docCode', 'title', 'templateType', 'module', 'status', 'summary'],
    formSchemaId: 'form-document',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Document ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('docCode', 'Control Code', 'TEXT', 2, { nullable: false, isUnique: true }),
      col('title', 'Title', 'TEXT', 3, { nullable: false }),
      col('templateType', 'Template Type', 'SELECT', 4, { options: ['FIELD_REPORT','IPC_MEMO','ME_BRIEF','STOCK_DISPATCH','WUA_MINUTES','TRAINING_DOSSIER','GRIEVANCE_CASE','HR_DIRECTIVE'] }),
      col('module', 'Module', 'TEXT', 5),
      col('currentVersion', 'Version', 'INTEGER', 6),
      col('confidentiality', 'Confidentiality', 'SELECT', 7, { options: ['PUBLIC_INTERNAL','RESTRICTED_OPERATIONAL','CONFIDENTIAL_HR','CONFIDENTIAL_M15'] }),
      col('status', 'Status', 'SELECT', 8, { options: ['DRAFT','SAVED','SUBMITTED','UNDER_REVIEW','APPROVED','RETURNED','REJECTED','DISTRIBUTED','ARCHIVED'] }),
      col('locationId', 'Location ID', 'TEXT', 9),
      col('reportingPeriod', 'Period', 'TEXT', 10),
      col('summary', 'Summary', 'TEXT', 11),
      col('content', 'Content', 'TEXT', 12),
    ],
  },
  {
    id: 'tbl-document-versions',
    tableName: 'document_versions',
    displayName: 'Controlled Document Versions (Immutable)',
    description: 'Append-only version snapshots preserved across document revisions and post-approval branching.',
    moduleCode: 'DOCS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'DOCUMENT_VERSION',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: true,
    readOnlySchema: true,
    allowAddRecord: false,
    allowEditRecord: false,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'savedAt',
    defaultSortDirection: 'DESC',
    searchableColumns: ['docCode', 'title', 'changeNote', 'savedByUserId'],
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Version Snapshot ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('docId', 'Document ID', 'TEXT', 2, { nullable: false, isForeignKey: true, referencesTable: 'documents', referencesColumn: 'id' }),
      col('docCode', 'Doc Code', 'TEXT', 3),
      col('versionNumber', 'Version #', 'INTEGER', 4),
      col('title', 'Title Snapshot', 'TEXT', 5),
      col('changeNote', 'Change Note', 'TEXT', 6),
      col('savedByUserId', 'Author ID', 'TEXT', 7),
      col('savedAt', 'Saved At', 'INTEGER', 8),
      col('confidentiality', 'Confidentiality', 'TEXT', 9),
    ],
  },
  {
    id: 'tbl-document-distributions',
    tableName: 'document_distributions',
    displayName: 'Controlled Document Distribution Log',
    description: 'Immutable local dispatch, share, and print-handoff records linked to approved document versions.',
    moduleCode: 'DOCS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'DOCUMENT_DISTRIBUTION',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: true,
    readOnlySchema: true,
    allowAddRecord: false,
    allowEditRecord: false,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'dispatchedAt',
    defaultSortDirection: 'DESC',
    searchableColumns: ['docCode', 'docTitle', 'channel', 'recipientNames', 'note'],
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Dispatch ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('docId', 'Document ID', 'TEXT', 2, { nullable: false, isForeignKey: true, referencesTable: 'documents', referencesColumn: 'id' }),
      col('docCode', 'Doc Code', 'TEXT', 3),
      col('docVersion', 'Version #', 'INTEGER', 4),
      col('docTitle', 'Document Title', 'TEXT', 5),
      col('linkedReportId', 'Linked Report ID', 'TEXT', 6),
      col('docConfidentiality', 'Confidentiality', 'TEXT', 7),
      col('channel', 'Channel', 'SELECT', 8, { options: ['LOCAL_DISPATCH_LOG','ANDROID_SHARE_INTENT','PRINT_HANDOFF','JSON_EXPORT'] }),
      col('recipientNames', 'Recipients', 'TEXT', 9),
      col('dispatchedByUserId', 'Dispatched By', 'TEXT', 10),
      col('dispatchedAt', 'Dispatched At', 'INTEGER', 11),
      col('note', 'Dispatch Note', 'TEXT', 12),
    ],
  },
  {
    id: 'tbl-fiscal-periods',
    tableName: 'fiscal_periods',
    displayName: 'Reporting & Fiscal Periods',
    description: 'Ethiopian Fiscal Year reporting windows, submission/approval deadlines, and grace periods.',
    moduleCode: 'REPORTS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'REPORTING_PERIOD',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'periodCode',
    defaultSortDirection: 'DESC',
    searchableColumns: ['periodCode', 'label', 'frequency', 'ethiopianFiscalYear', 'status'],
    formSchemaId: 'form-reporting-period',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Period ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('periodCode', 'Period Code', 'TEXT', 2, { nullable: false, isUnique: true }),
      col('label', 'Label', 'TEXT', 3, { nullable: false }),
      col('frequency', 'Frequency', 'SELECT', 4, { options: ['DAILY','WEEKLY','MONTHLY','QUARTERLY','SEMI_ANNUAL','ANNUAL','ADHOC'] }),
      col('gregorianYear', 'Gregorian Year', 'TEXT', 5),
      col('ethiopianFiscalYear', 'EFY', 'TEXT', 6),
      col('status', 'Status', 'SELECT', 7, { options: ['UPCOMING','OPEN','GRACE_PERIOD','CLOSED','ARCHIVED'] }),
      col('startDate', 'Start Date', 'DATE', 8),
      col('endDate', 'End Date', 'DATE', 9),
      col('submissionDeadline', 'Submission Deadline', 'DATE', 10),
      col('approvalDeadline', 'Approval Deadline', 'DATE', 11),
      col('allowIncompleteSubmission', 'Allow Incomplete', 'BOOLEAN', 12),
      col('responsibleUnit', 'Responsible Unit', 'TEXT', 13),
    ],
  },
  {
    id: 'tbl-report-templates',
    tableName: 'report_templates',
    displayName: 'Institutional Report Templates (A–F)',
    description: 'Versioned reporting templates across Institutional, Operational, Planning, Geographic, Module, and Governance categories.',
    moduleCode: 'REPORTS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'REPORT_TEMPLATE',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: true,
    readOnlySchema: true,
    allowAddRecord: false,
    allowEditRecord: false,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'templateCode',
    defaultSortDirection: 'ASC',
    searchableColumns: ['templateCode', 'name', 'category', 'moduleScope', 'description'],
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Template ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('templateCode', 'Code', 'TEXT', 2, { nullable: false, isUnique: true }),
      col('name', 'Template Name', 'TEXT', 3, { nullable: false }),
      col('category', 'Category', 'SELECT', 4, { options: ['A_INSTITUTIONAL','B_OPERATIONAL','C_PLANNING','D_GEOGRAPHIC','E_MODULE','F_GOVERNANCE'] }),
      col('moduleScope', 'Module Scope', 'TEXT', 5),
      col('frequency', 'Frequency', 'TEXT', 6),
      col('confidentiality', 'Confidentiality', 'TEXT', 7),
      col('currentVersion', 'Version', 'INTEGER', 8),
      col('currentStatus', 'Lifecycle Status', 'TEXT', 9),
      col('description', 'Description', 'TEXT', 10),
    ],
  },
  {
    id: 'tbl-o4-templates',
    tableName: 'o4_templates',
    displayName: 'O4 Dynamic Form Templates',
    description: 'Versioned O4 form specifications with provisional official status transparency.',
    moduleCode: 'REPORTS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'O4_TEMPLATE',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: true,
    readOnlySchema: true,
    allowAddRecord: false,
    allowEditRecord: false,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'templateCode',
    defaultSortDirection: 'ASC',
    searchableColumns: ['templateCode', 'name', 'officialReferenceStatus', 'description'],
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'O4 Template ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('templateCode', 'Code', 'TEXT', 2, { nullable: false, isUnique: true }),
      col('name', 'Template Name', 'TEXT', 3, { nullable: false }),
      col('officialReferenceStatus', 'Official Spec Status', 'SELECT', 4, { options: ['AWAITING_OFFICIAL_SPECIFICATION','OFFICIAL_VERIFIED'] }),
      col('awaitingOfficialConfirmation', 'Awaiting Confirmation', 'BOOLEAN', 5),
      col('defaultConfidentiality', 'Confidentiality', 'TEXT', 6),
      col('currentVersion', 'Version', 'INTEGER', 7),
      col('currentStatus', 'Lifecycle Status', 'TEXT', 8),
      col('description', 'Description', 'TEXT', 9),
    ],
  },
  {
    id: 'tbl-reports',
    tableName: 'reports',
    displayName: 'Institutional Progress Reports',
    description: 'Standard institutional reports submitted across Oromia administrative tiers.',
    moduleCode: 'REPORTS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'REPORT',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'updatedAt',
    defaultSortDirection: 'DESC',
    searchableColumns: ['reportCode', 'title', 'category', 'moduleScope', 'reportingPeriodLabel', 'department', 'status'],
    formSchemaId: 'form-report',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Report ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('reportCode', 'Report Code', 'TEXT', 2, { nullable: false }),
      col('title', 'Title', 'TEXT', 3, { nullable: false }),
      col('templateCode', 'Template', 'TEXT', 4),
      col('templateVersion', 'Tpl Ver', 'INTEGER', 5),
      col('category', 'Category', 'TEXT', 6),
      col('moduleScope', 'Module Scope', 'TEXT', 7),
      col('reportingPeriodLabel', 'Period', 'TEXT', 8),
      col('locationId', 'Location ID', 'TEXT', 9),
      col('department', 'Department', 'TEXT', 10),
      col('status', 'Status', 'TEXT', 11),
      col('confidentiality', 'Confidentiality', 'TEXT', 12),
    ],
  },
  {
    id: 'tbl-standardized-reports',
    tableName: 'standardized_reports',
    displayName: 'Standardized Workbooks (Unkaa / CHU / Budget)',
    description: 'Official Oromia Bureau of Agriculture workbook report instances.',
    moduleCode: 'REPORTS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'STANDARDIZED_REPORT',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'reportingPeriodLabel',
    defaultSortDirection: 'DESC',
    searchableColumns: ['reportCode', 'title', 'category', 'reportingTier', 'reportingPeriodLabel', 'status'],
    formSchemaId: 'form-standardized-report',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Workbook ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('reportCode', 'Workbook Code', 'TEXT', 2),
      col('title', 'Title', 'TEXT', 3, { nullable: false }),
      col('category', 'Sheet Category', 'SELECT', 4, { options: ['A_AG_LAND','B_CHU_EMPLOYMENT','C_BUDGET_EXPENDITURE','D_CONSOLIDATED'] }),
      col('reportingTier', 'Tier', 'SELECT', 5, { options: ['ANNUAL','QUARTERLY','MONTHLY','WEEKLY'] }),
      col('reportingPeriodLabel', 'Period', 'TEXT', 6),
      col('locationId', 'Location ID', 'TEXT', 7),
      col('status', 'Status', 'TEXT', 8),
    ],
  },
  {
    id: 'tbl-o4-reports',
    tableName: 'o4_reports',
    displayName: 'O4 Dynamic Reports',
    description: 'Dynamic O4 narrative and numerical operational submissions with frozen template snapshots.',
    moduleCode: 'REPORTS',
    applicationArea: 'FA-04 · Reporting & Evaluation',
    entityType: 'O4_REPORT',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'reportingPeriodLabel',
    defaultSortDirection: 'DESC',
    searchableColumns: ['o4ReportCode', 'title', 'o4TemplateCode', 'reportingPeriodLabel', 'department', 'status'],
    formSchemaId: 'form-o4-report',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'O4 Report ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('o4ReportCode', 'O4 Code', 'TEXT', 2),
      col('title', 'Title', 'TEXT', 3, { nullable: false }),
      col('o4TemplateCode', 'Template Code', 'TEXT', 4),
      col('o4TemplateVersion', 'Frozen Ver', 'INTEGER', 5),
      col('reportingPeriodLabel', 'Period', 'TEXT', 6),
      col('locationId', 'Location ID', 'TEXT', 7),
      col('department', 'Department', 'TEXT', 8),
      col('status', 'Status', 'TEXT', 9),
    ],
  },
  {
    id: 'tbl-users',
    tableName: 'users',
    displayName: 'Users & Institutional Accounts',
    description: 'Local operator profiles, role bindings, and geographic jurisdictions.',
    moduleCode: 'ADMIN',
    applicationArea: 'FA-06 · Administration & Analytics',
    entityType: 'USER_ACCOUNT',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'name',
    defaultSortDirection: 'ASC',
    searchableColumns: ['name', 'email', 'roleCode', 'scopeType'],
    formSchemaId: 'form-user-account',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'User ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('name', 'Full Name', 'TEXT', 2, { nullable: false }),
      col('email', 'Email', 'TEXT', 3, { nullable: false, isUnique: true }),
      col('roleCode', 'Role', 'SELECT', 4, { nullable: false, options: ['EXTENSION_OFFICER','SUPERVISOR','STOREKEEPER','ENGINEER','CASE_OFFICER','HR_MANAGER','ADMIN'] }),
      col('scopeType', 'Scope Type', 'TEXT', 5),
      col('assignedLocationId', 'Assigned Location', 'TEXT', 6),
      col('active', 'Active', 'BOOLEAN', 7, { defaultValue: true }),
    ],
  },
  {
    id: 'tbl-crop-calendar-plans',
    tableName: 'crop_calendar_plans',
    displayName: 'Crop Calendar Schedules',
    description: 'Offline agronomic sowing, weeding, and harvest calendars per Oromia zone.',
    moduleCode: 'AGTOOLS',
    applicationArea: 'FA-01 · Agricultural Development',
    entityType: 'CROP_CALENDAR_PLAN',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'crop',
    defaultSortDirection: 'ASC',
    searchableColumns: ['crop', 'season', 'sowingWindow', 'harvestWindow'],
    formSchemaId: 'form-crop-calendar',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Schedule ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('crop', 'Crop & Variety', 'TEXT', 2, { nullable: false }),
      col('season', 'Season', 'SELECT', 3, { options: ['MEHER','BELG','BONA'] }),
      col('zoneId', 'Zone ID', 'TEXT', 4),
      col('sowingWindow', 'Sowing Window', 'TEXT', 5),
      col('weedingWindow', 'Weeding Window', 'TEXT', 6),
      col('harvestWindow', 'Harvest Window', 'TEXT', 7),
    ],
  },
  {
    id: 'tbl-weather-cache',
    tableName: 'weather_cache',
    displayName: 'Local Weather Observations Cache',
    description: 'Offline meteorological guidance snapshots cached per Oromia zone.',
    moduleCode: 'AGTOOLS',
    applicationArea: 'FA-01 · Agricultural Development',
    entityType: 'WEATHER_CACHE_ENTRY',
    primaryKeyColumn: 'locationId',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'locationName',
    defaultSortDirection: 'ASC',
    searchableColumns: ['locationName', 'season', 'advisory'],
    formSchemaId: 'form-weather-cache',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('locationId', 'Location ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('locationName', 'Station / Zone', 'TEXT', 2, { nullable: false }),
      col('season', 'Season', 'SELECT', 3, { options: ['MEHER','BELG','BONA'] }),
      col('temperatureC', 'Temp (°C)', 'REAL', 4),
      col('rainfallMm7d', 'Rainfall 7d (mm)', 'REAL', 5),
      col('humidityPct', 'Humidity (%)', 'PERCENTAGE', 6),
      col('advisory', 'Advisory', 'TEXT', 7),
    ],
  },
  {
    id: 'tbl-workflow-delegations',
    tableName: 'workflow_delegations',
    displayName: 'Workflow Authority Delegations',
    description: 'Active and historical authority delegations across supervisors and officers.',
    moduleCode: 'GOVERNANCE',
    applicationArea: 'FA-05 · Approval & Governance',
    entityType: 'WORKFLOW_DELEGATION',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'startDate',
    defaultSortDirection: 'DESC',
    searchableColumns: ['fromUserId', 'toUserId', 'scopeModule', 'status', 'reason'],
    formSchemaId: 'form-workflow-delegation',
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Delegation ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('fromUserId', 'From User', 'TEXT', 2, { nullable: false }),
      col('toUserId', 'To User', 'TEXT', 3, { nullable: false }),
      col('scopeModule', 'Scope', 'TEXT', 4),
      col('startDate', 'Start Date', 'DATE', 5),
      col('endDate', 'End Date', 'DATE', 6),
      col('status', 'Status', 'TEXT', 7),
      col('reason', 'Reason', 'TEXT', 8),
    ],
  },
  {
    id: 'tbl-audit-events',
    tableName: 'audit_events',
    displayName: 'Immutable Institutional Audit Log',
    description: 'Append-only tamper-evident audit ledger. Strictly read-only: editing or deleting rows is blocked.',
    moduleCode: 'GOVERNANCE',
    applicationArea: 'FA-05 · Approval & Governance',
    entityType: 'AUDIT_EVENT',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: true,
    readOnlySchema: true,
    allowAddRecord: false,
    allowEditRecord: false,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'timestamp',
    defaultSortDirection: 'DESC',
    searchableColumns: ['action', 'entityType', 'userName', 'summary'],
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Audit ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('timestamp', 'Timestamp', 'INTEGER', 2),
      col('userName', 'Actor', 'TEXT', 3),
      col('roleCode', 'Role', 'TEXT', 4),
      col('action', 'Action', 'TEXT', 5),
      col('entityType', 'Entity Type', 'TEXT', 6),
      col('entityId', 'Entity ID', 'TEXT', 7),
      col('confidentiality', 'Tier', 'TEXT', 8),
      col('summary', 'Summary', 'TEXT', 9),
    ],
  },
  {
    id: 'tbl-approvals',
    tableName: 'approvals',
    displayName: 'Immutable Approval Decisions',
    description: 'Append-only verification and approval decision trail enforced with Segregation of Duties.',
    moduleCode: 'GOVERNANCE',
    applicationArea: 'FA-05 · Approval & Governance',
    entityType: 'APPROVAL_DECISION',
    primaryKeyColumn: 'id',
    confidentiality: 'PUBLIC_INTERNAL',
    isSystem: true,
    readOnlyData: true,
    readOnlySchema: true,
    allowAddRecord: false,
    allowEditRecord: false,
    allowArchiveRecord: false,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: 'decidedAt',
    defaultSortDirection: 'DESC',
    searchableColumns: ['entityType', 'entityId', 'decision', 'actorName'],
    schemaVersion: 1,
    createdByUserId: 'SYSTEM',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    columns: [
      col('id', 'Decision ID', 'TEXT', 1, { nullable: false, isPrimaryKey: true }),
      col('entityType', 'Entity Type', 'TEXT', 2),
      col('entityId', 'Entity ID', 'TEXT', 3),
      col('decision', 'Decision', 'TEXT', 4),
      col('actorName', 'Actor', 'TEXT', 5),
      col('comment', 'Justification', 'TEXT', 6),
    ],
  },
];

export function getAllTableDefinitions(state: CentralAppState): TableDefinition[] {
  const overrides = state.tableMetadataOverrides || {};
  const mergedCore = CORE_TABLE_DEFINITIONS.map((def) => {
    const ov = overrides[def.tableName];
    if (!ov) return def;
    return {
      ...def,
      ...ov,
      columns: ov.columns && ov.columns.length > 0 ? ov.columns : def.columns,
      isSystem: def.isSystem,
      readOnlyData: def.readOnlyData,
      readOnlySchema: def.readOnlySchema,
      allowHardDelete: false,
    };
  });
  const custom = state.tableDefinitions || [];
  return [...mergedCore, ...custom];
}

export function getTableDefinitionByName(
  state: CentralAppState,
  tableName: string
): TableDefinition | undefined {
  return getAllTableDefinitions(state).find((t) => t.tableName === tableName);
}

export interface UniversalTableRowView {
  id: string;
  data: Record<string, unknown>;
  status?: string;
  confidentiality: ConfidentialityTier;
  locationId?: string;
  createdByUserId?: string;
  archived?: boolean;
  raw: unknown;
}

export function extractRowsForTable(
  tableDef: TableDefinition,
  state: CentralAppState,
  currentUser: UserAccount
): UniversalTableRowView[] {
  const profile = getRoleProfile(currentUser.roleCode);
  const enforceScope = state.config.enforceStrictLocationScope;

  // Confidentiality barrier checks before exposing ANY confidential table
  if (tableDef.confidentiality === 'CONFIDENTIAL_HR' && !profile.canAccessHrPii) {
    return [];
  }
  if (tableDef.confidentiality === 'CONFIDENTIAL_M15' && !profile.canAccessM15Confidential) {
    return [];
  }

  let items: UniversalTableRowView[] = [];

  switch (tableDef.tableName) {
    case 'implementation_records':
      items = state.records.map((r) => ({
        id: r.id,
        data: r as unknown as Record<string, unknown>,
        status: r.status,
        confidentiality: r.confidentiality,
        locationId: r.locationId,
        createdByUserId: r.createdByUserId,
        raw: r,
      }));
      break;
    case 'locations':
      items = state.locations.map((l) => ({
        id: l.id,
        data: l as unknown as Record<string, unknown>,
        status: l.active ? 'ACTIVE' : 'ARCHIVED',
        confidentiality: 'PUBLIC_INTERNAL',
        locationId: l.id,
        raw: l,
      }));
      break;
    case 'indicators':
      items = state.indicators.map((ind) => ({
        id: ind.id,
        data: ind as unknown as Record<string, unknown>,
        status: ind.status,
        confidentiality: ind.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
        locationId: ind.locationId,
        createdByUserId: ind.createdByUserId,
        raw: ind,
      }));
      break;
    case 'assignments':
      items = state.tasks.map((t) => ({
        id: t.id,
        data: t as unknown as Record<string, unknown>,
        status: t.status,
        confidentiality: t.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
        locationId: t.locationId,
        createdByUserId: t.createdByUserId,
        raw: t,
      }));
      break;
    case 'planned_activities':
      items = (state.plannedActivities || []).map((a) => ({
        id: a.id,
        data: a as unknown as Record<string, unknown>,
        status: a.status,
        confidentiality: a.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
        locationId: a.locationId,
        createdByUserId: a.createdByUserId,
        raw: a,
      }));
      break;
    case 'plans':
      items = [
        ...state.strategicPlans.map((p) => ({ ...p, tier: 'STRATEGIC' })),
        ...state.annualPlans.map((p) => ({ ...p, tier: 'ANNUAL' })),
        ...state.quarterlyPlans.map((p) => ({ ...p, tier: 'QUARTERLY' })),
        ...state.monthlyPlans.map((p) => ({ ...p, tier: 'MONTHLY' })),
        ...state.weeklyPlans.map((p) => ({ ...p, tier: 'WEEKLY' })),
      ].map((p) => {
        const mod = (p as { module?: string }).module;
        const explicitConf = (p as { confidentiality?: ConfidentialityTier }).confidentiality;
        return {
          id: p.id,
          data: p as unknown as Record<string, unknown>,
          status: p.status,
          confidentiality: explicitConf || (mod === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL'),
          locationId: p.locationId,
          createdByUserId: p.createdByUserId,
          raw: p,
        };
      });
      break;
    case 'budget_allocations': {
      const m15PlanIds = new Set(
        [...state.annualPlans, ...state.quarterlyPlans, ...state.monthlyPlans, ...state.weeklyPlans]
          .filter((p) => p.module === 'M15')
          .map((p) => p.id)
      );
      items = (state.budgetAllocations || []).map((b) => ({
        id: b.id,
        data: b as unknown as Record<string, unknown>,
        status: b.status,
        confidentiality:
          (b as { confidentiality?: ConfidentialityTier }).confidentiality ||
          (b.planId && m15PlanIds.has(b.planId) ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL'),
        locationId: b.locationId,
        createdByUserId: b.createdByUserId,
        raw: b,
      }));
      break;
    }
    case 'monitoring_observations':
      items = (state.monitoringRecords || []).map((m) => ({
        id: m.id,
        data: m as unknown as Record<string, unknown>,
        status: m.verificationStatus,
        confidentiality: m.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
        locationId: m.locationId,
        raw: m,
      }));
      break;
    case 'corrective_actions': {
      const m15Ids = new Set<string>([
        ...(state.records || []).filter((r) => r.module === 'M15' || r.confidentiality === 'CONFIDENTIAL_M15').map((r) => r.id),
        ...(state.documents || []).filter((d) => d.module === 'M15' || d.confidentiality === 'CONFIDENTIAL_M15').map((d) => d.id),
        ...[...state.annualPlans, ...state.quarterlyPlans, ...state.monthlyPlans, ...state.weeklyPlans]
          .filter((p) => p.module === 'M15')
          .map((p) => p.id),
      ]);
      items = (state.correctiveActions || []).map((c) => {
        const isM15 =
          (c.linkedEntityType as string) === 'M15_CASE' ||
          Boolean(c.linkedEntityId && (m15Ids.has(c.linkedEntityId) || c.linkedEntityId.toLowerCase().includes('m15')));
        return {
          id: c.id,
          data: c as unknown as Record<string, unknown>,
          status: c.status,
          confidentiality:
            (c as { confidentiality?: ConfidentialityTier }).confidentiality ||
            (isM15 ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL'),
          locationId: c.locationId,
          raw: c,
        };
      });
      break;
    }
    case 'hr_staff':
      items = state.hrStaff.map((s) => ({
        id: s.id,
        data: s as unknown as Record<string, unknown>,
        status: s.active ? 'ACTIVE' : 'INACTIVE',
        confidentiality: 'CONFIDENTIAL_HR',
        locationId: s.dutyLocationId,
        raw: s,
      }));
      break;
    case 'documents':
      items = state.documents.map((d) => ({
        id: d.id,
        data: d as unknown as Record<string, unknown>,
        status: d.status,
        confidentiality: d.confidentiality,
        locationId: d.locationId,
        createdByUserId: d.createdByUserId,
        raw: d,
      }));
      break;
    case 'document_versions':
      items = state.documents.flatMap((d) =>
        (d.versions || []).map((v) => ({
          id: `${d.id}-v${v.versionNumber}`,
          data: {
            id: `${d.id}-v${v.versionNumber}`,
            docId: d.id,
            docCode: d.docCode,
            versionNumber: v.versionNumber,
            title: v.title,
            changeNote: v.changeNote,
            savedByUserId: v.savedByUserId,
            savedAt: v.savedAt,
            confidentiality: d.confidentiality,
          },
          status: d.status,
          confidentiality: d.confidentiality,
          locationId: d.locationId,
          createdByUserId: v.savedByUserId,
          raw: v,
        }))
      );
      break;
    case 'document_distributions': {
      const docMap = new Map(state.documents.map((d) => [d.id, d]));
      items = (state.documentDistributions || []).map((dist) => {
        const parentDoc = docMap.get(dist.docId);
        return {
          id: dist.id,
          data: {
            ...dist,
            recipientNames: dist.recipientNames.join(', '),
          } as unknown as Record<string, unknown>,
          status: dist.channel,
          confidentiality: dist.docConfidentiality,
          locationId: parentDoc?.locationId,
          createdByUserId: dist.dispatchedByUserId,
          raw: dist,
        };
      });
      break;
    }
    case 'fiscal_periods':
      items = state.reportingPeriods.map((p) => ({
        id: p.id,
        data: p as unknown as Record<string, unknown>,
        status: p.status,
        confidentiality: 'PUBLIC_INTERNAL',
        raw: p,
      }));
      break;
    case 'report_templates':
      items = (state.reportTemplates || []).map((t) => {
        const activeVer = t.versions.find((v) => v.versionNumber === t.currentVersion);
        return {
          id: t.id,
          data: {
            ...t,
            currentStatus: activeVer?.status || 'PUBLISHED',
          } as unknown as Record<string, unknown>,
          status: activeVer?.status || 'PUBLISHED',
          confidentiality: t.confidentiality,
          createdByUserId: t.createdByUserId,
          raw: t,
        };
      });
      break;
    case 'o4_templates':
      items = (state.o4Templates || []).map((t) => {
        const activeVer = t.versions.find((v) => v.versionNumber === t.currentVersion);
        return {
          id: t.id,
          data: {
            ...t,
            currentStatus: activeVer?.status || 'DRAFT',
          } as unknown as Record<string, unknown>,
          status: activeVer?.status || 'DRAFT',
          confidentiality: t.defaultConfidentiality,
          createdByUserId: t.createdByUserId,
          raw: t,
        };
      });
      break;
    case 'reports':
      items = state.reports.map((r) => ({
        id: r.id,
        data: r as unknown as Record<string, unknown>,
        status: r.status,
        confidentiality: r.confidentiality,
        locationId: r.locationId,
        createdByUserId: r.createdByUserId,
        raw: r,
      }));
      break;
    case 'standardized_reports':
      items = state.standardizedReports.map((r) => ({
        id: r.id,
        data: {
          ...(r as unknown as Record<string, unknown>),
          title: r.header?.reportTitle || r.reportCode,
          reportingPeriodLabel:
            r.reportingPeriodId ||
            [r.header?.fiscalYearEfy, r.header?.reportingQuarter || r.header?.reportingMonth]
              .filter(Boolean)
              .join(' '),
        },
        status: r.status,
        confidentiality: r.confidentiality,
        locationId: r.locationId,
        createdByUserId: r.createdByUserId,
        raw: r,
      }));
      break;
    case 'o4_reports':
      items = state.o4Reports.map((r) => ({
        id: r.id,
        data: r as unknown as Record<string, unknown>,
        status: r.status,
        confidentiality: r.confidentiality,
        locationId: r.locationId,
        createdByUserId: r.createdByUserId,
        raw: r,
      }));
      break;
    case 'users': {
      const visibleUsers =
        profile.canManageUsers || currentUser.roleCode === 'ADMIN'
          ? state.users
          : state.users.filter((u) => u.id === currentUser.id);
      items = visibleUsers.map((u) => {
        const { passcodeHash: _omitHash, passcodeSalt: _omitSalt, ...safeUser } = u;
        return {
          id: u.id,
          data: safeUser as unknown as Record<string, unknown>,
          status: u.active ? 'ACTIVE' : 'INACTIVE',
          confidentiality: 'PUBLIC_INTERNAL',
          locationId: u.assignedLocationId,
          raw: safeUser,
        };
      });
      break;
    }
    case 'crop_calendar_plans':
      items = state.cropCalendarPlans.map((c) => ({
        id: c.id,
        data: c as unknown as Record<string, unknown>,
        status: c.season,
        confidentiality: 'PUBLIC_INTERNAL',
        locationId: c.zoneId,
        raw: c,
      }));
      break;
    case 'weather_cache':
      items = state.weatherCache.map((w) => ({
        id: w.locationId,
        data: w as unknown as Record<string, unknown>,
        status: w.season,
        confidentiality: 'PUBLIC_INTERNAL',
        locationId: w.locationId,
        raw: w,
      }));
      break;
    case 'workflow_delegations':
      items = (state.delegations || []).map((d) => ({
        id: d.id,
        data: d as unknown as Record<string, unknown>,
        status: d.status,
        confidentiality: 'PUBLIC_INTERNAL',
        raw: d,
      }));
      break;
    case 'audit_events':
      if (!profile.canViewAudit) {
        items = [];
        break;
      }
      items = state.auditLog.map((a) => ({
        id: a.id,
        data: a as unknown as Record<string, unknown>,
        status: a.action,
        confidentiality: a.confidentiality,
        raw: a,
      }));
      break;
    case 'approvals': {
      const seenDecisionIds = new Set<string>();
      const approvalRows: typeof items = [];
      const pushApprovalRow = (row: {
        id: string;
        entityType: string;
        entityId: string;
        decision: string;
        actorName: string;
        comment: string;
        decidedAt: number;
        confidentiality: ConfidentialityTier;
        locationId?: string;
        raw: unknown;
      }) => {
        if (seenDecisionIds.has(row.id)) return;
        seenDecisionIds.add(row.id);
        approvalRows.push({
          id: row.id,
          data: {
            id: row.id,
            entityType: row.entityType,
            entityId: row.entityId,
            decision: row.decision,
            actorName: row.actorName,
            comment: row.comment,
            decidedAt: row.decidedAt,
          },
          status: row.decision,
          confidentiality: row.confidentiality,
          locationId: row.locationId,
          raw: row.raw,
        });
      };

      for (const r of state.reports || []) {
        for (const ap of r.approvals || []) {
          pushApprovalRow({
            id: ap.id,
            entityType: 'REPORT',
            entityId: r.id,
            decision: ap.decision,
            actorName: ap.approverName,
            comment: ap.comment,
            decidedAt: ap.approvedAt,
            confidentiality: r.confidentiality,
            locationId: r.locationId,
            raw: ap,
          });
        }
        for (const rv of r.reviews || []) {
          pushApprovalRow({
            id: rv.id,
            entityType: 'REPORT',
            entityId: r.id,
            decision: rv.decision,
            actorName: rv.reviewerName,
            comment: rv.comment,
            decidedAt: rv.reviewedAt,
            confidentiality: r.confidentiality,
            locationId: r.locationId,
            raw: rv,
          });
        }
      }

      for (const o4 of state.o4Reports || []) {
        for (const ap of o4.approvals || []) {
          pushApprovalRow({
            id: ap.id,
            entityType: 'O4_REPORT',
            entityId: o4.id,
            decision: ap.decision,
            actorName: ap.approverName,
            comment: ap.comment,
            decidedAt: ap.approvedAt,
            confidentiality: o4.confidentiality,
            locationId: o4.locationId,
            raw: ap,
          });
        }
        for (const rv of o4.reviews || []) {
          pushApprovalRow({
            id: rv.id,
            entityType: 'O4_REPORT',
            entityId: o4.id,
            decision: rv.decision,
            actorName: rv.reviewerName,
            comment: rv.comment,
            decidedAt: rv.reviewedAt,
            confidentiality: o4.confidentiality,
            locationId: o4.locationId,
            raw: rv,
          });
        }
      }

      for (const sr of state.standardizedReports || []) {
        for (const ap of sr.approvals || []) {
          pushApprovalRow({
            id: ap.id,
            entityType: 'STANDARDIZED_REPORT',
            entityId: sr.id,
            decision: ap.decision,
            actorName: ap.approverName,
            comment: ap.comment,
            decidedAt: ap.approvedAt,
            confidentiality: sr.confidentiality,
            locationId: sr.locationId,
            raw: ap,
          });
        }
        for (const rv of sr.reviews || []) {
          pushApprovalRow({
            id: rv.id,
            entityType: 'STANDARDIZED_REPORT',
            entityId: sr.id,
            decision: rv.decision,
            actorName: rv.reviewerName,
            comment: rv.comment,
            decidedAt: rv.reviewedAt,
            confidentiality: sr.confidentiality,
            locationId: sr.locationId,
            raw: rv,
          });
        }
      }

      const entityLocationMap = new Map<string, string>();
      const entityConfMap = new Map<string, ConfidentialityTier>();
      for (const r of state.records || []) {
        entityLocationMap.set(r.id, r.locationId);
        entityConfMap.set(r.id, r.module === 'M15' ? 'CONFIDENTIAL_M15' : r.confidentiality);
      }
      for (const t of state.tasks || []) {
        entityLocationMap.set(t.id, t.locationId);
        if (t.module === 'M15') entityConfMap.set(t.id, 'CONFIDENTIAL_M15');
      }
      for (const d of state.documents || []) {
        entityLocationMap.set(d.id, d.locationId);
        entityConfMap.set(d.id, d.module === 'M15' ? 'CONFIDENTIAL_M15' : d.confidentiality);
      }
      for (const r of state.reports || []) {
        entityLocationMap.set(r.id, r.locationId);
        entityConfMap.set(r.id, r.moduleScope === 'M15' ? 'CONFIDENTIAL_M15' : r.confidentiality);
      }
      for (const r of state.o4Reports || []) {
        entityLocationMap.set(r.id, r.locationId);
        entityConfMap.set(r.id, r.confidentiality);
      }
      for (const r of state.standardizedReports || []) {
        entityLocationMap.set(r.id, r.locationId);
        entityConfMap.set(r.id, r.confidentiality);
      }
      for (const i of state.indicators || []) {
        entityLocationMap.set(i.id, i.locationId);
        if (i.module === 'M15') entityConfMap.set(i.id, 'CONFIDENTIAL_M15');
      }
      for (const p of state.strategicPlans || []) entityLocationMap.set(p.id, p.locationId);
      for (const p of state.annualPlans || []) {
        entityLocationMap.set(p.id, p.locationId);
        if (p.module === 'M15') entityConfMap.set(p.id, 'CONFIDENTIAL_M15');
      }
      for (const p of state.quarterlyPlans || []) {
        entityLocationMap.set(p.id, p.locationId);
        if (p.module === 'M15') entityConfMap.set(p.id, 'CONFIDENTIAL_M15');
      }
      for (const p of state.monthlyPlans || []) {
        entityLocationMap.set(p.id, p.locationId);
        if (p.module === 'M15') entityConfMap.set(p.id, 'CONFIDENTIAL_M15');
      }
      for (const p of state.weeklyPlans || []) {
        entityLocationMap.set(p.id, p.locationId);
        if (p.module === 'M15') entityConfMap.set(p.id, 'CONFIDENTIAL_M15');
      }

      for (const a of state.auditLog || []) {
        if (
          a.decision ||
          /APPROV|VERIFY|RETURN|REJECT/i.test(a.action) ||
          a.newState === 'APPROVED' ||
          a.newState === 'VERIFIED' ||
          a.newState === 'RETURNED_FOR_CORRECTION'
        ) {
          const resolvedConf: ConfidentialityTier =
            entityConfMap.get(a.entityId) ||
            (a.entityType === 'M15_CASE' || a.entityId.toLowerCase().includes('m15')
              ? 'CONFIDENTIAL_M15'
              : a.confidentiality);
          pushApprovalRow({
            id: `apr-${a.id}`,
            entityType: a.entityType,
            entityId: a.entityId,
            decision: a.decision || a.newState || a.action,
            actorName: a.userName,
            comment: a.justification || a.summary,
            decidedAt: a.timestamp,
            confidentiality: resolvedConf,
            locationId: entityLocationMap.get(a.entityId),
            raw: a,
          });
        }
      }

      items = approvalRows.sort(
        (x, y) => Number(y.data.decidedAt || 0) - Number(x.data.decidedAt || 0)
      );
      break;
    }
    default: {
      const customRows = state.customTableRows?.[tableDef.tableName] || [];
      items = customRows.map((row) => ({
        id: row.id,
        data: { id: row.id, status: row.status, ...row.data },
        status: row.status,
        confidentiality: row.confidentiality,
        locationId: row.locationId,
        createdByUserId: row.createdByUserId,
        archived: row.status === 'ARCHIVED',
        raw: row,
      }));
      break;
    }
  }

  return items.filter((item) => {
    if (item.confidentiality === 'CONFIDENTIAL_M15' && !profile.canAccessM15Confidential) {
      return false;
    }
    if (item.confidentiality === 'CONFIDENTIAL_HR' && !profile.canAccessHrPii) {
      return false;
    }
    if (
      !profile.canAccessM15Confidential &&
      (item.data.module === 'M15' ||
        item.data.moduleScope === 'M15' ||
        item.data.entityType === 'M15_CASE')
    ) {
      return false;
    }
    if (
      enforceScope &&
      item.locationId &&
      currentUser.roleCode !== 'ADMIN' &&
      tableDef.tableName !== 'locations'
    ) {
      return isWithinUserScope(currentUser, item.locationId, state.locations, true);
    }
    return true;
  });
}
