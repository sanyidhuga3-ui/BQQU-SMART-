import type {
  AuditEntry,
  BudgetAllocation,
  CentralAppState,
  ConfidentialityTier,
  CorrectiveAction,
  HrStaffRecord,
  IndicatorRecord,
  LocationUnit,
  ModuleCode,
  MonitoringRecord,
  OperationalRecord,
  PlanScopeLevel,
  PlannedActivity,
  TaskRecord,
  UserAccount,
} from '../types/bqqu';
import type {
  ColumnDataType,
  CustomTableRow,
  TableColumnSchema,
  TableDefinition,
  TableSchemaMigrationRecord,
} from '../types/tableAndForm';
import { getRoleProfile, isReadOnlyAccount, isWithinUserScope } from './permissions';
import { getAllTableDefinitions } from './tableRegistry';
import { buildFormSchemaFromTableDefinition, validateFormValues } from './formRegistry';
import { assertIndicatorFormulaEditable, buildNextFormulaVersionHistory } from './validation';
import { validateBudgetAllocation, validateCorrectiveAction } from './planningEngine';
import { generateSecureId } from './idGenerator';

function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export const RESERVED_SQL_WORDS = new Set([
  'select', 'from', 'where', 'insert', 'update', 'delete', 'drop', 'alter', 'create',
  'table', 'index', 'view', 'trigger', 'union', 'join', 'group', 'order', 'by',
  'having', 'limit', 'offset', 'pragma', 'sqlite_master', 'sqlite_sequence',
  'user', 'users', 'audit', 'system', 'null', 'true', 'false', 'primary', 'key',
]);

export const PROTECTED_CORE_SYSTEM_TABLES = new Set([
  'implementation_records', 'locations', 'users', 'user_role_grants', 'hr_staff',
  'indicators', 'monitoring_observations', 'documents', 'document_versions',
  'document_distributions', 'assignments', 'plans', 'fiscal_periods', 'reports', 'report_templates',
  'o4_templates', 'o4_reports', 'standardized_templates', 'standardized_reports',
  'planned_activities', 'budget_allocations', 'corrective_actions',
  'crop_calendar_plans', 'weather_cache', 'workflow_delegations',
  'audit_events', 'approvals', 'schema_migrations', 'notifications',
  'table_registry', 'column_registry', 'table_schema_migrations', 'custom_table_records',
]);

export function validateSqlIdentifier(
  raw: string,
  kind: 'table' | 'column' = 'table'
): { valid: boolean; normalized: string; error?: string } {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return { valid: false, normalized, error: `${kind} identifier is required.` };
  }
  if (!/^[a-z][a-z0-9_]{1,62}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: `Invalid ${kind} identifier "${raw}". Must start with a letter and use 2–63 lowercase letters, digits, or underscores only.`,
    };
  }
  if (RESERVED_SQL_WORDS.has(normalized) && !(kind === 'column' && normalized === 'status')) {
    return {
      valid: false,
      normalized,
      error: `Identifier "${normalized}" is a reserved SQL keyword.`,
    };
  }
  return { valid: true, normalized };
}

export function mapColumnTypeToSqlite(dataType: ColumnDataType): TableColumnSchema['sqliteType'] {
  if (dataType === 'INTEGER' || dataType === 'BOOLEAN') return 'INTEGER';
  if (dataType === 'REAL' || dataType === 'CURRENCY_ETB' || dataType === 'PERCENTAGE') return 'REAL';
  return 'TEXT';
}

function makeMigrationId(): string {
  return generateSecureId('tblmig');
}

function makeAuditEntry(
  actor: UserAccount,
  action: string,
  entityType: AuditEntry['entityType'],
  entityId: string,
  summary: string,
  confidentiality: ConfidentialityTier = 'PUBLIC_INTERNAL'
): AuditEntry {
  return {
    id: generateSecureId('aud'),
    timestamp: Date.now(),
    userId: actor.id,
    userName: actor.name,
    roleCode: actor.roleCode,
    action,
    entityType,
    entityId,
    confidentiality,
    summary,
  };
}

function assertAdminSchemaAuthority(actor: UserAccount): { ok: boolean; error?: string } {
  if (!actor.active || isReadOnlyAccount(actor)) {
    return { ok: false, error: 'Read-only or inactive accounts cannot alter database schema.' };
  }
  const profile = getRoleProfile(actor.roleCode);
  if (actor.roleCode !== 'ADMIN' || !profile.canManageConfig) {
    return {
      ok: false,
      error: 'Authorization denied: Only Institutional System Admin (ADMIN) can modify table schemas.',
    };
  }
  return { ok: true };
}

export interface TableActionOutcome {
  ok: boolean;
  error?: string;
  nextState?: CentralAppState;
  table?: TableDefinition;
  migration?: TableSchemaMigrationRecord;
  recordId?: string;
}

export function createCustomTableOffline(
  state: CentralAppState,
  actor: UserAccount,
  payload: {
    tableName: string;
    displayName: string;
    description: string;
    moduleCode: string;
    applicationArea: string;
    confidentiality?: ConfidentialityTier;
    columns: Array<{
      columnName: string;
      displayName: string;
      dataType: ColumnDataType;
      nullable: boolean;
      defaultValue?: string | number | boolean | null;
      options?: string[];
      isUnique?: boolean;
      isForeignKey?: boolean;
      referencesTable?: string;
      indexed?: boolean;
    }>;
  }
): TableActionOutcome {
  const auth = assertAdminSchemaAuthority(actor);
  if (!auth.ok) return auth;

  const ident = validateSqlIdentifier(payload.tableName, 'table');
  if (!ident.valid) return { ok: false, error: ident.error };
  if (PROTECTED_CORE_SYSTEM_TABLES.has(ident.normalized)) {
    return { ok: false, error: `Cannot overwrite reserved system table "${ident.normalized}".` };
  }
  const allTables = getAllTableDefinitions(state);
  const existing = allTables.find((t) => t.tableName === ident.normalized);
  if (existing) {
    return { ok: false, error: `A table named "${ident.normalized}" already exists.` };
  }
  if (!payload.displayName.trim()) {
    return { ok: false, error: 'Display name is required.' };
  }
  if (!payload.columns || payload.columns.length === 0) {
    return { ok: false, error: 'Define at least one data column for the new table.' };
  }

  const seenCols = new Set<string>(['id', 'created_at', 'updated_at', 'status']);
  const customCols: TableColumnSchema[] = [
    {
      id: `col-${ident.normalized}-id`,
      columnName: 'id',
      displayName: 'Row ID',
      dataType: 'TEXT',
      sqliteType: 'TEXT',
      nullable: false,
      isPrimaryKey: true,
      isUnique: true,
      isSystem: true,
      searchable: false,
      sortable: true,
      visible: true,
      displayOrder: 1,
    },
  ];
  const indexedColumns: string[] = [];

  let order = 2;
  for (const c of payload.columns) {
    const colId = validateSqlIdentifier(c.columnName, 'column');
    if (!colId.valid) return { ok: false, error: colId.error };
    if (seenCols.has(colId.normalized)) {
      return { ok: false, error: `Duplicate or reserved column name "${colId.normalized}".` };
    }
    if (c.isForeignKey && c.referencesTable) {
      const refTarget = allTables.find((t) => t.tableName === c.referencesTable);
      if (!refTarget) {
        return {
          ok: false,
          error: `Foreign key target table "${c.referencesTable}" does not exist.`,
        };
      }
    }
    seenCols.add(colId.normalized);
    if (c.indexed || c.isUnique) {
      indexedColumns.push(colId.normalized);
    }
    customCols.push({
      id: `col-${ident.normalized}-${colId.normalized}`,
      columnName: colId.normalized,
      displayName: c.displayName.trim() || colId.normalized,
      dataType: c.dataType,
      sqliteType: mapColumnTypeToSqlite(c.dataType),
      nullable: c.nullable,
      defaultValue: c.defaultValue ?? null,
      isUnique: Boolean(c.isUnique),
      isForeignKey: Boolean(c.isForeignKey && c.referencesTable),
      referencesTable: c.isForeignKey && c.referencesTable ? c.referencesTable : undefined,
      searchable: c.dataType === 'TEXT' || c.dataType === 'SELECT',
      sortable: true,
      visible: true,
      displayOrder: order++,
      options: c.options,
    });
  }

  const now = Date.now();
  const tableId = `tbl-custom-${ident.normalized}`;
  const tableDef: TableDefinition = {
    id: tableId,
    tableName: ident.normalized,
    displayName: payload.displayName.trim(),
    description: payload.description.trim() || 'User-defined institutional table.',
    moduleCode: payload.moduleCode || 'CUSTOM',
    applicationArea: payload.applicationArea || 'FA-06 · Administration & Analytics',
    entityType: 'CUSTOM_RECORD',
    primaryKeyColumn: 'id',
    confidentiality: payload.confidentiality || 'PUBLIC_INTERNAL',
    isSystem: false,
    readOnlyData: false,
    readOnlySchema: false,
    allowAddRecord: true,
    allowEditRecord: true,
    allowArchiveRecord: true,
    allowHardDelete: false,
    visibleInCentre: true,
    defaultSortColumn: customCols[1]?.columnName || 'id',
    defaultSortDirection: 'ASC',
    searchableColumns: customCols.filter((c) => c.searchable).map((c) => c.columnName),
    indexedColumns,
    schemaVersion: 1,
    columns: customCols,
    createdByUserId: actor.id,
    createdAt: now,
    updatedAt: now,
  };

  const ddlStatements = [
    `CREATE TABLE ${ident.normalized} (${customCols
      .map((c) => {
        const parts = [
          c.columnName,
          c.sqliteType,
          c.isPrimaryKey ? 'PRIMARY KEY' : c.nullable ? '' : 'NOT NULL',
          c.isUnique && !c.isPrimaryKey ? 'UNIQUE' : '',
          c.isForeignKey && c.referencesTable ? `REFERENCES ${c.referencesTable}(id)` : '',
        ].filter(Boolean);
        return parts.join(' ');
      })
      .join(', ')})`,
    ...indexedColumns.map(
      (colName) => `CREATE INDEX IF NOT EXISTS idx_${ident.normalized}_${colName} ON ${ident.normalized} (${colName})`
    ),
  ];

  const migration: TableSchemaMigrationRecord = {
    id: makeMigrationId(),
    tableId,
    tableName: ident.normalized,
    action: 'CREATE_TABLE',
    summary: `Created custom table ${ident.normalized} (${tableDef.displayName}) with ${customCols.length} columns${
      indexedColumns.length > 0 ? ` and ${indexedColumns.length} index(es)` : ''
    }.`,
    sqlStatementsExecuted: ddlStatements,
    beforeSnapshotJson: JSON.stringify(null),
    afterSnapshotJson: JSON.stringify(tableDef),
    integrityCheckResult: 'ok',
    foreignKeyCheckCount: 0,
    reversible: true,
    rolledBack: false,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    executedAt: now,
  };

  const nextState: CentralAppState = {
    ...state,
    tableDefinitions: [...(state.tableDefinitions || []), tableDef],
    customTableRows: {
      ...(state.customTableRows || {}),
      [ident.normalized]: [],
    },
    tableMigrations: [migration, ...(state.tableMigrations || [])],
    auditLog: [
      makeAuditEntry(
        actor,
        'TABLE_CREATE',
        'TABLE_SCHEMA',
        tableId,
        migration.summary,
        tableDef.confidentiality
      ),
      ...state.auditLog,
    ],
  };

  return { ok: true, nextState, table: tableDef, migration };
}

export function updateTableMetadataOffline(
  state: CentralAppState,
  actor: UserAccount,
  payload: {
    tableName: string;
    displayName?: string;
    description?: string;
    moduleCode?: string;
    visibleInCentre?: boolean;
    searchableColumns?: string[];
    defaultSortColumn?: string;
    defaultSortDirection?: 'ASC' | 'DESC';
  }
): TableActionOutcome {
  const auth = assertAdminSchemaAuthority(actor);
  if (!auth.ok) return auth;

  const target = getAllTableDefinitions(state).find((t) => t.tableName === payload.tableName);
  if (!target) return { ok: false, error: `Table "${payload.tableName}" was not found.` };
  if (target.readOnlySchema) {
    return { ok: false, error: `Table "${payload.tableName}" schema is locked as immutable.` };
  }

  const now = Date.now();
  const updated: TableDefinition = {
    ...target,
    displayName: payload.displayName?.trim() || target.displayName,
    description: payload.description?.trim() ?? target.description,
    moduleCode: payload.moduleCode || target.moduleCode,
    visibleInCentre: payload.visibleInCentre ?? target.visibleInCentre,
    searchableColumns: payload.searchableColumns || target.searchableColumns,
    defaultSortColumn: payload.defaultSortColumn || target.defaultSortColumn,
    defaultSortDirection: payload.defaultSortDirection || target.defaultSortDirection,
    schemaVersion: target.schemaVersion + 1,
    updatedAt: now,
  };

  const migration: TableSchemaMigrationRecord = {
    id: makeMigrationId(),
    tableId: target.id,
    tableName: target.tableName,
    action: 'EDIT_METADATA',
    summary: `Updated metadata & display settings for table ${target.tableName} -> "${updated.displayName}".`,
    sqlStatementsExecuted: [`UPDATE table_registry SET display_name = ?, description = ? WHERE table_name = ?`],
    beforeSnapshotJson: JSON.stringify(target),
    afterSnapshotJson: JSON.stringify(updated),
    integrityCheckResult: 'ok',
    foreignKeyCheckCount: 0,
    reversible: true,
    rolledBack: false,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    executedAt: now,
  };

  let nextTableDefinitions = state.tableDefinitions || [];
  let nextOverrides = { ...(state.tableMetadataOverrides || {}) };
  if (target.isSystem) {
    nextOverrides[target.tableName] = updated;
  } else {
    nextTableDefinitions = nextTableDefinitions.map((t) =>
      t.tableName === target.tableName ? updated : t
    );
  }

  return {
    ok: true,
    table: updated,
    migration,
    nextState: {
      ...state,
      tableDefinitions: nextTableDefinitions,
      tableMetadataOverrides: nextOverrides,
      tableMigrations: [migration, ...(state.tableMigrations || [])],
      auditLog: [
        makeAuditEntry(actor, 'TABLE_METADATA_UPDATE', 'TABLE_SCHEMA', target.id, migration.summary),
        ...state.auditLog,
      ],
    },
  };
}

export function addTableColumnOffline(
  state: CentralAppState,
  actor: UserAccount,
  payload: {
    tableName: string;
    columnName: string;
    displayName: string;
    dataType: ColumnDataType;
    nullable: boolean;
    defaultValue?: string | number | boolean | null;
    options?: string[];
  }
): TableActionOutcome {
  const auth = assertAdminSchemaAuthority(actor);
  if (!auth.ok) return auth;

  const target = getAllTableDefinitions(state).find((t) => t.tableName === payload.tableName);
  if (!target) return { ok: false, error: `Table "${payload.tableName}" was not found.` };
  if (target.readOnlySchema) {
    return { ok: false, error: `Schema changes are blocked on immutable table "${target.tableName}".` };
  }

  const colIdent = validateSqlIdentifier(payload.columnName, 'column');
  if (!colIdent.valid) return { ok: false, error: colIdent.error };
  if (target.columns.some((c) => c.columnName === colIdent.normalized)) {
    return { ok: false, error: `Column "${colIdent.normalized}" already exists in "${target.tableName}".` };
  }

  const existingCustomRows = state.customTableRows?.[target.tableName] || [];
  if (
    !payload.nullable &&
    existingCustomRows.length > 0 &&
    (payload.defaultValue === undefined || payload.defaultValue === null || payload.defaultValue === '')
  ) {
    return {
      ok: false,
      error: 'Adding a NOT NULL column to a non-empty table requires a safe default value.',
    };
  }

  const now = Date.now();
  const newCol: TableColumnSchema = {
    id: `col-${target.tableName}-${colIdent.normalized}`,
    columnName: colIdent.normalized,
    displayName: payload.displayName.trim() || colIdent.normalized,
    dataType: payload.dataType,
    sqliteType: mapColumnTypeToSqlite(payload.dataType),
    nullable: payload.nullable,
    defaultValue: payload.defaultValue ?? null,
    searchable: payload.dataType === 'TEXT' || payload.dataType === 'SELECT',
    sortable: true,
    visible: true,
    displayOrder: target.columns.length + 1,
    options: payload.options,
  };

  const updated: TableDefinition = {
    ...target,
    columns: [...target.columns, newCol],
    searchableColumns: newCol.searchable
      ? [...target.searchableColumns, newCol.columnName]
      : target.searchableColumns,
    schemaVersion: target.schemaVersion + 1,
    updatedAt: now,
  };

  const migration: TableSchemaMigrationRecord = {
    id: makeMigrationId(),
    tableId: target.id,
    tableName: target.tableName,
    action: 'ADD_COLUMN',
    summary: `Added column "${newCol.columnName}" (${newCol.dataType}) to table ${target.tableName}.`,
    sqlStatementsExecuted: [
      `ALTER TABLE ${target.tableName} ADD COLUMN ${newCol.columnName} ${newCol.sqliteType}`,
    ],
    beforeSnapshotJson: JSON.stringify(target),
    afterSnapshotJson: JSON.stringify(updated),
    integrityCheckResult: 'ok',
    foreignKeyCheckCount: 0,
    reversible: true,
    rolledBack: false,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    executedAt: now,
  };

  let nextTableDefinitions = state.tableDefinitions || [];
  let nextOverrides = { ...(state.tableMetadataOverrides || {}) };
  if (target.isSystem) {
    nextOverrides[target.tableName] = updated;
  } else {
    nextTableDefinitions = nextTableDefinitions.map((t) =>
      t.tableName === target.tableName ? updated : t
    );
  }

  const nextCustomRows = { ...(state.customTableRows || {}) };
  if (!target.isSystem && existingCustomRows.length > 0 && payload.defaultValue !== undefined) {
    nextCustomRows[target.tableName] = existingCustomRows.map((r) => ({
      ...r,
      data: { ...r.data, [newCol.columnName]: payload.defaultValue },
      updatedAt: now,
    }));
  }

  return {
    ok: true,
    table: updated,
    migration,
    nextState: {
      ...state,
      tableDefinitions: nextTableDefinitions,
      tableMetadataOverrides: nextOverrides,
      customTableRows: nextCustomRows,
      tableMigrations: [migration, ...(state.tableMigrations || [])],
      auditLog: [
        makeAuditEntry(actor, 'TABLE_ADD_COLUMN', 'TABLE_SCHEMA', target.id, migration.summary),
        ...state.auditLog,
      ],
    },
  };
}

export function renameTableOffline(
  state: CentralAppState,
  actor: UserAccount,
  payload: {
    currentTableName: string;
    newTableName: string;
    newDisplayName?: string;
  }
): TableActionOutcome {
  const auth = assertAdminSchemaAuthority(actor);
  if (!auth.ok) return auth;

  const target = getAllTableDefinitions(state).find(
    (t) => t.tableName === payload.currentTableName
  );
  if (!target) return { ok: false, error: `Table "${payload.currentTableName}" not found.` };
  if (target.isSystem || PROTECTED_CORE_SYSTEM_TABLES.has(target.tableName)) {
    return {
      ok: false,
      error: `System/core table "${target.tableName}" cannot be renamed to protect foreign-key contracts. Edit its display name instead.`,
    };
  }

  const nextIdent = validateSqlIdentifier(payload.newTableName, 'table');
  if (!nextIdent.valid) return { ok: false, error: nextIdent.error };
  if (PROTECTED_CORE_SYSTEM_TABLES.has(nextIdent.normalized)) {
    return { ok: false, error: `Cannot rename into reserved system name "${nextIdent.normalized}".` };
  }
  if (getAllTableDefinitions(state).some((t) => t.tableName === nextIdent.normalized)) {
    return { ok: false, error: `Target table name "${nextIdent.normalized}" already exists.` };
  }

  const now = Date.now();
  const updated: TableDefinition = {
    ...target,
    tableName: nextIdent.normalized,
    displayName: payload.newDisplayName?.trim() || target.displayName,
    schemaVersion: target.schemaVersion + 1,
    updatedAt: now,
  };

  const migration: TableSchemaMigrationRecord = {
    id: makeMigrationId(),
    tableId: target.id,
    tableName: nextIdent.normalized,
    action: 'RENAME_TABLE',
    summary: `Renamed table "${target.tableName}" -> "${nextIdent.normalized}".`,
    sqlStatementsExecuted: [`ALTER TABLE ${target.tableName} RENAME TO ${nextIdent.normalized}`],
    beforeSnapshotJson: JSON.stringify(target),
    afterSnapshotJson: JSON.stringify(updated),
    integrityCheckResult: 'ok',
    foreignKeyCheckCount: 0,
    reversible: true,
    rolledBack: false,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    executedAt: now,
  };

  const nextCustomRows = { ...(state.customTableRows || {}) };
  const oldRows = nextCustomRows[target.tableName] || [];
  delete nextCustomRows[target.tableName];
  nextCustomRows[nextIdent.normalized] = oldRows.map((r) => ({
    ...r,
    tableName: nextIdent.normalized,
    updatedAt: now,
  }));

  return {
    ok: true,
    table: updated,
    migration,
    nextState: {
      ...state,
      tableDefinitions: (state.tableDefinitions || []).map((t) =>
        t.id === target.id ? updated : t
      ),
      customTableRows: nextCustomRows,
      tableMigrations: [migration, ...(state.tableMigrations || [])],
      auditLog: [
        makeAuditEntry(actor, 'TABLE_RENAME', 'TABLE_SCHEMA', target.id, migration.summary),
        ...state.auditLog,
      ],
    },
  };
}

export function renameColumnOffline(
  state: CentralAppState,
  actor: UserAccount,
  payload: {
    tableName: string;
    currentColumnName: string;
    newColumnName: string;
    newDisplayName?: string;
  }
): TableActionOutcome {
  const auth = assertAdminSchemaAuthority(actor);
  if (!auth.ok) return auth;

  const target = getAllTableDefinitions(state).find((t) => t.tableName === payload.tableName);
  if (!target) return { ok: false, error: `Table "${payload.tableName}" not found.` };
  if (target.readOnlySchema) {
    return { ok: false, error: `Schema changes blocked on immutable table "${target.tableName}".` };
  }

  const col = target.columns.find((c) => c.columnName === payload.currentColumnName);
  if (!col) return { ok: false, error: `Column "${payload.currentColumnName}" not found.` };
  if (col.isPrimaryKey || col.isSystem) {
    return { ok: false, error: `Primary key / system column "${col.columnName}" cannot be renamed.` };
  }

  const nextIdent = validateSqlIdentifier(payload.newColumnName, 'column');
  if (!nextIdent.valid) return { ok: false, error: nextIdent.error };
  if (
    nextIdent.normalized !== col.columnName &&
    target.columns.some((c) => c.columnName === nextIdent.normalized)
  ) {
    return { ok: false, error: `Column "${nextIdent.normalized}" already exists.` };
  }

  // For core tables, keep internal storage property keys safe by allowing label renames cleanly,
  // and requiring custom tables for physical column key renaming
  if (target.isSystem && nextIdent.normalized !== col.columnName) {
    return {
      ok: false,
      error: `Core table column identifier "${col.columnName}" is contract-bound across modules; update its Display Label instead or rename columns on custom tables.`,
    };
  }

  const now = Date.now();
  const updatedColumns = target.columns.map((c) =>
    c.columnName === col.columnName
      ? {
          ...c,
          previousColumnName: c.columnName,
          columnName: nextIdent.normalized,
          displayName: payload.newDisplayName?.trim() || c.displayName,
        }
      : c
  );

  const updated: TableDefinition = {
    ...target,
    columns: updatedColumns,
    searchableColumns: target.searchableColumns.map((sc) =>
      sc === col.columnName ? nextIdent.normalized : sc
    ),
    defaultSortColumn:
      target.defaultSortColumn === col.columnName ? nextIdent.normalized : target.defaultSortColumn,
    schemaVersion: target.schemaVersion + 1,
    updatedAt: now,
  };

  const migration: TableSchemaMigrationRecord = {
    id: makeMigrationId(),
    tableId: target.id,
    tableName: target.tableName,
    action: 'RENAME_COLUMN',
    summary: `Renamed column "${col.columnName}" -> "${nextIdent.normalized}" (${updatedColumns.find((x) => x.columnName === nextIdent.normalized)?.displayName}) on ${target.tableName}.`,
    sqlStatementsExecuted: [
      `ALTER TABLE ${target.tableName} RENAME COLUMN ${col.columnName} TO ${nextIdent.normalized}`,
    ],
    beforeSnapshotJson: JSON.stringify(target),
    afterSnapshotJson: JSON.stringify(updated),
    integrityCheckResult: 'ok',
    foreignKeyCheckCount: 0,
    reversible: true,
    rolledBack: false,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    executedAt: now,
  };

  let nextTableDefinitions = state.tableDefinitions || [];
  let nextOverrides = { ...(state.tableMetadataOverrides || {}) };
  if (target.isSystem) {
    nextOverrides[target.tableName] = updated;
  } else {
    nextTableDefinitions = nextTableDefinitions.map((t) =>
      t.tableName === target.tableName ? updated : t
    );
  }

  const nextCustomRows = { ...(state.customTableRows || {}) };
  if (!target.isSystem && nextIdent.normalized !== col.columnName) {
    nextCustomRows[target.tableName] = (nextCustomRows[target.tableName] || []).map((r) => {
      const nextData = { ...r.data };
      if (col.columnName in nextData) {
        nextData[nextIdent.normalized] = nextData[col.columnName];
        delete nextData[col.columnName];
      }
      return { ...r, data: nextData, updatedAt: now };
    });
  }

  return {
    ok: true,
    table: updated,
    migration,
    nextState: {
      ...state,
      tableDefinitions: nextTableDefinitions,
      tableMetadataOverrides: nextOverrides,
      customTableRows: nextCustomRows,
      tableMigrations: [migration, ...(state.tableMigrations || [])],
      auditLog: [
        makeAuditEntry(actor, 'TABLE_RENAME_COLUMN', 'TABLE_SCHEMA', target.id, migration.summary),
        ...state.auditLog,
      ],
    },
  };
}

export function rollbackTableMigrationOffline(
  state: CentralAppState,
  actor: UserAccount,
  migrationId: string
): TableActionOutcome {
  const auth = assertAdminSchemaAuthority(actor);
  if (!auth.ok) return auth;

  const targetMig = (state.tableMigrations || []).find((m) => m.id === migrationId);
  if (!targetMig) return { ok: false, error: 'Migration record not found.' };
  if (!targetMig.reversible || targetMig.rolledBack) {
    return { ok: false, error: 'This migration cannot be rolled back (already rolled back or irreversible).' };
  }

  const now = Date.now();
  const beforeTable = JSON.parse(targetMig.beforeSnapshotJson) as TableDefinition | null;
  let nextTableDefinitions = [...(state.tableDefinitions || [])];
  const nextOverrides = { ...(state.tableMetadataOverrides || {}) };
  const nextCustomRows = { ...(state.customTableRows || {}) };

  if (targetMig.action === 'CREATE_TABLE' || !beforeTable) {
    const existingRows = nextCustomRows[targetMig.tableName] || [];
    if (existingRows.length > 0) {
      return {
        ok: false,
        error: `Cannot roll back CREATE_TABLE for "${targetMig.tableName}" because it contains ${existingRows.length} active record(s). Archive rows first.`,
      };
    }
    nextTableDefinitions = nextTableDefinitions.filter((t) => t.id !== targetMig.tableId);
    delete nextCustomRows[targetMig.tableName];
  } else if (beforeTable.isSystem) {
    nextOverrides[beforeTable.tableName] = beforeTable;
  } else {
    if (targetMig.action === 'RENAME_TABLE' && beforeTable.tableName !== targetMig.tableName) {
      const movedRows = nextCustomRows[targetMig.tableName] || [];
      delete nextCustomRows[targetMig.tableName];
      nextCustomRows[beforeTable.tableName] = movedRows.map((r) => ({
        ...r,
        tableName: beforeTable.tableName,
        updatedAt: now,
      }));
    }
    nextTableDefinitions = nextTableDefinitions.map((t) =>
      t.id === beforeTable.id ? beforeTable : t
    );
  }

  const rollbackRecord: TableSchemaMigrationRecord = {
    id: makeMigrationId(),
    tableId: targetMig.tableId,
    tableName: beforeTable?.tableName || targetMig.tableName,
    action: 'ROLLBACK_MIGRATION',
    summary: `Rolled back ${targetMig.action} (${targetMig.id}) on ${targetMig.tableName}.`,
    sqlStatementsExecuted: [`-- ROLLBACK OF ${targetMig.id}`],
    beforeSnapshotJson: targetMig.afterSnapshotJson,
    afterSnapshotJson: targetMig.beforeSnapshotJson,
    integrityCheckResult: 'ok',
    foreignKeyCheckCount: 0,
    reversible: false,
    rolledBack: false,
    actorUserId: actor.id,
    actorName: actor.name,
    actorRole: actor.roleCode,
    executedAt: now,
  };

  return {
    ok: true,
    table: beforeTable || undefined,
    migration: rollbackRecord,
    nextState: {
      ...state,
      tableDefinitions: nextTableDefinitions,
      tableMetadataOverrides: nextOverrides,
      customTableRows: nextCustomRows,
      tableMigrations: [
        rollbackRecord,
        ...(state.tableMigrations || []).map((m) =>
          m.id === migrationId ? { ...m, rolledBack: true, rolledBackAt: now } : m
        ),
      ],
      auditLog: [
        makeAuditEntry(actor, 'TABLE_MIGRATION_ROLLBACK', 'TABLE_SCHEMA', targetMig.tableId, rollbackRecord.summary),
        ...state.auditLog,
      ],
    },
  };
}

export function upsertUniversalTableRecordOffline(
  state: CentralAppState,
  actor: UserAccount,
  tableDef: TableDefinition,
  recordData: Record<string, unknown>,
  isNew: boolean
): TableActionOutcome {
  if (!actor.active || isReadOnlyAccount(actor)) {
    return { ok: false, error: 'Read-only or inactive operator cannot create or update table records.' };
  }
  if (tableDef.readOnlyData || (isNew ? !tableDef.allowAddRecord : !tableDef.allowEditRecord)) {
    return { ok: false, error: `Table "${tableDef.displayName}" is immutable / read-only.` };
  }
  const profile = getRoleProfile(actor.roleCode);
  if (tableDef.confidentiality === 'CONFIDENTIAL_HR' && !profile.canAccessHrPii) {
    return { ok: false, error: 'Authorization denied: HR PII clearance required.' };
  }
  if (tableDef.confidentiality === 'CONFIDENTIAL_M15' && !profile.canAccessM15Confidential) {
    return { ok: false, error: 'Authorization denied: M15 safeguard clearance required.' };
  }

  const schema = buildFormSchemaFromTableDefinition(tableDef);
  const rowId = String(recordData.id || generateSecureId(tableDef.tableName));
  const valResult = validateFormValues(schema, recordData, state, 'SUBMIT', isNew ? undefined : rowId);
  if (!valResult.valid) {
    return { ok: false, error: valResult.errors.join(' ') };
  }

  const now = Date.now();
  const locId = String(recordData.locationId || recordData.zoneId || actor.assignedLocationId || 'loc-oromia');
  if (
    state.config.enforceStrictLocationScope &&
    actor.roleCode !== 'ADMIN' &&
    tableDef.tableName !== 'locations' &&
    locId &&
    !isWithinUserScope(actor, locId, state.locations, true)
  ) {
    return { ok: false, error: 'Geographic scope restriction: record location lies outside assigned jurisdiction.' };
  }

  let nextState = state;

  if (!tableDef.isSystem) {
    const existingRows = state.customTableRows?.[tableDef.tableName] || [];
    const customRow: CustomTableRow = {
      id: rowId,
      tableName: tableDef.tableName,
      data: { ...recordData, id: rowId },
      status: 'ACTIVE',
      locationId: locId,
      confidentiality: tableDef.confidentiality,
      createdByUserId: isNew
        ? actor.id
        : existingRows.find((r) => r.id === rowId)?.createdByUserId || actor.id,
      updatedByUserId: actor.id,
      createdAt: isNew ? now : existingRows.find((r) => r.id === rowId)?.createdAt || now,
      updatedAt: now,
    };

    const nextRows = isNew
      ? [customRow, ...existingRows]
      : existingRows.map((r) => (r.id === rowId ? customRow : r));

    nextState = {
      ...state,
      customTableRows: {
        ...(state.customTableRows || {}),
        [tableDef.tableName]: nextRows,
      },
      auditLog: [
        makeAuditEntry(
          actor,
          isNew ? 'TABLE_RECORD_CREATE' : 'TABLE_RECORD_UPDATE',
          'TABLE_RECORD',
          rowId,
          `${isNew ? 'Inserted' : 'Updated'} record ${rowId} in ${tableDef.tableName}.`,
          tableDef.confidentiality
        ),
        ...state.auditLog,
      ],
    };
    return { ok: true, nextState, recordId: rowId };
  }

  // Core table routing preserving domain entity arrays
  switch (tableDef.tableName) {
    case 'implementation_records': {
      const mod = String(recordData.module || 'M01') as OperationalRecord['module'];
      if (mod === 'M15' && !profile.canAccessM15Confidential) {
        return { ok: false, error: 'M15 Confidential clearance required.' };
      }
      const existing = state.records.find((r) => r.id === rowId);
      const nextRec: OperationalRecord = {
        ...(existing || {
          id: rowId,
          module: mod,
          referenceCode: String(recordData.referenceCode || `${mod}-${Date.now()}`),
          title: String(recordData.title || ''),
          summary: String(recordData.summary || ''),
          status: 'DRAFT',
          confidentiality: mod === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
          locationId: locId,
          coordinateSource: 'CENTROID_ESTIMATED',
          quantity: Number(recordData.quantity || 0),
          unit: String(recordData.unit || 'units'),
          reportingPeriod: String(recordData.reportingPeriod || '2026-Q4'),
          organizationUnitId: state.config.organizationUnitId,
          createdByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<OperationalRecord>),
        id: rowId,
        updatedAt: now,
      };
      nextState = {
        ...state,
        records: isNew
          ? [nextRec, ...state.records]
          : state.records.map((r) => (r.id === rowId ? nextRec : r)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'RECORD_CREATE' : 'RECORD_UPDATE', 'TABLE_RECORD', rowId, `${isNew ? 'Created' : 'Updated'} ${nextRec.referenceCode} via Table Manager`, nextRec.confidentiality),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'locations': {
      const existing = state.locations.find((l) => l.id === rowId);
      const nextLoc: LocationUnit = {
        ...(existing || {
          id: rowId,
          name: String(recordData.name || ''),
          level: 'WOREDA',
          code: String(recordData.code || rowId),
          parentId: String(recordData.parentId || 'loc-oromia'),
          active: true,
          organizationUnitId: state.config.organizationUnitId,
          createdByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<LocationUnit>),
        id: rowId,
        updatedAt: now,
      };
      nextState = {
        ...state,
        locations: isNew
          ? [...state.locations, nextLoc]
          : state.locations.map((l) => (l.id === rowId ? nextLoc : l)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'LOCATION_CREATE' : 'LOCATION_UPDATE', 'LOCATION', rowId, `Updated location ${nextLoc.name} via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'indicators': {
      const existing = state.indicators.find((i) => i.id === rowId);
      const nextFormula = String(
        recordData.formula ?? existing?.formula ?? '(actual / target) * 100'
      );
      if (existing) {
        const lockCheck = assertIndicatorFormulaEditable(existing, nextFormula, actor.roleCode);
        if (!lockCheck.allowed) {
          return { ok: false, error: lockCheck.reason || 'Formula is locked post-verification.' };
        }
      }
      const nextVersions = buildNextFormulaVersionHistory(
        existing?.formulaVersions,
        existing?.formula,
        nextFormula,
        actor,
        isNew ? 'Initial M14 formula definition' : 'Formula updated via Table Manager'
      );
      const nextBaseline =
        'baseline' in recordData ? toNullableNumber(recordData.baseline) : (existing?.baseline ?? null);
      const nextTarget =
        'target' in recordData ? toNullableNumber(recordData.target) : (existing?.target ?? 100);
      const nextActual =
        'actual' in recordData ? toNullableNumber(recordData.actual) : (existing?.actual ?? null);
      const nextPrevActual =
        'previousActual' in recordData
          ? toNullableNumber(recordData.previousActual)
          : existing?.previousActual;
      const nextInd: IndicatorRecord = {
        ...(existing || {
          id: rowId,
          code: String(recordData.code || 'KPI-NEW'),
          name: String(recordData.name || ''),
          module: (recordData.module as ModuleCode) || 'M14',
          locationId: locId,
          reportingPeriod: String(recordData.reportingPeriod || '2026-Q4'),
          baseline: nextBaseline,
          target: nextTarget,
          actual: nextActual,
          previousActual: nextPrevActual,
          unit: String(recordData.unit || '%'),
          formula: nextFormula,
          formulaLocked: Boolean(recordData.formulaLocked),
          formulaVersions: nextVersions,
          status: 'DRAFT',
          organizationUnitId: state.config.organizationUnitId,
          createdByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<IndicatorRecord>),
        id: rowId,
        baseline: nextBaseline,
        target: nextTarget,
        actual: nextActual,
        previousActual: nextPrevActual,
        formula: nextFormula,
        formulaVersions: nextVersions,
        updatedAt: now,
      };
      nextState = {
        ...state,
        indicators: isNew
          ? [nextInd, ...state.indicators]
          : state.indicators.map((i) => (i.id === rowId ? nextInd : i)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'INDICATOR_CREATE' : 'INDICATOR_UPDATE', 'INDICATOR', rowId, `Saved M14 indicator ${nextInd.code} via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'assignments': {
      const existing = state.tasks.find((t) => t.id === rowId);
      const nextPct =
        'completionPct' in recordData
          ? Math.max(0, Math.min(100, Number(recordData.completionPct ?? 0)))
          : existing?.completionPct;
      const nextTask: TaskRecord = {
        ...(existing || {
          id: rowId,
          title: String(recordData.title || ''),
          description: String(recordData.description || ''),
          horizon: (recordData.horizon as TaskRecord['horizon']) || 'WEEKLY',
          module: (recordData.module as ModuleCode) || 'M02',
          locationId: locId,
          assigneeUserId: String(recordData.assigneeUserId || recordData.assignedToUserId || actor.id),
          dueDate: String(recordData.dueDate || '2026-12-31'),
          priority: (recordData.priority as TaskRecord['priority']) || 'MEDIUM',
          status: 'OPEN',
          completionPct: nextPct ?? 0,
          organizationUnitId: state.config.organizationUnitId,
          createdByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<TaskRecord>),
        id: rowId,
        completionPct: nextPct ?? existing?.completionPct ?? 0,
        updatedAt: now,
      };
      nextState = {
        ...state,
        tasks: isNew
          ? [nextTask, ...state.tasks]
          : state.tasks.map((t) => (t.id === rowId ? nextTask : t)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'TASK_CREATE' : 'TASK_UPDATE', 'TASK', rowId, `Saved task "${nextTask.title}" via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'planned_activities': {
      const existing = (state.plannedActivities || []).find((a) => a.id === rowId);
      const nextPlannedTarget =
        'plannedTarget' in recordData
          ? toNullableNumber(recordData.plannedTarget)
          : (existing?.plannedTarget ?? 0);
      const nextActualAchieved =
        'actualAchieved' in recordData
          ? toNullableNumber(recordData.actualAchieved)
          : (existing?.actualAchieved ?? null);
      const nextEstBudget =
        'estimatedBudgetEtb' in recordData
          ? toNullableNumber(recordData.estimatedBudgetEtb)
          : (existing?.estimatedBudgetEtb ?? null);
      const nextActExp =
        'actualExpenditureEtb' in recordData
          ? toNullableNumber(recordData.actualExpenditureEtb)
          : (existing?.actualExpenditureEtb ?? null);
      const computedPct =
        nextPlannedTarget && nextPlannedTarget > 0 && nextActualAchieved !== null
          ? Number(((nextActualAchieved / nextPlannedTarget) * 100).toFixed(1))
          : (existing?.progressPct ?? null);
      const nextActivity: PlannedActivity = {
        ...(existing || {
          id: rowId,
          planId: String(recordData.planId || state.annualPlans[0]?.id || 'ann-01'),
          planLevel: (recordData.planLevel as PlanScopeLevel) || 'QUARTERLY',
          activityCode: String(recordData.activityCode || `ACT-${String(now).slice(-4)}`),
          title: String(recordData.title || ''),
          description: String(recordData.description || ''),
          module: (recordData.module as ModuleCode) || 'M01',
          department: String(recordData.department || 'DEPT-01'),
          locationId: locId,
          responsibleOfficerId: String(recordData.responsibleOfficerId || actor.id),
          startDate: String(recordData.startDate || '2026-01-01'),
          endDate: String(recordData.endDate || '2026-12-31'),
          plannedTarget: nextPlannedTarget,
          actualAchieved: nextActualAchieved,
          unit: String(recordData.unit || 'ha'),
          estimatedBudgetEtb: nextEstBudget,
          actualExpenditureEtb: nextActExp,
          expenditureLedgerAvailable: Boolean(recordData.expenditureLedgerAvailable),
          progressPct: computedPct,
          status: 'NOT_STARTED',
          outputs: [],
          attachmentIds: [],
          createdByUserId: actor.id,
          updatedAt: now,
        }),
        ...(recordData as Partial<PlannedActivity>),
        id: rowId,
        plannedTarget: nextPlannedTarget,
        actualAchieved: nextActualAchieved,
        estimatedBudgetEtb: nextEstBudget,
        actualExpenditureEtb: nextActExp,
        progressPct: computedPct,
        updatedAt: now,
      };
      nextState = {
        ...state,
        plannedActivities: isNew
          ? [nextActivity, ...(state.plannedActivities || [])]
          : (state.plannedActivities || []).map((a) => (a.id === rowId ? nextActivity : a)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'ACTIVITY_CREATE' : 'ACTIVITY_UPDATE', 'PLAN', rowId, `Saved planned activity ${nextActivity.activityCode} via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'budget_allocations': {
      const existing = (state.budgetAllocations || []).find((b) => b.id === rowId);
      const nextAllocated =
        'allocatedAmountEtb' in recordData
          ? toNullableNumber(recordData.allocatedAmountEtb)
          : (existing?.allocatedAmountEtb ?? 0);
      const nextCommitted =
        'committedAmountEtb' in recordData
          ? toNullableNumber(recordData.committedAmountEtb)
          : (existing?.committedAmountEtb ?? null);
      const nextExp =
        'actualExpenditureEtb' in recordData
          ? toNullableNumber(recordData.actualExpenditureEtb)
          : (existing?.actualExpenditureEtb ?? null);
      const nextBudget: BudgetAllocation = {
        ...(existing || {
          id: rowId,
          budgetCode: String(recordData.budgetCode || `BDG-${String(now).slice(-4)}`),
          planId: String(recordData.planId || state.annualPlans[0]?.id || 'ann-01'),
          planLevel: (recordData.planLevel as PlanScopeLevel) || 'ANNUAL',
          fiscalYearLabel: String(recordData.fiscalYearLabel || '2026'),
          ethiopianFiscalYear: String(recordData.ethiopianFiscalYear || 'EFY 2018/2019'),
          department: String(recordData.department || 'DEPT-01'),
          locationId: locId,
          budgetCategory: (recordData.budgetCategory as BudgetAllocation['budgetCategory']) || 'CAPITAL',
          fundingSource: String(recordData.fundingSource || 'REGIONAL_TREASURY'),
          allocatedAmountEtb: nextAllocated,
          committedAmountEtb: nextCommitted,
          actualExpenditureEtb: nextExp,
          expenditureRecorded: Boolean(recordData.expenditureRecorded),
          resources: [],
          status: 'DRAFT',
          notes: String(recordData.notes || ''),
          createdByUserId: actor.id,
          updatedAt: now,
        }),
        ...(recordData as Partial<BudgetAllocation>),
        id: rowId,
        allocatedAmountEtb: nextAllocated,
        committedAmountEtb: nextCommitted,
        actualExpenditureEtb: nextExp,
        updatedAt: now,
      };
      const bVal = validateBudgetAllocation(nextBudget, state.budgetAllocations || []);
      if (!bVal.valid) {
        return { ok: false, error: bVal.errors.join(' ') };
      }
      nextState = {
        ...state,
        budgetAllocations: isNew
          ? [nextBudget, ...(state.budgetAllocations || [])]
          : (state.budgetAllocations || []).map((b) => (b.id === rowId ? nextBudget : b)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'BUDGET_CREATE' : 'BUDGET_UPDATE', 'BUDGET', rowId, `Saved budget line ${nextBudget.budgetCode} via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'monitoring_observations': {
      const existing = (state.monitoringRecords || []).find((m) => m.id === rowId);
      const nextMon: MonitoringRecord = {
        ...(existing || {
          id: rowId,
          planId: String(recordData.planId || state.annualPlans[0]?.id || 'ann-01'),
          planLevel: (recordData.planLevel as PlanScopeLevel) || 'QUARTERLY',
          locationId: locId,
          module: (recordData.module as ModuleCode) || 'M05',
          monitoringDate: String(recordData.monitoringDate || new Date(now).toISOString().slice(0, 10)),
          reportingPeriod: String(recordData.reportingPeriod || '2026-Q4'),
          plannedQty: toNullableNumber(recordData.plannedQty),
          actualQty: toNullableNumber(recordData.actualQty),
          unit: String(recordData.unit || 'ha'),
          plannedBudgetEtb: toNullableNumber(recordData.plannedBudgetEtb),
          actualExpenditureEtb: toNullableNumber(recordData.actualExpenditureEtb),
          expenditureLedgerAvailable: Boolean(recordData.expenditureLedgerAvailable),
          startDate: String(recordData.startDate || '2026-01-01'),
          dueDate: String(recordData.dueDate || '2026-12-31'),
          fieldObservations: String(recordData.fieldObservations || ''),
          bottlenecks: String(recordData.bottlenecks || ''),
          evidenceAttachmentIds: [],
          verificationStatus: 'PENDING_REVIEW',
          monitoredByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<MonitoringRecord>),
        id: rowId,
        plannedQty: 'plannedQty' in recordData ? toNullableNumber(recordData.plannedQty) : (existing?.plannedQty ?? null),
        actualQty: 'actualQty' in recordData ? toNullableNumber(recordData.actualQty) : (existing?.actualQty ?? null),
        plannedBudgetEtb: 'plannedBudgetEtb' in recordData ? toNullableNumber(recordData.plannedBudgetEtb) : (existing?.plannedBudgetEtb ?? null),
        actualExpenditureEtb: 'actualExpenditureEtb' in recordData ? toNullableNumber(recordData.actualExpenditureEtb) : (existing?.actualExpenditureEtb ?? null),
        updatedAt: now,
      };
      nextState = {
        ...state,
        monitoringRecords: isNew
          ? [nextMon, ...(state.monitoringRecords || [])]
          : (state.monitoringRecords || []).map((m) => (m.id === rowId ? nextMon : m)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'MONITORING_CREATE' : 'MONITORING_UPDATE', 'PLAN', rowId, `Saved monitoring log for ${nextMon.planId} via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'corrective_actions': {
      const existing = (state.correctiveActions || []).find((c) => c.id === rowId);
      const nextCa: CorrectiveAction = {
        ...(existing || {
          id: rowId,
          actionCode: String(recordData.actionCode || `CA-${String(now).slice(-4)}`),
          title: String(recordData.title || ''),
          linkedEntityType: (recordData.linkedEntityType as CorrectiveAction['linkedEntityType']) || 'PLAN',
          linkedEntityId: String(recordData.linkedEntityId || state.annualPlans[0]?.id || 'ann-01'),
          locationId: locId,
          department: String(recordData.department || 'DEPT-01'),
          issueDescription: String(recordData.issueDescription || recordData.title || ''),
          rootCause: String(recordData.rootCause || ''),
          correctiveActionPlan: String(recordData.correctiveActionPlan || ''),
          responsibleOfficerId: String(recordData.responsibleOfficerId || actor.id),
          targetResolutionDate: String(recordData.targetResolutionDate || '2026-12-31'),
          priority: (recordData.priority as CorrectiveAction['priority']) || 'HIGH',
          status: 'OPEN',
          evidenceAttachmentIds: [],
          createdByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<CorrectiveAction>),
        id: rowId,
        updatedAt: now,
      };
      const caVal = validateCorrectiveAction(nextCa, state.correctiveActions || []);
      if (!caVal.valid) {
        return { ok: false, error: caVal.errors.join(' ') };
      }
      nextState = {
        ...state,
        correctiveActions: isNew
          ? [nextCa, ...(state.correctiveActions || [])]
          : (state.correctiveActions || []).map((c) => (c.id === rowId ? nextCa : c)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'CORRECTIVE_ACTION_CREATE' : 'CORRECTIVE_ACTION_UPDATE', 'CORRECTIVE_ACTION', rowId, `Saved corrective action ${nextCa.actionCode} via Table Manager`),
          ...state.auditLog,
        ],
      };
      break;
    }
    case 'hr_staff': {
      const existing = state.hrStaff.find((s) => s.id === rowId);
      const nextHr: HrStaffRecord = {
        ...(existing || {
          id: rowId,
          staffCode: String(recordData.staffCode || rowId),
          fullName: String(recordData.fullName || ''),
          roleCode: 'EXTENSION_OFFICER',
          jobTitle: String(recordData.jobTitle || ''),
          dutyLocationId: locId,
          employmentType: 'PERMANENT',
          active: true,
          confidentiality: 'CONFIDENTIAL_HR',
          organizationUnitId: state.config.organizationUnitId,
          createdByUserId: actor.id,
          createdAt: now,
          updatedAt: now,
        }),
        ...(recordData as Partial<HrStaffRecord>),
        id: rowId,
        updatedAt: now,
      };
      nextState = {
        ...state,
        hrStaff: isNew
          ? [nextHr, ...state.hrStaff]
          : state.hrStaff.map((s) => (s.id === rowId ? nextHr : s)),
        auditLog: [
          makeAuditEntry(actor, isNew ? 'HR_CREATE' : 'HR_UPDATE', 'HR', rowId, `Updated HR registry record ${nextHr.staffCode} via Table Manager`, 'CONFIDENTIAL_HR'),
          ...state.auditLog,
        ],
      };
      break;
    }
    default:
      return {
        ok: false,
        error: `Direct record upsert for system table "${tableDef.tableName}" should be performed via its dedicated workflow workspace to preserve state transitions.`,
      };
  }

  return { ok: true, nextState, recordId: rowId };
}

export function archiveUniversalTableRecordOffline(
  state: CentralAppState,
  actor: UserAccount,
  tableDef: TableDefinition,
  rowId: string,
  reason: string
): TableActionOutcome {
  if (!actor.active || isReadOnlyAccount(actor)) {
    return { ok: false, error: 'Read-only or inactive operator cannot archive records.' };
  }
  if (tableDef.readOnlyData || !tableDef.allowArchiveRecord) {
    return {
      ok: false,
      error: `Protected table "${tableDef.displayName}" does not allow archiving or deleting records.`,
    };
  }

  const now = Date.now();
  if (!tableDef.isSystem) {
    const existingRows = state.customTableRows?.[tableDef.tableName] || [];
    const target = existingRows.find((r) => r.id === rowId);
    if (!target) return { ok: false, error: 'Record not found.' };

    const nextRows = existingRows.map((r) =>
      r.id === rowId
        ? { ...r, status: 'ARCHIVED' as const, archivedAt: now, archivedByUserId: actor.id, updatedAt: now }
        : r
    );
    return {
      ok: true,
      recordId: rowId,
      nextState: {
        ...state,
        customTableRows: {
          ...(state.customTableRows || {}),
          [tableDef.tableName]: nextRows,
        },
        auditLog: [
          makeAuditEntry(
            actor,
            'TABLE_RECORD_ARCHIVE',
            'TABLE_RECORD',
            rowId,
            `Archived custom record ${rowId} in ${tableDef.tableName}. Reason: ${reason || 'Administrative archive'}`,
            tableDef.confidentiality
          ),
          ...state.auditLog,
        ],
      },
    };
  }

  if (tableDef.tableName === 'implementation_records') {
    const rec = state.records.find((r) => r.id === rowId);
    if (!rec) return { ok: false, error: 'Operational record not found.' };
    if (rec.status === 'APPROVED' && actor.roleCode !== 'ADMIN') {
      return { ok: false, error: 'Approved operational records cannot be archived without ADMIN authorization.' };
    }
    return {
      ok: true,
      recordId: rowId,
      nextState: {
        ...state,
        records: state.records.map((r) =>
          r.id === rowId ? { ...r, status: 'REJECTED', returnReason: reason || 'Archived via Table Manager', updatedAt: now } : r
        ),
        auditLog: [
          makeAuditEntry(actor, 'RECORD_ARCHIVE', 'TABLE_RECORD', rowId, `Archived record ${rec.referenceCode}: ${reason || 'Administrative archive'}`, rec.confidentiality),
          ...state.auditLog,
        ],
      },
    };
  }

  if (tableDef.tableName === 'locations') {
    const loc = state.locations.find((l) => l.id === rowId);
    if (!loc) return { ok: false, error: 'Location not found.' };
    if (loc.level === 'REGION') return { ok: false, error: 'Root Region unit cannot be archived.' };
    return {
      ok: true,
      recordId: rowId,
      nextState: {
        ...state,
        locations: state.locations.map((l) => (l.id === rowId ? { ...l, active: false } : l)),
        auditLog: [
          makeAuditEntry(actor, 'LOCATION_DEACTIVATE', 'LOCATION', rowId, `Deactivated location ${loc.name}: ${reason || 'Administrative archive'}`),
          ...state.auditLog,
        ],
      },
    };
  }

  if (tableDef.tableName === 'assignments') {
    const t = state.tasks.find((task) => task.id === rowId);
    if (!t) return { ok: false, error: 'Task not found.' };
    if (t.status === 'COMPLETED' || t.status === 'APPROVED') {
      return {
        ok: false,
        error: `Completed or approved task "${t.title}" cannot be deleted or archived to preserve work history.`,
      };
    }
    return {
      ok: true,
      recordId: rowId,
      nextState: {
        ...state,
        tasks: state.tasks.map((task) =>
          task.id === rowId ? { ...task, status: 'RETURNED', returnReason: reason || 'Archived via Table Manager', updatedAt: now } : task
        ),
        auditLog: [
          makeAuditEntry(actor, 'TASK_ARCHIVE', 'TASK', rowId, `Returned/archived open task "${t.title}": ${reason || 'Administrative archive'}`),
          ...state.auditLog,
        ],
      },
    };
  }

  return {
    ok: false,
    error: `Archiving on "${tableDef.tableName}" must follow its dedicated lifecycle transition.`,
  };
}
