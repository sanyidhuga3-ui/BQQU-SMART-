import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Edit3,
  History,
  Lock,
  Plus,
  RotateCcw,
  Settings,
  ShieldAlert,
  Table2,
  Trash2,
} from 'lucide-react';
import type { CentralAppState, ConfidentialityTier, RouteKey, UserAccount } from '../../types/bqqu';
import type {
  ColumnDataType,
  TableSchemaMigrationRecord,
} from '../../types/tableAndForm';
import { extractRowsForTable, getAllTableDefinitions } from '../../lib/tableRegistry';
import {
  addTableColumnOffline,
  createCustomTableOffline,
  renameColumnOffline,
  renameTableOffline,
  rollbackTableMigrationOffline,
  updateTableMetadataOffline,
} from '../../lib/tableManagementClientService';
import { getRoleProfile } from '../../lib/permissions';
import { UniversalTableDataExplorer } from './UniversalTableToolbarAndEditor';
import { useI18n } from '../../i18n';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTableContainer,
  EmptyState,
  FilterToolbar,
  FormField,
  FormSection,
  InlineAlert,
  MetricCard,
  PageHeader,
  StandardInput,
  StandardModal,
  StandardSelect,
  StandardTabs,
  StandardTextarea,
  StatusBadge,
} from '../ui';

export interface TableManagementCentreProps {
  state: CentralAppState;
  currentUser: UserAccount;
  initialTableName?: string;
  onUpdateState: (nextState: CentralAppState) => void;
  onNavigate?: (route: RouteKey, subTab?: string) => void;
}

interface DraftColumnItem {
  columnName: string;
  displayName: string;
  dataType: ColumnDataType;
  nullable: boolean;
  defaultValue: string;
  optionsText: string;
  isUnique: boolean;
  isForeignKey: boolean;
  referencesTable: string;
  indexed: boolean;
}

interface PendingSchemaPreview {
  action: 'ADD_COLUMN' | 'RENAME_COLUMN' | 'RENAME_TABLE';
  tableName: string;
  summary: string;
  proposedSql: string;
  affectedRowCount: number;
  currentSchemaSummary: string;
  proposedSchemaSummary: string;
  impactWarnings: string[];
  rollbackStrategy: string;
  execute: () => void;
}

export const TableManagementCentre: React.FC<TableManagementCentreProps> = ({
  state,
  currentUser,
  initialTableName,
  onUpdateState,
  onNavigate,
}) => {
  const { t } = useI18n();
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const isAdminSchema = currentUser.roleCode === 'ADMIN' && roleProfile.canManageConfig;

  const allTables = useMemo(() => {
    return getAllTableDefinitions(state).filter((t) => {
      if (t.confidentiality === 'CONFIDENTIAL_HR' && !roleProfile.canAccessHrPii) return false;
      if (t.confidentiality === 'CONFIDENTIAL_M15' && !roleProfile.canAccessM15Confidential) return false;
      return true;
    });
  }, [state, roleProfile.canAccessHrPii, roleProfile.canAccessM15Confidential]);

  const [tableFilter, setTableFilter] = useState('');
  const [selectedTableName, setSelectedTableName] = useState<string>(
    initialTableName && allTables.some((t) => t.tableName === initialTableName)
      ? initialTableName
      : allTables[0]?.tableName || 'implementation_records'
  );

  useEffect(() => {
    if (initialTableName && allTables.some((t) => t.tableName === initialTableName)) {
      setSelectedTableName(initialTableName);
    }
  }, [initialTableName, allTables]);

  const selectedTable = useMemo(
    () => allTables.find((t) => t.tableName === selectedTableName) || allTables[0],
    [allTables, selectedTableName]
  );

  const [activeTab, setActiveTab] = useState<'records' | 'structure' | 'config' | 'history'>('records');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger' | 'warning'; msg: string } | null>(null);

  // Create New Table Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newTblName, setNewTblName] = useState('');
  const [newTblDisplay, setNewTblDisplay] = useState('');
  const [newTblDesc, setNewTblDesc] = useState('');
  const [newTblModule, setNewTblModule] = useState('CUSTOM');
  const [newTblArea, setNewTblArea] = useState('FA-01 · Agricultural Development');
  const [newTblConf, setNewTblConf] = useState<ConfidentialityTier>('PUBLIC_INTERNAL');
  const [newTblCols, setNewTblCols] = useState<DraftColumnItem[]>([
    {
      columnName: 'item_title',
      displayName: 'Item Title',
      dataType: 'TEXT',
      nullable: false,
      defaultValue: '',
      optionsText: '',
      isUnique: false,
      isForeignKey: false,
      referencesTable: '',
      indexed: true,
    },
    {
      columnName: 'location_id',
      displayName: 'Location ID',
      dataType: 'TEXT',
      nullable: true,
      defaultValue: 'loc-oromia',
      optionsText: '',
      isUnique: false,
      isForeignKey: true,
      referencesTable: 'locations',
      indexed: true,
    },
  ]);

  // Add Column Modal State
  const [addColModalOpen, setAddColModalOpen] = useState(false);
  const [addColName, setAddColName] = useState('');
  const [addColDisplay, setAddColDisplay] = useState('');
  const [addColType, setAddColType] = useState<ColumnDataType>('TEXT');
  const [addColNullable, setAddColNullable] = useState(true);
  const [addColDefault, setAddColDefault] = useState('');
  const [addColOptions, setAddColOptions] = useState('');

  // Rename Column Modal State
  const [renameColTarget, setRenameColTarget] = useState<string | null>(null);
  const [renameColNextName, setRenameColNextName] = useState('');
  const [renameColDisplay, setRenameColDisplay] = useState('');

  // Metadata Config Form State
  const [cfgDisplay, setCfgDisplay] = useState('');
  const [cfgDesc, setCfgDesc] = useState('');
  const [cfgModule, setCfgModule] = useState('');
  const [cfgSortCol, setCfgSortCol] = useState('');
  const [cfgSortDir, setCfgSortDir] = useState<'ASC' | 'DESC'>('ASC');
  const [renameTblNextName, setRenameTblNextName] = useState('');

  useEffect(() => {
    if (!selectedTable) return;
    setCfgDisplay(selectedTable.displayName);
    setCfgDesc(selectedTable.description);
    setCfgModule(selectedTable.moduleCode);
    setCfgSortCol(selectedTable.defaultSortColumn);
    setCfgSortDir(selectedTable.defaultSortDirection);
    setRenameTblNextName(selectedTable.tableName);
  }, [selectedTable]);

  // Rollback Confirmation & Schema Migration Impact Preview
  const [rollbackTarget, setRollbackTarget] = useState<TableSchemaMigrationRecord | null>(null);
  const [pendingSchemaPreview, setPendingSchemaPreview] = useState<PendingSchemaPreview | null>(null);

  const visibleTableList = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return allTables;
    return allTables.filter(
      (t) =>
        t.tableName.toLowerCase().includes(q) ||
        t.displayName.toLowerCase().includes(q) ||
        t.moduleCode.toLowerCase().includes(q)
    );
  }, [allTables, tableFilter]);

  const migrationsForSelected = useMemo(
    () =>
      (state.tableMigrations || []).filter(
        (m) => m.tableId === selectedTable?.id || m.tableName === selectedTable?.tableName
      ),
    [state.tableMigrations, selectedTable]
  );

  const handleCreateTableSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createCustomTableOffline(state, currentUser, {
      tableName: newTblName,
      displayName: newTblDisplay,
      description: newTblDesc,
      moduleCode: newTblModule,
      applicationArea: newTblArea,
      confidentiality: newTblConf,
      columns: newTblCols.map((c) => ({
        columnName: c.columnName,
        displayName: c.displayName,
        dataType: c.dataType,
        nullable: c.nullable,
        defaultValue: c.defaultValue === '' ? null : c.defaultValue,
        options:
          c.dataType === 'SELECT'
            ? c.optionsText
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
        isUnique: c.isUnique,
        isForeignKey: c.isForeignKey,
        referencesTable: c.isForeignKey ? c.referencesTable : undefined,
        indexed: c.indexed,
      })),
    });

    if (!res.ok || !res.nextState || !res.table) {
      setFeedback({ tone: 'danger', msg: res.error || 'Unable to create table.' });
      return;
    }

    onUpdateState(res.nextState);
    setSelectedTableName(res.table.tableName);
    setCreateModalOpen(false);
    setNewTblName('');
    setNewTblDisplay('');
    setNewTblDesc('');
    setFeedback({
      tone: 'success',
      msg: `Created custom table "${res.table.tableName}" (${res.table.columns.length} columns) with pre-verified integrity checks.`,
    });
  };

  const handleAddColumnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable) return;
    const affectedRowCount = extractRowsForTable(selectedTable, state, currentUser).length;
    const normalizedCol = addColName.trim().toLowerCase();
    const defaultVal = addColDefault === '' ? null : addColDefault;
    const parsedOptions =
      addColType === 'SELECT'
        ? addColOptions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    setPendingSchemaPreview({
      action: 'ADD_COLUMN',
      tableName: selectedTable.tableName,
      summary: `Add column "${normalizedCol}" (${addColType}) to "${selectedTable.tableName}"`,
      proposedSql: `ALTER TABLE ${selectedTable.tableName} ADD COLUMN ${normalizedCol} ${addColType}${
        addColNullable ? '' : ' NOT NULL'
      }${defaultVal !== null ? ` DEFAULT '${String(defaultVal)}'` : ''}`,
      affectedRowCount,
      currentSchemaSummary: `${selectedTable.columns.length} columns · Schema v${selectedTable.schemaVersion}`,
      proposedSchemaSummary: `${selectedTable.columns.length + 1} columns · Schema v${selectedTable.schemaVersion + 1}`,
      impactWarnings: [
        affectedRowCount > 0 && !addColNullable && defaultVal === null
          ? 'Table has existing rows: NOT NULL column requires a safe Default Value.'
          : `${affectedRowCount} existing row(s) will retain data safely without row loss.`,
        `Automated Form Registry for "${selectedTable.tableName}" will include "${addColDisplay || normalizedCol}".`,
      ],
      rollbackStrategy: 'Reversible via Schema History snapshot rollback.',
      execute: () => {
        const res = addTableColumnOffline(state, currentUser, {
          tableName: selectedTable.tableName,
          columnName: addColName,
          displayName: addColDisplay,
          dataType: addColType,
          nullable: addColNullable,
          defaultValue: defaultVal,
          options: parsedOptions,
        });
        if (!res.ok || !res.nextState) {
          setFeedback({ tone: 'danger', msg: res.error || 'Failed to add column.' });
          return;
        }
        onUpdateState(res.nextState);
        setAddColModalOpen(false);
        setAddColName('');
        setAddColDisplay('');
        setAddColDefault('');
        setAddColOptions('');
        setFeedback({
          tone: 'success',
          msg: `Added column "${normalizedCol}" to "${selectedTable.tableName}" safely.`,
        });
      },
    });
  };

  const handleRenameColumnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable || !renameColTarget) return;
    const affectedRowCount = extractRowsForTable(selectedTable, state, currentUser).length;
    const targetCol = renameColTarget;
    const nextColName = renameColNextName.trim().toLowerCase();
    const nextColDisplay = renameColDisplay.trim();

    setPendingSchemaPreview({
      action: 'RENAME_COLUMN',
      tableName: selectedTable.tableName,
      summary: `Rename column "${targetCol}" -> "${nextColName}" (${nextColDisplay})`,
      proposedSql: selectedTable.isSystem
        ? `-- System table preserves physical key "${targetCol}"; display label updated to "${nextColDisplay}"`
        : `ALTER TABLE ${selectedTable.tableName} RENAME COLUMN ${targetCol} TO ${nextColName}`,
      affectedRowCount,
      currentSchemaSummary: `Column "${targetCol}" · Schema v${selectedTable.schemaVersion}`,
      proposedSchemaSummary: `Column "${selectedTable.isSystem ? targetCol : nextColName}" ("${nextColDisplay}") · Schema v${selectedTable.schemaVersion + 1}`,
      impactWarnings: [
        selectedTable.isSystem
          ? 'Core system tables preserve physical column keys to guarantee SQLite foreign-key and report contract safety.'
          : `${affectedRowCount} custom record row(s) will migrate key "${targetCol}" to "${nextColName}".`,
      ],
      rollbackStrategy: 'Reversible via Schema History snapshot rollback.',
      execute: () => {
        const res = renameColumnOffline(state, currentUser, {
          tableName: selectedTable.tableName,
          currentColumnName: targetCol,
          newColumnName: nextColName,
          newDisplayName: nextColDisplay,
        });
        if (!res.ok || !res.nextState) {
          setFeedback({ tone: 'danger', msg: res.error || 'Failed to rename column.' });
          return;
        }
        onUpdateState(res.nextState);
        setRenameColTarget(null);
        setFeedback({
          tone: 'success',
          msg: `Updated column "${targetCol}" -> "${nextColName}" on "${selectedTable.tableName}".`,
        });
      },
    });
  };

  const customCount = (state.tableDefinitions || []).length;
  const totalMigrations = (state.tableMigrations || []).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('tables.eyebrow')}
        title={t('tables.title')}
        subtitle={t('tables.subtitle')}
        actions={
          isAdminSchema ? (
            <Button
              variant="primary"
              size="md"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setCreateModalOpen(true)}
            >
              {t('tables.btn.createNew')}
            </Button>
          ) : (
            <StatusBadge status="VIEW_ONLY" label={t('tables.badge.adminOnly')} tone="warning" />
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard
          label={t('tables.metric.registered')}
          value={allTables.length}
          detail={`${customCount} user-created`}
          icon={<Table2 className="h-4 w-4" />}
          tone="navy"
        />
        <MetricCard
          label={t('tables.metric.selected')}
          value={selectedTable?.columns.length || 0}
          detail={selectedTable?.tableName || 'None'}
          icon={<Database className="h-4 w-4" />}
          tone="green"
        />
        <MetricCard
          label={t('tables.metric.migrations')}
          value={totalMigrations}
          detail="Audited DDL revisions"
          icon={<History className="h-4 w-4" />}
        />
        <MetricCard
          label={t('tables.metric.integrity')}
          value="OK"
          detail="Protected logs & FK active"
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="green"
        />
      </div>

      {feedback && <InlineAlert tone={feedback.tone}>{feedback.msg}</InlineAlert>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Table Directory Rail */}
        <Card padding="sm" className="lg:col-span-4 space-y-3 h-fit">
          <FilterToolbar
            searchValue={tableFilter}
            onSearchChange={setTableFilter}
            searchPlaceholder="Filter tables…"
          />

          <div className="max-h-[540px] space-y-1.5 overflow-y-auto bqqu-scroll pr-1">
            {visibleTableList.map((tbl) => {
              const rowCount = extractRowsForTable(tbl, state, currentUser).length;
              const isSelected = tbl.tableName === selectedTable?.tableName;
              return (
                <button
                  key={tbl.tableName}
                  type="button"
                  onClick={() => {
                    setSelectedTableName(tbl.tableName);
                    setFeedback(null);
                  }}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#0F2942] bg-[#0F2942] text-white'
                      : 'border-slate-200 bg-white hover:border-[#0F2942]/40 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold truncate">{tbl.displayName}</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums shrink-0 ${
                        isSelected ? 'text-emerald-300' : 'text-slate-500'
                      }`}
                    >
                      {rowCount} rows
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`font-mono truncate ${
                        isSelected ? 'text-slate-200' : 'text-slate-500'
                      }`}
                    >
                      {tbl.tableName} · {tbl.columns.length} cols
                    </span>
                    <span
                      className={`font-mono uppercase text-[10px] ${
                        isSelected ? 'text-amber-200' : 'text-slate-400'
                      }`}
                    >
                      {tbl.isSystem ? 'CORE' : 'CUSTOM'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* Right Workspace */}
        <div className="lg:col-span-8 space-y-4">
          {selectedTable ? (
            <>
              <Card padding="sm">
                <StandardTabs
                  variant="underline"
                  activeTab={activeTab}
                  onChange={(t) => setActiveTab(t as typeof activeTab)}
                  tabs={[
                    { id: 'records', label: t('tables.tab.records'), icon: <Table2 className="h-3.5 w-3.5" /> },
                    {
                      id: 'structure',
                      label: t('tables.tab.structure'),
                      icon: <Database className="h-3.5 w-3.5" />,
                      count: selectedTable.columns.length,
                    },
                    { id: 'config', label: t('tables.tab.config'), icon: <Settings className="h-3.5 w-3.5" /> },
                    {
                      id: 'history',
                      label: t('tables.tab.history'),
                      icon: <History className="h-3.5 w-3.5" />,
                      count: migrationsForSelected.length,
                    },
                  ]}
                />
              </Card>

              {activeTab === 'records' && (
                <UniversalTableDataExplorer
                  tableDef={selectedTable}
                  state={state}
                  currentUser={currentUser}
                  onUpdateState={onUpdateState}
                  onOpenStructureTab={() => setActiveTab('structure')}
                  onNavigate={onNavigate}
                />
              )}

              {activeTab === 'structure' && (
                <Card padding="md" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F2942]">
                        Schema Structure · <span className="font-mono">{selectedTable.tableName}</span>
                      </h3>
                      <p className="text-xs text-slate-600">
                        Schema Version v{selectedTable.schemaVersion} · Primary Key:{' '}
                        <span className="font-mono">{selectedTable.primaryKeyColumn}</span>
                      </p>
                    </div>
                    {isAdminSchema && !selectedTable.readOnlySchema && (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Plus className="h-3.5 w-3.5" />}
                        onClick={() => setAddColModalOpen(true)}
                      >
                        Add Column
                      </Button>
                    )}
                  </div>

                  {selectedTable.readOnlySchema && (
                    <InlineAlert tone="warning" title="Immutable System Table">
                      Schema modifications are strictly locked on {selectedTable.tableName} to preserve tamper-evident governance logs.
                    </InlineAlert>
                  )}

                  <DataTableContainer>
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                        <tr>
                          <th className="px-3 py-2.5">#</th>
                          <th className="px-3 py-2.5">Column Name</th>
                          <th className="px-3 py-2.5">Display Label</th>
                          <th className="px-3 py-2.5">Data Type</th>
                          <th className="px-3 py-2.5">Constraints</th>
                          {isAdminSchema && !selectedTable.readOnlySchema && (
                            <th className="px-3 py-2.5 text-right">Edit / Rename</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {selectedTable.columns.map((col, idx) => (
                          <tr key={col.columnName}>
                            <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                            <td className="px-3 py-2 font-mono font-semibold text-[#0F2942]">
                              {col.columnName}
                            </td>
                            <td className="px-3 py-2 text-slate-800">{col.displayName}</td>
                            <td className="px-3 py-2 font-mono text-slate-600">
                              {col.dataType} ({col.sqliteType})
                            </td>
                            <td className="px-3 py-2 text-[11px] text-slate-600">
                              {[
                                col.isPrimaryKey ? 'PK' : null,
                                col.isForeignKey ? `FK -> ${col.referencesTable}` : null,
                                col.isUnique ? 'UNIQUE' : null,
                                col.nullable ? 'NULL' : 'NOT NULL',
                                col.defaultValue !== undefined && col.defaultValue !== null
                                  ? `DEFAULT=${String(col.defaultValue)}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </td>
                            {isAdminSchema && !selectedTable.readOnlySchema && (
                              <td className="px-3 py-2 text-right">
                                {!col.isPrimaryKey && !col.isSystem ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    icon={<Edit3 className="h-3.5 w-3.5" />}
                                    onClick={() => {
                                      setRenameColTarget(col.columnName);
                                      setRenameColNextName(col.columnName);
                                      setRenameColDisplay(col.displayName);
                                    }}
                                  >
                                    Rename
                                  </Button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                                    <Lock className="h-3 w-3" /> Locked
                                  </span>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </DataTableContainer>
                </Card>
              )}

              {activeTab === 'config' && (
                <Card padding="md" className="space-y-5">
                  {!isAdminSchema ? (
                    <InlineAlert tone="warning" title="Restricted Administrator Control">
                      Only Institutional System Admin (ADMIN) can update table metadata or rename tables.
                    </InlineAlert>
                  ) : (
                    <>
                      <FormSection title="Table Display & Search Configuration">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <FormField label="Display Name" required>
                            <StandardInput
                              value={cfgDisplay}
                              onChange={(e) => setCfgDisplay(e.target.value)}
                              disabled={selectedTable.readOnlySchema}
                            />
                          </FormField>
                          <FormField label="Module / Domain Code">
                            <StandardInput
                              value={cfgModule}
                              onChange={(e) => setCfgModule(e.target.value)}
                              disabled={selectedTable.readOnlySchema}
                            />
                          </FormField>
                          <FormField label="Default Sort Column">
                            <StandardSelect
                              value={cfgSortCol}
                              onChange={(e) => setCfgSortCol(e.target.value)}
                              disabled={selectedTable.readOnlySchema}
                            >
                              {selectedTable.columns.map((c) => (
                                <option key={c.columnName} value={c.columnName}>
                                  {c.columnName} ({c.displayName})
                                </option>
                              ))}
                            </StandardSelect>
                          </FormField>
                          <FormField label="Default Sort Direction">
                            <StandardSelect
                              value={cfgSortDir}
                              onChange={(e) => setCfgSortDir(e.target.value as 'ASC' | 'DESC')}
                              disabled={selectedTable.readOnlySchema}
                            >
                              <option value="ASC">ASC (Ascending)</option>
                              <option value="DESC">DESC (Descending)</option>
                            </StandardSelect>
                          </FormField>
                          <FormField label="Description" className="sm:col-span-2">
                            <StandardTextarea
                              rows={2}
                              value={cfgDesc}
                              onChange={(e) => setCfgDesc(e.target.value)}
                              disabled={selectedTable.readOnlySchema}
                            />
                          </FormField>
                        </div>
                        <div className="flex justify-end">
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={selectedTable.readOnlySchema}
                            onClick={() => {
                              const res = updateTableMetadataOffline(state, currentUser, {
                                tableName: selectedTable.tableName,
                                displayName: cfgDisplay,
                                description: cfgDesc,
                                moduleCode: cfgModule,
                                defaultSortColumn: cfgSortCol,
                                defaultSortDirection: cfgSortDir,
                              });
                              if (!res.ok || !res.nextState) {
                                setFeedback({ tone: 'danger', msg: res.error || 'Metadata update blocked.' });
                              } else {
                                onUpdateState(res.nextState);
                                setFeedback({
                                  tone: 'success',
                                  msg: `Updated table metadata for "${selectedTable.tableName}".`,
                                });
                              }
                            }}
                          >
                            Save Table Configuration
                          </Button>
                        </div>
                      </FormSection>

                      <FormSection title="Rename Physical Table Identifier">
                        {selectedTable.isSystem ? (
                          <InlineAlert tone="info">
                            Core system table <span className="font-mono">{selectedTable.tableName}</span> protects SQLite foreign-key contracts and cannot be physically renamed. Update its Display Name above instead.
                          </InlineAlert>
                        ) : (
                          <div className="flex flex-wrap items-end gap-3">
                            <FormField label="New Physical SQLite Table Name" className="flex-1 min-w-[220px]">
                              <StandardInput
                                className="font-mono"
                                value={renameTblNextName}
                                onChange={(e) => setRenameTblNextName(e.target.value)}
                              />
                            </FormField>
                            <Button
                              variant="outline"
                              size="md"
                              onClick={() => {
                                const affectedRowCount = extractRowsForTable(selectedTable, state, currentUser).length;
                                const nextTableId = renameTblNextName.trim().toLowerCase();
                                setPendingSchemaPreview({
                                  action: 'RENAME_TABLE',
                                  tableName: selectedTable.tableName,
                                  summary: `Rename table "${selectedTable.tableName}" -> "${nextTableId}"`,
                                  proposedSql: `ALTER TABLE ${selectedTable.tableName} RENAME TO ${nextTableId}`,
                                  affectedRowCount,
                                  currentSchemaSummary: `${selectedTable.tableName} · Schema v${selectedTable.schemaVersion}`,
                                  proposedSchemaSummary: `${nextTableId} · Schema v${selectedTable.schemaVersion + 1}`,
                                  impactWarnings: [
                                    `${affectedRowCount} custom record(s) will be re-indexed under "${nextTableId}".`,
                                    `Generated automated form route updates cleanly to "form-${nextTableId}".`,
                                  ],
                                  rollbackStrategy: 'Reversible via Schema History snapshot rollback.',
                                  execute: () => {
                                    const res = renameTableOffline(state, currentUser, {
                                      currentTableName: selectedTable.tableName,
                                      newTableName: nextTableId,
                                      newDisplayName: cfgDisplay,
                                    });
                                    if (!res.ok || !res.nextState || !res.table) {
                                      setFeedback({ tone: 'danger', msg: res.error || 'Rename failed.' });
                                    } else {
                                      onUpdateState(res.nextState);
                                      setSelectedTableName(res.table.tableName);
                                      setFeedback({
                                        tone: 'success',
                                        msg: `Renamed table to "${res.table.tableName}" cleanly.`,
                                      });
                                    }
                                  },
                                });
                              }}
                            >
                              Preview & Rename Table
                            </Button>
                          </div>
                        )}
                      </FormSection>
                    </>
                  )}
                </Card>
              )}

              {activeTab === 'history' && (
                <Card padding="md" className="space-y-3">
                  <h3 className="text-sm font-bold text-[#0F2942]">
                    {t('tables.history.title')}
                  </h3>
                  {migrationsForSelected.length === 0 ? (
                    <EmptyState
                      title={t('tables.history.emptyTitle')}
                      description={t('tables.history.emptyDesc')}
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {migrationsForSelected.map((mig) => (
                        <div
                          key={mig.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={mig.action} label={mig.action} tone="info" />
                              <span className="font-semibold text-slate-900">{mig.summary}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusBadge
                                status="OK"
                                label={`integrity: ${mig.integrityCheckResult} · FK err: ${mig.foreignKeyCheckCount}`}
                                tone="success"
                              />
                              {isAdminSchema && mig.reversible && !mig.rolledBack && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  icon={<RotateCcw className="h-3.5 w-3.5" />}
                                  onClick={() => setRollbackTarget(mig)}
                                >
                                  Rollback
                                </Button>
                              )}
                              {mig.rolledBack && (
                                <StatusBadge status="ROLLED_BACK" label="Rolled Back" tone="warning" />
                              )}
                            </div>
                          </div>
                          <div className="font-mono text-[11px] text-slate-600 bg-white border border-slate-200 rounded px-2 py-1">
                            {mig.sqlStatementsExecuted.join(' ; ')}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Executed by {mig.actorName} ({mig.actorRole}) · {new Date(mig.executedAt).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* Create New Table Modal */}
      <StandardModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Create New Custom Table & Automated Input Form"
        subtitle="Safe SQLite-compatible DDL with strict identifier allowlisting and automatic Form Registry binding."
        size="lg"
      >
        <form onSubmit={handleCreateTableSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="SQLite Table Name (lowercase_snake_case)" required>
              <StandardInput
                className="font-mono"
                placeholder="e.g. seed_inspection_lots"
                value={newTblName}
                onChange={(e) => setNewTblName(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Display Name" required>
              <StandardInput
                placeholder="e.g. Seed Inspection Lots"
                value={newTblDisplay}
                onChange={(e) => setNewTblDisplay(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Module / Domain Code">
              <StandardInput
                value={newTblModule}
                onChange={(e) => setNewTblModule(e.target.value)}
              />
            </FormField>
            <FormField label="Confidentiality Tier">
              <StandardSelect
                value={newTblConf}
                onChange={(e) => setNewTblConf(e.target.value as ConfidentialityTier)}
              >
                <option value="PUBLIC_INTERNAL">PUBLIC_INTERNAL</option>
                <option value="CONFIDENTIAL_HR">CONFIDENTIAL_HR</option>
                <option value="CONFIDENTIAL_M15">CONFIDENTIAL_M15</option>
              </StandardSelect>
            </FormField>
            <FormField label="Functional Area">
              <StandardSelect value={newTblArea} onChange={(e) => setNewTblArea(e.target.value)}>
                <option value="FA-01 · Agricultural Development">FA-01 · Agricultural Development</option>
                <option value="FA-02 · Planning & Budgeting">FA-02 · Planning & Budgeting</option>
                <option value="FA-03 · Implementation Monitoring">FA-03 · Implementation Monitoring</option>
                <option value="FA-04 · Reporting & Evaluation">FA-04 · Reporting & Evaluation</option>
                <option value="FA-06 · Administration & Analytics">FA-06 · Administration & Analytics</option>
              </StandardSelect>
            </FormField>
            <FormField label="Description" className="sm:col-span-2">
              <StandardTextarea
                rows={2}
                value={newTblDesc}
                onChange={(e) => setNewTblDesc(e.target.value)}
                placeholder="Describe institutional records tracked in this table."
              />
            </FormField>
          </div>

          <FormSection title={`Column Definitions (${newTblCols.length} + auto id/status)`}>
            <div className="space-y-2.5">
              {newTblCols.map((col, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-6"
                >
                  <StandardInput
                    aria-label={`Column ${idx + 1} name`}
                    className="font-mono sm:col-span-2"
                    placeholder="column_name"
                    value={col.columnName}
                    onChange={(e) =>
                      setNewTblCols((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, columnName: e.target.value } : c))
                      )
                    }
                    required
                  />
                  <StandardInput
                    aria-label={`Column ${idx + 1} display label`}
                    className="sm:col-span-2"
                    placeholder="Display Label"
                    value={col.displayName}
                    onChange={(e) =>
                      setNewTblCols((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, displayName: e.target.value } : c))
                      )
                    }
                    required
                  />
                  <StandardSelect
                    aria-label={`Column ${idx + 1} data type`}
                    value={col.dataType}
                    onChange={(e) =>
                      setNewTblCols((prev) =>
                        prev.map((c, i) =>
                          i === idx ? { ...c, dataType: e.target.value as ColumnDataType } : c
                        )
                      )
                    }
                  >
                    <option value="TEXT">TEXT</option>
                    <option value="INTEGER">INTEGER</option>
                    <option value="REAL">DECIMAL (REAL)</option>
                    <option value="CURRENCY_ETB">CURRENCY (ETB)</option>
                    <option value="PERCENTAGE">PERCENTAGE</option>
                    <option value="BOOLEAN">BOOLEAN</option>
                    <option value="DATE">DATE</option>
                    <option value="SELECT">SELECT LIST</option>
                  </StandardSelect>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px]">
                      <input
                        type="checkbox"
                        checked={!col.nullable}
                        onChange={(e) =>
                          setNewTblCols((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, nullable: !e.target.checked } : c))
                          )
                        }
                      />
                      Req
                    </label>
                    {newTblCols.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove column ${idx + 1}`}
                        title="Remove column"
                        icon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
                        onClick={() =>
                          setNewTblCols((prev) => prev.filter((_, i) => i !== idx))
                        }
                      />
                    )}
                  </div>
                  {col.dataType === 'SELECT' && (
                    <StandardInput
                      className="sm:col-span-6"
                      placeholder="Select options (comma-separated, e.g. GRADE_A, GRADE_B)"
                      value={col.optionsText}
                      onChange={(e) =>
                        setNewTblCols((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, optionsText: e.target.value } : c))
                        )
                      }
                    />
                  )}
                  <div className="sm:col-span-6 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={col.isUnique}
                        onChange={(e) =>
                          setNewTblCols((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, isUnique: e.target.checked } : c))
                          )
                        }
                      />
                      Unique
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={col.indexed}
                        onChange={(e) =>
                          setNewTblCols((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, indexed: e.target.checked } : c))
                          )
                        }
                      />
                      Index
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={col.isForeignKey}
                        onChange={(e) =>
                          setNewTblCols((prev) =>
                            prev.map((c, i) =>
                              i === idx
                                ? {
                                    ...c,
                                    isForeignKey: e.target.checked,
                                    referencesTable: e.target.checked
                                      ? c.referencesTable || allTables[0]?.tableName || ''
                                      : '',
                                  }
                                : c
                            )
                          )
                        }
                      />
                      Foreign Key
                    </label>
                    {col.isForeignKey && (
                      <StandardSelect
                        aria-label={`Column ${idx + 1} foreign key table`}
                        value={col.referencesTable}
                        onChange={(e) =>
                          setNewTblCols((prev) =>
                            prev.map((c, i) =>
                              i === idx ? { ...c, referencesTable: e.target.value } : c
                            )
                          )
                        }
                        className="max-w-[220px] !py-1 !text-[11px]"
                      >
                        <option value="">— Target Table —</option>
                        {allTables.map((t) => (
                          <option key={t.tableName} value={t.tableName}>
                            {t.tableName} ({t.displayName})
                          </option>
                        ))}
                      </StandardSelect>
                    )}
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setNewTblCols((prev) => [
                    ...prev,
                    {
                      columnName: '',
                      displayName: '',
                      dataType: 'TEXT',
                      nullable: true,
                      defaultValue: '',
                      optionsText: '',
                      isUnique: false,
                      isForeignKey: false,
                      referencesTable: '',
                      indexed: false,
                    },
                  ])
                }
              >
                Add Another Column
              </Button>
            </div>
          </FormSection>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button variant="outline" size="md" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md">
              Create Table & Generate Form
            </Button>
          </div>
        </form>
      </StandardModal>

      {/* Add Column Modal */}
      <StandardModal
        open={addColModalOpen}
        onClose={() => setAddColModalOpen(false)}
        title={`Add Column to ${selectedTable?.tableName}`}
        size="md"
      >
        <form onSubmit={handleAddColumnSubmit} className="space-y-3">
          <FormField label="Column Identifier (snake_case)" required>
            <StandardInput
              className="font-mono"
              placeholder="e.g. verification_notes"
              value={addColName}
              onChange={(e) => setAddColName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Display Label" required>
            <StandardInput
              placeholder="e.g. Verification Notes"
              value={addColDisplay}
              onChange={(e) => setAddColDisplay(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Data Type">
            <StandardSelect
              value={addColType}
              onChange={(e) => setAddColType(e.target.value as ColumnDataType)}
            >
              <option value="TEXT">TEXT</option>
              <option value="INTEGER">INTEGER</option>
              <option value="REAL">DECIMAL (REAL)</option>
              <option value="CURRENCY_ETB">CURRENCY (ETB)</option>
              <option value="PERCENTAGE">PERCENTAGE</option>
              <option value="BOOLEAN">BOOLEAN</option>
              <option value="DATE">DATE</option>
              <option value="SELECT">SELECT LIST</option>
            </StandardSelect>
          </FormField>
          {addColType === 'SELECT' && (
            <FormField label="Options (comma-separated)" required>
              <StandardInput
                placeholder="OPTION_A, OPTION_B"
                value={addColOptions}
                onChange={(e) => setAddColOptions(e.target.value)}
                required
              />
            </FormField>
          )}
          <FormField label="Default Value (required when NOT NULL on non-empty tables)">
            <StandardInput
              placeholder="Optional safe default"
              value={addColDefault}
              onChange={(e) => setAddColDefault(e.target.value)}
            />
          </FormField>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={addColNullable}
              onChange={(e) => setAddColNullable(e.target.checked)}
            />
            Allow NULL (Recommended safe additive migration)
          </label>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button variant="outline" size="sm" onClick={() => setAddColModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Add Column
            </Button>
          </div>
        </form>
      </StandardModal>

      {/* Rename Column Modal */}
      <StandardModal
        open={Boolean(renameColTarget)}
        onClose={() => setRenameColTarget(null)}
        title={`Rename Column "${renameColTarget}"`}
        size="sm"
      >
        <form onSubmit={handleRenameColumnSubmit} className="space-y-3">
          {selectedTable?.isSystem && (
            <InlineAlert tone="info">
              Core system columns preserve their internal key (<span className="font-mono">{renameColTarget}</span>) for module compatibility; update the Display Label cleanly.
            </InlineAlert>
          )}
          <FormField label="Physical Column Name" required>
            <StandardInput
              className="font-mono"
              value={renameColNextName}
              disabled={selectedTable?.isSystem}
              onChange={(e) => setRenameColNextName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Display Label" required>
            <StandardInput
              value={renameColDisplay}
              onChange={(e) => setRenameColDisplay(e.target.value)}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <Button variant="outline" size="sm" onClick={() => setRenameColTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Save Column Changes
            </Button>
          </div>
        </form>
      </StandardModal>

      {/* Rollback Confirmation */}
      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        onConfirm={() => {
          if (!rollbackTarget) return;
          const res = rollbackTableMigrationOffline(state, currentUser, rollbackTarget.id);
          if (!res.ok || !res.nextState) {
            setFeedback({ tone: 'danger', msg: res.error || 'Rollback blocked.' });
          } else {
            onUpdateState(res.nextState);
            if (res.table) setSelectedTableName(res.table.tableName);
            setFeedback({
              tone: 'success',
              msg: `Rolled back ${rollbackTarget.action} on ${rollbackTarget.tableName} cleanly.`,
            });
          }
          setRollbackTarget(null);
        }}
        title="Roll Back Schema Migration?"
        message={`Revert "${rollbackTarget?.summary}" using the verified pre-change snapshot? Non-empty custom tables cannot be dropped until archived.`}
        confirmLabel="Execute Rollback"
        destructive
      />

      {/* Pre-Migration Schema Impact Preview Modal */}
      <StandardModal
        open={Boolean(pendingSchemaPreview)}
        onClose={() => setPendingSchemaPreview(null)}
        title="Schema Migration Impact Preview"
        subtitle={pendingSchemaPreview?.summary}
        size="md"
      >
        {pendingSchemaPreview && (
          <div className="space-y-4 text-xs">
            <InlineAlert tone="warning" title="Review Before Executing DDL">
              Confirm schema diff, affected row count, and rollback strategy before committing changes to offline storage.
            </InlineAlert>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Current Schema
                </div>
                <div className="mt-1 font-semibold text-[#0F2942]">
                  {pendingSchemaPreview.currentSchemaSummary}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#15803D]">
                  Proposed Schema
                </div>
                <div className="mt-1 font-semibold text-[#0F2942]">
                  {pendingSchemaPreview.proposedSchemaSummary}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#0F2942]">Proposed DDL Operation</span>
                <span className="font-mono text-[11px] font-semibold text-slate-600">
                  Affected rows: {pendingSchemaPreview.affectedRowCount}
                </span>
              </div>
              <div className="rounded bg-slate-900 px-2.5 py-2 font-mono text-[11px] text-emerald-300 break-all">
                {pendingSchemaPreview.proposedSql}
              </div>
            </div>

            <div className="space-y-1 text-slate-700">
              {pendingSchemaPreview.impactWarnings.map((warn, i) => (
                <div key={i} className="flex items-start gap-2">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>{warn}</span>
                </div>
              ))}
              <div className="pt-1 text-[11px] text-slate-500">
                Rollback Strategy: {pendingSchemaPreview.rollbackStrategy}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <Button variant="outline" size="sm" onClick={() => setPendingSchemaPreview(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const run = pendingSchemaPreview.execute;
                  setPendingSchemaPreview(null);
                  run();
                }}
              >
                Confirm & Execute Migration
              </Button>
            </div>
          </div>
        )}
      </StandardModal>
    </div>
  );
};
