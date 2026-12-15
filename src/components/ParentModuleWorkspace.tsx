import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileWarning,
  Layers,
  Plus,
  Printer,
} from 'lucide-react';
import type {
  CentralAppState,
  LocationUnit,
  ModuleCode,
  OperationalRecord,
  ParentModuleCode,
  RecordVerificationStatus,
  RouteKey,
  SaveOperationResult,
  TaskRecord,
  UserAccount,
} from '../types/bqqu';
import {
  PARENT_MODULE_BY_CODE,
  getSubModuleDefinition,
  summarizeParentModuleMetrics,
} from '../lib/moduleConsolidation';
import {
  canAccessModule,
  canAccessParentModule,
  filterReadableRecords,
  getAuthorizedSubModulesForParent,
  getRoleProfile,
  isWithinUserScope,
} from '../lib/permissions';
import { MODULE_METADATA, toCsvString, triggerFileDownload } from '../lib/validation';
import { dispatchScreenPrint } from '../lib/planningReportingEngine';
import type { NavigationPrefillContext } from '../lib/navigation';
import { CascadingLocationSelector } from './CascadingLocationSelector';
import { ModuleWorkspace } from './ActivityViews';
import {
  Button,
  Card,
  DataTableContainer,
  EmptyState,
  FilterToolbar,
  InlineAlert,
  MetricCard,
  PageHeader,
  SectionHeader,
  StandardSelect,
  StandardTabs,
  StatusBadge,
} from './ui';

export interface ParentModuleWorkspaceProps {
  parentCode: ParentModuleCode;
  activeSubModuleCode?: ModuleCode;
  state: CentralAppState;
  currentUser: UserAccount;
  initialSubTab?: string;
  prefillContext?: NavigationPrefillContext;
  onNavigate: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
  onSaveRecord: (record: OperationalRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onDeleteRecord: (recordId: string) => Promise<SaveOperationResult> | void;
  onTransitionRecord: (
    recordId: string,
    nextStatus: RecordVerificationStatus,
    reason?: string
  ) => Promise<SaveOperationResult> | void;
  onCreateLinkedDocument: (record: OperationalRecord) => void;
  onCreateFollowUpTask?: (task: TaskRecord) => Promise<SaveOperationResult> | void;
}

function recordMatchesLocationSubtree(
  record: OperationalRecord,
  selectedLocId: string,
  locMap: Map<string, LocationUnit>
): boolean {
  if (!selectedLocId || selectedLocId === 'loc-oromia') return true;
  if (
    record.locationId === selectedLocId ||
    record.regionId === selectedLocId ||
    record.zoneId === selectedLocId ||
    record.woredaId === selectedLocId ||
    record.kebeleId === selectedLocId
  ) {
    return true;
  }
  let cursor = locMap.get(record.locationId);
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.id)) {
    if (cursor.id === selectedLocId) return true;
    if (cursor.path?.includes(selectedLocId)) return true;
    visited.add(cursor.id);
    cursor = cursor.parentId ? locMap.get(cursor.parentId) : undefined;
  }
  return false;
}

export const ParentModuleWorkspace: React.FC<ParentModuleWorkspaceProps> = ({
  parentCode,
  activeSubModuleCode,
  state,
  currentUser,
  initialSubTab,
  prefillContext,
  onNavigate,
  onSaveRecord,
  onDeleteRecord,
  onTransitionRecord,
  onCreateLinkedDocument,
  onCreateFollowUpTask,
}) => {
  const parentDef = PARENT_MODULE_BY_CODE[parentCode];
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const authorizedSubModules = useMemo(
    () => getAuthorizedSubModulesForParent(currentUser, parentCode),
    [currentUser, parentCode]
  );
  const hasParentAccess = canAccessParentModule(currentUser, parentCode);

  const derivedSubModule: ModuleCode | undefined = useMemo(() => {
    if (activeSubModuleCode) return activeSubModuleCode;
    if (initialSubTab) {
      const upper = initialSubTab.toUpperCase() as ModuleCode;
      if (parentDef.subModules.some((s) => s.moduleCode === upper)) {
        return upper;
      }
    }
    return undefined;
  }, [activeSubModuleCode, initialSubTab, parentDef]);

  const [selectedOverviewRecordId, setSelectedOverviewRecordId] = useState<string | undefined>(
    prefillContext?.recordId
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<string>(
    prefillContext?.reportingPeriod || state.preferences.activeReportingPeriodFilter || 'ALL'
  );
  const [locationFilterId, setLocationFilterId] = useState<string>(
    prefillContext?.locationId || state.preferences.defaultLocationId || 'loc-oromia'
  );

  useEffect(() => {
    setSelectedOverviewRecordId(prefillContext?.recordId);
    if (prefillContext?.reportingPeriod) {
      setPeriodFilter(prefillContext.reportingPeriod);
    }
    if (prefillContext?.locationId) {
      setLocationFilterId(prefillContext.locationId);
    }
  }, [
    prefillContext?.recordId,
    prefillContext?.reportingPeriod,
    prefillContext?.locationId,
    parentCode,
    derivedSubModule,
  ]);

  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);

  const readableParentRecords = useMemo(() => {
    const allowedSet = new Set<ModuleCode>(authorizedSubModules);
    return filterReadableRecords(
      currentUser,
      state.records,
      state.locations,
      state.config.enforceStrictLocationScope
    ).filter((r) => allowedSet.has(r.module));
  }, [
    authorizedSubModules,
    currentUser,
    state.config.enforceStrictLocationScope,
    state.locations,
    state.records,
  ]);

  const availablePeriods = useMemo(() => {
    const periods = new Set<string>();
    if (state.config.activeReportingPeriod) periods.add(state.config.activeReportingPeriod);
    for (const rp of state.reportingPeriods) {
      if (rp.periodCode) periods.add(rp.periodCode);
      if (rp.label) periods.add(rp.label);
    }
    for (const r of readableParentRecords) {
      if (r.reportingPeriod) periods.add(r.reportingPeriod);
    }
    return Array.from(periods).sort((a, b) => b.localeCompare(a));
  }, [readableParentRecords, state.config.activeReportingPeriod, state.reportingPeriods]);

  const filteredParentRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return readableParentRecords.filter((r) => {
      if (periodFilter !== 'ALL' && r.reportingPeriod !== periodFilter) return false;
      if (!recordMatchesLocationSubtree(r, locationFilterId, locMap)) return false;
      if (!q) return true;
      const locName = locMap.get(r.locationId)?.name.toLowerCase() || '';
      const subDef = getSubModuleDefinition(r.module);
      return (
        r.referenceCode.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q) ||
        (r.farmerId || '').toLowerCase().includes(q) ||
        (r.schemeName || '').toLowerCase().includes(q) ||
        (r.projectCode || '').toLowerCase().includes(q) ||
        (r.ipcNumber || '').toLowerCase().includes(q) ||
        (r.species || '').toLowerCase().includes(q) ||
        (r.wuaName || '').toLowerCase().includes(q) ||
        (r.watershedSite || '').toLowerCase().includes(q) ||
        (subDef?.shortName.toLowerCase() || '').includes(q) ||
        locName.includes(q)
      );
    });
  }, [locMap, locationFilterId, periodFilter, readableParentRecords, searchQuery]);

  const metrics = useMemo(
    () => summarizeParentModuleMetrics(parentCode, filteredParentRecords, authorizedSubModules),
    [authorizedSubModules, filteredParentRecords, parentCode]
  );

  const pendingApprovals = useMemo(
    () =>
      filteredParentRecords
        .filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' || r.status === 'RETURNED')
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [filteredParentRecords]
  );

  const linkedTasks = useMemo(() => {
    const allowedSet = new Set<ModuleCode>(authorizedSubModules);
    return state.tasks
      .filter(
        (t) =>
          allowedSet.has(t.module) &&
          isWithinUserScope(currentUser, t.locationId, state.locations, state.config.enforceStrictLocationScope)
      )
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }, [authorizedSubModules, currentUser, state.config.enforceStrictLocationScope, state.locations, state.tasks]);

  if (!hasParentAccess) {
    return (
      <div className="space-y-4">
        <InlineAlert
          tone="danger"
          title={`${parentDef.code} · Access Restricted`}
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => onNavigate('apps')}>
              Return to Operational Directory
            </Button>
          }
        >
          Role {roleProfile.label} does not have permission to access any sub-module under {parentDef.name}.
        </InlineAlert>
      </div>
    );
  }

  const authorizedSubDefs = parentDef.subModules.filter((sub) =>
    authorizedSubModules.includes(sub.moduleCode)
  );

  const navTabs = [
    {
      id: 'overview',
      label: 'Overview Dashboard',
      icon: <Layers className="h-3.5 w-3.5" aria-hidden="true" />,
      count: metrics.totalAuthorizedRecords,
    },
    ...authorizedSubDefs.map((sub) => ({
      id: sub.moduleCode,
      label: `${sub.subCode} · ${sub.moduleCode} ${sub.shortName}`,
      count: readableParentRecords.filter((r) => r.module === sub.moduleCode).length,
    })),
  ];

  const activeNavTab = derivedSubModule || 'overview';

  const handleTabChange = (nextTabId: string) => {
    setSelectedOverviewRecordId(undefined);
    if (nextTabId === 'overview') {
      onNavigate(parentDef.route, 'overview');
      return;
    }
    const targetSub = authorizedSubDefs.find((s) => s.moduleCode === nextTabId);
    if (targetSub) {
      onNavigate(targetSub.route, 'register');
    }
  };

  const handleExportCombinedCsv = () => {
    const headers = [
      'ParentModule',
      'SubModuleCode',
      'SubModuleLabel',
      'ReferenceCode',
      'Title',
      'Status',
      'ReportingPeriod',
      'Location',
      'UpdatedDate',
      'Quantity',
      'Unit',
      'FinancialAmountETB',
      'EntityOrGroup',
      'Summary',
    ];
    const rows = filteredParentRecords.map((r) => {
      const subDef = getSubModuleDefinition(r.module);
      const loc = locMap.get(r.locationId);
      return [
        parentDef.code,
        r.module,
        subDef ? `${subDef.subCode} · ${subDef.shortName}` : r.module,
        r.referenceCode,
        r.title,
        r.status,
        r.reportingPeriod,
        loc?.name || r.locationId,
        r.scheduledDate || new Date(r.updatedAt).toISOString().slice(0, 10),
        r.quantity ?? '',
        r.unit ?? '',
        r.financialAmountEtb ?? r.certifiedAmountEtb ?? '',
        r.farmerId || r.wuaName || r.communityGroupName || r.schemeName || '',
        r.summary,
      ];
    });
    const csv = toCsvString(headers, rows);
    triggerFileDownload(`${parentDef.code.toLowerCase()}-consolidated-export.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handlePrintOverview = () => {
    dispatchScreenPrint(
      `${parentDef.code} · ${parentDef.name}`,
      `${parentDef.numberLabel} · Authorized Sub-Modules: ${authorizedSubModules.join(', ')}`,
      `${parentDef.code.toLowerCase()}-overview.html`
    );
  };

  const isSelectedSubAuthorized =
    derivedSubModule !== undefined && canAccessModule(currentUser, derivedSubModule);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`${parentDef.code} · ${parentDef.numberLabel}`}
        title={parentDef.name}
        subtitle={parentDef.description}
        meta={
          <>
            <span>
              Authorized sub-modules:{' '}
              <strong className="font-mono text-[#0F2942]">{authorizedSubModules.join(', ')}</strong>
            </span>
            <span>
              Reporting period:{' '}
              <strong className="font-mono text-[#0F2942]">
                {periodFilter === 'ALL' ? state.config.activeReportingPeriod : periodFilter}
              </strong>
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('apps')}
            >
              All Modules
            </Button>
            {roleProfile.canExportData && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={handleExportCombinedCsv}
              >
                Export {parentDef.code} CSV
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<Printer className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handlePrintOverview}
            >
              Print
            </Button>
          </div>
        }
      />

      <StandardTabs
        tabs={navTabs}
        activeTab={activeNavTab}
        onChange={handleTabChange}
        variant="segmented"
        ariaLabel={`${parentDef.code} sub-module switcher`}
      />

      {derivedSubModule ? (
        isSelectedSubAuthorized ? (
          <ModuleWorkspace
            key={derivedSubModule}
            moduleCode={derivedSubModule}
            embeddedInParent
            initialSubTab={initialSubTab}
            initialRecordId={selectedOverviewRecordId || prefillContext?.recordId}
            prefillContext={prefillContext}
            locMap={locMap}
            state={state}
            currentUser={currentUser}
            onNavigate={onNavigate}
            onSaveRecord={onSaveRecord}
            onDeleteRecord={onDeleteRecord}
            onTransitionRecord={onTransitionRecord}
            onCreateLinkedDocument={onCreateLinkedDocument}
            onCreateFollowUpTask={onCreateFollowUpTask}
          />
        ) : (
          <InlineAlert
            tone="danger"
            title={`Sub-Module ${derivedSubModule} Restricted`}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onNavigate(parentDef.route, 'overview')}
              >
                Return to {parentDef.code} Overview
              </Button>
            }
          >
            Role {roleProfile.label} does not have permission to open sub-module {derivedSubModule}. Select an authorized sub-module tab above.
          </InlineAlert>
        )
      ) : (
        <div className="space-y-5">
          {/* Filters */}
          <FilterToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={`Filter ${parentDef.code} records by code, title, farmer, scheme, IPC, or location…`}
          >
            <StandardSelect
              aria-label="Filter by reporting period"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="w-full sm:w-44"
            >
              <option value="ALL">All Reporting Periods</option>
              {availablePeriods.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </StandardSelect>
            {locationFilterId !== 'loc-oromia' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setLocationFilterId('loc-oromia')}
              >
                Reset Location
              </Button>
            )}
          </FilterToolbar>

          <Card padding="sm" subtle>
            <CascadingLocationSelector
              locations={state.locations}
              value={locationFilterId}
              onChange={(sel) => setLocationFilterId(sel.effectiveLocationId)}
              allowAllAtAnyLevel
              compact
              label="Filter Parent Module Overview by Oromia Jurisdiction"
            />
          </Card>

          {/* Non-double-counted KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricCard
              label={`${parentDef.code} Records`}
              value={metrics.totalAuthorizedRecords}
              detail="Distinct authorized records"
              icon={<Layers className="h-4 w-4" aria-hidden="true" />}
              tone="navy"
            />
            <MetricCard
              label="Verified & Approved"
              value={metrics.verifiedOrApprovedRecords}
              detail="Quality-checked records"
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              tone="green"
            />
            <MetricCard
              label="Pending Review"
              value={metrics.pendingReviewRecords}
              detail="Submitted or under review"
              icon={<Clock className="h-4 w-4" aria-hidden="true" />}
              tone="warning"
            />
            <MetricCard
              label="Drafts & Returned"
              value={metrics.returnedOrDraftRecords}
              detail="Awaiting submission or fix"
              icon={<FileWarning className="h-4 w-4" aria-hidden="true" />}
              tone="default"
            />
          </div>

          {/* Domain highlights from distinct sub-modules (no cross-module double counting) */}
          {metrics.domainHighlights.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {metrics.domainHighlights.map((hl) => (
                <Card key={hl.label} padding="sm">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {hl.label}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0F2942]">
                    {hl.value}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600">{hl.detail}</div>
                </Card>
              ))}
            </div>
          )}

          {/* Independently Accessible Sub-Module Launch Cards */}
          <section aria-label={`${parentDef.code} sub-modules`} className="space-y-3">
            <SectionHeader
              title="Operational Sub-Modules"
              subtitle="Each original operational module remains cleanly separated with its full domain register, forms, and workflows."
            />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {authorizedSubDefs.map((sub) => {
                const subCounts = metrics.bySubModule[sub.moduleCode] || {
                  count: 0,
                  verified: 0,
                  pending: 0,
                };
                const meta = MODULE_METADATA[sub.moduleCode];
                return (
                  <Card key={sub.moduleCode} className="flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[#0F2942]">
                          Sub-Module {sub.subCode} · {sub.moduleCode}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {subCounts.count} records
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold text-slate-900">{sub.title}</h3>
                      <p className="mt-1 text-xs text-slate-600">{sub.description}</p>
                      <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                        <span>
                          Verified:{' '}
                          <strong className="font-mono text-[#15803D]">{subCounts.verified}</strong>
                        </span>
                        <span>
                          Pending:{' '}
                          <strong className="font-mono text-amber-800">{subCounts.pending}</strong>
                        </span>
                        <span>Category: {meta.category}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        icon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => onNavigate(sub.route, 'register')}
                      >
                        Open {sub.moduleCode}
                      </Button>
                      {roleProfile.canCreateOperational && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() => onNavigate(sub.route, 'create')}
                        >
                          New Entry
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>

          {/* Pending Approvals & Linked Tasks */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DataTableContainer
              title="Pending Approvals & Returned Items"
              subtitle={`Workflow queue scoped strictly to ${authorizedSubModules.join(', ')}`}
              footer={`${pendingApprovals.length} pending or returned items`}
            >
              {pendingApprovals.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No Pending Approvals"
                    description="All authorized submissions in this parent module are currently drafted or finalized."
                  />
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Sub</th>
                      <th className="px-3 py-2">Reference & Title</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingApprovals.slice(0, 8).map((rec) => {
                      const subDef = getSubModuleDefinition(rec.module);
                      return (
                        <tr key={rec.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">
                            {rec.module}
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-mono text-[11px] text-slate-500">
                              {rec.referenceCode}
                            </div>
                            <div className="font-medium text-slate-900 line-clamp-1">{rec.title}</div>
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={rec.status} />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                if (subDef) {
                                  setSelectedOverviewRecordId(rec.id);
                                  onNavigate(subDef.route, 'register', { recordId: rec.id });
                                }
                              }}
                            >
                              Inspect
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </DataTableContainer>

            <DataTableContainer
              title="Linked Field & Operational Tasks"
              subtitle={`Tasks linked to ${parentDef.code} sub-modules`}
              toolbar={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon={<ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => onNavigate('tasks')}
                >
                  Open Task Board
                </Button>
              }
              footer={`${linkedTasks.length} linked tasks in scope`}
            >
              {linkedTasks.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No Linked Operational Tasks"
                    description="Follow-up field tasks or maintenance work orders created inside sub-modules will appear here."
                  />
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Sub</th>
                      <th className="px-3 py-2">Task</th>
                      <th className="px-3 py-2">Due</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {linkedTasks.slice(0, 8).map((tsk) => (
                      <tr key={tsk.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">
                          {tsk.module}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900 line-clamp-1">{tsk.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {locMap.get(tsk.locationId)?.name || tsk.locationId}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {tsk.dueDate}
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={tsk.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </DataTableContainer>
          </div>

          {/* Combined Sub-Module Activity Register (distinct provenance per row) */}
          <DataTableContainer
            title={`${parentDef.code} Recent Sub-Module Activity`}
            subtitle="Records maintain their original module code (M01–M09) and sub-module provenance."
            footer={`Showing ${Math.min(filteredParentRecords.length, 20)} of ${filteredParentRecords.length} matching records`}
          >
            {filteredParentRecords.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No Records Match Filters"
                  description="Adjust the reporting period, location jurisdiction, or search query to inspect sub-module entries."
                />
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Sub-Module</th>
                    <th className="px-3 py-2.5">Reference</th>
                    <th className="px-3 py-2.5">Title</th>
                    <th className="px-3 py-2.5">Location</th>
                    <th className="px-3 py-2.5">Period</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredParentRecords.slice(0, 20).map((rec) => {
                    const subDef = getSubModuleDefinition(rec.module);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="font-mono font-bold text-[#0F2942]">
                            {subDef ? `${subDef.subCode} · ${rec.module}` : rec.module}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {rec.referenceCode}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{rec.title}</div>
                          {rec.summary && (
                            <div className="text-[11px] text-slate-500 line-clamp-1">
                              {rec.summary}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                          {locMap.get(rec.locationId)?.name || rec.locationId}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {rec.reportingPeriod}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={rec.status} />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (subDef) {
                                setSelectedOverviewRecordId(rec.id);
                                onNavigate(subDef.route, 'register', { recordId: rec.id });
                              }
                            }}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </DataTableContainer>
        </div>
      )}
    </div>
  );
};
