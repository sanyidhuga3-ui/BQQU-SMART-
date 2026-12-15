import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownUp,
  Database,
  Download,
  Edit3,
  Plus,
  Table2,
} from 'lucide-react';
import type { CentralAppState, RouteKey, UserAccount } from '../../types/bqqu';
import type { TableDefinition } from '../../types/tableAndForm';
import {
  extractRowsForTable,
  getTableDefinitionByName,
  type UniversalTableRowView,
} from '../../lib/tableRegistry';
import { buildFormSchemaFromTableDefinition } from '../../lib/formRegistry';
import {
  archiveUniversalTableRecordOffline,
  upsertUniversalTableRecordOffline,
} from '../../lib/tableManagementClientService';
import { toCsvString, triggerFileDownload } from '../../lib/validation';
import { AutomatedFormGenerator } from '../forms/AutomatedFormGenerator';
import {
  Button,
  ConfirmDialog,
  DataTableContainer,
  EmptyState,
  FilterToolbar,
  InlineAlert,
  StandardModal,
  StandardSelect,
  StatusBadge,
} from '../ui';

export interface UniversalTableDataExplorerProps {
  tableDef: TableDefinition;
  state: CentralAppState;
  currentUser: UserAccount;
  onUpdateState: (nextState: CentralAppState) => void;
  onOpenStructureTab?: () => void;
  onNavigate?: (route: RouteKey, subTab?: string) => void;
  compactHeader?: boolean;
}

export const UniversalTableDataExplorer: React.FC<UniversalTableDataExplorerProps> = ({
  tableDef,
  state,
  currentUser,
  onUpdateState,
  onOpenStructureTab,
  compactHeader = false,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortCol, setSortCol] = useState(tableDef.defaultSortColumn || tableDef.primaryKeyColumn);
  const [sortDir, setSortDir] = useState<'ASC' | 'DESC'>(tableDef.defaultSortDirection || 'ASC');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<UniversalTableRowView | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<UniversalTableRowView | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null);

  const allRows = useMemo(
    () => extractRowsForTable(tableDef, state, currentUser),
    [tableDef, state, currentUser]
  );

  const statusOptions = useMemo(() => {
    const s = new Set<string>();
    allRows.forEach((r) => {
      if (r.status) s.add(r.status);
    });
    return Array.from(s);
  }, [allRows]);

  const filteredSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allRows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!q) return true;
      return Object.values(row.data).some((v) => String(v ?? '').toLowerCase().includes(q));
    });
    return [...list].sort((a, b) => {
      const av = a.data[sortCol];
      const bv = b.data[sortCol];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'ASC' ? av - bv : bv - av;
      }
      const cmp = String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true });
      return sortDir === 'ASC' ? cmp : -cmp;
    });
  }, [allRows, search, statusFilter, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredSorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredSorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const visibleCols = useMemo(
    () =>
      tableDef.columns
        .filter((c) => c.visible !== false)
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .slice(0, 8),
    [tableDef.columns]
  );

  const formSchema = useMemo(() => buildFormSchemaFromTableDefinition(tableDef), [tableDef]);

  const toggleSort = (colName: string) => {
    if (sortCol === colName) {
      setSortDir((prev) => (prev === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setSortCol(colName);
      setSortDir('ASC');
    }
  };

  const handleExportCsv = () => {
    const headers = visibleCols.map((c) => c.displayName);
    const rows = filteredSorted.map((r) =>
      visibleCols.map((c): string | number | boolean | undefined => {
        const val = r.data[c.columnName];
        if (val === null || val === undefined) return '';
        if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;
        return JSON.stringify(val);
      })
    );
    triggerFileDownload(
      `${tableDef.tableName}_export.csv`,
      toCsvString(headers, rows),
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-3">
      {feedback && (
        <InlineAlert tone={feedback.tone}>
          {feedback.msg}
        </InlineAlert>
      )}

      {!compactHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-[#0F2942]">{tableDef.tableName}</span>
              <StatusBadge
                status={tableDef.readOnlyData ? 'LOCKED' : 'ACTIVE'}
                label={tableDef.readOnlyData ? 'Immutable Read-Only' : 'Editable'}
                tone={tableDef.readOnlyData ? 'warning' : 'success'}
              />
              {tableDef.confidentiality !== 'PUBLIC_INTERNAL' && (
                <StatusBadge status="RESTRICTED" label={tableDef.confidentiality} tone="danger" />
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-600">{tableDef.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenStructureTab && (
              <Button variant="outline" size="sm" icon={<Database className="h-3.5 w-3.5" />} onClick={onOpenStructureTab}>
                Table Structure ({tableDef.columns.length} cols)
              </Button>
            )}
            <Button variant="outline" size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={handleExportCsv}>
              Export CSV
            </Button>
            {tableDef.allowAddRecord && !tableDef.readOnlyData && (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setEditingRow(null);
                  setEditorOpen(true);
                }}
              >
                Add Record
              </Button>
            )}
          </div>
        </div>
      )}

      <FilterToolbar
        searchValue={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder={`Search ${tableDef.displayName}…`}
      >
        {statusOptions.length > 0 && (
          <StandardSelect
            aria-label="Filter table by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-auto min-w-[140px]"
          >
            <option value="ALL">All Statuses ({allRows.length})</option>
            {statusOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </StandardSelect>
        )}
        <span className="font-mono text-xs tabular-nums text-slate-600">
          {filteredSorted.length} record(s)
        </span>
      </FilterToolbar>

      <DataTableContainer
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px]">
              Showing {pagedRows.length} of {filteredSorted.length} records · Page {safePage} / {totalPages}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        }
      >
        {pagedRows.length === 0 ? (
          <EmptyState
            title={`No accessible records in ${tableDef.displayName}`}
            description={
              tableDef.confidentiality !== 'PUBLIC_INTERNAL'
                ? 'Records may be filtered by confidentiality clearance or geographic scope.'
                : 'Add a new record or adjust your search/status filters.'
            }
          />
        ) : (
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                {visibleCols.map((col) => (
                  <th key={col.columnName} className="px-3 py-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort(col.columnName)}
                      className="inline-flex items-center gap-1 hover:text-[#0F2942] cursor-pointer"
                    >
                      <span>{col.displayName}</span>
                      <ArrowDownUp className="h-3 w-3 opacity-50" aria-hidden="true" />
                    </button>
                  </th>
                ))}
                {!tableDef.readOnlyData && (tableDef.allowEditRecord || tableDef.allowArchiveRecord) && (
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {pagedRows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  {visibleCols.map((col) => {
                    const cell = row.data[col.columnName];
                    const formatted =
                      typeof cell === 'boolean'
                        ? cell
                          ? 'Yes'
                          : 'No'
                        : cell === null || cell === undefined || cell === ''
                          ? '—'
                          : String(cell);
                    return (
                      <td
                        key={col.columnName}
                        className={`px-3 py-2.5 max-w-[240px] truncate ${
                          col.isPrimaryKey ||
                          col.dataType === 'INTEGER' ||
                          col.dataType === 'REAL' ||
                          col.dataType === 'CURRENCY_ETB' ||
                          col.dataType === 'PERCENTAGE'
                            ? 'font-mono tabular-nums text-slate-800'
                            : 'text-slate-700'
                        }`}
                        title={formatted}
                      >
                        {col.columnName === 'status' ? (
                          <StatusBadge status={formatted} />
                        ) : (
                          formatted
                        )}
                      </td>
                    );
                  })}
                  {!tableDef.readOnlyData && (tableDef.allowEditRecord || tableDef.allowArchiveRecord) && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {tableDef.allowEditRecord && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Edit3 className="h-3.5 w-3.5" />}
                            onClick={() => {
                              setEditingRow(row);
                              setEditorOpen(true);
                            }}
                          >
                            Edit
                          </Button>
                        )}
                        {tableDef.allowArchiveRecord && row.status !== 'ARCHIVED' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
                            onClick={() => setArchiveTarget(row)}
                          >
                            Archive
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DataTableContainer>

      <StandardModal
        open={editorOpen}
        onClose={() => {
          setEditorOpen(false);
          setEditingRow(null);
        }}
        title={editingRow ? `Edit ${tableDef.displayName} Record` : `Add ${tableDef.displayName} Record`}
        subtitle={`Table: ${tableDef.tableName} · Schema-driven Automated Form`}
        size="lg"
      >
        <AutomatedFormGenerator
          schema={formSchema}
          state={state}
          currentUser={currentUser}
          editingId={editingRow?.id}
          initialValues={editingRow?.data}
          compact
          onCancel={() => {
            setEditorOpen(false);
            setEditingRow(null);
          }}
          onSubmitValues={(values) => {
            const payload = editingRow ? { ...values, id: editingRow.id } : values;
            const res = upsertUniversalTableRecordOffline(
              state,
              currentUser,
              tableDef,
              payload,
              !editingRow
            );
            if (!res.ok || !res.nextState) {
              return { ok: false, error: res.error };
            }
            onUpdateState(res.nextState);
            setFeedback({
              tone: 'success',
              msg: `Saved record ${res.recordId} in ${tableDef.displayName}.`,
            });
            setEditorOpen(false);
            setEditingRow(null);
            return { ok: true };
          }}
        />
      </StandardModal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (!archiveTarget) return;
          const res = archiveUniversalTableRecordOffline(
            state,
            currentUser,
            tableDef,
            archiveTarget.id,
            'Archived via Universal Table Manager'
          );
          if (!res.ok || !res.nextState) {
            setFeedback({ tone: 'danger', msg: res.error || 'Archive blocked.' });
          } else {
            onUpdateState(res.nextState);
            setFeedback({
              tone: 'success',
              msg: `Archived record ${archiveTarget.id} safely with audit trail entry.`,
            });
          }
          setArchiveTarget(null);
        }}
        title="Archive Table Record?"
        message="Records are soft-archived rather than permanently deleted so institutional audit trails and historical reports remain intact."
        confirmLabel="Soft Archive Record"
        destructive
      />
    </div>
  );
};

export interface UniversalTableQuickTriggerProps {
  tableName: string;
  state?: CentralAppState;
  currentUser?: UserAccount;
  onUpdateState?: (nextState: CentralAppState) => void;
  onNavigate?: (route: RouteKey, subTab?: string) => void;
  onOpenTableCentre?: (tableName: string) => void;
  compact?: boolean;
  label?: string;
}

export const UniversalTableQuickTrigger: React.FC<UniversalTableQuickTriggerProps> = ({
  tableName,
  state,
  currentUser,
  onUpdateState,
  onNavigate,
  onOpenTableCentre,
  compact = false,
  label = 'Manage Table & Schema',
}) => {
  const [open, setOpen] = useState(false);
  const tableDef = useMemo(
    () => (state ? getTableDefinitionByName(state, tableName) : undefined),
    [state, tableName]
  );

  const canOpenInlineModal = Boolean(state && currentUser && onUpdateState && tableDef);
  if (!canOpenInlineModal && !onOpenTableCentre && !onNavigate) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        icon={<Table2 className="h-3.5 w-3.5 text-[#0F2942]" />}
        onClick={() => {
          if (canOpenInlineModal) {
            setOpen(true);
          } else if (onOpenTableCentre) {
            onOpenTableCentre(tableName);
          } else if (onNavigate) {
            onNavigate('tables', tableName);
          }
        }}
      >
        {compact ? label : `${label}`}
      </Button>

      {canOpenInlineModal && tableDef && state && currentUser && onUpdateState && (
        <StandardModal
          open={open}
          onClose={() => setOpen(false)}
          title={`Universal Table Manager · ${tableDef.displayName}`}
          subtitle={`Table: ${tableDef.tableName} (${tableDef.columns.length} columns)`}
          size="xl"
          footer={
            onNavigate || onOpenTableCentre ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  if (onOpenTableCentre) onOpenTableCentre(tableDef.tableName);
                  else if (onNavigate) onNavigate('tables', tableDef.tableName);
                }}
              >
                Open Full Table Management Centre
              </Button>
            ) : undefined
          }
        >
          <UniversalTableDataExplorer
            tableDef={tableDef}
            state={state}
            currentUser={currentUser}
            onUpdateState={onUpdateState}
            onNavigate={onNavigate}
          />
        </StandardModal>
      )}
    </>
  );
};
