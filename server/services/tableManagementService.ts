import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ConfidentialityTier, UserAccount } from '../../src/types/bqqu';
import type {
  ColumnDataType,
  TableColumnSchema,
  TableDefinition,
  TableSchemaMigrationRecord,
} from '../../src/types/tableAndForm';
import {
  CORE_TABLE_DEFINITIONS,
} from '../../src/lib/tableRegistry.ts';
import {
  PROTECTED_CORE_SYSTEM_TABLES,
  mapColumnTypeToSqlite,
  validateSqlIdentifier,
} from '../../src/lib/tableManagementClientService.ts';
import { getRoleProfile, isReadOnlyAccount, isWithinUserScope } from '../../src/lib/permissions.ts';
import { bumpServerRevision, runInTransaction } from '../db/database.ts';
import { assertLocationScope, loadLocationsForScope } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { appendAuditEvent } from './evidenceAndGovernanceService.ts';

function assertAdmin(actor: UserAccount): void {
  const profile = getRoleProfile(actor.roleCode);
  if (actor.roleCode !== 'ADMIN' || !profile.canManageConfig) {
    throw new AppError(403, 'FORBIDDEN', 'Only Institutional System Admin (ADMIN) can execute schema management operations.');
  }
}

function runIntegrityChecks(db: DatabaseSync): { integrity: string; fkErrors: number } {
  const integrityRow = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
  const integrity = integrityRow?.integrity_check || 'unknown';
  const fkRows = db.prepare('PRAGMA foreign_key_check').all() as unknown[];
  if (integrity !== 'ok') {
    throw new AppError(500, 'INTEGRITY_ERROR', `SQLite integrity_check failed: ${integrity}`);
  }
  if (fkRows.length > 0) {
    throw new AppError(409, 'FK_VIOLATION', `SQLite foreign_key_check reported ${fkRows.length} violation(s).`);
  }
  return { integrity, fkErrors: fkRows.length };
}

function assertSafeLiteralDefault(val: string | number | boolean | null | undefined, sqliteType: TableColumnSchema['sqliteType']): string {
  if (val === undefined || val === null) return 'NULL';
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  if (sqliteType === 'INTEGER' || sqliteType === 'REAL') {
    const parsed = Number(val);
    if (!Number.isNaN(parsed) && Number.isFinite(parsed)) return String(parsed);
    return '0';
  }
  const escaped = String(val).replace(/'/g, "''");
  return `'${escaped}'`;
}

export function ensureCoreTablesRegistered(db: DatabaseSync): void {
  const existingRows = db
    .prepare('SELECT table_name FROM table_registry')
    .all() as Array<{ table_name: string }>;
  const existingSet = new Set(existingRows.map((r) => r.table_name));
  const missingDefs = CORE_TABLE_DEFINITIONS.filter((def) => !existingSet.has(def.tableName));
  if (missingDefs.length === 0) return;

  db.exec('SAVEPOINT ensure_core_tbls;');
  try {
    for (const def of missingDefs) {
      db.prepare(
        `INSERT OR IGNORE INTO table_registry (
          id, table_name, display_name, description, module_code, application_area,
          entity_type, primary_key_column, confidentiality, is_system, read_only_data,
          read_only_schema, allow_add_record, allow_edit_record, allow_archive_record,
          visible_in_centre, default_sort_column, default_sort_direction,
          searchable_columns_json, form_schema_id, schema_version, created_by_user_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        def.id,
        def.tableName,
        def.displayName,
        def.description,
        def.moduleCode,
        def.applicationArea,
        def.entityType,
        def.primaryKeyColumn,
        def.confidentiality,
        def.isSystem ? 1 : 0,
        def.readOnlyData ? 1 : 0,
        def.readOnlySchema ? 1 : 0,
        def.allowAddRecord ? 1 : 0,
        def.allowEditRecord ? 1 : 0,
        def.allowArchiveRecord ? 1 : 0,
        def.visibleInCentre ? 1 : 0,
        def.defaultSortColumn,
        def.defaultSortDirection,
        JSON.stringify(def.searchableColumns),
        def.formSchemaId || null,
        def.schemaVersion,
        def.createdByUserId,
        def.createdAt,
        def.updatedAt
      );

      for (const c of def.columns) {
        db.prepare(
          `INSERT OR IGNORE INTO column_registry (
            id, table_name, column_name, display_name, data_type, sqlite_type,
            nullable, default_value_json, is_primary_key, is_foreign_key,
            references_table, references_column, is_unique, is_system,
            searchable, sortable, visible, display_order, options_json,
            min_val, max_val, max_length, validation_regex, previous_column_name
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `${def.tableName}::${c.columnName}`,
          def.tableName,
          c.columnName,
          c.displayName,
          c.dataType,
          c.sqliteType,
          c.nullable ? 1 : 0,
          c.defaultValue !== undefined ? JSON.stringify(c.defaultValue) : null,
          c.isPrimaryKey ? 1 : 0,
          c.isForeignKey ? 1 : 0,
          c.referencesTable || null,
          c.referencesColumn || null,
          c.isUnique ? 1 : 0,
          c.isSystem ? 1 : 0,
          c.searchable ? 1 : 0,
          c.sortable ? 1 : 0,
          c.visible !== false ? 1 : 0,
          c.displayOrder,
          c.options ? JSON.stringify(c.options) : null,
          c.min ?? null,
          c.max ?? null,
          c.maxLength ?? null,
          c.validationRegex || null,
          c.previousColumnName || null
        );
      }
    }
    db.exec('RELEASE SAVEPOINT ensure_core_tbls;');
  } catch (err) {
    try {
      db.exec('ROLLBACK TO SAVEPOINT ensure_core_tbls; RELEASE SAVEPOINT ensure_core_tbls;');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  }
}

function hydrateTableRow(
  row: Record<string, unknown>,
  colRows: Array<Record<string, unknown>>
): TableDefinition {
  return {
    id: String(row.id),
    tableName: String(row.table_name),
    displayName: String(row.display_name),
    description: String(row.description || ''),
    moduleCode: String(row.module_code),
    applicationArea: String(row.application_area),
    entityType: String(row.entity_type),
    primaryKeyColumn: String(row.primary_key_column),
    confidentiality: String(row.confidentiality) as ConfidentialityTier,
    isSystem: Number(row.is_system) === 1,
    readOnlyData: Number(row.read_only_data) === 1,
    readOnlySchema: Number(row.read_only_schema) === 1,
    allowAddRecord: Number(row.allow_add_record) === 1,
    allowEditRecord: Number(row.allow_edit_record) === 1,
    allowArchiveRecord: Number(row.allow_archive_record) === 1,
    allowHardDelete: false,
    visibleInCentre: Number(row.visible_in_centre) === 1,
    defaultSortColumn: String(row.default_sort_column),
    defaultSortDirection: String(row.default_sort_direction) === 'DESC' ? 'DESC' : 'ASC',
    searchableColumns: JSON.parse(String(row.searchable_columns_json || '[]')) as string[],
    formSchemaId: row.form_schema_id ? String(row.form_schema_id) : undefined,
    schemaVersion: Number(row.schema_version || 1),
    createdByUserId: String(row.created_by_user_id),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    columns: colRows.map((c) => ({
      id: String(c.id),
      columnName: String(c.column_name),
      displayName: String(c.display_name),
      dataType: String(c.data_type) as ColumnDataType,
      sqliteType: String(c.sqlite_type) as TableColumnSchema['sqliteType'],
      nullable: Number(c.nullable) === 1,
      defaultValue: c.default_value_json ? (JSON.parse(String(c.default_value_json)) as string | number | boolean | null) : null,
      isPrimaryKey: Number(c.is_primary_key) === 1,
      isForeignKey: Number(c.is_foreign_key) === 1,
      referencesTable: c.references_table ? String(c.references_table) : undefined,
      referencesColumn: c.references_column ? String(c.references_column) : undefined,
      isUnique: Number(c.is_unique) === 1,
      isSystem: Number(c.is_system) === 1,
      searchable: Number(c.searchable) === 1,
      sortable: Number(c.sortable) === 1,
      visible: Number(c.visible) === 1,
      displayOrder: Number(c.display_order || 1),
      options: c.options_json ? (JSON.parse(String(c.options_json)) as string[]) : undefined,
      min: typeof c.min_val === 'number' ? c.min_val : undefined,
      max: typeof c.max_val === 'number' ? c.max_val : undefined,
      maxLength: typeof c.max_length === 'number' ? c.max_length : undefined,
      validationRegex: c.validation_regex ? String(c.validation_regex) : undefined,
      previousColumnName: c.previous_column_name ? String(c.previous_column_name) : undefined,
    })),
  };
}

export function listRegisteredTablesServer(
  db: DatabaseSync,
  actor: UserAccount
): TableDefinition[] {
  ensureCoreTablesRegistered(db);
  const profile = getRoleProfile(actor.roleCode);
  const tblRows = db
    .prepare('SELECT * FROM table_registry ORDER BY is_system DESC, table_name ASC')
    .all() as Array<Record<string, unknown>>;
  const allCols = db
    .prepare('SELECT * FROM column_registry ORDER BY display_order ASC')
    .all() as Array<Record<string, unknown>>;

  const colsByTable = new Map<string, Array<Record<string, unknown>>>();
  for (const c of allCols) {
    const tn = String(c.table_name);
    const list = colsByTable.get(tn) || [];
    list.push(c);
    colsByTable.set(tn, list);
  }

  return tblRows
    .map((r) => hydrateTableRow(r, colsByTable.get(String(r.table_name)) || []))
    .filter((t) => {
      if (t.confidentiality === 'CONFIDENTIAL_HR' && !profile.canAccessHrPii) return false;
      if (t.confidentiality === 'CONFIDENTIAL_M15' && !profile.canAccessM15Confidential) return false;
      return true;
    });
}

export function getTableStructureServer(
  db: DatabaseSync,
  actor: UserAccount,
  tableName: string
): {
  definition: TableDefinition;
  sqliteColumns: Array<Record<string, unknown>>;
  sqliteIndexes: Array<Record<string, unknown>>;
  migrations: TableSchemaMigrationRecord[];
} {
  ensureCoreTablesRegistered(db);
  const normalizedName = tableName.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,62}$/.test(normalizedName)) {
    throw new AppError(400, 'INVALID_IDENTIFIER', `Invalid table identifier "${tableName}".`);
  }

  const tables = listRegisteredTablesServer(db, actor);
  const def = tables.find((t) => t.tableName === normalizedName);
  if (!def) {
    const ident = validateSqlIdentifier(tableName, 'table');
    if (!ident.valid) throw new AppError(400, 'INVALID_IDENTIFIER', ident.error || 'Invalid table name.');
    throw new AppError(404, 'NOT_FOUND', `Table "${normalizedName}" not found or access denied.`);
  }

  const physicalTbl = resolvePhysicalSqliteTable(normalizedName);
  const sqliteColumns = db.prepare(`PRAGMA table_info("${physicalTbl}")`).all() as Array<Record<string, unknown>>;
  const sqliteIndexes = db.prepare(`PRAGMA index_list("${physicalTbl}")`).all() as Array<Record<string, unknown>>;
  const migRows = db
    .prepare('SELECT * FROM table_schema_migrations WHERE table_id = ? OR table_name = ? ORDER BY executed_at DESC')
    .all(def.id, def.tableName) as Array<Record<string, unknown>>;

  return {
    definition: def,
    sqliteColumns,
    sqliteIndexes,
    migrations: migRows.map(hydrateMigrationRow),
  };
}

function resolvePhysicalSqliteTable(logicalTableName: string): string {
  if (logicalTableName === 'standardized_reports' || logicalTableName === 'o4_reports') {
    return 'reports';
  }
  return logicalTableName;
}

function hydrateMigrationRow(r: Record<string, unknown>): TableSchemaMigrationRecord {
  return {
    id: String(r.id),
    tableId: String(r.table_id),
    tableName: String(r.table_name),
    action: String(r.action) as TableSchemaMigrationRecord['action'],
    summary: String(r.summary),
    sqlStatementsExecuted: JSON.parse(String(r.sql_statements_json || '[]')) as string[],
    beforeSnapshotJson: String(r.before_snapshot_json || 'null'),
    afterSnapshotJson: String(r.after_snapshot_json || 'null'),
    integrityCheckResult: String(r.integrity_check_result || 'ok'),
    foreignKeyCheckCount: Number(r.foreign_key_check_count || 0),
    backupSnapshotPath: r.backup_snapshot_path ? String(r.backup_snapshot_path) : undefined,
    reversible: Number(r.reversible) === 1,
    rolledBack: Number(r.rolled_back) === 1,
    rolledBackAt: typeof r.rolled_back_at === 'number' ? r.rolled_back_at : undefined,
    actorUserId: String(r.actor_user_id),
    actorName: String(r.actor_name),
    actorRole: String(r.actor_role) as TableSchemaMigrationRecord['actorRole'],
    executedAt: Number(r.executed_at),
  };
}

export function createDynamicTableServer(
  db: DatabaseSync,
  actor: UserAccount,
  payload: {
    tableName: string;
    displayName: string;
    description?: string;
    moduleCode?: string;
    applicationArea?: string;
    confidentiality?: ConfidentialityTier;
    columns: Array<{
      columnName: string;
      displayName: string;
      dataType: ColumnDataType;
      nullable: boolean;
      defaultValue?: string | number | boolean | null;
      options?: string[];
      isUnique?: boolean;
      min?: number;
      max?: number;
      maxLength?: number;
      validationRegex?: string;
    }>;
  }
): { table: TableDefinition; migration: TableSchemaMigrationRecord } {
  assertAdmin(actor);
  ensureCoreTablesRegistered(db);

  const ident = validateSqlIdentifier(payload.tableName || '', 'table');
  if (!ident.valid) throw new AppError(400, 'INVALID_IDENTIFIER', ident.error || 'Invalid table name.');
  if (PROTECTED_CORE_SYSTEM_TABLES.has(ident.normalized)) {
    throw new AppError(409, 'PROTECTED_TABLE', `Cannot create table with reserved system name "${ident.normalized}".`);
  }
  const existing = db.prepare('SELECT id FROM table_registry WHERE table_name = ?').get(ident.normalized);
  if (existing) {
    throw new AppError(409, 'DUPLICATE_TABLE', `Table "${ident.normalized}" already exists.`);
  }
  if (!payload.displayName?.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'displayName is required.');
  }
  if (!Array.isArray(payload.columns) || payload.columns.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'At least one column definition is required.');
  }

  const seenCols = new Set<string>(['id', 'status', 'created_at', 'updated_at']);
  const colDefs: TableColumnSchema[] = [
    {
      id: `${ident.normalized}::id`,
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

  const colSqlParts: string[] = ['id TEXT PRIMARY KEY'];
  let order = 2;

  for (const rawCol of payload.columns) {
    const colId = validateSqlIdentifier(rawCol.columnName || '', 'column');
    if (!colId.valid) throw new AppError(400, 'INVALID_IDENTIFIER', colId.error || 'Invalid column name.');
    if (seenCols.has(colId.normalized)) {
      throw new AppError(400, 'DUPLICATE_COLUMN', `Duplicate or reserved column "${colId.normalized}".`);
    }
    seenCols.add(colId.normalized);
    const sqliteType = mapColumnTypeToSqlite(rawCol.dataType);
    const nullable = rawCol.nullable !== false;
    const literalDefault = assertSafeLiteralDefault(rawCol.defaultValue, sqliteType);
    const notNullClause = !nullable ? ` NOT NULL DEFAULT ${literalDefault === 'NULL' ? "''" : literalDefault}` : '';
    const uniqueClause = rawCol.isUnique ? ' UNIQUE' : '';

    colSqlParts.push(`"${colId.normalized}" ${sqliteType}${notNullClause}${uniqueClause}`);
    colDefs.push({
      id: `${ident.normalized}::${colId.normalized}`,
      columnName: colId.normalized,
      displayName: rawCol.displayName?.trim() || colId.normalized,
      dataType: rawCol.dataType,
      sqliteType,
      nullable,
      defaultValue: rawCol.defaultValue ?? null,
      isUnique: Boolean(rawCol.isUnique),
      isSystem: false,
      searchable: rawCol.dataType === 'TEXT' || rawCol.dataType === 'SELECT',
      sortable: true,
      visible: true,
      displayOrder: order++,
      options: rawCol.options,
      min: typeof rawCol.min === 'number' ? rawCol.min : undefined,
      max: typeof rawCol.max === 'number' ? rawCol.max : undefined,
      maxLength: typeof rawCol.maxLength === 'number' ? rawCol.maxLength : undefined,
      validationRegex: rawCol.validationRegex,
    });
  }

  colSqlParts.push("status TEXT NOT NULL DEFAULT 'ACTIVE'");
  colSqlParts.push('created_at INTEGER NOT NULL DEFAULT 0');
  colSqlParts.push('updated_at INTEGER NOT NULL DEFAULT 0');

  const createSql = `CREATE TABLE "${ident.normalized}" (${colSqlParts.join(', ')})`;
  const now = Date.now();
  const tableId = `tbl-custom-${ident.normalized}`;
  const tableDef: TableDefinition = {
    id: tableId,
    tableName: ident.normalized,
    displayName: payload.displayName.trim(),
    description: payload.description?.trim() || 'Dynamic institutional table.',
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
    defaultSortColumn: colDefs[1]?.columnName || 'id',
    defaultSortDirection: 'ASC',
    searchableColumns: colDefs.filter((c) => c.searchable).map((c) => c.columnName),
    schemaVersion: 1,
    columns: colDefs,
    createdByUserId: actor.id,
    createdAt: now,
    updatedAt: now,
  };

  const migId = `tblmig-${now}-${crypto.randomBytes(3).toString('hex')}`;
  let migrationRecord!: TableSchemaMigrationRecord;

  runInTransaction(db, () => {
    db.exec(createSql);
    const checks = runIntegrityChecks(db);

    db.prepare(
      `INSERT INTO table_registry (
        id, table_name, display_name, description, module_code, application_area,
        entity_type, primary_key_column, confidentiality, is_system, read_only_data,
        read_only_schema, allow_add_record, allow_edit_record, allow_archive_record,
        visible_in_centre, default_sort_column, default_sort_direction,
        searchable_columns_json, form_schema_id, schema_version, created_by_user_id,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 1, 1, 1, 1, ?, ?, ?, NULL, 1, ?, ?, ?)`
    ).run(
      tableDef.id,
      tableDef.tableName,
      tableDef.displayName,
      tableDef.description,
      tableDef.moduleCode,
      tableDef.applicationArea,
      tableDef.entityType,
      tableDef.primaryKeyColumn,
      tableDef.confidentiality,
      tableDef.defaultSortColumn,
      tableDef.defaultSortDirection,
      JSON.stringify(tableDef.searchableColumns),
      actor.id,
      now,
      now
    );

    for (const c of colDefs) {
      db.prepare(
        `INSERT INTO column_registry (
          id, table_name, column_name, display_name, data_type, sqlite_type,
          nullable, default_value_json, is_primary_key, is_foreign_key,
          is_unique, is_system, searchable, sortable, visible, display_order, options_json,
          min_val, max_val, max_length, validation_regex
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        c.id,
        tableDef.tableName,
        c.columnName,
        c.displayName,
        c.dataType,
        c.sqliteType,
        c.nullable ? 1 : 0,
        c.defaultValue !== undefined ? JSON.stringify(c.defaultValue) : null,
        c.isPrimaryKey ? 1 : 0,
        c.isUnique ? 1 : 0,
        c.isSystem ? 1 : 0,
        c.searchable ? 1 : 0,
        c.sortable ? 1 : 0,
        1,
        c.displayOrder,
        c.options ? JSON.stringify(c.options) : null,
        typeof c.min === 'number' ? c.min : null,
        typeof c.max === 'number' ? c.max : null,
        typeof c.maxLength === 'number' ? c.maxLength : null,
        c.validationRegex ?? null
      );
    }

    const summary = `Created SQLite table ${tableDef.tableName} (${tableDef.displayName}) with ${colDefs.length} columns.`;
    db.prepare(
      `INSERT INTO table_schema_migrations (
        id, table_id, table_name, action, summary, sql_statements_json,
        before_snapshot_json, after_snapshot_json, integrity_check_result,
        foreign_key_check_count, reversible, rolled_back, actor_user_id,
        actor_name, actor_role, executed_at
      ) VALUES (?, ?, ?, 'CREATE_TABLE', ?, ?, 'null', ?, ?, ?, 1, 0, ?, ?, ?, ?)`
    ).run(
      migId,
      tableDef.id,
      tableDef.tableName,
      summary,
      JSON.stringify([createSql]),
      JSON.stringify(tableDef),
      checks.integrity,
      checks.fkErrors,
      actor.id,
      actor.name,
      actor.roleCode,
      now
    );

    migrationRecord = hydrateMigrationRow(
      db.prepare('SELECT * FROM table_schema_migrations WHERE id = ?').get(migId) as Record<string, unknown>
    );

    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: 'TABLE_CREATE',
      entityType: 'TABLE_SCHEMA',
      entityId: tableDef.id,
      confidentiality: tableDef.confidentiality,
      summary,
      newState: tableDef.tableName,
    });
    bumpServerRevision(db);
  });

  return { table: tableDef, migration: migrationRecord };
}

export function addTableColumnServer(
  db: DatabaseSync,
  actor: UserAccount,
  tableName: string,
  payload: {
    columnName: string;
    displayName: string;
    dataType: ColumnDataType;
    nullable: boolean;
    defaultValue?: string | number | boolean | null;
    options?: string[];
  }
): { table: TableDefinition; migration: TableSchemaMigrationRecord } {
  assertAdmin(actor);
  ensureCoreTablesRegistered(db);

  const tblIdent = validateSqlIdentifier(tableName, 'table');
  const colIdent = validateSqlIdentifier(payload.columnName || '', 'column');
  if (!tblIdent.valid) throw new AppError(400, 'INVALID_IDENTIFIER', tblIdent.error || 'Invalid table name.');
  if (!colIdent.valid) throw new AppError(400, 'INVALID_IDENTIFIER', colIdent.error || 'Invalid column name.');

  const struct = getTableStructureServer(db, actor, tblIdent.normalized);
  if (struct.definition.readOnlySchema) {
    throw new AppError(403, 'IMMUTABLE_TABLE', `Table "${tblIdent.normalized}" schema cannot be altered.`);
  }
  if (struct.definition.columns.some((c) => c.columnName === colIdent.normalized)) {
    throw new AppError(409, 'DUPLICATE_COLUMN', `Column "${colIdent.normalized}" already exists.`);
  }

  const rowCnt = db.prepare(`SELECT COUNT(*) AS cnt FROM "${tblIdent.normalized}"`).get() as { cnt: number };
  const nullable = payload.nullable !== false;
  if (!nullable && rowCnt.cnt > 0 && (payload.defaultValue === undefined || payload.defaultValue === null || payload.defaultValue === '')) {
    throw new AppError(400, 'SAFE_MIGRATION_REQUIRED', 'Cannot add a NOT NULL column to a non-empty table without a safe default value.');
  }

  const sqliteType = mapColumnTypeToSqlite(payload.dataType);
  const literalDefault = assertSafeLiteralDefault(payload.defaultValue, sqliteType);
  const alterSql = nullable
    ? `ALTER TABLE "${tblIdent.normalized}" ADD COLUMN "${colIdent.normalized}" ${sqliteType}${literalDefault !== 'NULL' ? ` DEFAULT ${literalDefault}` : ''}`
    : `ALTER TABLE "${tblIdent.normalized}" ADD COLUMN "${colIdent.normalized}" ${sqliteType} NOT NULL DEFAULT ${literalDefault === 'NULL' ? "''" : literalDefault}`;

  const now = Date.now();
  const migId = `tblmig-${now}-${crypto.randomBytes(3).toString('hex')}`;
  let updatedDef!: TableDefinition;
  let migrationRecord!: TableSchemaMigrationRecord;

  runInTransaction(db, () => {
    db.exec(alterSql);
    const checks = runIntegrityChecks(db);

    const newCol: TableColumnSchema = {
      id: `${tblIdent.normalized}::${colIdent.normalized}`,
      columnName: colIdent.normalized,
      displayName: payload.displayName?.trim() || colIdent.normalized,
      dataType: payload.dataType,
      sqliteType,
      nullable,
      defaultValue: payload.defaultValue ?? null,
      isSystem: false,
      searchable: payload.dataType === 'TEXT' || payload.dataType === 'SELECT',
      sortable: true,
      visible: true,
      displayOrder: struct.definition.columns.length + 1,
      options: payload.options,
    };

    db.prepare(
      `INSERT INTO column_registry (
        id, table_name, column_name, display_name, data_type, sqlite_type,
        nullable, default_value_json, is_primary_key, is_foreign_key, is_unique,
        is_system, searchable, sortable, visible, display_order, options_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, 1, 1, ?, ?)`
    ).run(
      newCol.id,
      tblIdent.normalized,
      newCol.columnName,
      newCol.displayName,
      newCol.dataType,
      newCol.sqliteType,
      newCol.nullable ? 1 : 0,
      newCol.defaultValue !== undefined ? JSON.stringify(newCol.defaultValue) : null,
      newCol.searchable ? 1 : 0,
      newCol.displayOrder,
      newCol.options ? JSON.stringify(newCol.options) : null
    );

    const nextSearchable = newCol.searchable
      ? [...struct.definition.searchableColumns, newCol.columnName]
      : struct.definition.searchableColumns;

    db.prepare(
      `UPDATE table_registry SET searchable_columns_json = ?, schema_version = schema_version + 1, updated_at = ? WHERE table_name = ?`
    ).run(JSON.stringify(nextSearchable), now, tblIdent.normalized);

    updatedDef = getTableStructureServer(db, actor, tblIdent.normalized).definition;
    const summary = `Added column "${newCol.columnName}" (${newCol.dataType}) to SQLite table ${tblIdent.normalized}.`;

    db.prepare(
      `INSERT INTO table_schema_migrations (
        id, table_id, table_name, action, summary, sql_statements_json,
        before_snapshot_json, after_snapshot_json, integrity_check_result,
        foreign_key_check_count, reversible, rolled_back, actor_user_id,
        actor_name, actor_role, executed_at
      ) VALUES (?, ?, ?, 'ADD_COLUMN', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)`
    ).run(
      migId,
      updatedDef.id,
      updatedDef.tableName,
      summary,
      JSON.stringify([alterSql]),
      JSON.stringify(struct.definition),
      JSON.stringify(updatedDef),
      checks.integrity,
      checks.fkErrors,
      actor.id,
      actor.name,
      actor.roleCode,
      now
    );

    migrationRecord = hydrateMigrationRow(
      db.prepare('SELECT * FROM table_schema_migrations WHERE id = ?').get(migId) as Record<string, unknown>
    );

    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: 'TABLE_ADD_COLUMN',
      entityType: 'TABLE_SCHEMA',
      entityId: updatedDef.id,
      confidentiality: updatedDef.confidentiality,
      summary,
    });
    bumpServerRevision(db);
  });

  return { table: updatedDef, migration: migrationRecord };
}

export function renameTableServer(
  db: DatabaseSync,
  actor: UserAccount,
  currentTableName: string,
  newTableName: string,
  newDisplayName?: string
): { table: TableDefinition; migration: TableSchemaMigrationRecord } {
  assertAdmin(actor);
  ensureCoreTablesRegistered(db);

  const curIdent = validateSqlIdentifier(currentTableName, 'table');
  const nextIdent = validateSqlIdentifier(newTableName || '', 'table');
  if (!curIdent.valid) throw new AppError(400, 'INVALID_IDENTIFIER', curIdent.error || 'Invalid current table name.');
  if (!nextIdent.valid) throw new AppError(400, 'INVALID_IDENTIFIER', nextIdent.error || 'Invalid new table name.');

  const struct = getTableStructureServer(db, actor, curIdent.normalized);
  if (struct.definition.isSystem || PROTECTED_CORE_SYSTEM_TABLES.has(curIdent.normalized)) {
    throw new AppError(403, 'PROTECTED_TABLE', `Core system table "${curIdent.normalized}" cannot be renamed.`);
  }
  if (PROTECTED_CORE_SYSTEM_TABLES.has(nextIdent.normalized)) {
    throw new AppError(409, 'PROTECTED_TABLE', `Cannot rename into reserved name "${nextIdent.normalized}".`);
  }
  const conflict = db.prepare('SELECT id FROM table_registry WHERE table_name = ?').get(nextIdent.normalized);
  if (conflict) {
    throw new AppError(409, 'DUPLICATE_TABLE', `Table "${nextIdent.normalized}" already exists.`);
  }

  const renameSql = `ALTER TABLE "${curIdent.normalized}" RENAME TO "${nextIdent.normalized}"`;
  const now = Date.now();
  const migId = `tblmig-${now}-${crypto.randomBytes(3).toString('hex')}`;
  let updatedDef!: TableDefinition;
  let migrationRecord!: TableSchemaMigrationRecord;

  runInTransaction(db, () => {
    db.exec(renameSql);
    const checks = runIntegrityChecks(db);

    db.prepare(
      `UPDATE table_registry SET table_name = ?, display_name = COALESCE(?, display_name), schema_version = schema_version + 1, updated_at = ? WHERE id = ?`
    ).run(nextIdent.normalized, newDisplayName?.trim() || null, now, struct.definition.id);

    updatedDef = getTableStructureServer(db, actor, nextIdent.normalized).definition;
    const summary = `Renamed SQLite table "${curIdent.normalized}" -> "${nextIdent.normalized}".`;

    db.prepare(
      `INSERT INTO table_schema_migrations (
        id, table_id, table_name, action, summary, sql_statements_json,
        before_snapshot_json, after_snapshot_json, integrity_check_result,
        foreign_key_check_count, reversible, rolled_back, actor_user_id,
        actor_name, actor_role, executed_at
      ) VALUES (?, ?, ?, 'RENAME_TABLE', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)`
    ).run(
      migId,
      updatedDef.id,
      nextIdent.normalized,
      summary,
      JSON.stringify([renameSql]),
      JSON.stringify(struct.definition),
      JSON.stringify(updatedDef),
      checks.integrity,
      checks.fkErrors,
      actor.id,
      actor.name,
      actor.roleCode,
      now
    );

    migrationRecord = hydrateMigrationRow(
      db.prepare('SELECT * FROM table_schema_migrations WHERE id = ?').get(migId) as Record<string, unknown>
    );

    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: 'TABLE_RENAME',
      entityType: 'TABLE_SCHEMA',
      entityId: updatedDef.id,
      confidentiality: updatedDef.confidentiality,
      summary,
      previousState: curIdent.normalized,
      newState: nextIdent.normalized,
    });
    bumpServerRevision(db);
  });

  return { table: updatedDef, migration: migrationRecord };
}

export function renameColumnServer(
  db: DatabaseSync,
  actor: UserAccount,
  tableName: string,
  currentColumnName: string,
  newColumnName: string,
  newDisplayName?: string
): { table: TableDefinition; migration: TableSchemaMigrationRecord } {
  assertAdmin(actor);
  ensureCoreTablesRegistered(db);

  const tblIdent = validateSqlIdentifier(tableName, 'table');
  const curCol = validateSqlIdentifier(currentColumnName, 'column');
  const nextCol = validateSqlIdentifier(newColumnName || '', 'column');
  if (!tblIdent.valid || !curCol.valid || !nextCol.valid) {
    throw new AppError(400, 'INVALID_IDENTIFIER', 'Valid table and column identifiers are required.');
  }

  const struct = getTableStructureServer(db, actor, tblIdent.normalized);
  if (struct.definition.isSystem || struct.definition.readOnlySchema) {
    throw new AppError(403, 'PROTECTED_TABLE', `Core system table columns cannot be physically renamed.`);
  }
  const colObj = struct.definition.columns.find((c) => c.columnName === curCol.normalized);
  if (!colObj) throw new AppError(404, 'NOT_FOUND', `Column "${curCol.normalized}" not found.`);
  if (colObj.isPrimaryKey || colObj.isSystem) {
    throw new AppError(403, 'PROTECTED_COLUMN', `Primary key / system column "${curCol.normalized}" cannot be renamed.`);
  }

  const renameColSql = `ALTER TABLE "${tblIdent.normalized}" RENAME COLUMN "${curCol.normalized}" TO "${nextCol.normalized}"`;
  const now = Date.now();
  const migId = `tblmig-${now}-${crypto.randomBytes(3).toString('hex')}`;
  let updatedDef!: TableDefinition;
  let migrationRecord!: TableSchemaMigrationRecord;

  runInTransaction(db, () => {
    if (nextCol.normalized !== curCol.normalized) {
      db.exec(renameColSql);
    }
    const checks = runIntegrityChecks(db);

    db.prepare(
      `UPDATE column_registry SET previous_column_name = ?, column_name = ?, display_name = COALESCE(?, display_name) WHERE table_name = ? AND column_name = ?`
    ).run(curCol.normalized, nextCol.normalized, newDisplayName?.trim() || null, tblIdent.normalized, curCol.normalized);

    const nextSearchable = struct.definition.searchableColumns.map((s) =>
      s === curCol.normalized ? nextCol.normalized : s
    );
    db.prepare(
      `UPDATE table_registry SET searchable_columns_json = ?, schema_version = schema_version + 1, updated_at = ? WHERE table_name = ?`
    ).run(JSON.stringify(nextSearchable), now, tblIdent.normalized);

    updatedDef = getTableStructureServer(db, actor, tblIdent.normalized).definition;
    const summary = `Renamed column "${curCol.normalized}" -> "${nextCol.normalized}" on SQLite table ${tblIdent.normalized}.`;

    db.prepare(
      `INSERT INTO table_schema_migrations (
        id, table_id, table_name, action, summary, sql_statements_json,
        before_snapshot_json, after_snapshot_json, integrity_check_result,
        foreign_key_check_count, reversible, rolled_back, actor_user_id,
        actor_name, actor_role, executed_at
      ) VALUES (?, ?, ?, 'RENAME_COLUMN', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)`
    ).run(
      migId,
      updatedDef.id,
      updatedDef.tableName,
      summary,
      JSON.stringify([renameColSql]),
      JSON.stringify(struct.definition),
      JSON.stringify(updatedDef),
      checks.integrity,
      checks.fkErrors,
      actor.id,
      actor.name,
      actor.roleCode,
      now
    );

    migrationRecord = hydrateMigrationRow(
      db.prepare('SELECT * FROM table_schema_migrations WHERE id = ?').get(migId) as Record<string, unknown>
    );

    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: 'TABLE_RENAME_COLUMN',
      entityType: 'TABLE_SCHEMA',
      entityId: updatedDef.id,
      confidentiality: updatedDef.confidentiality,
      summary,
    });
    bumpServerRevision(db);
  });

  return { table: updatedDef, migration: migrationRecord };
}

const SCOPED_CORE_TABLES_WITH_LOCATION_ID = new Set([
  'implementation_records',
  'plans',
  'reports',
  'standardized_reports',
  'o4_reports',
  'documents',
  'assignments',
  'indicators',
  'monitoring_observations',
  'corrective_actions',
  'budget_allocations',
]);

export function queryTableRecordsServer(
  db: DatabaseSync,
  actor: UserAccount,
  tableName: string,
  opts: { search?: string; sortCol?: string; sortDir?: 'ASC' | 'DESC'; limit?: number; offset?: number } = {}
): { rows: Array<Record<string, unknown>>; total: number } {
  const struct = getTableStructureServer(db, actor, tableName);
  const def = struct.definition;
  const profile = getRoleProfile(actor.roleCode);
  const tbl = def.tableName;
  const physicalTbl = resolvePhysicalSqliteTable(tbl);

  const limit = Math.min(Math.max(Number(opts.limit || 50), 1), 250);
  const offset = Math.max(Number(opts.offset || 0), 0);

  const physicalExists = Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(physicalTbl)
  );
  if (!physicalExists) {
    return { rows: [], total: 0 };
  }

  const sqliteCols = new Set(struct.sqliteColumns.map((c) => String(c.name)));
  const requestedSort = opts.sortCol && sqliteCols.has(opts.sortCol) ? opts.sortCol : sqliteCols.has(def.defaultSortColumn) ? def.defaultSortColumn : def.primaryKeyColumn;
  const dir = opts.sortDir === 'DESC' ? 'DESC' : 'ASC';

  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  if (tbl === 'users' && !profile.canManageUsers && actor.roleCode !== 'ADMIN') {
    whereClauses.push('id = ?');
    params.push(actor.id);
  }

  if (tbl === 'audit_events') {
    if (!profile.canViewAudit) {
      throw new AppError(403, 'FORBIDDEN', `Role ${profile.label} is not authorized to query institutional audit events.`);
    }
    if (!profile.canAccessM15Confidential) {
      whereClauses.push("confidentiality != 'CONFIDENTIAL_M15' AND UPPER(entity_type) != 'M15_CASE' AND LOWER(COALESCE(entity_id, '')) NOT LIKE '%m15%'");
    }
    if (!profile.canAccessHrPii) {
      whereClauses.push("confidentiality != 'CONFIDENTIAL_HR'");
    }
  }

  if (tbl === 'reports') {
    whereClauses.push("report_kind = 'INSTITUTIONAL'");
  } else if (tbl === 'standardized_reports') {
    whereClauses.push("report_kind = 'STANDARDIZED'");
  } else if (tbl === 'o4_reports') {
    whereClauses.push("report_kind = 'O4'");
  }

  if (tbl === 'implementation_records' && !profile.canAccessM15Confidential) {
    whereClauses.push("confidentiality != 'CONFIDENTIAL_M15' AND module != 'M15'");
  }
  if ((tbl === 'plans' || tbl === 'assignments' || tbl === 'indicators' || tbl === 'monitoring_observations') && !profile.canAccessM15Confidential) {
    whereClauses.push("COALESCE(module, '') != 'M15'");
  }
  if (tbl === 'budget_allocations' && !profile.canAccessM15Confidential) {
    whereClauses.push("(plan_id IS NULL OR plan_id NOT IN (SELECT id FROM plans WHERE module = 'M15'))");
  }
  if (tbl === 'corrective_actions' && !profile.canAccessM15Confidential) {
    whereClauses.push(
      `linked_entity_type != 'M15_CASE' AND LOWER(COALESCE(linked_entity_id, '')) NOT LIKE '%m15%' AND COALESCE(linked_entity_id, '') NOT IN (
        SELECT id FROM implementation_records WHERE module = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'
        UNION SELECT id FROM plans WHERE module = 'M15'
        UNION SELECT id FROM documents WHERE module = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'
        UNION SELECT id FROM reports WHERE module_scope = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'
      )`
    );
  }
  if (tbl === 'approvals') {
    if (!profile.canAccessM15Confidential) {
      whereClauses.push(
        `UPPER(entity_type) != 'M15_CASE' AND LOWER(COALESCE(entity_id, '')) NOT LIKE '%m15%' AND entity_id NOT IN (
          SELECT id FROM implementation_records WHERE module = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'
          UNION SELECT id FROM plans WHERE module = 'M15'
          UNION SELECT id FROM assignments WHERE module = 'M15'
          UNION SELECT id FROM indicators WHERE module = 'M15'
          UNION SELECT id FROM documents WHERE module = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'
          UNION SELECT id FROM reports WHERE module_scope = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'
        )`
      );
    }
    if (!profile.canAccessHrPii) {
      whereClauses.push(
        `LOWER(COALESCE(entity_id, '')) NOT LIKE '%-hr-%' AND entity_id NOT IN (
          SELECT id FROM implementation_records WHERE confidentiality = 'CONFIDENTIAL_HR'
          UNION SELECT id FROM documents WHERE confidentiality = 'CONFIDENTIAL_HR'
          UNION SELECT id FROM reports WHERE confidentiality = 'CONFIDENTIAL_HR'
        )`
      );
    }
  }
  if ((tbl === 'documents' || tbl === 'reports' || tbl === 'standardized_reports' || tbl === 'o4_reports') && !profile.canAccessM15Confidential) {
    whereClauses.push("confidentiality != 'CONFIDENTIAL_M15'");
    if (tbl === 'reports' || tbl === 'standardized_reports' || tbl === 'o4_reports') {
      whereClauses.push("COALESCE(module_scope, '') != 'M15'");
    } else if (tbl === 'documents') {
      whereClauses.push("COALESCE(module, '') != 'M15'");
    }
  }
  if ((tbl === 'documents' || tbl === 'reports' || tbl === 'standardized_reports' || tbl === 'o4_reports') && !profile.canAccessHrPii) {
    whereClauses.push("confidentiality != 'CONFIDENTIAL_HR'");
  }
  if (tbl === 'document_distributions') {
    if (!profile.canAccessM15Confidential) {
      whereClauses.push("doc_confidentiality != 'CONFIDENTIAL_M15'");
    }
    if (!profile.canAccessHrPii) {
      whereClauses.push("doc_confidentiality != 'CONFIDENTIAL_HR'");
    }
  }
  if (tbl === 'document_versions') {
    if (!profile.canAccessM15Confidential) {
      whereClauses.push("doc_id IN (SELECT id FROM documents WHERE confidentiality != 'CONFIDENTIAL_M15' AND module != 'M15')");
    }
    if (!profile.canAccessHrPii) {
      whereClauses.push("doc_id IN (SELECT id FROM documents WHERE confidentiality != 'CONFIDENTIAL_HR')");
    }
  }
  if (tbl === 'report_templates' || tbl === 'o4_templates') {
    if (!profile.canAccessM15Confidential) {
      whereClauses.push("default_confidentiality != 'CONFIDENTIAL_M15'");
    }
    if (!profile.canAccessHrPii) {
      whereClauses.push("default_confidentiality != 'CONFIDENTIAL_HR'");
    }
  }

  // Enforce geographic location_id filtering for scoped tables & custom tables carrying location columns
  const locColName = sqliteCols.has('location_id')
    ? 'location_id'
    : sqliteCols.has('locationId')
      ? 'locationId'
      : null;
  if (locColName && (SCOPED_CORE_TABLES_WITH_LOCATION_ID.has(tbl) || !def.isSystem)) {
    const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
    if (enforceStrictLocationScope && actor.roleCode !== 'ADMIN' && actor.scopeType !== 'INSTITUTION') {
      const allowedIds = locations
        .filter((loc) => isWithinUserScope(actor, loc.id, locations, true))
        .map((loc) => loc.id);
      if (allowedIds.length === 0) {
        whereClauses.push('1 = 0');
      } else {
        whereClauses.push(`"${locColName}" IN (${allowedIds.map(() => '?').join(', ')})`);
        for (const id of allowedIds) params.push(id);
      }
    }
  }

  if (opts.search && opts.search.trim().length > 0) {
    const searchCols = def.searchableColumns.filter((c) => sqliteCols.has(c));
    if (searchCols.length > 0) {
      const pattern = `%${opts.search.trim()}%`;
      whereClauses.push(`(${searchCols.map((c) => `CAST("${c}" AS TEXT) LIKE ?`).join(' OR ')})`);
      for (const _ of searchCols) params.push(pattern);
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM "${physicalTbl}" ${whereSql}`)
    .get(...params) as { cnt: number };

  const rawRows = db
    .prepare(`SELECT * FROM "${physicalTbl}" ${whereSql} ORDER BY "${requestedSort}" ${dir} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as Array<Record<string, unknown>>;

  const rows =
    tbl === 'users'
      ? rawRows.map((r) => {
          const sanitized = { ...r };
          delete sanitized.passcode_hash;
          delete sanitized.passcode_salt;
          return sanitized;
        })
      : rawRows;

  return { rows, total: totalRow.cnt };
}

export function saveCustomTableRecordServer(
  db: DatabaseSync,
  actor: UserAccount,
  tableName: string,
  payload: Record<string, unknown>,
  isNew: boolean
): Record<string, unknown> {
  if (!actor.active || isReadOnlyAccount(actor)) {
    throw new AppError(403, 'FORBIDDEN', 'Read-only or inactive operator cannot create or edit table records.');
  }
  const struct = getTableStructureServer(db, actor, tableName);
  const def = struct.definition;
  if (def.readOnlyData || def.isSystem) {
    throw new AppError(403, 'PROTECTED_TABLE', `Direct SQLite write on "${def.tableName}" must use its authorized domain service.`);
  }
  if (isNew && !def.allowAddRecord) {
    throw new AppError(403, 'FORBIDDEN', `Adding records to "${def.tableName}" is disabled.`);
  }
  if (!isNew && !def.allowEditRecord) {
    throw new AppError(403, 'FORBIDDEN', `Editing records in "${def.tableName}" is disabled.`);
  }

  const now = Date.now();
  const id = String(payload.id || `row-${now}-${crypto.randomBytes(3).toString('hex')}`);
  const editableCols = def.columns.filter((c) => !c.isPrimaryKey && !c.isSystem);
  const colNames = ['id', ...editableCols.map((c) => c.columnName), 'status', 'created_at', 'updated_at'];

  const sanitizedValues: Array<string | number | null> = [];
  for (const col of editableCols) {
    let raw = payload[col.columnName];
    if ((raw === undefined || raw === null || raw === '') && col.defaultValue !== undefined && col.defaultValue !== null && col.defaultValue !== '') {
      raw = col.defaultValue;
    }
    const isEmpty = raw === undefined || raw === null || String(raw).trim() === '';
    if (!col.nullable && isEmpty) {
      throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" (${col.columnName}) is required.`);
    }
    if (isEmpty) {
      sanitizedValues.push(null);
      continue;
    }

    if (col.columnName === 'location_id' || col.columnName === 'locationId') {
      assertLocationScope(db, actor, String(raw));
    }

    if (
      col.dataType === 'INTEGER' ||
      col.dataType === 'REAL' ||
      col.dataType === 'CURRENCY_ETB' ||
      col.dataType === 'PERCENTAGE'
    ) {
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" must be a valid number.`);
      }
      if (col.dataType === 'INTEGER' && !Number.isInteger(num)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" must be an integer.`);
      }
      if (typeof col.min === 'number' && num < col.min) {
        throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" must be >= ${col.min}.`);
      }
      if (typeof col.max === 'number' && num > col.max) {
        throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" must be <= ${col.max}.`);
      }
      sanitizedValues.push(num);
      continue;
    }

    if (col.dataType === 'BOOLEAN') {
      const boolNum = raw === true || raw === 1 || String(raw).toLowerCase() === 'true' || String(raw) === '1' ? 1 : 0;
      sanitizedValues.push(boolNum);
      continue;
    }

    const strVal = String(raw);
    if (col.dataType === 'SELECT' && col.options && col.options.length > 0 && !col.options.includes(strVal)) {
      throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" value must be one of: ${col.options.join(', ')}.`);
    }
    if (typeof col.maxLength === 'number' && strVal.length > col.maxLength) {
      throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" exceeds maximum length (${col.maxLength}).`);
    }
    if (col.validationRegex) {
      const pattern = String(col.validationRegex);
      const hasNestedQuantifier =
        /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*?]|\{\d+,?\d*\})/.test(pattern) ||
        /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,?\d*\})/.test(pattern);
      if (pattern.length > 200 || hasNestedQuantifier) {
        throw new AppError(400, 'VALIDATION_ERROR', `Column "${col.displayName}" has an unsafe or overly complex validation pattern.`);
      }
      let rx: RegExp;
      try {
        rx = new RegExp(pattern);
      } catch {
        throw new AppError(400, 'VALIDATION_ERROR', `Column "${col.displayName}" has an invalid regular expression.`);
      }
      if (!rx.test(strVal)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Field "${col.displayName}" does not match required format.`);
      }
    }
    if (col.isUnique) {
      const dup = db
        .prepare(`SELECT id FROM "${def.tableName}" WHERE "${col.columnName}" = ? AND id != ? LIMIT 1`)
        .get(strVal, id);
      if (dup) {
        throw new AppError(409, 'CONFLICT', `Duplicate value for unique column "${col.displayName}".`);
      }
    }
    sanitizedValues.push(strVal);
  }

  const fallbackLoc = payload.locationId ?? payload.location_id;
  if (typeof fallbackLoc === 'string' && fallbackLoc.trim()) {
    assertLocationScope(db, actor, fallbackLoc.trim());
  }

  runInTransaction(db, () => {
    const placeholders = colNames.map(() => '?').join(', ');
    const values: Array<string | number | null> = [
      id,
      ...sanitizedValues,
      'ACTIVE',
      now,
      now,
    ];
    const updates = editableCols.map((c) => `"${c.columnName}" = excluded."${c.columnName}"`).join(', ');
    db.prepare(
      `INSERT INTO "${def.tableName}" (${colNames.map((n) => `"${n}"`).join(', ')})
       VALUES (${placeholders})
       ON CONFLICT(id) DO UPDATE SET ${updates ? `${updates}, ` : ''}updated_at = excluded.updated_at`
    ).run(...values);

    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: isNew ? 'TABLE_RECORD_CREATE' : 'TABLE_RECORD_UPDATE',
      entityType: 'TABLE_RECORD',
      entityId: id,
      confidentiality: def.confidentiality,
      summary: `${isNew ? 'Inserted' : 'Updated'} record ${id} in dynamic SQLite table ${def.tableName}.`,
    });
    bumpServerRevision(db);
  });

  return db.prepare(`SELECT * FROM "${def.tableName}" WHERE id = ?`).get(id) as Record<string, unknown>;
}

export function archiveCustomTableRecordServer(
  db: DatabaseSync,
  actor: UserAccount,
  tableName: string,
  rowId: string,
  reason = 'Archived via Table Management Centre'
): { archived: boolean; id: string } {
  if (!actor.active || isReadOnlyAccount(actor)) {
    throw new AppError(403, 'FORBIDDEN', 'Read-only or inactive operator cannot archive table records.');
  }
  const struct = getTableStructureServer(db, actor, tableName);
  const def = struct.definition;
  if (def.readOnlyData || def.isSystem || !def.allowArchiveRecord) {
    throw new AppError(403, 'PROTECTED_TABLE', `Records in "${def.tableName}" cannot be archived directly via this endpoint.`);
  }
  const existing = db.prepare(`SELECT * FROM "${def.tableName}" WHERE id = ?`).get(rowId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) throw new AppError(404, 'NOT_FOUND', `Record "${rowId}" not found.`);

  const rowLoc = existing.location_id ?? existing.locationId;
  if (typeof rowLoc === 'string' && rowLoc.trim()) {
    assertLocationScope(db, actor, rowLoc.trim());
  }

  runInTransaction(db, () => {
    db.prepare(`UPDATE "${def.tableName}" SET status = 'ARCHIVED', updated_at = ? WHERE id = ?`).run(Date.now(), rowId);
    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: 'TABLE_RECORD_ARCHIVE',
      entityType: 'TABLE_RECORD',
      entityId: rowId,
      confidentiality: def.confidentiality,
      summary: `Archived record ${rowId} in ${def.tableName}. Reason: ${reason}`,
    });
    bumpServerRevision(db);
  });

  return { archived: true, id: rowId };
}

export function rollbackTableMigrationServer(
  db: DatabaseSync,
  actor: UserAccount,
  migrationId: string
): { rolledBackMigrationId: string; rollbackRecord: TableSchemaMigrationRecord } {
  assertAdmin(actor);
  const row = db
    .prepare('SELECT * FROM table_schema_migrations WHERE id = ?')
    .get(migrationId) as Record<string, unknown> | undefined;
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Migration record not found.');
  const mig = hydrateMigrationRow(row);
  if (!mig.reversible || mig.rolledBack) {
    throw new AppError(409, 'NOT_REVERSIBLE', 'Migration is already rolled back or irreversible.');
  }

  const now = Date.now();
  const beforeTable = JSON.parse(mig.beforeSnapshotJson) as TableDefinition | null;
  let rollbackSql = '';

  runInTransaction(db, () => {
    if (mig.action === 'CREATE_TABLE' || !beforeTable) {
      const tableExists = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(mig.tableName);
      if (tableExists) {
        const cnt = (db.prepare(`SELECT COUNT(*) AS cnt FROM "${mig.tableName}"`).get() as { cnt: number }).cnt;
        if (cnt > 0) {
          throw new AppError(409, 'NON_EMPTY_TABLE', `Cannot roll back CREATE_TABLE on "${mig.tableName}" because ${cnt} record(s) exist.`);
        }
      }
      rollbackSql = `DROP TABLE IF EXISTS "${mig.tableName}"`;
      db.exec(rollbackSql);
      db.prepare('DELETE FROM table_registry WHERE id = ?').run(mig.tableId);
    } else if (mig.action === 'RENAME_TABLE' && beforeTable.tableName !== mig.tableName) {
      rollbackSql = `ALTER TABLE "${mig.tableName}" RENAME TO "${beforeTable.tableName}"`;
      db.exec(rollbackSql);
      db.prepare(
        'UPDATE table_registry SET table_name = ?, display_name = ?, schema_version = schema_version + 1, updated_at = ? WHERE id = ?'
      ).run(beforeTable.tableName, beforeTable.displayName, now, mig.tableId);
    } else if (mig.action === 'ADD_COLUMN' && beforeTable) {
      const afterTable = JSON.parse(mig.afterSnapshotJson) as TableDefinition;
      const addedCol = afterTable.columns.find((c) => !beforeTable.columns.some((bc) => bc.columnName === c.columnName));
      if (addedCol) {
        rollbackSql = `ALTER TABLE "${mig.tableName}" DROP COLUMN "${addedCol.columnName}"`;
        db.exec(rollbackSql);
        db.prepare('DELETE FROM column_registry WHERE table_name = ? AND column_name = ?').run(mig.tableName, addedCol.columnName);
        db.prepare('UPDATE table_registry SET searchable_columns_json = ?, schema_version = schema_version + 1, updated_at = ? WHERE id = ?').run(
          JSON.stringify(beforeTable.searchableColumns),
          now,
          mig.tableId
        );
      }
    } else if (mig.action === 'RENAME_COLUMN' && beforeTable) {
      const afterTable = JSON.parse(mig.afterSnapshotJson) as TableDefinition;
      const renamedCol = afterTable.columns.find((c) => c.previousColumnName && beforeTable.columns.some((bc) => bc.columnName === c.previousColumnName));
      if (renamedCol && renamedCol.previousColumnName) {
        rollbackSql = `ALTER TABLE "${mig.tableName}" RENAME COLUMN "${renamedCol.columnName}" TO "${renamedCol.previousColumnName}"`;
        db.exec(rollbackSql);
        db.prepare('UPDATE column_registry SET column_name = ?, previous_column_name = NULL WHERE table_name = ? AND column_name = ?').run(
          renamedCol.previousColumnName,
          mig.tableName,
          renamedCol.columnName
        );
        db.prepare('UPDATE table_registry SET searchable_columns_json = ?, schema_version = schema_version + 1, updated_at = ? WHERE id = ?').run(
          JSON.stringify(beforeTable.searchableColumns),
          now,
          mig.tableId
        );
      }
    }

    const checks = runIntegrityChecks(db);
    const rbId = `tblmig-rb-${now}-${crypto.randomBytes(3).toString('hex')}`;
    const summary = `Rolled back migration ${mig.id} (${mig.action}) on ${mig.tableName}.`;

    db.prepare('UPDATE table_schema_migrations SET rolled_back = 1, rolled_back_at = ? WHERE id = ?').run(now, mig.id);
    db.prepare(
      `INSERT INTO table_schema_migrations (
        id, table_id, table_name, action, summary, sql_statements_json,
        before_snapshot_json, after_snapshot_json, integrity_check_result,
        foreign_key_check_count, reversible, rolled_back, actor_user_id,
        actor_name, actor_role, executed_at
      ) VALUES (?, ?, ?, 'ROLLBACK_MIGRATION', ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
    ).run(
      rbId,
      mig.tableId,
      beforeTable?.tableName || mig.tableName,
      summary,
      JSON.stringify([rollbackSql || `-- Rollback ${mig.id}`]),
      mig.afterSnapshotJson,
      mig.beforeSnapshotJson,
      checks.integrity,
      checks.fkErrors,
      actor.id,
      actor.name,
      actor.roleCode,
      now
    );

    appendAuditEvent(db, {
      userId: actor.id,
      userName: actor.name,
      roleCode: actor.roleCode,
      action: 'TABLE_MIGRATION_ROLLBACK',
      entityType: 'TABLE_SCHEMA',
      entityId: mig.tableId,
      confidentiality: beforeTable?.confidentiality || 'PUBLIC_INTERNAL',
      summary,
    });
    bumpServerRevision(db);
  });

  const latest = db
    .prepare('SELECT * FROM table_schema_migrations WHERE table_id = ? ORDER BY executed_at DESC LIMIT 1')
    .get(mig.tableId) as Record<string, unknown>;
  return {
    rolledBackMigrationId: mig.id,
    rollbackRecord: hydrateMigrationRow(latest),
  };
}

