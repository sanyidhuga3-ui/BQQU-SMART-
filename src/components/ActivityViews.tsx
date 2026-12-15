import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  FileText,
  Navigation,
  Plus,
  Printer,
  QrCode,
  Trash2,
  XCircle,
  CheckCircle2,
} from 'lucide-react';
import type {
  CentralAppState,
  ModuleCode,
  OperationalRecord,
  RecordVerificationStatus,
  RouteKey,
  SaveOperationResult,
  TaskRecord,
  UserAccount,
} from '../types/bqqu';
import {
  canAccessModule,
  canAccessParentModule,
  canReadConfidential,
  canVerifyOrApproveEntity,
  filterReadableIndicators,
  filterReadableRecords,
  getAuthorizedSubModulesForParent,
  getRoleProfile,
} from '../lib/permissions';
import {
  PARENT_MODULES,
  STANDALONE_OPERATIONAL_MODULES,
  getParentModuleCodeForModule,
  getSubModuleDefinition,
  summarizeParentModuleMetrics,
} from '../lib/moduleConsolidation';
import {
  MODULE_METADATA,
  buildM11QrPayload,
  computeM04StockBalances,
  parseM11QrPayload,
  toCsvString,
  triggerFileDownload,
  validateOperationalRecord,
} from '../lib/validation';
import {
  SEALED_M15_PLACEHOLDER,
  decryptConfidentialText,
  encryptConfidentialText,
} from '../lib/cryptoVault';
import { dispatchScreenPrint } from '../lib/planningReportingEngine';
import type { NavigationPrefillContext } from '../lib/navigation';
import { getFormSchemaByModule } from '../lib/formRegistry';
import { AutomatedFormGenerator } from './forms/AutomatedFormGenerator';
import { UniversalTableQuickTrigger } from './tables/UniversalTableToolbarAndEditor';
import { CascadingLocationSelector, resolveSelectionFromId } from './CascadingLocationSelector';
import { CameraScannerModal, QrCodePreview } from './QrComponents';
import { useI18n } from '../i18n';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTableContainer,
  EmptyState,
  FilterToolbar,
  FormField,
  InlineAlert,
  PageHeader,
  StandardInput,
  StandardSelect,
  StandardTabs,
  StandardTextarea,
  StatusBadge,
} from './ui';

interface ActivityViewsProps {
  mode: 'apps' | ModuleCode;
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

export const ActivityViews: React.FC<ActivityViewsProps> = ({
  mode,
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
  const { t } = useI18n();
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);

  // Directory view when mode === 'apps'
  if (mode === 'apps') {
    const accessibleParents = PARENT_MODULES.filter((parent) =>
      canAccessParentModule(currentUser, parent.code)
    );
    const standaloneModules: ModuleCode[] = ([
      ...STANDALONE_OPERATIONAL_MODULES,
      'M14',
    ] as ModuleCode[]).filter((c) => canAccessModule(currentUser, c));
    const readable = filterReadableRecords(
      currentUser,
      state.records,
      state.locations,
      state.config.enforceStrictLocationScope
    );
    const readableIndicators = filterReadableIndicators(
      currentUser,
      state.indicators,
      state.locations,
      state.config.enforceStrictLocationScope
    );

    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t('activities.eyebrow')}
          title={t('activities.title')}
          subtitle={t('activities.subtitle', { role: roleProfile.label })}
        />

        {accessibleParents.length > 0 && (
          <section aria-label="Consolidated Parent Modules" className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {t('activities.parentsHeading', { count: accessibleParents.length })}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {accessibleParents.map((parent) => {
                const allowedSubCodes = getAuthorizedSubModulesForParent(currentUser, parent.code);
                const summary = summarizeParentModuleMetrics(parent.code, readable, allowedSubCodes);
                const authorizedSubs = parent.subModules.filter((s) =>
                  allowedSubCodes.includes(s.moduleCode)
                );
                return (
                  <Card
                    key={parent.code}
                    padding="md"
                    className="flex flex-col justify-between border-slate-200 hover:border-[#0F2942] transition-colors"
                  >
                    <div className="space-y-3">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-bold text-[#15803D]">
                            {parent.code} · {parent.numberLabel}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {summary.totalAuthorizedRecords} records
                          </span>
                        </div>
                        <h2 className="mt-1.5 text-base font-bold text-[#0F2942]">{parent.name}</h2>
                        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                          {parent.description}
                        </p>
                      </div>

                      <div className="space-y-2 border-t border-slate-100 pt-3">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Authorized Sub-Modules ({authorizedSubs.length})
                        </div>
                        {authorizedSubs.map((sub) => {
                          const subCount = readable.filter((r) => r.module === sub.moduleCode).length;
                          return (
                            <div
                              key={sub.moduleCode}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#0F2942] truncate">
                                  <span className="font-mono text-[#15803D]">{sub.subCode}</span> ·{' '}
                                  {sub.moduleCode} {sub.shortName}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {subCount} record(s)
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => onNavigate(sub.route)}
                                >
                                  {t('activities.btn.open')}
                                </Button>
                                {roleProfile.canCreateOperational && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    icon={<Plus className="h-3.5 w-3.5" />}
                                    onClick={() => onNavigate(sub.route, 'create')}
                                  >
                                    {t('activities.btn.new')}
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                      <span className="text-[11px] text-slate-500">
                        {summary.verifiedOrApprovedRecords} verified · {summary.pendingReviewRecords}{' '}
                        pending
                      </span>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        iconRight={<ArrowRight className="h-3.5 w-3.5" />}
                        onClick={() => onNavigate(parent.route)}
                      >
                        {t('activities.btn.parentWorkspace')}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        )}

        {standaloneModules.length > 0 && (
          <section aria-label="Standalone Operational Modules" className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {t('activities.standaloneHeading', { count: standaloneModules.length })}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {standaloneModules.map((code) => {
                const meta = MODULE_METADATA[code];
                const count =
                  code === 'M14'
                    ? readableIndicators.length
                    : readable.filter((r) => r.module === code).length;
                return (
                  <Card
                    key={code}
                    padding="md"
                    className="flex flex-col justify-between hover:border-slate-300 transition-colors"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-mono font-bold text-[#15803D]">{code}</span>
                        <span className="font-medium">{meta.category}</span>
                      </div>
                      <h2 className="mt-1.5 text-base font-bold text-[#0F2942]">{meta.name}</h2>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                      <span className="font-mono text-xs tabular-nums text-slate-600">
                        {count} records
                      </span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => onNavigate(meta.route as RouteKey)}
                        >
                          {t('activities.btn.open')}
                        </Button>
                        {code !== 'M14' && roleProfile.canCreateOperational && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            icon={<Plus className="h-3.5 w-3.5" />}
                            onClick={() => onNavigate(meta.route as RouteKey, 'create')}
                          >
                            {t('activities.btn.new')}
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <ModuleWorkspace
      key={mode}
      moduleCode={mode}
      state={state}
      currentUser={currentUser}
      initialSubTab={initialSubTab}
      prefillContext={prefillContext}
      locMap={locMap}
      onNavigate={onNavigate}
      onSaveRecord={onSaveRecord}
      onDeleteRecord={onDeleteRecord}
      onTransitionRecord={onTransitionRecord}
      onCreateLinkedDocument={onCreateLinkedDocument}
      onCreateFollowUpTask={onCreateFollowUpTask}
    />
  );
};

export interface ModuleWorkspaceProps {
  moduleCode: ModuleCode;
  state: CentralAppState;
  currentUser: UserAccount;
  initialSubTab?: string;
  initialRecordId?: string;
  embeddedInParent?: boolean;
  prefillContext?: NavigationPrefillContext;
  locMap?: Map<string, CentralAppState['locations'][number]>;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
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

export const ModuleWorkspace: React.FC<ModuleWorkspaceProps> = ({
  moduleCode,
  state,
  currentUser,
  initialSubTab,
  initialRecordId,
  embeddedInParent = false,
  prefillContext,
  locMap: providedLocMap,
  onNavigate,
  onSaveRecord,
  onDeleteRecord,
  onTransitionRecord,
  onCreateLinkedDocument,
  onCreateFollowUpTask,
}) => {
  const { t } = useI18n();
  const locMap = useMemo(
    () => providedLocMap || new Map(state.locations.map((l) => [l.id, l])),
    [providedLocMap, state.locations]
  );
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const meta = MODULE_METADATA[moduleCode];
  const subModuleDef = getSubModuleDefinition(moduleCode);
  const hasModuleAccess = canAccessModule(currentUser, moduleCode);

  const [activeTab, setActiveTab] = useState<'register' | 'create' | 'ledger'>(
    initialSubTab === 'create' ? 'create' : 'register'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(
    initialRecordId || prefillContext?.recordId || null
  );
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [formWarnings, setFormWarnings] = useState<string[]>([]);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [returnReasonDraft, setReturnReasonDraft] = useState('');
  const [m08ObsNote, setM08ObsNote] = useState('');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrLookupQuery, setQrLookupQuery] = useState('');
  const [decryptedNote, setDecryptedNote] = useState<string | null>(null);
  const [confirmDeleteRecordId, setConfirmDeleteRecordId] = useState<string | null>(null);
  const [useAutomatedSchemaForm, setUseAutomatedSchemaForm] = useState(false);
  const automatedSchema = useMemo(() => getFormSchemaByModule(moduleCode), [moduleCode]);

  useEffect(() => {
    setActiveTab(initialSubTab === 'create' ? 'create' : 'register');
  }, [initialSubTab, moduleCode]);

  useEffect(() => {
    const targetId = initialRecordId || prefillContext?.recordId;
    if (targetId) {
      setSelectedId(targetId);
      setActiveTab('register');
    }
  }, [initialRecordId, prefillContext?.recordId]);

  const defaultLoc = resolveSelectionFromId(
    state.locations,
    prefillContext?.locationId || currentUser.assignedLocationId || 'loc-wr-adaa'
  );

  const buildEmptyDraft = (): OperationalRecord => {
    const now = Date.now();
    const parentCode = getParentModuleCodeForModule(moduleCode);
    return {
      id: `rec-${moduleCode.toLowerCase()}-${now}`,
      module: moduleCode,
      ...(parentCode ? { parentModuleCode: parentCode } : {}),
      referenceCode: `${moduleCode}-${new Date().getFullYear()}-${String(now).slice(-4)}`,
      title: prefillContext?.canonicalActivityLabel ? `${prefillContext.canonicalActivityLabel} — Field Entry` : '',
      summary: prefillContext?.departmentCode ? `Department ${prefillContext.departmentCode}` : '',
      status: 'DRAFT',
      confidentiality: moduleCode === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
      locationId: defaultLoc.effectiveLocationId,
      regionId: defaultLoc.regionId,
      zoneId: defaultLoc.zoneId,
      woredaId: defaultLoc.woredaId,
      kebeleId: defaultLoc.kebeleId,
      coordinateSource: 'CENTROID_ESTIMATED',
      reportingPeriod: prefillContext?.reportingPeriod || state.config.activeReportingPeriod || '2026-Q4',
      quantity: 0,
      unit:
        moduleCode === 'M04'
          ? 'kg'
          : moduleCode === 'M01' || moduleCode === 'M05' || moduleCode === 'M08'
            ? 'ha'
            : moduleCode === 'M09'
              ? 'seedlings'
              : 'units',
      ...(moduleCode === 'M01' ? { registrationStatus: 'ACTIVE', plotCount: 1, householdSize: 1 } : {}),
      ...(moduleCode === 'M02' ? { assignedExtensionOfficer: currentUser.name, scoutingSeverity: 'LOW' } : {}),
      ...(moduleCode === 'M03' ? { participantCategory: 'FARMER', femaleParticipants: 0, maleParticipants: 0, youthParticipants: 0 } : {}),
      ...(moduleCode === 'M07' ? { complianceStatus: 'COMPLIANT' } : {}),
      ...(moduleCode === 'M08' ? { siteCondition: 'STABILIZING', rehabilitationStatus: 'MONITORED' as const } : {}),
      movementType: moduleCode === 'M04' ? 'RECEIPT' : undefined,
      caseStage: moduleCode === 'M15' ? 'INTAKE' : undefined,
      grievanceCategory: moduleCode === 'M15' ? 'INPUT_ALLOCATION' : undefined,
      organizationUnitId: state.config.organizationUnitId,
      createdByUserId: currentUser.id,
      createdAt: now,
      updatedAt: now,
    };
  };

  const [draft, setDraft] = useState<OperationalRecord>(buildEmptyDraft);

  const allReadableRecords = useMemo(
    () =>
      filterReadableRecords(
        currentUser,
        state.records,
        state.locations,
        state.config.enforceStrictLocationScope
      ),
    [currentUser, state.records, state.locations, state.config.enforceStrictLocationScope]
  );

  const moduleRecords = useMemo(() => {
    return allReadableRecords
      .filter((r) => r.module === moduleCode)
      .filter((r) => (statusFilter === 'ALL' ? true : r.status === statusFilter))
      .filter((r) => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return true;
        return (
          r.title.toLowerCase().includes(q) ||
          r.referenceCode.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q) ||
          (r.farmerId || '').toLowerCase().includes(q) ||
          (r.schemeCode || '').toLowerCase().includes(q) ||
          (r.schemeName || '').toLowerCase().includes(q) ||
          (r.wuaName || '').toLowerCase().includes(q) ||
          (r.watershedSite || '').toLowerCase().includes(q) ||
          (r.nurseryName || '').toLowerCase().includes(q) ||
          (r.ipcNumber || '').toLowerCase().includes(q) ||
          (r.projectCode || '').toLowerCase().includes(q) ||
          (r.itemSku || '').toLowerCase().includes(q) ||
          (r.lotNumber || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [allReadableRecords, moduleCode, statusFilter, searchQuery]);

  const selectedRecord = useMemo(
    () => moduleRecords.find((r) => r.id === selectedId) || moduleRecords[0] || null,
    [moduleRecords, selectedId]
  );

  const stockBalances = useMemo(
    () =>
      moduleCode === 'M04'
        ? computeM04StockBalances(state.records, state.config.minimumStockThreshold)
        : [],
    [moduleCode, state.records, state.config.minimumStockThreshold]
  );

  const farmersForLinking = useMemo(
    () => allReadableRecords.filter((r) => r.module === 'M01'),
    [allReadableRecords]
  );

  const schemesForLinking = useMemo(
    () => allReadableRecords.filter((r) => r.module === 'M05'),
    [allReadableRecords]
  );

  const domainKpis = useMemo(() => {
    if (moduleCode === 'M01') {
      const farmers = new Set(moduleRecords.map((r) => (r.farmerId || r.id).trim().toLowerCase())).size;
      const households = moduleRecords.reduce((s, r) => s + (r.householdSize ?? 0), 0);
      const landHa = moduleRecords.reduce((s, r) => s + (r.landSizeHa ?? r.quantity ?? 0), 0);
      const plots = moduleRecords.reduce((s, r) => s + (r.plotCount ?? 1), 0);
      return [
        { label: 'Unique Farmers', value: String(farmers) },
        { label: 'Household Members', value: households.toLocaleString() },
        { label: 'Total Land (ha)', value: `${Number(landHa.toFixed(2))} ha` },
        { label: 'Registered Plots', value: String(plots) },
      ];
    }
    if (moduleCode === 'M03') {
      const uniqueIds = new Set<string>();
      let unkeyed = 0;
      for (const r of moduleRecords) {
        if (r.participantIds && r.participantIds.length > 0) {
          for (const pid of r.participantIds) uniqueIds.add(pid.trim().toLowerCase());
        } else {
          unkeyed += (r.femaleParticipants ?? 0) + (r.maleParticipants ?? 0) || (r.quantity ?? 0);
        }
      }
      const avgAdopt =
        moduleRecords.length > 0
          ? Math.round(moduleRecords.reduce((s, r) => s + (r.adoptionRatePct ?? 0), 0) / moduleRecords.length)
          : 0;
      return [
        { label: 'Sessions', value: String(moduleRecords.length) },
        { label: 'Deduplicated Participants', value: String(uniqueIds.size + unkeyed) },
        { label: 'Female Trainees', value: String(moduleRecords.reduce((s, r) => s + (r.femaleParticipants ?? 0), 0)) },
        { label: 'Avg Adoption Rate', value: `${avgAdopt}%` },
      ];
    }
    if (moduleCode === 'M06') {
      const budget = moduleRecords.reduce((s, r) => s + (r.approvedBudgetEtb ?? 0), 0);
      const certified = moduleRecords.reduce((s, r) => s + (r.certifiedAmountEtb ?? r.financialAmountEtb ?? 0), 0);
      const actual = moduleRecords.reduce((s, r) => s + (r.actualExpenditureEtb ?? 0), 0);
      const avgPct =
        moduleRecords.length > 0
          ? Math.round(moduleRecords.reduce((s, r) => s + (r.completionPct ?? 0), 0) / moduleRecords.length)
          : 0;
      return [
        { label: 'Approved Budget', value: `${budget.toLocaleString()} ETB` },
        { label: 'Certified IPCs', value: `${certified.toLocaleString()} ETB` },
        { label: 'Actual Expenditure', value: `${actual.toLocaleString()} ETB` },
        { label: 'Avg Completion', value: `${avgPct}%` },
      ];
    }
    if (moduleCode === 'M08') {
      const planned = moduleRecords.reduce((s, r) => s + (r.plannedTreatedHa ?? 0), 0);
      const treated = moduleRecords.reduce((s, r) => s + (r.treatedAreaHa ?? r.quantity ?? 0), 0);
      const community = moduleRecords.reduce((s, r) => s + (r.communityParticipants ?? 0), 0);
      return [
        { label: 'Watershed Sites', value: String(moduleRecords.length) },
        { label: 'Planned Area', value: `${Number(planned.toFixed(1))} ha` },
        { label: 'Treated Area', value: `${Number(treated.toFixed(1))} ha` },
        { label: 'Community Participants', value: community.toLocaleString() },
      ];
    }
    if (moduleCode === 'M09') {
      const produced = moduleRecords.reduce((s, r) => s + (r.seedlingsProduced ?? r.quantity ?? 0), 0);
      const dispatched = moduleRecords.reduce((s, r) => s + (r.seedlingsDispatched ?? 0), 0);
      const planted = moduleRecords.reduce((s, r) => s + (r.plantedSeedlings ?? 0), 0);
      const avgSurv =
        moduleRecords.length > 0
          ? Math.round(moduleRecords.reduce((s, r) => s + (r.survivalPct ?? 0), 0) / moduleRecords.length)
          : 0;
      return [
        { label: 'Produced Seedlings', value: produced.toLocaleString() },
        { label: 'Dispatched', value: dispatched.toLocaleString() },
        { label: 'Planted', value: planted.toLocaleString() },
        { label: 'Avg Survival', value: `${avgSurv}%` },
      ];
    }
    return [];
  }, [moduleCode, moduleRecords]);

  const qrDecodedMatch = useMemo(() => {
    if (moduleCode !== 'M11' || !qrLookupQuery.trim()) return null;
    const parsed = parseM11QrPayload(qrLookupQuery);
    const refToken = (parsed?.ref || parsed?.batch || qrLookupQuery).trim().toLowerCase();
    const matched = state.records.find(
      (r) =>
        r.module === 'M11' &&
        (r.referenceCode.toLowerCase() === refToken ||
          (r.lotNumber || '').toLowerCase() === refToken)
    );
    return { parsed, matched };
  }, [moduleCode, qrLookupQuery, state.records]);

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setFormWarnings(['Geolocation API unavailable in this browser; enter coordinates manually or rely on Admin Centroid.']);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraft((d) => ({
          ...d,
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
          gpsAccuracyM: Number(pos.coords.accuracy.toFixed(1)),
          coordinateSource: 'VERIFIED_GPS',
        }));
      },
      () => {
        setFormWarnings(['GPS fix unavailable offline/indoor; retaining estimated administrative unit centroid.']);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleSubmitForm = async (targetStatus: RecordVerificationStatus) => {
    const candidate: OperationalRecord = {
      ...draft,
      status: targetStatus,
      confidentiality: moduleCode === 'M15' ? 'CONFIDENTIAL_M15' : draft.confidentiality,
      qrPayload: moduleCode === 'M11' ? buildM11QrPayload(draft) : draft.qrPayload,
      updatedAt: Date.now(),
    };

    if (moduleCode === 'M15') {
      try {
        candidate.encryptedPayload = await encryptConfidentialText(
          JSON.stringify({
            title: candidate.title,
            summary: candidate.summary,
            resolutionSummary: candidate.resolutionSummary,
            category: candidate.grievanceCategory,
            caseStage: candidate.caseStage,
            assignedOfficerId: candidate.assignedOfficerId,
          })
        );
      } catch (err) {
        setFormErrors([
          err instanceof Error
            ? err.message
            : 'Unable to seal confidential M15 payload. Record not saved.',
        ]);
        return;
      }
    }

    const outcome = validateOperationalRecord(
      candidate,
      state.records,
      state.config.minimumStockThreshold
    );
    setFormErrors(outcome.errors);
    setFormWarnings(outcome.warnings);
    if (!outcome.valid) return;

    const saveRes = await onSaveRecord(candidate, !editingRecordId);
    if (saveRes && saveRes.ok === false) {
      setFormErrors([
        saveRes.error || 'Offline persistence failed. Your draft remains open and intact.',
      ]);
      return;
    }
    setEditingRecordId(null);
    setSelectedId(candidate.id);
    setDraft(buildEmptyDraft());
    setActiveTab('register');
  };

  const startEdit = async (rec: OperationalRecord) => {
    let nextDraft: OperationalRecord = { ...rec };
    if (
      rec.module === 'M15' &&
      rec.encryptedPayload &&
      (rec.title === SEALED_M15_PLACEHOLDER ||
        rec.summary === SEALED_M15_PLACEHOLDER ||
        rec.resolutionSummary === SEALED_M15_PLACEHOLDER)
    ) {
      try {
        const plain = await decryptConfidentialText(rec.encryptedPayload);
        const parsed = JSON.parse(plain) as Partial<{
          title: string;
          summary: string;
          resolutionSummary: string;
          category: OperationalRecord['grievanceCategory'];
          caseStage: OperationalRecord['caseStage'];
          assignedOfficerId: string;
        }>;
        nextDraft = {
          ...nextDraft,
          title: parsed.title || nextDraft.title,
          summary: parsed.summary || nextDraft.summary,
          resolutionSummary: parsed.resolutionSummary ?? nextDraft.resolutionSummary,
          grievanceCategory: parsed.category || nextDraft.grievanceCategory,
          caseStage: parsed.caseStage || nextDraft.caseStage,
          assignedOfficerId: parsed.assignedOfficerId ?? nextDraft.assignedOfficerId,
        };
      } catch (err) {
        setFormErrors([
          `Unable to decrypt M15 case payload for editing: ${
            err instanceof Error ? err.message : 'Vault decryption error'
          }`,
        ]);
        return;
      }
    }
    setEditingRecordId(rec.id);
    setDraft(nextDraft);
    setFormErrors([]);
    setFormWarnings([]);
    setActiveTab('create');
  };

  const handleExportCsv = () => {
    const headers = ['Reference', 'Title', 'Status', 'Location', 'Period', 'Quantity', 'Unit', 'Financial ETB', 'Updated'];
    const rows = moduleRecords.map((r) => [
      r.referenceCode,
      r.title,
      r.status,
      locMap.get(r.locationId)?.name || r.locationId,
      r.reportingPeriod,
      r.quantity ?? '',
      r.unit ?? '',
      r.financialAmountEtb ?? '',
      new Date(r.updatedAt).toISOString(),
    ]);
    triggerFileDownload(
      `bqqu-${moduleCode.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsvString(headers, rows),
      'text/csv;charset=utf-8'
    );
  };

  const handleDecryptM15 = async (rec: OperationalRecord) => {
    if (!rec.encryptedPayload) {
      setDecryptedNote(rec.resolutionSummary || rec.summary);
      return;
    }
    try {
      const plain = await decryptConfidentialText(rec.encryptedPayload);
      setDecryptedNote(plain);
    } catch (err) {
      setDecryptedNote(`Decryption error: ${err instanceof Error ? err.message : 'failed'}`);
    }
  };

  if (!hasModuleAccess) {
    return (
      <InlineAlert tone="danger" title={`Access Restricted (${moduleCode} — ${meta.name})`}>
        Your active role ({roleProfile.label}) is not authorized to view or process records in {meta.name}.
      </InlineAlert>
    );
  }

  const moduleTabs = [
    { id: 'register' as const, label: 'Register', count: moduleRecords.length },
    ...(moduleCode === 'M04'
      ? [{ id: 'ledger' as const, label: 'Stock Balances', count: stockBalances.length }]
      : []),
    ...(roleProfile.canCreateOperational
      ? [{
          id: 'create' as const,
          label: editingRecordId ? 'Edit Record' : 'New Entry',
          icon: <Plus className="h-3.5 w-3.5" />,
        }]
      : []),
  ];

  return (
    <div className="space-y-5">
      {embeddedInParent && subModuleDef ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div>
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#15803D]">
              Sub-Module {subModuleDef.subCode} · Legacy {moduleCode}
            </div>
            <h2 className="text-base font-bold text-[#0F2942]">{subModuleDef.title}</h2>
            <p className="text-xs text-slate-600">{subModuleDef.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StandardTabs
              tabs={moduleTabs}
              activeTab={activeTab}
              onChange={(nextTab) => {
                if (nextTab === 'create' && !editingRecordId) {
                  setDraft(buildEmptyDraft());
                  setFormErrors([]);
                  setFormWarnings([]);
                }
                setActiveTab(nextTab);
              }}
              ariaLabel={`${moduleCode} workspace tabs`}
            />
            {roleProfile.canExportData && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<Download className="h-3.5 w-3.5" />}
                onClick={handleExportCsv}
              >
                {t('activities.btn.exportCsv')}
              </Button>
            )}
            {onNavigate && (
              <UniversalTableQuickTrigger
                tableName="implementation_records"
                label={t('activities.btn.manageTable')}
                compact
                onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
              />
            )}
          </div>
        </div>
      ) : (
        <PageHeader
          eyebrow={`${subModuleDef ? `Sub-Module ${subModuleDef.subCode} · ` : ''}${moduleCode} · ${meta.category}${moduleCode === 'M15' ? ' · AES-GCM-256 CONFIDENTIAL VAULT' : ''}`}
          title={subModuleDef ? subModuleDef.title : meta.name}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {onNavigate && (
                <UniversalTableQuickTrigger
                  tableName="implementation_records"
                  label={t('activities.btn.manageTable')}
                  compact
                  onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
                />
              )}
              {roleProfile.canExportData && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  icon={<Download className="h-3.5 w-3.5" />}
                  onClick={handleExportCsv}
                >
                  {t('activities.btn.exportCsv')}
                </Button>
              )}
            </div>
          }
          meta={
            <StandardTabs
              tabs={moduleTabs}
              activeTab={activeTab}
              onChange={(nextTab) => {
                if (nextTab === 'create' && !editingRecordId) {
                  setDraft(buildEmptyDraft());
                  setFormErrors([]);
                  setFormWarnings([]);
                }
                setActiveTab(nextTab);
              }}
              ariaLabel={`${moduleCode} workspace tabs`}
            />
          }
        />
      )}

      {feedbackBanner && (
        <InlineAlert
          tone="success"
          title="Action Completed"
          action={
            <Button variant="ghost" size="sm" onClick={() => setFeedbackBanner(null)}>
              Dismiss
            </Button>
          }
        >
          {feedbackBanner}
        </InlineAlert>
      )}

      {/* M04 Live Stock Balance Ledger Tab */}
      {activeTab === 'ledger' && moduleCode === 'M04' && (
        <DataTableContainer
          title="M04 Net Stock Balances & Valuation"
          subtitle={`Low-Stock Threshold: ${state.config.minimumStockThreshold} units`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">SKU</th>
                  <th className="px-4 py-2.5 font-semibold">Item Name</th>
                  <th className="px-4 py-2.5 font-semibold">Warehouse</th>
                  <th className="px-4 py-2.5 font-semibold">Lot</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Balance</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Valuation (ETB)</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stockBalances.map((b) => (
                  <tr key={b.key} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">{b.itemSku}</td>
                    <td className="px-4 py-2.5 text-slate-800">{b.itemName}</td>
                    <td className="px-4 py-2.5 text-slate-600">{b.warehouse}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{b.lotNumber}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#0F2942]">
                      {b.balance.toLocaleString()} {b.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {b.totalValuationEtb.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {b.lowStock ? (
                        <StatusBadge status="LOW_STOCK" label="LOW STOCK" tone="warning" size="sm" />
                      ) : (
                        <StatusBadge status="GOOD" label="Nominal" tone="success" size="sm" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DataTableContainer>
      )}

      {/* Create / Edit Form */}
      {activeTab === 'create' && (
        <Card padding="lg" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0F2942]">
              {editingRecordId ? `Edit ${moduleCode} Record` : `Register New ${meta.shortName} Record`}
            </h2>
            {automatedSchema && (
              <Button
                type="button"
                variant={useAutomatedSchemaForm ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setUseAutomatedSchemaForm((v) => !v)}
              >
                {useAutomatedSchemaForm
                  ? 'Classic Module Entry Layout'
                  : 'Automated Schema Form (Templates & Validation)'}
              </Button>
            )}
          </div>

          {useAutomatedSchemaForm && automatedSchema ? (
            <AutomatedFormGenerator
              schema={automatedSchema}
              state={state}
              currentUser={currentUser}
              initialValues={draft as unknown as Record<string, unknown>}
              editingId={editingRecordId || undefined}
              mode={editingRecordId ? 'edit' : 'create'}
              onCancel={() => {
                setUseAutomatedSchemaForm(false);
                setActiveTab('register');
              }}
              onSubmit={async (values, submitMode) => {
                const merged: OperationalRecord = {
                  ...draft,
                  ...(values as Partial<OperationalRecord>),
                  status: submitMode === 'DRAFT' ? 'DRAFT' : 'SUBMITTED',
                  confidentiality: moduleCode === 'M15' ? 'CONFIDENTIAL_M15' : draft.confidentiality,
                  updatedAt: Date.now(),
                };
                if (moduleCode === 'M11') {
                  merged.qrPayload = buildM11QrPayload(merged);
                }
                if (moduleCode === 'M15') {
                  merged.encryptedPayload = await encryptConfidentialText(
                    JSON.stringify({
                      title: merged.title,
                      summary: merged.summary,
                      resolutionSummary: merged.resolutionSummary,
                      category: merged.grievanceCategory,
                      caseStage: merged.caseStage,
                      assignedOfficerId: merged.assignedOfficerId,
                    })
                  );
                }
                const saveRes = await onSaveRecord(merged, !editingRecordId);
                if (saveRes && saveRes.ok === false) {
                  throw new Error(saveRes.error || 'Offline persistence failed.');
                }
                setEditingRecordId(null);
                setSelectedId(merged.id);
                setDraft(buildEmptyDraft());
                setUseAutomatedSchemaForm(false);
                setActiveTab('register');
              }}
            />
          ) : (
            <>

          {formErrors.length > 0 && (
            <InlineAlert tone="danger" title="Validation Errors">
              <ul className="list-disc pl-4 space-y-0.5">
                {formErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </InlineAlert>
          )}
          {formWarnings.length > 0 && (
            <InlineAlert tone="warning" title="Verification Warnings">
              <ul className="list-disc pl-4 space-y-0.5">
                {formWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </InlineAlert>
          )}

          {/* Core Identity Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Reference Code" htmlFor="rec-ref-code">
              <StandardInput
                id="rec-ref-code"
                type="text"
                value={draft.referenceCode}
                onChange={(e) => setDraft({ ...draft, referenceCode: e.target.value })}
                className="font-mono text-xs"
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="Record Title" htmlFor="rec-title" required>
                <StandardInput
                  id="rec-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder={`Enter descriptive ${meta.shortName} title...`}
                />
              </FormField>
            </div>
          </div>

          {/* 4-Level Cascading Administrative Location Selector */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
            <CascadingLocationSelector
              locations={state.locations}
              value={draft.locationId}
              onChange={(sel) =>
                setDraft({
                  ...draft,
                  locationId: sel.effectiveLocationId,
                  regionId: sel.regionId,
                  zoneId: sel.zoneId,
                  woredaId: sel.woredaId,
                  kebeleId: sel.kebeleId,
                })
              }
            />
          </div>

          {/* GPS & Period */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Reporting Period</label>
              <input
                type="text"
                value={draft.reportingPeriod}
                onChange={(e) => setDraft({ ...draft, reportingPeriod: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Quantity</label>
              <input
                type="number"
                value={draft.quantity ?? 0}
                onChange={(e) => setDraft({ ...draft, quantity: Number(e.target.value) })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Unit</label>
              <input
                type="text"
                value={draft.unit || ''}
                onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={handleCaptureGps}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-emerald-700" />
                {draft.coordinateSource === 'VERIFIED_GPS'
                  ? `GPS: ${draft.latitude}, ${draft.longitude}`
                  : 'Capture Field GPS'}
              </button>
            </div>
          </div>

          {/* Module-Specific Domain Fields */}
          {moduleCode === 'M01' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Farmer / HH ID *</label>
                <input
                  type="text"
                  value={draft.farmerId || ''}
                  onChange={(e) => setDraft({ ...draft, farmerId: e.target.value })}
                  placeholder="FRM-ES-AD-XXXX"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Phone (+251...)</label>
                <input
                  type="text"
                  value={draft.farmerPhone || ''}
                  onChange={(e) => setDraft({ ...draft, farmerPhone: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Registration Status</label>
                <select
                  value={draft.registrationStatus || 'ACTIVE'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      registrationStatus: e.target.value as OperationalRecord['registrationStatus'],
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Household Size</label>
                <input
                  type="number"
                  value={draft.householdSize ?? 1}
                  onChange={(e) => setDraft({ ...draft, householdSize: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Household Relation</label>
                <input
                  type="text"
                  value={draft.householdRelation || ''}
                  onChange={(e) => setDraft({ ...draft, householdRelation: e.target.value })}
                  placeholder="Household Head / Spouse"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Plot Code</label>
                <input
                  type="text"
                  value={draft.plotCode || ''}
                  onChange={(e) => setDraft({ ...draft, plotCode: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Primary Crop</label>
                <input
                  type="text"
                  value={draft.primaryCrop || ''}
                  onChange={(e) => setDraft({ ...draft, primaryCrop: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Number of Plots</label>
                <input
                  type="number"
                  value={draft.plotCount ?? 1}
                  onChange={(e) => setDraft({ ...draft, plotCount: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Land Size (ha)</label>
                <input
                  type="number"
                  step="0.01"
                  value={draft.landSizeHa ?? draft.quantity ?? 0}
                  onChange={(e) => {
                    const ha = Number(e.target.value);
                    setDraft({ ...draft, landSizeHa: ha, quantity: ha, unit: draft.unit || 'ha' });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {moduleCode === 'M02' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Linked Farmer Record</label>
                <select
                  value={draft.linkedFarmerRecordId || ''}
                  onChange={(e) => setDraft({ ...draft, linkedFarmerRecordId: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">— Optional Farmer Link —</option>
                  {farmersForLinking.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.farmerId || f.referenceCode} — {f.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Assigned Extension Officer</label>
                <input
                  type="text"
                  value={draft.assignedExtensionOfficer || ''}
                  onChange={(e) => setDraft({ ...draft, assignedExtensionOfficer: e.target.value })}
                  placeholder={currentUser.name}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Visit Purpose</label>
                <input
                  type="text"
                  value={draft.visitPurpose || ''}
                  onChange={(e) => setDraft({ ...draft, visitPurpose: e.target.value })}
                  placeholder="Pest scouting, soil check, input follow-up"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Crop Observation / Stage</label>
                <input
                  type="text"
                  value={draft.cropStage || ''}
                  onChange={(e) => setDraft({ ...draft, cropStage: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Scouting Severity</label>
                <select
                  value={draft.scoutingSeverity || 'LOW'}
                  onChange={(e) =>
                    setDraft({ ...draft, scoutingSeverity: e.target.value as OperationalRecord['scoutingSeverity'] })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="LOW">LOW</option>
                  <option value="MODERATE">MODERATE</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Latitude (GPS)</label>
                  <input
                    type="number"
                    step="0.00001"
                    value={draft.latitude ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        latitude: e.target.value === '' ? undefined : Number(e.target.value),
                        coordinateSource: e.target.value !== '' && draft.longitude !== undefined ? 'VERIFIED_GPS' : draft.coordinateSource,
                      })
                    }
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Longitude (GPS)</label>
                  <input
                    type="number"
                    step="0.00001"
                    value={draft.longitude ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        longitude: e.target.value === '' ? undefined : Number(e.target.value),
                        coordinateSource: draft.latitude !== undefined && e.target.value !== '' ? 'VERIFIED_GPS' : draft.coordinateSource,
                      })
                    }
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Advisory Recommendation</label>
                <input
                  type="text"
                  value={draft.advisoryNote || ''}
                  onChange={(e) => setDraft({ ...draft, advisoryNote: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Follow-Up Action</label>
                <input
                  type="text"
                  value={draft.followUpAction || ''}
                  onChange={(e) => setDraft({ ...draft, followUpAction: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {moduleCode === 'M03' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Training Topic / Programme</label>
                <input
                  type="text"
                  value={draft.trainingTopic || ''}
                  onChange={(e) => setDraft({ ...draft, trainingTopic: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Participant Category</label>
                <select
                  value={draft.participantCategory || 'FARMER'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      participantCategory: e.target.value as OperationalRecord['participantCategory'],
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="FARMER">FARMER</option>
                  <option value="DA_STAFF">DA_STAFF</option>
                  <option value="YOUTH_COOP">YOUTH_COOP</option>
                  <option value="WUA_LEADER">WUA_LEADER</option>
                  <option value="MIXED">MIXED</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Female Participants</label>
                <input
                  type="number"
                  value={draft.femaleParticipants ?? 0}
                  onChange={(e) => setDraft({ ...draft, femaleParticipants: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Male Participants</label>
                <input
                  type="number"
                  value={draft.maleParticipants ?? 0}
                  onChange={(e) => setDraft({ ...draft, maleParticipants: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Youth Participants</label>
                <input
                  type="number"
                  value={draft.youthParticipants ?? 0}
                  onChange={(e) => setDraft({ ...draft, youthParticipants: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Adoption Rate (%)</label>
                <input
                  type="number"
                  value={draft.adoptionRatePct ?? 0}
                  onChange={(e) => setDraft({ ...draft, adoptionRatePct: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Linked Farmer / Lead Participant</label>
                <select
                  value={draft.linkedFarmerRecordId || ''}
                  onChange={(e) => setDraft({ ...draft, linkedFarmerRecordId: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">— Optional Farmer Link —</option>
                  {farmersForLinking.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.farmerId || f.referenceCode} — {f.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.demonstrationConducted)}
                    onChange={(e) => setDraft({ ...draft, demonstrationConducted: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F2942]"
                  />
                  Practical Field Demonstration Conducted
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Participant IDs (comma-separated to prevent double counting)
                </label>
                <input
                  type="text"
                  value={(draft.participantIds || []).join(', ')}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      participantIds: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="FRM-ES-AD-0104, FRM-ES-AD-0105"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Follow-Up / Adoption Outcome</label>
                <input
                  type="text"
                  value={draft.followUpAction || ''}
                  onChange={(e) => setDraft({ ...draft, followUpAction: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {moduleCode === 'M04' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Movement Type *</label>
                <select
                  value={draft.movementType || 'RECEIPT'}
                  onChange={(e) =>
                    setDraft({ ...draft, movementType: e.target.value as OperationalRecord['movementType'] })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="RECEIPT">RECEIPT</option>
                  <option value="ISSUE">ISSUE</option>
                  <option value="TRANSFER">TRANSFER</option>
                  <option value="RETURN">RETURN</option>
                  <option value="ADJUSTMENT">ADJUSTMENT</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Item SKU *</label>
                <input
                  type="text"
                  value={draft.itemSku || ''}
                  onChange={(e) => setDraft({ ...draft, itemSku: e.target.value })}
                  placeholder="FERT-NPSB-50"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Item Name</label>
                <input
                  type="text"
                  value={draft.itemName || ''}
                  onChange={(e) => setDraft({ ...draft, itemName: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Warehouse *</label>
                <input
                  type="text"
                  value={draft.warehouse || ''}
                  onChange={(e) => setDraft({ ...draft, warehouse: e.target.value })}
                  placeholder="Modjo Central Store"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Lot Number</label>
                <input
                  type="text"
                  value={draft.lotNumber || ''}
                  onChange={(e) => setDraft({ ...draft, lotNumber: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Unit Cost (ETB)</label>
                <input
                  type="number"
                  value={draft.unitCostEtb ?? 0}
                  onChange={(e) => {
                    const uc = Number(e.target.value);
                    setDraft({
                      ...draft,
                      unitCostEtb: uc,
                      financialAmountEtb: uc * Number(draft.quantity || 0),
                    });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              {draft.movementType === 'TRANSFER' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Target Warehouse</label>
                  <input
                    type="text"
                    value={draft.targetWarehouse || ''}
                    onChange={(e) => setDraft({ ...draft, targetWarehouse: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              )}
            </div>
          )}

          {moduleCode === 'M05' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Scheme Code</label>
                <input
                  type="text"
                  value={draft.schemeCode || ''}
                  onChange={(e) => setDraft({ ...draft, schemeCode: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Irrigation Scheme Name</label>
                <input
                  type="text"
                  value={draft.schemeName || ''}
                  onChange={(e) => setDraft({ ...draft, schemeName: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Command Area (ha)</label>
                <input
                  type="number"
                  value={draft.commandAreaHa ?? 0}
                  onChange={(e) => setDraft({ ...draft, commandAreaHa: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Canal Length (km)</label>
                <input
                  type="number"
                  step="0.1"
                  value={draft.canalKm ?? 0}
                  onChange={(e) => setDraft({ ...draft, canalKm: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Flow Rate (L/s)</label>
                <input
                  type="number"
                  value={draft.flowRateLs ?? 0}
                  onChange={(e) => setDraft({ ...draft, flowRateLs: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Gate ID</label>
                <input
                  type="text"
                  value={draft.gateId || ''}
                  onChange={(e) => setDraft({ ...draft, gateId: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Operating Schedule</label>
                <input
                  type="text"
                  value={draft.operatingSchedule || ''}
                  onChange={(e) => setDraft({ ...draft, operatingSchedule: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Next Maintenance Due Date</label>
                <input
                  type="date"
                  value={draft.maintenanceDueDate || ''}
                  onChange={(e) => setDraft({ ...draft, maintenanceDueDate: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.gateCalibrated)}
                    onChange={(e) => setDraft({ ...draft, gateCalibrated: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-[#0F2942]"
                  />
                  Gate Calibration &amp; Flow Gauge Verified
                </label>
              </div>
            </div>
          )}

          {moduleCode === 'M06' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Project Code</label>
                <input
                  type="text"
                  value={draft.projectCode || ''}
                  onChange={(e) => setDraft({ ...draft, projectCode: e.target.value })}
                  placeholder="PRJ-OR-2026-01"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Contractor / Unit</label>
                <input
                  type="text"
                  value={draft.contractorRef || ''}
                  onChange={(e) => setDraft({ ...draft, contractorRef: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">IPC Number</label>
                <input
                  type="text"
                  value={draft.ipcNumber || ''}
                  onChange={(e) => setDraft({ ...draft, ipcNumber: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Milestone / Contract Ref</label>
                <input
                  type="text"
                  value={draft.milestoneName || ''}
                  onChange={(e) => setDraft({ ...draft, milestoneName: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Completion (%)</label>
                <input
                  type="number"
                  value={draft.completionPct ?? 0}
                  onChange={(e) => setDraft({ ...draft, completionPct: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Approved Budget (ETB)</label>
                <input
                  type="number"
                  value={draft.approvedBudgetEtb ?? 0}
                  onChange={(e) => setDraft({ ...draft, approvedBudgetEtb: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Certified Amount (ETB)</label>
                <input
                  type="number"
                  value={draft.certifiedAmountEtb ?? draft.financialAmountEtb ?? 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft({ ...draft, certifiedAmountEtb: val, financialAmountEtb: val });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Actual Expenditure (ETB)</label>
                <input
                  type="number"
                  value={draft.actualExpenditureEtb ?? 0}
                  onChange={(e) => setDraft({ ...draft, actualExpenditureEtb: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {moduleCode === 'M07' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Linked Irrigation Scheme (M05)</label>
                <select
                  value={draft.linkedSchemeRecordId || ''}
                  onChange={(e) => {
                    const scheme = schemesForLinking.find((s) => s.id === e.target.value);
                    setDraft({
                      ...draft,
                      linkedSchemeRecordId: e.target.value || undefined,
                      schemeCode: scheme?.schemeCode || draft.schemeCode,
                    });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">— Optional M05 Scheme Link —</option>
                  {schemesForLinking.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.schemeCode || s.referenceCode} — {s.schemeName || s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">WUA Name</label>
                <input
                  type="text"
                  value={draft.wuaName || ''}
                  onChange={(e) => setDraft({ ...draft, wuaName: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Members Count</label>
                <input
                  type="number"
                  value={draft.wuaMembersCount ?? 0}
                  onChange={(e) => setDraft({ ...draft, wuaMembersCount: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Fee Period</label>
                <input
                  type="text"
                  value={draft.feePeriodLabel || draft.reportingPeriod}
                  onChange={(e) => setDraft({ ...draft, feePeriodLabel: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Fee Collected (ETB)</label>
                <input
                  type="number"
                  value={draft.feeCollectedEtb ?? draft.financialAmountEtb ?? 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft({ ...draft, feeCollectedEtb: val, financialAmountEtb: val });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Fee Collection (%)</label>
                <input
                  type="number"
                  value={draft.feeCollectionPct ?? 0}
                  onChange={(e) => setDraft({ ...draft, feeCollectionPct: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">O&amp;M Maintenance Type</label>
                <select
                  value={draft.maintenanceType || 'INSPECTION'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maintenanceType: e.target.value as OperationalRecord['maintenanceType'],
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="INSPECTION">Inspection</option>
                  <option value="DESILTING">Desilting</option>
                  <option value="GATE_REPAIR">Gate Repair</option>
                  <option value="CANAL_LINING">Canal Lining</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Governance Compliance Status</label>
                <select
                  value={draft.complianceStatus || 'COMPLIANT'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      complianceStatus: e.target.value as OperationalRecord['complianceStatus'],
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="COMPLIANT">COMPLIANT</option>
                  <option value="WATCH">WATCH</option>
                  <option value="NON_COMPLIANT">NON_COMPLIANT</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">O&amp;M Maintenance History Note</label>
                <input
                  type="text"
                  value={draft.maintenanceSummary || ''}
                  onChange={(e) => setDraft({ ...draft, maintenanceSummary: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {moduleCode === 'M08' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Watershed Site</label>
                <input
                  type="text"
                  value={draft.watershedSite || ''}
                  onChange={(e) => setDraft({ ...draft, watershedSite: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Conservation / Terracing Practice</label>
                <input
                  type="text"
                  value={draft.practiceType || ''}
                  onChange={(e) => setDraft({ ...draft, practiceType: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Survival / Performance (%)</label>
                <input
                  type="number"
                  value={draft.survivalPerformancePct ?? 80}
                  onChange={(e) =>
                    setDraft({ ...draft, survivalPerformancePct: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Planned Area (ha/km)</label>
                <input
                  type="number"
                  step="0.1"
                  value={draft.plannedTreatedHa ?? 0}
                  onChange={(e) => setDraft({ ...draft, plannedTreatedHa: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Treated Area (ha/km)</label>
                <input
                  type="number"
                  step="0.1"
                  value={draft.treatedAreaHa ?? draft.quantity ?? 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft({ ...draft, treatedAreaHa: val, quantity: val });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Community Group Name</label>
                <input
                  type="text"
                  value={draft.communityGroupName || ''}
                  onChange={(e) => setDraft({ ...draft, communityGroupName: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Community Participants</label>
                <input
                  type="number"
                  value={draft.communityParticipants ?? 0}
                  onChange={(e) => setDraft({ ...draft, communityParticipants: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Site Condition</label>
                <select
                  value={draft.siteCondition || 'STABILIZING'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      siteCondition: e.target.value as OperationalRecord['siteCondition'],
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="DEGRADED">DEGRADED</option>
                  <option value="STABILIZING">STABILIZING</option>
                  <option value="REHABILITATED">REHABILITATED</option>
                  <option value="MAINTAINED">MAINTAINED</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Rehabilitation Status</label>
                <select
                  value={draft.rehabilitationStatus || 'IN_PROGRESS'}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      rehabilitationStatus: e.target.value as OperationalRecord['rehabilitationStatus'],
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="PLANNED">PLANNED</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="MONITORING">MONITORING</option>
                </select>
              </div>
            </div>
          )}

          {moduleCode === 'M09' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Nursery Name</label>
                <input
                  type="text"
                  value={draft.nurseryName || ''}
                  onChange={(e) => setDraft({ ...draft, nurseryName: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Species / Variety</label>
                <input
                  type="text"
                  value={draft.species || ''}
                  onChange={(e) => setDraft({ ...draft, species: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Responsible Officer / Manager</label>
                <input
                  type="text"
                  value={draft.responsiblePerson || ''}
                  onChange={(e) => setDraft({ ...draft, responsiblePerson: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Seedlings Produced</label>
                <input
                  type="number"
                  value={draft.seedlingsProduced ?? draft.quantity ?? 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setDraft({ ...draft, seedlingsProduced: val, quantity: val });
                  }}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Seedlings Dispatched</label>
                <input
                  type="number"
                  value={draft.seedlingsDispatched ?? 0}
                  onChange={(e) => setDraft({ ...draft, seedlingsDispatched: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Planted Seedlings</label>
                <input
                  type="number"
                  value={draft.plantedSeedlings ?? 0}
                  onChange={(e) => setDraft({ ...draft, plantedSeedlings: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Plantation Survival (%)</label>
                <input
                  type="number"
                  value={draft.survivalPct ?? 80}
                  onChange={(e) => setDraft({ ...draft, survivalPct: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Destination / Receiving Location</label>
                <input
                  type="text"
                  value={draft.destinationLocation || draft.receivingLocation || ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      destinationLocation: e.target.value,
                      receivingLocation: e.target.value,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Replacement Needed (seedlings)</label>
                <input
                  type="number"
                  value={draft.replacementNeeded ?? 0}
                  onChange={(e) => setDraft({ ...draft, replacementNeeded: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {(moduleCode === 'M10' || moduleCode === 'M11') && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Crop / Commodity</label>
                <input
                  type="text"
                  value={draft.primaryCrop || ''}
                  onChange={(e) => setDraft({ ...draft, primaryCrop: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {moduleCode === 'M10' ? 'Cooperative / Storage' : 'Batch Origin & Lot'}
                </label>
                <input
                  type="text"
                  value={moduleCode === 'M10' ? draft.cooperativeName || '' : draft.batchOrigin || ''}
                  onChange={(e) =>
                    setDraft(
                      moduleCode === 'M10'
                        ? { ...draft, cooperativeName: e.target.value }
                        : { ...draft, batchOrigin: e.target.value }
                    )
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Quality Grade</label>
                <select
                  value={draft.qualityGrade || 'GRADE_A'}
                  onChange={(e) =>
                    setDraft({ ...draft, qualityGrade: e.target.value as OperationalRecord['qualityGrade'] })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="GRADE_A">GRADE_A</option>
                  <option value="GRADE_B">GRADE_B</option>
                  <option value="GRADE_C">GRADE_C</option>
                  <option value="STANDARD">STANDARD</option>
                </select>
              </div>
              {moduleCode === 'M10' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Moisture (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={draft.moisturePct ?? 12}
                    onChange={(e) => setDraft({ ...draft, moisturePct: Number(e.target.value) })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              )}
              {moduleCode === 'M11' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Lot Number</label>
                  <input
                    type="text"
                    value={draft.lotNumber || ''}
                    onChange={(e) => setDraft({ ...draft, lotNumber: e.target.value })}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          {moduleCode === 'M12' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Species</label>
                <select
                  value={draft.herdSpecies || 'CATTLE'}
                  onChange={(e) =>
                    setDraft({ ...draft, herdSpecies: e.target.value as OperationalRecord['herdSpecies'] })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="CATTLE">CATTLE</option>
                  <option value="SHOATS">SHOATS</option>
                  <option value="POULTRY">POULTRY</option>
                  <option value="CAMEL">CAMEL</option>
                  <option value="APICULTURE">APICULTURE</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Vaccination / Campaign</label>
                <input
                  type="text"
                  value={draft.vaccinationType || ''}
                  onChange={(e) => setDraft({ ...draft, vaccinationType: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Coverage (%)</label>
                <input
                  type="number"
                  value={draft.coveragePct ?? 85}
                  onChange={(e) => setDraft({ ...draft, coveragePct: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {moduleCode === 'M13' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">PSNP Cycle</label>
                <input
                  type="text"
                  value={draft.psnpCycle || ''}
                  onChange={(e) => setDraft({ ...draft, psnpCycle: e.target.value })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Public Work Days</label>
                <input
                  type="number"
                  value={draft.publicWorkDays ?? 0}
                  onChange={(e) => setDraft({ ...draft, publicWorkDays: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Graduation Status</label>
                <select
                  value={draft.graduationStatus || 'ENROLLED'}
                  onChange={(e) =>
                    setDraft({ ...draft, graduationStatus: e.target.value as OperationalRecord['graduationStatus'] })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="ENROLLED">ENROLLED</option>
                  <option value="ON_TRACK">ON_TRACK</option>
                  <option value="GRADUATED">GRADUATED</option>
                  <option value="EXCEPTION">EXCEPTION</option>
                </select>
              </div>
            </div>
          )}

          {moduleCode === 'M15' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-red-100 pt-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-red-900">Grievance Category</label>
                <select
                  value={draft.grievanceCategory || 'INPUT_ALLOCATION'}
                  onChange={(e) =>
                    setDraft({ ...draft, grievanceCategory: e.target.value as OperationalRecord['grievanceCategory'] })
                  }
                  className="w-full rounded-md border border-red-300 px-3 py-2 text-xs"
                >
                  <option value="LAND_BOUNDARY">LAND_BOUNDARY</option>
                  <option value="INPUT_ALLOCATION">INPUT_ALLOCATION</option>
                  <option value="PAYMENT_DISPUTE">PAYMENT_DISPUTE</option>
                  <option value="SAFEGUARD">SAFEGUARD</option>
                  <option value="STAFF_CONDUCT">STAFF_CONDUCT</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-red-900">Case Stage</label>
                <select
                  value={draft.caseStage || 'INTAKE'}
                  onChange={(e) =>
                    setDraft({ ...draft, caseStage: e.target.value as OperationalRecord['caseStage'] })
                  }
                  className="w-full rounded-md border border-red-300 px-3 py-2 text-xs"
                >
                  <option value="INTAKE">INTAKE</option>
                  <option value="ASSIGNED">ASSIGNED</option>
                  <option value="INVESTIGATION">INVESTIGATION</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-red-900">
                  Confidential Investigation / Resolution Summary (AES-GCM Encrypted)
                </label>
                <textarea
                  rows={2}
                  value={draft.resolutionSummary || ''}
                  onChange={(e) => setDraft({ ...draft, resolutionSummary: e.target.value })}
                  className="w-full rounded-md border border-red-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <FormField label="Operational Notes / Summary" htmlFor="rec-summary">
            <StandardTextarea
              id="rec-summary"
              rows={3}
              value={draft.summary}
              onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setActiveTab('register')}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleSubmitForm('DRAFT')}
            >
              Save Draft Offline
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => handleSubmitForm('SUBMITTED')}
            >
              Submit for Verification
            </Button>
          </div>
            </>
          )}
        </Card>
      )}

      {/* Register & Inspector Split */}
      {activeTab === 'register' && (
        <div className="space-y-4">
          {domainKpis.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {domainKpis.map((k) => (
                <Card key={k.label} padding="sm" className="bg-slate-50/70">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {k.label}
                  </div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#0F2942]">
                    {k.value}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* M11 QR Lookup Bar */}
          {moduleCode === 'M11' && (
            <Card padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F2942]">
                  Offline QR Provenance Verification
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={<QrCode className="h-3.5 w-3.5" />}
                  onClick={() => setQrScannerOpen(true)}
                >
                  Scan / Decode QR
                </Button>
              </div>
              <StandardInput
                type="text"
                value={qrLookupQuery}
                onChange={(e) => setQrLookupQuery(e.target.value)}
                placeholder="Paste scanned QR JSON payload or batch reference (e.g. M11-QR-2026-881)..."
                className="font-mono text-xs"
              />
              {qrDecodedMatch && (
                <InlineAlert tone="success" title={qrDecodedMatch.matched ? 'Verified Local Batch' : 'Decoded QR Payload'}>
                  {qrDecodedMatch.matched ? (
                    <>
                      {qrDecodedMatch.matched.title} · Origin: {qrDecodedMatch.matched.batchOrigin} · Grade:{' '}
                      {qrDecodedMatch.matched.qualityGrade}
                    </>
                  ) : (
                    <>{JSON.stringify(qrDecodedMatch.parsed)} (No matching local batch record)</>
                  )}
                </InlineAlert>
              )}
            </Card>
          )}

          {/* Search & Status Filter */}
          <FilterToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={`Search ${meta.shortName} records...`}
          >
            <StandardSelect
              aria-label="Filter records by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-auto min-w-[160px]"
            >
              <option value="ALL">All Statuses</option>
              <option value="DRAFT">DRAFT</option>
              <option value="SUBMITTED">SUBMITTED</option>
              <option value="UNDER_REVIEW">UNDER_REVIEW</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="APPROVED">APPROVED</option>
              <option value="RETURNED">RETURNED</option>
            </StandardSelect>
          </FilterToolbar>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Table */}
            <div className="lg:col-span-7">
              <DataTableContainer
                title={`${meta.shortName} Register`}
                subtitle={`${moduleRecords.length} record(s) matching filters`}
              >
                {moduleRecords.length === 0 ? (
                  <EmptyState
                    title={`No ${moduleCode} records match`}
                    description="Adjust your search filter or create a new operational record."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Ref</th>
                          <th className="px-4 py-2.5 font-semibold">Title</th>
                          <th className="px-4 py-2.5 font-semibold">Location</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {moduleRecords.map((rec) => (
                          <tr
                            key={rec.id}
                            onClick={() => {
                              setSelectedId(rec.id);
                              setDecryptedNote(null);
                            }}
                            className={`cursor-pointer transition-colors ${
                              selectedRecord?.id === rec.id ? 'bg-slate-100' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-[#0F2942] whitespace-nowrap">
                              {rec.referenceCode}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-slate-900">{rec.title}</td>
                            <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                              {locMap.get(rec.locationId)?.name || rec.locationId}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <StatusBadge status={rec.status} size="sm" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </DataTableContainer>
            </div>

            {/* Detail & Workflow Drawer */}
            <Card padding="md" className="lg:col-span-5">
              {selectedRecord ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold">{selectedRecord.referenceCode}</span>
                      <StatusBadge status={selectedRecord.status} size="sm" />
                    </div>
                    <h3 className="mt-1.5 text-base font-bold text-[#0F2942]">{selectedRecord.title}</h3>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">{selectedRecord.summary}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div>
                      <span className="text-slate-500">Location:</span>{' '}
                      <strong className="text-slate-800">
                        {locMap.get(selectedRecord.locationId)?.name || selectedRecord.locationId}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Period:</span>{' '}
                      <strong className="font-mono text-slate-800">{selectedRecord.reportingPeriod}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Quantity:</span>{' '}
                      <strong className="font-mono tabular-nums text-slate-800">
                        {selectedRecord.quantity ?? 0} {selectedRecord.unit || ''}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Position:</span>{' '}
                      <strong className="text-slate-800">
                        {selectedRecord.coordinateSource === 'VERIFIED_GPS'
                          ? 'Verified GPS'
                          : 'Est. Centroid'}
                      </strong>
                    </div>
                  </div>

                  {/* Module-Specific Detail Summary */}
                  {selectedRecord.module === 'M01' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">Cadastre &amp; Farmer Details</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Farmer ID: <strong className="font-mono text-slate-900">{selectedRecord.farmerId || '—'}</strong></span>
                        <span>Status: <strong>{selectedRecord.registrationStatus || 'ACTIVE'}</strong></span>
                        <span>Household Size: <strong>{selectedRecord.householdSize ?? 1}</strong></span>
                        <span>Plot / Crop: <strong>{selectedRecord.plotCode || '—'} · {selectedRecord.primaryCrop || '—'}</strong></span>
                        <span>Plots: <strong>{selectedRecord.plotCount ?? 1}</strong></span>
                        <span>Land: <strong className="font-mono">{selectedRecord.landSizeHa ?? selectedRecord.quantity ?? 0} ha</strong></span>
                      </div>
                      {(() => {
                        const visits = allReadableRecords.filter(
                          (r) => r.module === 'M02' && r.linkedFarmerRecordId === selectedRecord.id
                        );
                        const trainings = allReadableRecords.filter(
                          (r) => r.module === 'M03' && r.linkedFarmerRecordId === selectedRecord.id
                        );
                        if (visits.length === 0 && trainings.length === 0) return null;
                        return (
                          <div className="pt-1.5 border-t border-slate-100 flex flex-wrap gap-2 text-[11px]">
                            {visits.length > 0 && (
                              <button
                                type="button"
                                onClick={() => onNavigate?.('m02', undefined, { recordId: visits[0].id })}
                                className="text-[#15803D] font-semibold hover:underline cursor-pointer"
                              >
                                {visits.length} Extension Visit(s) →
                              </button>
                            )}
                            {trainings.length > 0 && (
                              <button
                                type="button"
                                onClick={() => onNavigate?.('m03', undefined, { recordId: trainings[0].id })}
                                className="text-[#0F2942] font-semibold hover:underline cursor-pointer"
                              >
                                {trainings.length} Training(s) →
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {selectedRecord.module === 'M02' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">Extension &amp; GIS Visit Details</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Officer: <strong>{selectedRecord.assignedExtensionOfficer || '—'}</strong></span>
                        <span>Severity: <strong>{selectedRecord.scoutingSeverity || 'LOW'}</strong></span>
                        <span>Purpose: <strong>{selectedRecord.visitPurpose || '—'}</strong></span>
                        <span>Crop Stage: <strong>{selectedRecord.cropStage || '—'}</strong></span>
                      </div>
                      {selectedRecord.advisoryNote && (
                        <div className="text-slate-700">Advisory: {selectedRecord.advisoryNote}</div>
                      )}
                      {selectedRecord.followUpAction && (
                        <div className="text-slate-700">Follow-up: {selectedRecord.followUpAction}</div>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {selectedRecord.linkedFarmerRecordId && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              onNavigate?.('m01', undefined, { recordId: selectedRecord.linkedFarmerRecordId })
                            }
                          >
                            View Linked Farmer
                          </Button>
                        )}
                        {onCreateFollowUpTask && roleProfile.canCreateOperational && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              const now = Date.now();
                              const res = await onCreateFollowUpTask({
                                id: `tsk-m02-${now}`,
                                title: `Follow-up: ${selectedRecord.title}`,
                                description: selectedRecord.followUpAction || selectedRecord.advisoryNote || selectedRecord.summary,
                                horizon: 'WEEKLY',
                                module: 'M02',
                                locationId: selectedRecord.locationId,
                                assigneeUserId: currentUser.id,
                                linkedRecordId: selectedRecord.id,
                                dueDate: new Date(now + 7 * 86400000).toISOString().slice(0, 10),
                                priority: selectedRecord.scoutingSeverity === 'CRITICAL' ? 'CRITICAL' : 'MEDIUM',
                                status: 'OPEN',
                                organizationUnitId: state.config.organizationUnitId,
                                createdByUserId: currentUser.id,
                                createdAt: now,
                                updatedAt: now,
                              });
                              if (!res || res.ok !== false) {
                                setFeedbackBanner(`Created M02 follow-up task linked to ${selectedRecord.referenceCode}.`);
                              }
                            }}
                          >
                            Create Follow-Up Task
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {selectedRecord.module === 'M03' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">Training &amp; Adoption Summary</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Topic: <strong>{selectedRecord.trainingTopic || '—'}</strong></span>
                        <span>Category: <strong>{selectedRecord.participantCategory || 'FARMER'}</strong></span>
                        <span>Female / Male: <strong>{selectedRecord.femaleParticipants ?? 0} F / {selectedRecord.maleParticipants ?? 0} M</strong></span>
                        <span>Youth / Adoption: <strong>{selectedRecord.youthParticipants ?? 0} Y · {selectedRecord.adoptionRatePct ?? 0}%</strong></span>
                        <span>Demo Conducted: <strong>{selectedRecord.demonstrationConducted ? 'Yes' : 'No'}</strong></span>
                        <span>Distinct IDs: <strong className="font-mono">{selectedRecord.participantIds?.length || 0}</strong></span>
                      </div>
                    </div>
                  )}

                  {selectedRecord.module === 'M05' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">Irrigation Scheme &amp; Gates</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Scheme: <strong>{selectedRecord.schemeName || selectedRecord.schemeCode || '—'}</strong></span>
                        <span>Command Area: <strong className="font-mono">{selectedRecord.commandAreaHa ?? 0} ha</strong></span>
                        <span>Canal / Flow: <strong className="font-mono">{selectedRecord.canalKm ?? 0} km · {selectedRecord.flowRateLs ?? 0} L/s</strong></span>
                        <span>Gate: <strong className="font-mono">{selectedRecord.gateId || '—'} ({selectedRecord.gateCalibrated ? 'Calibrated' : 'Uncalibrated'})</strong></span>
                        {selectedRecord.maintenanceDueDate && (
                          <span>Maintenance Due: <strong className="font-mono">{selectedRecord.maintenanceDueDate}</strong></span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {(() => {
                          const linkedWuas = allReadableRecords.filter(
                            (r) =>
                              r.module === 'M07' &&
                              (r.linkedSchemeRecordId === selectedRecord.id ||
                                (selectedRecord.schemeCode && r.schemeCode === selectedRecord.schemeCode))
                          );
                          if (linkedWuas.length === 0) return null;
                          return (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onNavigate?.('m07', undefined, { recordId: linkedWuas[0].id })}
                            >
                              {linkedWuas.length} Linked WUA(s) →
                            </Button>
                          );
                        })()}
                        {onCreateFollowUpTask && roleProfile.canCreateOperational && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              const now = Date.now();
                              const res = await onCreateFollowUpTask({
                                id: `tsk-m05-${now}`,
                                title: `Scheme Maintenance: ${selectedRecord.schemeName || selectedRecord.title}`,
                                description: `Scheduled inspection & gate calibration for ${selectedRecord.schemeCode || selectedRecord.referenceCode}.`,
                                horizon: 'MONTHLY',
                                module: 'M05',
                                locationId: selectedRecord.locationId,
                                assigneeUserId: currentUser.id,
                                linkedRecordId: selectedRecord.id,
                                dueDate: selectedRecord.maintenanceDueDate || new Date(now + 14 * 86400000).toISOString().slice(0, 10),
                                priority: 'HIGH',
                                status: 'OPEN',
                                organizationUnitId: state.config.organizationUnitId,
                                createdByUserId: currentUser.id,
                                createdAt: now,
                                updatedAt: now,
                              });
                              if (!res || res.ok !== false) {
                                setFeedbackBanner(`Created M05 maintenance task linked to ${selectedRecord.referenceCode}.`);
                              }
                            }}
                          >
                            Create Maintenance Task
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {selectedRecord.module === 'M06' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">Construction &amp; IPC Financials</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Project: <strong className="font-mono">{selectedRecord.projectCode || '—'}</strong></span>
                        <span>IPC #: <strong className="font-mono">{selectedRecord.ipcNumber || '—'}</strong></span>
                        <span>Contractor: <strong>{selectedRecord.contractorRef || '—'}</strong></span>
                        <span>Completion: <strong className="font-mono">{selectedRecord.completionPct ?? 0}%</strong></span>
                        <span>Approved Budget: <strong className="font-mono">{(selectedRecord.approvedBudgetEtb ?? 0).toLocaleString()} ETB</strong></span>
                        <span>Certified / Actual: <strong className="font-mono">{(selectedRecord.certifiedAmountEtb ?? selectedRecord.financialAmountEtb ?? 0).toLocaleString()} / {(selectedRecord.actualExpenditureEtb ?? 0).toLocaleString()} ETB</strong></span>
                      </div>
                    </div>
                  )}

                  {selectedRecord.module === 'M07' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">WUA Governance &amp; Fee Collection</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>WUA: <strong>{selectedRecord.wuaName || '—'}</strong></span>
                        <span>Members: <strong className="font-mono">{selectedRecord.wuaMembersCount ?? 0}</strong></span>
                        <span>Fee Collection: <strong className="font-mono">{selectedRecord.feeCollectionPct ?? 0}% ({(selectedRecord.feeCollectedEtb ?? selectedRecord.financialAmountEtb ?? 0).toLocaleString()} ETB)</strong></span>
                        <span>Compliance: <strong>{selectedRecord.complianceStatus || 'COMPLIANT'}</strong></span>
                      </div>
                      {selectedRecord.linkedSchemeRecordId && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onNavigate?.('m05', undefined, { recordId: selectedRecord.linkedSchemeRecordId })
                          }
                        >
                          Open Linked M05 Scheme →
                        </Button>
                      )}
                    </div>
                  )}

                  {selectedRecord.module === 'M08' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2">
                      <div className="font-bold text-[#0F2942]">Watershed Site &amp; Monitoring Log</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Site: <strong>{selectedRecord.watershedSite || '—'}</strong></span>
                        <span>Practice: <strong>{selectedRecord.practiceType || '—'}</strong></span>
                        <span>Planned / Treated: <strong className="font-mono">{selectedRecord.plannedTreatedHa ?? 0} / {selectedRecord.treatedAreaHa ?? selectedRecord.quantity ?? 0} ha</strong></span>
                        <span>Status: <strong>{selectedRecord.rehabilitationStatus || 'MONITORED'} · {selectedRecord.siteCondition || 'STABILIZING'}</strong></span>
                      </div>
                      {selectedRecord.monitoringObservations && selectedRecord.monitoringObservations.length > 0 && (
                        <div className="border-t border-slate-100 pt-1.5 space-y-1">
                          <div className="text-[11px] font-semibold text-slate-500">
                            Observations ({selectedRecord.monitoringObservations.length})
                          </div>
                          {selectedRecord.monitoringObservations.slice(0, 3).map((obs, idx) => (
                            <div key={`${selectedRecord.id}-obs-${idx}`} className="text-[11px] text-slate-700 bg-slate-50 rounded px-2 py-1">
                              {obs}
                            </div>
                          ))}
                        </div>
                      )}
                      {roleProfile.canEditOperational &&
                        selectedRecord.status !== 'APPROVED' &&
                        selectedRecord.status !== 'VERIFIED' && (
                          <div className="flex gap-1.5 pt-1">
                            <StandardInput
                              type="text"
                              value={m08ObsNote}
                              onChange={(e) => setM08ObsNote(e.target.value)}
                              placeholder="Append watershed monitoring observation..."
                              className="text-xs"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={async () => {
                                const text = m08ObsNote.trim();
                                if (!text) return;
                                const nextObs = `${new Date().toISOString().slice(0, 10)} (${currentUser.name}): ${text}`;
                                const res = await onSaveRecord(
                                  {
                                    ...selectedRecord,
                                    monitoringObservations: [
                                      nextObs,
                                      ...(selectedRecord.monitoringObservations || []),
                                    ],
                                    updatedAt: Date.now(),
                                  },
                                  false
                                );
                                if (!res || res.ok !== false) {
                                  setM08ObsNote('');
                                  setFeedbackBanner('Appended watershed monitoring observation.');
                                }
                              }}
                            >
                              Log Note
                            </Button>
                          </div>
                        )}
                    </div>
                  )}

                  {selectedRecord.module === 'M09' && (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#0F2942]">Forestry Nursery &amp; Seedling Balances</div>
                      <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                        <span>Nursery / Species: <strong>{selectedRecord.nurseryName || '—'} · {selectedRecord.species || '—'}</strong></span>
                        <span>Manager: <strong>{selectedRecord.responsiblePerson || '—'}</strong></span>
                        <span>Produced / Dispatched: <strong className="font-mono">{(selectedRecord.seedlingsProduced ?? selectedRecord.quantity ?? 0).toLocaleString()} / {(selectedRecord.seedlingsDispatched ?? 0).toLocaleString()}</strong></span>
                        <span>Planted / Survival: <strong className="font-mono">{(selectedRecord.plantedSeedlings ?? 0).toLocaleString()} · {selectedRecord.survivalPct ?? 0}%</strong></span>
                        <span>Destination: <strong>{selectedRecord.destinationLocation || selectedRecord.receivingLocation || '—'}</strong></span>
                        <span>Replacement Needed: <strong className="font-mono">{(selectedRecord.replacementNeeded ?? 0).toLocaleString()}</strong></span>
                      </div>
                    </div>
                  )}

                  {moduleCode === 'M11' && (
                    <div className="flex justify-center py-2">
                      <QrCodePreview
                        payload={selectedRecord.qrPayload || buildM11QrPayload(selectedRecord)}
                        label={`Batch ${selectedRecord.lotNumber || selectedRecord.referenceCode}`}
                        fileNamePrefix={selectedRecord.referenceCode}
                      />
                    </div>
                  )}

                  {moduleCode === 'M15' && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs space-y-2">
                      <div className="font-bold text-red-900">
                        Confidential Safeguard Vault ({selectedRecord.caseStage || 'INTAKE'})
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleDecryptM15(selectedRecord)}
                      >
                        Decrypt Case Details
                      </Button>
                      {decryptedNote && (
                        <div className="rounded-lg border border-red-200 bg-white p-2.5 font-mono text-[11px] text-slate-800">
                          {decryptedNote}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Linked Documents & Audit History */}
                  {(() => {
                    const linkedDocs = state.documents.filter(
                      (d) =>
                        d.linkedRecordId === selectedRecord.id &&
                        canReadConfidential(currentUser, d.confidentiality)
                    );
                    const recAudits = state.auditLog
                      .filter((a) => a.entityId === selectedRecord.id)
                      .slice(0, 3);
                    if (linkedDocs.length === 0 && recAudits.length === 0) return null;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
                        {linkedDocs.length > 0 && (
                          <div>
                            <div className="font-bold text-[#0F2942]">
                              Evidence &amp; Linked Documents ({linkedDocs.length})
                            </div>
                            <div className="mt-1 space-y-1">
                              {linkedDocs.slice(0, 3).map((doc) => (
                                <button
                                  key={doc.id}
                                  type="button"
                                  onClick={() => onNavigate?.('documents')}
                                  className="block text-[11px] font-medium text-[#15803D] hover:underline cursor-pointer"
                                >
                                  {doc.docCode} — {doc.title} ({doc.attachments.length} file(s))
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {recAudits.length > 0 && (
                          <div className={linkedDocs.length > 0 ? 'border-t border-slate-200 pt-2' : ''}>
                            <div className="font-bold text-[#0F2942]">Recent Audit History</div>
                            <div className="mt-1 space-y-0.5 text-[11px] text-slate-600">
                              {recAudits.map((aud) => (
                                <div key={aud.id} className="truncate">
                                  <span className="font-mono text-slate-500">
                                    {new Date(aud.timestamp).toLocaleDateString()}
                                  </span>{' '}
                                  · {aud.action} by {aud.userName}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {selectedRecord.returnReason && (
                    <InlineAlert tone="warning" title="Returned for Correction">
                      {selectedRecord.returnReason}
                    </InlineAlert>
                  )}

                  {/* Workflow Actions with SoD Check */}
                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap gap-2">
                      {roleProfile.canEditOperational && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => startEdit(selectedRecord)}
                        >
                          Edit
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        icon={<Printer className="h-3.5 w-3.5" />}
                        onClick={() =>
                          dispatchScreenPrint(
                            `${selectedRecord.module} Record · ${selectedRecord.referenceCode}`,
                            selectedRecord.title,
                            `bqqu-${selectedRecord.referenceCode.toLowerCase()}.html`
                          )
                        }
                      >
                        Print
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        icon={<FileText className="h-3.5 w-3.5" />}
                        onClick={() => onCreateLinkedDocument(selectedRecord)}
                      >
                        Create Linked Document
                      </Button>
                      {(selectedRecord.status === 'DRAFT' || selectedRecord.status === 'RETURNED') && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={async () => {
                            const res = await onTransitionRecord(selectedRecord.id, 'SUBMITTED');
                            if (res && res.ok === false) {
                              setFormErrors([res.error || 'Failed to persist transition.']);
                            }
                          }}
                        >
                          {selectedRecord.status === 'RETURNED' ? 'Resubmit' : 'Submit'}
                        </Button>
                      )}
                      {roleProfile.canVerify &&
                        (selectedRecord.status === 'SUBMITTED' || selectedRecord.status === 'UNDER_REVIEW') && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            onClick={async () => {
                              const check = canVerifyOrApproveEntity(currentUser, selectedRecord, 'VERIFY');
                              if (!check.allowed) {
                                setFormErrors([check.reason || 'Not permitted']);
                                return;
                              }
                              const res = await onTransitionRecord(selectedRecord.id, 'VERIFIED');
                              if (res && res.ok === false) {
                                setFormErrors([res.error || 'Failed to persist verification.']);
                              }
                            }}
                          >
                            Verify
                          </Button>
                        )}
                      {roleProfile.canApprove &&
                        (selectedRecord.status === 'SUBMITTED' ||
                          selectedRecord.status === 'VERIFIED' ||
                          selectedRecord.status === 'UNDER_REVIEW') && (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={async () => {
                              const check = canVerifyOrApproveEntity(currentUser, selectedRecord, 'APPROVE');
                              if (!check.allowed) {
                                setFormErrors([check.reason || 'Not permitted']);
                                return;
                              }
                              const res = await onTransitionRecord(selectedRecord.id, 'APPROVED');
                              if (res && res.ok === false) {
                                setFormErrors([res.error || 'Failed to persist approval.']);
                              }
                            }}
                          >
                            Approve Official
                          </Button>
                        )}
                      {roleProfile.canDeleteOperational && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          onClick={() => setConfirmDeleteRecordId(selectedRecord.id)}
                        >
                          Delete
                        </Button>
                      )}
                    </div>

                    {roleProfile.canReject &&
                      (selectedRecord.status === 'SUBMITTED' || selectedRecord.status === 'UNDER_REVIEW') && (
                        <div className="flex gap-2 pt-1">
                          <StandardInput
                            type="text"
                            value={returnReasonDraft}
                            onChange={(e) => setReturnReasonDraft(e.target.value)}
                            placeholder="Reason to return for correction..."
                            className="text-xs"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            icon={<XCircle className="h-3.5 w-3.5 text-amber-700" />}
                            onClick={async () => {
                              const check = canVerifyOrApproveEntity(currentUser, selectedRecord, 'REJECT');
                              if (!check.allowed) {
                                setFormErrors([check.reason || 'Not permitted']);
                                return;
                              }
                              const res = await onTransitionRecord(
                                selectedRecord.id,
                                'RETURNED',
                                returnReasonDraft || 'Returned for field correction.'
                              );
                              if (res && res.ok === false) {
                                setFormErrors([res.error || 'Failed to persist return action.']);
                                return;
                              }
                              setReturnReasonDraft('');
                            }}
                          >
                            Return
                          </Button>
                        </div>
                      )}
                  </div>
                </div>
              ) : (
                <EmptyState
                  title="No Record Selected"
                  description="Select a record from the register to inspect workflow details, location provenance, and verification controls."
                />
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Fixed M11 QR Scanner Modal using onQrDetected (DEF-01 resolved) */}
      <CameraScannerModal
        isOpen={qrScannerOpen}
        mode="qr_scan"
        onClose={() => setQrScannerOpen(false)}
        onQrDetected={(payload) => {
          setQrLookupQuery(payload);
          setQrScannerOpen(false);
        }}
      />

      <ConfirmDialog
        open={confirmDeleteRecordId !== null}
        onClose={() => setConfirmDeleteRecordId(null)}
        onConfirm={async () => {
          if (confirmDeleteRecordId) {
            const res = await onDeleteRecord(confirmDeleteRecordId);
            if (res && res.ok === false) {
              setFormErrors([res.error || 'Failed to durably delete record.']);
            }
          }
        }}
        title="Delete Operational Record"
        message={`Are you sure you want to permanently remove ${selectedRecord?.referenceCode || 'this record'} from local offline storage? This action will be recorded in the audit log.`}
        confirmLabel="Delete Record"
        destructive
      />
    </div>
  );
};
