import type { ConfidentialityTier, ModuleCode, RoleCode, RouteKey } from './bqqu';

export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'decimal'
  | 'percentage'
  | 'currency'
  | 'date'
  | 'datetime'
  | 'select'
  | 'multiselect'
  | 'checkbox'
  | 'radio'
  | 'cascading_location'
  | 'related_record'
  | 'attachment'
  | 'gps'
  | 'computed'
  | 'string_list'
  | 'readonly';

export interface FormFieldOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface FormFieldCondition {
  field: string;
  equals?: string | number | boolean;
  notEquals?: string | number | boolean;
  in?: Array<string | number | boolean>;
  truthy?: boolean;
}

export interface FormFieldConfig {
  name: string;
  label: string;
  type: FormFieldType;
  required?: boolean;
  placeholder?: string;
  helperText?: string;
  defaultValue?: unknown;
  options?: FormFieldOption[];
  relatedEntityKey?:
    | 'LOCATIONS'
    | 'USERS'
    | 'FARMERS_M01'
    | 'SCHEMES_M05'
    | 'STRATEGIC_PLANS'
    | 'ANNUAL_PLANS'
    | 'QUARTERLY_PLANS'
    | 'MONTHLY_PLANS'
    | 'REPORT_TEMPLATES'
    | 'O4_TEMPLATES'
    | 'REPORTING_PERIODS'
    | 'DEPARTMENTS'
    | 'CORE_RECORDS'
    | 'DOCUMENTS';
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternMessage?: string;
  readOnly?: boolean;
  disabledOnEdit?: boolean;
  colSpan?: 1 | 2 | 3 | 4;
  section?: string;
  unitSuffix?: string;
  monospace?: boolean;
  /** Optional formula / expression or derived display label key */
  computedHint?: string;
  /** Conditional display predicate evaluated against live form values */
  visibleWhen?: FormFieldCondition;
  /** Role codes allowed to view/edit sensitive field */
  allowedRoles?: RoleCode[];
  confidential?: boolean;
}

export interface FormSectionConfig {
  id: string;
  title: string;
  description?: string;
  columns?: 1 | 2 | 3 | 4;
}

export interface FormTemplatePreset {
  id: string;
  label: string;
  description: string;
  values: Record<string, unknown>;
}

export interface FormSchemaDefinition {
  id: string;
  title: string;
  subtitle: string;
  applicationArea: string;
  parentModule?: string;
  subModule?: string;
  moduleCode?: ModuleCode;
  routeKey: RouteKey;
  subsection: string;
  entityType: string;
  tableName: string;
  confidentiality: ConfidentialityTier;
  supportsDraft: boolean;
  supportsSubmit: boolean;
  submitLabel?: string;
  draftLabel?: string;
  sections: FormSectionConfig[];
  fields: FormFieldConfig[];
  templates?: FormTemplatePreset[];
  requiredRoles?: RoleCode[];
}

export interface FormValidationResult {
  valid: boolean;
  fieldErrors: Record<string, string>;
  errors: string[];
  warnings: string[];
}

export type ColumnDataType =
  | 'TEXT'
  | 'INTEGER'
  | 'REAL'
  | 'BOOLEAN'
  | 'DATE'
  | 'DATETIME'
  | 'CURRENCY_ETB'
  | 'PERCENTAGE'
  | 'SELECT'
  | 'JSON';

export interface TableColumnSchema {
  id: string;
  columnName: string;
  displayName: string;
  dataType: ColumnDataType;
  sqliteType: 'TEXT' | 'INTEGER' | 'REAL' | 'BLOB';
  nullable: boolean;
  defaultValue?: string | number | boolean | null;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  referencesTable?: string;
  referencesColumn?: string;
  isUnique?: boolean;
  isSystem?: boolean;
  searchable?: boolean;
  sortable?: boolean;
  visible?: boolean;
  displayOrder: number;
  options?: string[];
  min?: number;
  max?: number;
  maxLength?: number;
  validationRegex?: string;
  previousColumnName?: string;
}

export interface TableDefinition {
  id: string;
  tableName: string;
  displayName: string;
  description: string;
  moduleCode: string;
  applicationArea: string;
  entityType: string;
  primaryKeyColumn: string;
  confidentiality: ConfidentialityTier;
  isSystem: boolean;
  readOnlyData: boolean;
  readOnlySchema: boolean;
  allowAddRecord: boolean;
  allowEditRecord: boolean;
  allowArchiveRecord: boolean;
  allowHardDelete: boolean;
  visibleInCentre: boolean;
  defaultSortColumn: string;
  defaultSortDirection: 'ASC' | 'DESC';
  searchableColumns: string[];
  indexedColumns?: string[];
  formSchemaId?: string;
  columns: TableColumnSchema[];
  schemaVersion: number;
  createdByUserId: string;
  createdAt: number;
  updatedAt: number;
}

export type TableMigrationAction =
  | 'CREATE_TABLE'
  | 'EDIT_METADATA'
  | 'ADD_COLUMN'
  | 'RENAME_TABLE'
  | 'RENAME_COLUMN'
  | 'EDIT_COLUMN'
  | 'ROLLBACK_MIGRATION';

export interface TableSchemaMigrationRecord {
  id: string;
  tableId: string;
  tableName: string;
  action: TableMigrationAction;
  summary: string;
  sqlStatementsExecuted: string[];
  beforeSnapshotJson: string;
  afterSnapshotJson: string;
  integrityCheckResult: string;
  foreignKeyCheckCount: number;
  backupSnapshotPath?: string;
  reversible: boolean;
  rolledBack: boolean;
  rolledBackAt?: number;
  actorUserId: string;
  actorName: string;
  actorRole: RoleCode;
  executedAt: number;
}

export interface CustomTableRow {
  id: string;
  tableName: string;
  data: Record<string, unknown>;
  status: 'ACTIVE' | 'ARCHIVED';
  locationId?: string;
  confidentiality: ConfidentialityTier;
  createdByUserId: string;
  updatedByUserId: string;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  archivedByUserId?: string;
}
