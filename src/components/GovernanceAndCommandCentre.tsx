import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Database,
  Download,
  History,
  Layers,
  Lock,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type {
  CentralAppState,
  OrganizationConfig,
  RoleCode,
  RouteKey,
  UserAccount,
} from '../types/bqqu';
import {
  ROLE_PERMISSION_MATRIX,
  canAccessModule,
  canAccessParentModule,
  canReadConfidential,
  filterReadableCorrectiveActions,
  filterReadableDocuments,
  filterReadableIndicators,
  filterReadableO4Reports,
  filterReadableRecords,
  filterReadableReports,
  getRoleProfile,
  isWithinUserScope,
} from '../lib/permissions';
import {
  type BackupAttachmentEntry,
  commitRestoredAttachments,
  createAttachmentBackupArchive,
  estimateStorageFootprintBytes,
  getBridgeDiagnostics,
  type NativeStorageInfo,
  parseAndVerifyBackupArchive,
  pickBackupJsonViaNativeBridge,
  recoverPreRestoreSnapshot,
  requestNativeStorageInfo,
} from '../lib/offlineStorage';
import {
  clearAcceptedSyncHistory,
  dismissSyncEntry,
  getSyncDiagnostics,
  readSyncQueueV2,
  subscribeSyncState,
} from '../lib/syncEngine';
import {
  createPasscodeCredential,
  getVaultKeyStatus,
  verifyPasscodeCredential,
} from '../lib/cryptoVault';
import { MODULE_METADATA, triggerFileDownload } from '../lib/validation';
import {
  PARENT_MODULES,
  getParentModuleCodeForModule,
  getSubModuleDefinition,
} from '../lib/moduleConsolidation';
import { getAllTableDefinitions } from '../lib/tableRegistry';
import type { NavigationPrefillContext } from '../lib/navigation';
import {
  APPROVED_DEPARTMENTS_18,
  AUTHORITATIVE_BASELINE_TOTALS,
  DRAFT_WORKFLOW_POLICY_V04,
  INSTITUTIONAL_DECISION_REGISTER,
  INSTITUTIONAL_ROLE_RECONCILIATION,
  type InstitutionalDecisionEntry,
  PROPOSED_ROLE_RECOMMENDED_MAPPINGS,
  type RoleReconciliationEntry,
} from '../data/approvedBaseline/referenceRegisters';
import {
  fiscalPeriodForIsoDate,
  fiscalYearRange,
  generateEfyFixtureSchedule,
  isoDateToEthiopian,
  localizedEthiopianMonthLabel,
} from '../lib/ethiopianCalendar';
import {
  type ConfigurationVersionSnapshot,
  type ScopeType,
  type UserRoleGrantRecord,
  isRoleGrantEffectiveAt,
  validateConfigurationPayload,
  validateWorkflowPolicyDraft,
} from '../lib/institutionalConfig';
import { isOfflineOnlyRuntime } from '../lib/backendClient';
import {
  createLocalDelegation,
  issueLocalUserRoleGrant,
  publishLocalConfigurationVersion,
  reconcileAllPendingProposedRoles,
  reconcileLocalProposedRole,
  resolveLocalInstitutionalDecision,
  revokeLocalDelegation,
  revokeLocalUserRoleGrant,
  rollbackLocalConfigurationVersion,
} from '../lib/localOfflineService';
import {
  INSTITUTIONAL_WORKFLOW_AUTHORIZATION_REGISTER,
  WORKFLOW_POLICY_REGISTER,
  WORKFLOW_SOD_MATRIX,
  type WorkflowDelegationRecord,
} from '../lib/workflowEngine';
import { useI18n } from '../i18n';
import { getFormSchema } from '../lib/formRegistry';
import { AutomatedFormGenerator } from './forms/AutomatedFormGenerator';
import { UniversalTableQuickTrigger } from './tables/UniversalTableToolbarAndEditor';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTableContainer,
  EmptyState,
  FilterToolbar,
  FormField,
  InlineAlert,
  LanguageAndA11yControls,
  MetricCard,
  PageHeader,
  SectionHeader,
  StandardInput,
  StandardSelect,
  StatusBadge,
} from './ui';

interface GovernanceProps {
  mode: 'configuration' | 'notifications' | 'search' | 'profile' | 'users' | 'audit' | 'storage';
  state: CentralAppState;
  currentUser: UserAccount;
  onNavigate: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
  onLockSession?: () => void;
  textScale?: 'standard' | 'large';
  onChangeTextScale?: (scale: 'standard' | 'large') => void;
  highContrast?: boolean;
  onChangeHighContrast?: (hc: boolean) => void;
  onSaveUser: (user: UserAccount, isNew: boolean, rawPasscode?: string) => void;
  onUpdateConfig: (cfg: OrganizationConfig) => void;
  onDismissNotification: (id: string) => void;
  onSnoozeNotification: (id: string) => void;
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRecordBackupExport?: () => void;
  onRestoreState: (restored: CentralAppState) => void;
  onResetFactorySeed: () => void;
  onRotateMasterKey?: () => Promise<void>;
  onCleanupOrphans?: () => Promise<number>;
  onTriggerSyncNow?: () => Promise<void>;
  onAcceptServerSnapshot?: (clientMutationId: string) => void;
  onRebaseAndRetrySync?: (clientMutationId: string) => Promise<void>;
  onPublishConfigVersion?: (payload: {
    config: Partial<OrganizationConfig>;
    effectiveFrom: string;
    changeReason: string;
  }) => Promise<{ ok: true; version: ConfigurationVersionSnapshot } | { ok: false; error: string }>;
  onRollbackConfigVersion?: (
    versionNumber: number,
    reason: string
  ) => Promise<{ ok: true; restoredVersion: ConfigurationVersionSnapshot } | { ok: false; error: string }>;
  onCreateDelegation?: (payload: {
    delegatorUserId: string;
    delegateUserId: string;
    scopeType: WorkflowDelegationRecord['scopeType'];
    scopeLocationId: string;
    scopeDepartmentId?: string | null;
    reason: string;
    effectiveFrom: number;
    effectiveTo: number;
  }) => Promise<{ ok: true; delegation: WorkflowDelegationRecord } | { ok: false; error: string }>;
  onRevokeDelegation?: (
    delegationId: string,
    reason: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onIssueRoleGrant?: (payload: {
    userId: string;
    roleCode: RoleCode;
    proposedRoleCode?: string | null;
    scopeType: ScopeType;
    scopeDepartmentId?: string | null;
    scopeOrgUnitId?: string | null;
    scopeLocationId: string;
    assignedEntityIds?: string[];
    effectiveFrom: number;
    effectiveTo?: number | null;
    grantReason: string;
  }) => Promise<{ ok: true; grant: UserRoleGrantRecord } | { ok: false; error: string }>;
  onRevokeRoleGrant?: (
    grantId: string,
    reason: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onReconcileProposedRole?: (payload: {
    code: string;
    mappedRuntimeRole: RoleCode | null;
    approvalStatus: 'RECONCILED_RUNTIME_MAPPED' | 'PENDING_DEC_005_DEC_011';
    authorizationNote: string;
    decisionRef?: string;
  }) => Promise<{ ok: true; entry: RoleReconciliationEntry } | { ok: false; error: string }>;
  onReconcileAllPendingRoles?: (payload: {
    authorizationNote: string;
    customMappings?: Record<string, RoleCode>;
    resolveDecisions?: boolean;
  }) => Promise<{ ok: true; reconciledCount: number } | { ok: false; error: string }>;
  onResolveDecision?: (payload: {
    decisionId: string;
    status: 'APPROVED' | 'REQUIRES_INSTITUTIONAL_DECISION';
    approvalAttachment: string;
  }) => Promise<{ ok: true; decision: InstitutionalDecisionEntry } | { ok: false; error: string }>;
}

export const GovernanceAndCommandCentre: React.FC<GovernanceProps> = ({
  mode,
  state,
  currentUser,
  onNavigate,
  onLockSession,
  textScale = 'standard',
  onChangeTextScale,
  highContrast = false,
  onChangeHighContrast,
  onSaveUser,
  onUpdateConfig,
  onDismissNotification,
  onSnoozeNotification,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRecordBackupExport,
  onRestoreState,
  onResetFactorySeed,
  onRotateMasterKey,
  onCleanupOrphans,
  onTriggerSyncNow,
  onAcceptServerSnapshot,
  onRebaseAndRetrySync,
  onPublishConfigVersion,
  onRollbackConfigVersion,
  onCreateDelegation,
  onRevokeDelegation,
  onIssueRoleGrant,
  onRevokeRoleGrant,
  onReconcileProposedRole,
  onReconcileAllPendingRoles,
  onResolveDecision,
}) => {
  const { language, setLanguage, t } = useI18n();
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<
    'ALL' | 'RECORDS' | 'MODULES_TABLES' | 'KPIS' | 'PLANS_TASKS' | 'REPORTS' | 'DOCS_LOCS' | 'HR'
  >('ALL');
  const [notifFilter, setNotifFilter] = useState<'unread' | 'active' | 'dismissed'>('unread');
  const [auditFilter, setAuditFilter] = useState('');
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [useAutoConfigForm, setUseAutoConfigForm] = useState(false);
  const [useAutoDelegationForm, setUseAutoDelegationForm] = useState(false);
  const [useAutoUserForm, setUseAutoUserForm] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmResetSeed, setConfirmResetSeed] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    state: CentralAppState;
    attachments: BackupAttachmentEntry[];
    isArchive: boolean;
    skippedConfidentialAttachments: number;
  } | null>(null);

  // User provisioning & passcode reset drafts
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<RoleCode>('EXTENSION_OFFICER');
  const [newUserProposedRole, setNewUserProposedRole] = useState<string>('');
  const [newUserLoc, setNewUserLoc] = useState('loc-wr-adaa');
  const [newUserDept, setNewUserDept] = useState('');
  const [newUserOrgUnit, setNewUserOrgUnit] = useState('');
  const [newUserScope, setNewUserScope] = useState<ScopeType>('GEOGRAPHIC');
  const [newUserActivityIds, setNewUserActivityIds] = useState('');
  const [newUserPasscode, setNewUserPasscode] = useState('');
  const [resetTargetUserId, setResetTargetUserId] = useState<string | null>(null);
  const [resetPasscodeValue, setResetPasscodeValue] = useState('');

  // Inline user profile / role / scope editing
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserName, setEditUserName] = useState('');
  const [editUserEmail, setEditUserEmail] = useState('');
  const [editUserRole, setEditUserRole] = useState<RoleCode>('EXTENSION_OFFICER');
  const [editUserProposedRole, setEditUserProposedRole] = useState<string>('');
  const [editUserReadOnly, setEditUserReadOnly] = useState(false);
  const [editUserScope, setEditUserScope] = useState<ScopeType>('GEOGRAPHIC');
  const [editUserDept, setEditUserDept] = useState('');
  const [editUserOrgUnit, setEditUserOrgUnit] = useState('');
  const [editUserLoc, setEditUserLoc] = useState('');
  const [editUserActivityIds, setEditUserActivityIds] = useState('');

  // Effective-dated role grants & proposed role reconciliation
  const [roleGrants, setRoleGrants] = useState<UserRoleGrantRecord[]>(
    () => state.userRoleGrants || []
  );
  const [grantUserId, setGrantUserId] = useState(() => state.users[0]?.id || '');
  const [grantRoleCode, setGrantRoleCode] = useState<RoleCode>('SUPERVISOR');
  const [grantProposedRole, setGrantProposedRole] = useState<string>('');
  const [grantScopeType, setGrantScopeType] = useState<ScopeType>('DEPARTMENT');
  const [grantDept, setGrantDept] = useState('D01');
  const [grantLocId, setGrantLocId] = useState(() => state.locations[0]?.id || 'loc-oromia');
  const [grantEffectiveFrom, setGrantEffectiveFrom] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [grantEffectiveTo, setGrantEffectiveTo] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [revokeGrantId, setRevokeGrantId] = useState<string | null>(null);
  const [revokeGrantReason, setRevokeGrantReason] = useState('');

  const [roleReconList, setRoleReconList] = useState<RoleReconciliationEntry[]>(() =>
    state.roleReconciliation && state.roleReconciliation.length > 0
      ? state.roleReconciliation
      : INSTITUTIONAL_ROLE_RECONCILIATION
  );
  const [reconTargetMap, setReconTargetMap] = useState<Record<string, RoleCode>>(() => {
    const initial: Record<string, RoleCode> = {};
    for (const r of INSTITUTIONAL_ROLE_RECONCILIATION) {
      if (r.sourceLayer === 'PROPOSED_SOURCE') {
        initial[r.code] =
          r.mappedRuntimeRole ||
          PROPOSED_ROLE_RECOMMENDED_MAPPINGS[r.code]?.mappedRuntimeRole ||
          'EXTENSION_OFFICER';
      }
    }
    return initial;
  });
  const [reconAuthNote, setReconAuthNote] = useState(
    'Bureau Offline Admin Role Mapping Authorization (DEC-005 / DEC-011)'
  );
  const [reconResolveDecisions, setReconResolveDecisions] = useState(true);
  const [decisionsList, setDecisionsList] = useState<InstitutionalDecisionEntry[]>(() =>
    state.institutionalDecisions && state.institutionalDecisions.length > 0
      ? state.institutionalDecisions
      : INSTITUTIONAL_DECISION_REGISTER
  );
  const [decisionAttachDraft, setDecisionAttachDraft] = useState<Record<string, string>>({});

  // Own profile passcode change draft
  const [currentPin, setCurrentPin] = useState('');
  const [nextPin, setNextPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  // Config draft & Phase 3 Governance sub-tabs
  const [cfgDraft, setCfgDraft] = useState<OrganizationConfig>(state.config);
  const [configSubTab, setConfigSubTab] = useState<
    'settings' | 'hierarchy' | 'calendar' | 'policy' | 'baseline'
  >('settings');
  const [cfgEffectiveFrom, setCfgEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [cfgChangeReason, setCfgChangeReason] = useState('Routine institutional baseline configuration update');
  const [cfgVersions, setCfgVersions] = useState<ConfigurationVersionSnapshot[]>(
    () => state.configurationVersions || []
  );
  const [calendarIsoInput, setCalendarIsoInput] = useState('2026-07-08');
  const [selectedEfyYear, setSelectedEfyYear] = useState<2019 | 2020>(2019);
  const [delegations, setDelegations] = useState<WorkflowDelegationRecord[]>(
    () => state.delegations || []
  );
  const [delDelegatorId, setDelDelegatorId] = useState(() => state.users.find((u) => u.roleCode === 'SUPERVISOR')?.id || state.users[0]?.id || '');
  const [delDelegateId, setDelDelegateId] = useState(() => state.users.find((u) => u.roleCode === 'ENGINEER')?.id || state.users[1]?.id || '');
  const [delScopeType, setDelScopeType] = useState<WorkflowDelegationRecord['scopeType']>('GEOGRAPHIC');
  const [delScopeLocationId, setDelScopeLocationId] = useState(() => state.locations[0]?.id || 'loc-reg-oromia');
  const [delScopeDepartmentId, setDelScopeDepartmentId] = useState('');
  const [delEffectiveFrom, setDelEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [delEffectiveTo, setDelEffectiveTo] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [delReason, setDelReason] = useState('');

  const [syncTick, setSyncTick] = useState(0);
  const [nativeStorageInfo, setNativeStorageInfo] = useState<NativeStorageInfo | null>(null);

  useEffect(() => {
    setCfgDraft(state.config);
  }, [state.config]);

  useEffect(() => {
    if (Array.isArray(state.configurationVersions)) {
      setCfgVersions(state.configurationVersions);
    }
  }, [state.configurationVersions]);

  useEffect(() => {
    if (Array.isArray(state.delegations)) {
      setDelegations(state.delegations);
    }
  }, [state.delegations]);

  useEffect(() => {
    if (Array.isArray(state.userRoleGrants)) {
      setRoleGrants(state.userRoleGrants);
    }
  }, [state.userRoleGrants]);

  useEffect(() => {
    if (Array.isArray(state.roleReconciliation) && state.roleReconciliation.length > 0) {
      setRoleReconList(state.roleReconciliation);
    }
  }, [state.roleReconciliation]);

  useEffect(() => {
    if (Array.isArray(state.institutionalDecisions) && state.institutionalDecisions.length > 0) {
      setDecisionsList(state.institutionalDecisions);
    }
  }, [state.institutionalDecisions]);

  useEffect(() => subscribeSyncState(() => setSyncTick((t) => t + 1)), []);

  useEffect(() => {
    if (mode !== 'storage') return;
    let active = true;
    void requestNativeStorageInfo().then((info) => {
      if (active) setNativeStorageInfo(info);
    });
    return () => {
      active = false;
    };
  }, [mode, syncTick]);

  const storageStats = useMemo(() => estimateStorageFootprintBytes(state), [state]);
  const bridgeDiag = useMemo(() => getBridgeDiagnostics(), [state.lastSavedAt, state.saveRevision]);
  const vaultKeyStatus = useMemo(
    () => getVaultKeyStatus(),
    [state.encryptedVaults?.vaultKeyEpoch, state.lastSavedAt]
  );
  const syncDiag = useMemo(() => getSyncDiagnostics(), [syncTick, state.lastSavedAt]);
  const syncQueueEntries = useMemo(() => {
    const entries = readSyncQueueV2();
    // Show actionable items (conflicts, rejections, retry-required, queued, syncing) first, plus newest accepted receipts
    return [...entries].sort((a, b) => {
      const priority = (s: string) =>
        s === 'CONFLICT'
          ? 0
          : s === 'REJECTED'
            ? 1
            : s === 'RETRY_REQUIRED'
              ? 2
              : s === 'SYNCING'
                ? 3
                : s === 'QUEUED' || s === 'LOCAL_SAVED'
                  ? 4
                  : 5;
      const diff = priority(a.status) - priority(b.status);
      return diff !== 0 ? diff : b.createdAt - a.createdAt;
    });
  }, [syncTick, state.lastSavedAt]);

  // Global search strictly respects confidentiality & geographic scope
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return null;
    const records = filterReadableRecords(
      currentUser,
      state.records,
      state.locations,
      state.config.enforceStrictLocationScope
    ).filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.referenceCode.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q)
    );
    const docs = filterReadableDocuments(
      currentUser,
      state.documents,
      state.locations,
      state.config.enforceStrictLocationScope
    ).filter((d) => d.title.toLowerCase().includes(q) || d.docCode.toLowerCase().includes(q));
    const strictScope = state.config.enforceStrictLocationScope;
    const locations = state.locations.filter(
      (l) =>
        isWithinUserScope(currentUser, l.id, state.locations, strictScope) &&
        (l.name.toLowerCase().includes(q) || (l.officialCode || l.code).toLowerCase().includes(q))
    );
    const tasks = state.tasks.filter(
      (t) =>
        isWithinUserScope(currentUser, t.locationId, state.locations, strictScope) &&
        (t.module !== 'M15' || roleProfile.canAccessM15Confidential) &&
        (t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
    );
    const hr = roleProfile.canAccessHrPii
      ? state.hrStaff.filter(
          (s) =>
            isWithinUserScope(currentUser, s.dutyLocationId, state.locations, strictScope) &&
            (s.fullName.toLowerCase().includes(q) ||
              s.staffCode.toLowerCase().includes(q) ||
              s.jobTitle.toLowerCase().includes(q))
        )
      : [];
    const plans = [
      ...state.strategicPlans.map((p) => ({
        id: p.id,
        code: p.planCode,
        title: p.title,
        kind: 'Strategic',
        status: p.status,
        locationId: p.locationId,
        module: undefined as string | undefined,
      })),
      ...state.annualPlans.map((p) => ({
        id: p.id,
        code: p.planCode,
        title: p.title,
        kind: 'Annual',
        status: p.status,
        locationId: p.locationId,
        module: p.module as string | undefined,
      })),
      ...state.quarterlyPlans.map((p) => ({
        id: p.id,
        code: p.planCode,
        title: p.title,
        kind: p.quarter,
        status: p.status,
        locationId: p.locationId,
        module: p.module as string | undefined,
      })),
    ].filter(
      (p) =>
        isWithinUserScope(currentUser, p.locationId, state.locations, strictScope) &&
        (p.module !== 'M15' || roleProfile.canAccessM15Confidential) &&
        (p.title.toLowerCase().includes(q) || p.code.toLowerCase().includes(q))
    );
    const reports = filterReadableReports(
      currentUser,
      state.reports,
      state.locations,
      state.config.enforceStrictLocationScope
    ).filter((r) => r.title.toLowerCase().includes(q) || r.reportCode.toLowerCase().includes(q));
    const o4Reports = filterReadableO4Reports(
      currentUser,
      state.o4Reports,
      state.locations,
      state.config.enforceStrictLocationScope
    ).filter((r) => r.title.toLowerCase().includes(q) || r.o4ReportCode.toLowerCase().includes(q));
    const standardizedReports = (state.standardizedReports || []).filter(
      (sr) =>
        canReadConfidential(currentUser, sr.confidentiality) &&
        isWithinUserScope(currentUser, sr.locationId, state.locations, strictScope) &&
        (sr.reportCode.toLowerCase().includes(q) ||
          sr.templateCode.toLowerCase().includes(q) ||
          sr.header.reportTitle.toLowerCase().includes(q) ||
          sr.reportingPeriodId.toLowerCase().includes(q) ||
          (sr.header.reportingQuarter || sr.header.reportingMonth || sr.header.fiscalYearEfy || '').toLowerCase().includes(q))
    );
    const readableDocIdSet = new Set(
      filterReadableDocuments(
        currentUser,
        state.documents,
        state.locations,
        state.config.enforceStrictLocationScope
      ).map((d) => d.id)
    );
    const docLookup = new Map(state.documents.map((d) => [d.id, d]));
    const documentDistributions = (state.documentDistributions || []).filter((dist) => {
      if (!canReadConfidential(currentUser, dist.docConfidentiality)) return false;
      const parentDoc = docLookup.get(dist.docId);
      if (parentDoc && !readableDocIdSet.has(parentDoc.id)) return false;
      return (
        dist.docCode.toLowerCase().includes(q) ||
        dist.docTitle.toLowerCase().includes(q) ||
        dist.recipientNames.some((rn) => rn.toLowerCase().includes(q)) ||
        dist.channel.toLowerCase().includes(q)
      );
    });
    const correctiveActions = filterReadableCorrectiveActions(
      currentUser,
      state.correctiveActions,
      state.locations,
      state.config.enforceStrictLocationScope
    ).filter((c) => c.title.toLowerCase().includes(q) || c.actionCode.toLowerCase().includes(q));
    const indicators = filterReadableIndicators(
      currentUser,
      state.indicators,
      state.locations,
      strictScope
    ).filter(
      (ind) =>
        ind.code.toLowerCase().includes(q) ||
        ind.name.toLowerCase().includes(q) ||
        ind.reportingPeriod.toLowerCase().includes(q)
    );
    const modules = [
      ...PARENT_MODULES.filter(
        (pm) =>
          canAccessParentModule(currentUser, pm.code) &&
          (pm.code.toLowerCase().includes(q) ||
            pm.name.toLowerCase().includes(q) ||
            pm.shortName.toLowerCase().includes(q) ||
            pm.category.toLowerCase().includes(q))
      ).map((pm) => ({
        key: pm.code,
        code: pm.code,
        name: pm.name,
        subtitle: pm.category,
        route: pm.route as RouteKey,
      })),
      ...Object.values(MODULE_METADATA)
        .filter(
          (m) =>
            canAccessModule(currentUser, m.code) &&
            (m.code.toLowerCase().includes(q) ||
              m.name.toLowerCase().includes(q) ||
              m.shortName.toLowerCase().includes(q) ||
              m.category.toLowerCase().includes(q))
        )
        .map((m) => ({
          key: m.code,
          code: m.code,
          name: m.name,
          subtitle: m.category,
          route: m.route as RouteKey,
        })),
    ];
    const tables = getAllTableDefinitions(state).filter(
      (tbl) =>
        !(tbl.confidentiality === 'CONFIDENTIAL_HR' && !roleProfile.canAccessHrPii) &&
        !(tbl.confidentiality === 'CONFIDENTIAL_M15' && !roleProfile.canAccessM15Confidential) &&
        (tbl.tableName.toLowerCase().includes(q) ||
          tbl.displayName.toLowerCase().includes(q) ||
          tbl.moduleCode.toLowerCase().includes(q))
    );
    const totalCount =
      records.length +
      docs.length +
      documentDistributions.length +
      locations.length +
      tasks.length +
      hr.length +
      plans.length +
      reports.length +
      o4Reports.length +
      standardizedReports.length +
      correctiveActions.length +
      indicators.length +
      modules.length +
      tables.length;
    return {
      records,
      docs,
      documentDistributions,
      locations,
      tasks,
      hr,
      plans,
      reports,
      o4Reports,
      standardizedReports,
      correctiveActions,
      indicators,
      modules,
      tables,
      totalCount,
    };
  }, [searchQuery, currentUser, state, roleProfile.canAccessHrPii, roleProfile.canAccessM15Confidential]);

  const handleDownloadBackup = async () => {
    try {
      const archive = await createAttachmentBackupArchive(state, backupPassphrase);
      triggerFileDownload(
        `bqqu-smart-backup-${archive.encrypted ? 'encrypted-' : ''}${new Date().toISOString().slice(0, 10)}.bqqubackup`,
        JSON.stringify(archive, null, 2),
        'application/octet-stream'
      );
      onRecordBackupExport?.();
      setError(null);
      const attNote = `${archive.attachmentCount} verified attachment blob(s) bundled`;
      const skippedNote =
        archive.skippedConfidentialAttachments > 0
          ? `; ${archive.skippedConfidentialAttachments} confidential M15 attachment(s) omitted (provide an AES-GCM passphrase to include confidential files)`
          : '';
      setFeedback(
        archive.encrypted
          ? `Encrypted AES-GCM-256 .bqqubackup archive exported (${attNote}) with SHA-256 integrity checksum.`
          : `SHA-256 signed .bqqubackup archive exported (${attNote}${skippedNote}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed');
    }
  };

  const stageVerifiedBackupText = async (rawText: string, fileName: string) => {
    try {
      const verified = await parseAndVerifyBackupArchive(rawText, state, restorePassphrase);
      setError(null);
      setPendingRestore({
        fileName,
        state: verified.state,
        attachments: verified.attachments,
        isArchive: verified.isArchive,
        skippedConfidentialAttachments: verified.skippedConfidentialAttachments,
      });
    } catch (err) {
      setPendingRestore(null);
      setError(err instanceof Error ? err.message : 'Backup verification failed.');
    }
  };

  const handleRestoreUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      await stageVerifiedBackupText(String(reader.result || ''), file.name);
    };
    reader.onerror = () => {
      setError('Failed to read selected backup file from device storage.');
    };
    reader.readAsText(file);
  };

  const handleNativeBackupPick = async () => {
    try {
      const picked = await pickBackupJsonViaNativeBridge();
      if (!picked) return;
      await stageVerifiedBackupText(picked.content, picked.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to pick backup file via Android storage.');
    }
  };

  // ---------------- CONFIGURATION CENTRE ----------------
  if (mode === 'configuration') {
    if (!roleProfile.canManageConfig) {
      return (
        <InlineAlert tone="danger" title="Restricted Governance Screen">
          Configuration Centre requires the ADMIN role.
        </InlineAlert>
      );
    }

    const policyValidation = validateWorkflowPolicyDraft();
    const convertedCal = (() => {
      try {
        const eth = isoDateToEthiopian(calendarIsoInput);
        const fp = fiscalPeriodForIsoDate(calendarIsoInput);
        return {
          ok: true as const,
          eth,
          fp,
          monthEn: localizedEthiopianMonthLabel(eth.month, 'en'),
          monthOm: localizedEthiopianMonthLabel(eth.month, 'om'),
        };
      } catch (err) {
        return { ok: false as const, error: err instanceof Error ? err.message : 'Invalid date' };
      }
    })();
    const efyRange = fiscalYearRange(selectedEfyYear);
    const efyQuarters = generateEfyFixtureSchedule(selectedEfyYear).filter((i) => i.frequency === 'QUARTERLY');

    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow={t('gov.config.eyebrow')}
          title={t('gov.config.title')}
          subtitle={t('gov.config.subtitle')}
          meta={
            <StatusBadge
              status="WARNING"
              label={`Policy v0.4: ${policyValidation.status}`}
            />
          }
        />

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {(
            [
              { id: 'settings', label: t('gov.config.tab.settings') },
              { id: 'hierarchy', label: t('gov.config.tab.hierarchy') },
              { id: 'calendar', label: t('gov.config.tab.calendar') },
              { id: 'policy', label: t('gov.config.tab.policy') },
              { id: 'baseline', label: t('gov.config.tab.baseline') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setConfigSubTab(tab.id)}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                configSubTab === tab.id
                  ? 'border-[#0F2942] bg-[#0F2942] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {feedback && (
          <InlineAlert tone="success" title="Configuration Updated">
            {feedback}
          </InlineAlert>
        )}
        {error && (
          <InlineAlert tone="danger" title="Configuration Validation Error">
            {error}
          </InlineAlert>
        )}

        {configSubTab === 'settings' && (
          <div className="space-y-5">
            <Card className="space-y-5">
              <SectionHeader
                title="Bureau & Threshold Settings"
                subtitle="Save locally or publish an immutable SHA-256 versioned configuration snapshot to the institutional store."
                actions={
                  <div className="flex flex-wrap gap-2">
                    <UniversalTableQuickTrigger
                      tableName="plans"
                      label="Table Management Centre"
                      compact
                      onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
                    />
                    {getFormSchema('form-organization-config') && (
                      <Button
                        type="button"
                        variant={useAutoConfigForm ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setUseAutoConfigForm((v) => !v)}
                      >
                        {useAutoConfigForm ? 'Classic Config Layout' : 'Automated Config Form'}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Download className="h-3.5 w-3.5" />}
                      onClick={() => {
                        triggerFileDownload(
                          `bqqu-config-bundle-${new Date().toISOString().slice(0, 10)}.json`,
                          JSON.stringify(
                            {
                              config: cfgDraft,
                              calendarRuleVersion: 'efy-hamle-sene-fixture-v1',
                              departmentsCount: AUTHORITATIVE_BASELINE_TOTALS.departmentsCount,
                              policyActivation: 'DRAFT_NOT_ACTIVATED',
                              exportedAt: new Date().toISOString(),
                            },
                            null,
                            2
                          ),
                          'application/json'
                        );
                        setFeedback('Exported institutional configuration bundle JSON.');
                      }}
                    >
                      Export JSON
                    </Button>
                  </div>
                }
              />

              {useAutoConfigForm && getFormSchema('form-organization-config') ? (
                <AutomatedFormGenerator
                  schema={getFormSchema('form-organization-config')!}
                  state={state}
                  currentUser={currentUser}
                  initialValues={cfgDraft as unknown as Record<string, unknown>}
                  onCancel={() => setUseAutoConfigForm(false)}
                  onSubmit={async (values) => {
                    onUpdateConfig({
                      ...cfgDraft,
                      ...(values as Partial<OrganizationConfig>),
                    });
                    setFeedback('Institutional configuration saved via Automated Schema Form.');
                    setUseAutoConfigForm(false);
                  }}
                />
              ) : (
                <>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField label="Organization Name" htmlFor="cfg-org-name" required>
                  <StandardInput
                    id="cfg-org-name"
                    type="text"
                    value={cfgDraft.organizationName}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, organizationName: e.target.value })}
                  />
                </FormField>
                <FormField label="Regional Headquarters" htmlFor="cfg-hq" required>
                  <StandardInput
                    id="cfg-hq"
                    type="text"
                    value={cfgDraft.regionalHeadquarters}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, regionalHeadquarters: e.target.value })}
                  />
                </FormField>
                <FormField label="Active Reporting Period" htmlFor="cfg-period" required>
                  <StandardInput
                    id="cfg-period"
                    type="text"
                    value={cfgDraft.activeReportingPeriod}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, activeReportingPeriod: e.target.value })}
                    className="font-mono"
                  />
                </FormField>
                <FormField label="M04 Low-Stock Alert Threshold" htmlFor="cfg-stock-thresh">
                  <StandardInput
                    id="cfg-stock-thresh"
                    type="number"
                    value={cfgDraft.minimumStockThreshold}
                    onChange={(e) =>
                      setCfgDraft({ ...cfgDraft, minimumStockThreshold: Number(e.target.value) })
                    }
                    className="font-mono tabular-nums"
                  />
                </FormField>
                <FormField label="Version Effective From" htmlFor="cfg-eff-from">
                  <StandardInput
                    id="cfg-eff-from"
                    type="date"
                    value={cfgEffectiveFrom}
                    onChange={(e) => setCfgEffectiveFrom(e.target.value)}
                    className="font-mono"
                  />
                </FormField>
                <FormField label="Governance Change Reason" htmlFor="cfg-change-reason">
                  <StandardInput
                    id="cfg-change-reason"
                    type="text"
                    value={cfgChangeReason}
                    onChange={(e) => setCfgChangeReason(e.target.value)}
                  />
                </FormField>
              </div>

              <label className="flex min-h-[40px] items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfgDraft.enforceStrictLocationScope}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, enforceStrictLocationScope: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#0F2942] focus:ring-[#0F2942]"
                />
                Enforce strict administrative jurisdiction scope across non-Admin roles
              </label>

              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                <Button
                  variant="outline"
                  icon={<Layers className="h-4 w-4" />}
                  onClick={async () => {
                    const check = validateConfigurationPayload(cfgDraft, { effectiveFrom: cfgEffectiveFrom });
                    if (!check.valid) {
                      setError(check.errors.join(' '));
                      return;
                    }
                    setError(null);
                    if (onPublishConfigVersion) {
                      const res = await onPublishConfigVersion({
                        config: cfgDraft,
                        effectiveFrom: cfgEffectiveFrom,
                        changeReason: cfgChangeReason,
                      });
                      if (!res.ok) {
                        setError(res.error);
                        return;
                      }
                      setFeedback(
                        `Published local version ${res.version.versionTag} (SHA-256 ${res.version.sha256Checksum.slice(0, 12)}...).`
                      );
                      return;
                    }
                    const res = await publishLocalConfigurationVersion(state, currentUser, {
                      config: cfgDraft,
                      effectiveFrom: cfgEffectiveFrom,
                      changeReason: cfgChangeReason,
                    });
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    onUpdateConfig(res.nextState.config);
                    setCfgVersions(res.nextState.configurationVersions || []);
                    setFeedback(
                      `Published local version ${res.version.versionTag} (SHA-256 ${res.version.sha256Checksum.slice(0, 12)}...).`
                    );
                  }}
                >
                  Publish Versioned Snapshot
                </Button>
                <Button
                  variant="primary"
                  icon={<Settings className="h-4 w-4" />}
                  onClick={() => {
                    const check = validateConfigurationPayload(cfgDraft);
                    if (!check.valid) {
                      setError(check.errors.join(' '));
                      return;
                    }
                    setError(null);
                    onUpdateConfig(cfgDraft);
                    setFeedback('Institutional configuration saved locally.');
                  }}
                >
                  Save Configuration
                </Button>
              </div>
                </>
              )}
            </Card>

            <DataTableContainer
              title="Configuration Version Ledger"
              subtitle={
                cfgVersions.length > 0
                  ? `${cfgVersions.length} immutable local configuration snapshot(s) with SHA-256 integrity`
                  : 'Publish a versioned snapshot above to track SHA-256 baseline history and rollbacks offline.'
              }
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Version</th>
                    <th className="px-4 py-2.5 font-semibold">Effective From</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">SHA-256 Integrity</th>
                    <th className="px-4 py-2.5 font-semibold">Reason</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Rollback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cfgVersions.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#0F2942]">{v.versionTag}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{v.effectiveFrom}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={v.status === 'ACTIVE' ? 'ACTIVE' : 'WARNING'} label={v.status} />
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {v.sha256Checksum.slice(0, 16)}...
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{v.changeReason}</td>
                      <td className="px-4 py-2.5 text-right">
                        {v.status !== 'ACTIVE' && (
                          <Button
                            variant="outline"
                            size="sm"
                            icon={<RotateCcw className="h-3.5 w-3.5" />}
                            onClick={async () => {
                              const reason = `Admin rollback to ${v.versionTag}`;
                              if (onRollbackConfigVersion) {
                                const res = await onRollbackConfigVersion(v.versionNumber, reason);
                                if (!res.ok) {
                                  setError(res.error);
                                  return;
                                }
                                setFeedback(`Rolled back local configuration cleanly to ${v.versionTag}.`);
                                return;
                              }
                              const res = await rollbackLocalConfigurationVersion(
                                { ...state, configurationVersions: cfgVersions },
                                currentUser,
                                v.versionNumber,
                                reason
                              );
                              if (!res.ok) {
                                setError(res.error);
                                return;
                              }
                              onUpdateConfig(res.nextState.config);
                              setCfgVersions(res.nextState.configurationVersions || []);
                              setFeedback(`Rolled back local configuration cleanly to ${v.versionTag}.`);
                            }}
                          >
                            Restore v{v.versionNumber}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {cfgVersions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-4 text-center text-slate-500">
                        No configuration version snapshots recorded in local database yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        )}

        {configSubTab === 'hierarchy' && (
          <div className="space-y-4">
            <InlineAlert tone="info" title="DEC-007 Directorate Hierarchy Guardrail">
              Official regional headquarters (org-oromia-bqqu) and all 18 approved technical departments (D01–D18) are active. Creating unapproved official DIRECTORATE groupings remains blocked until DEC-007 sign-off.
            </InlineAlert>
            <DataTableContainer
              title="18 Authoritative Institutional Departments (D01–D18)"
              subtitle="Reconciled against source workbook registers with explicit legacy compatibility mapping and zero invented units."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Code</th>
                    <th className="px-3 py-2.5 font-semibold">Department Name</th>
                    <th className="px-3 py-2.5 font-semibold">Module</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Source Rows</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Canonical</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Dup Groups</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Unresolved Units</th>
                    <th className="px-3 py-2.5 font-semibold">Head Sign-off</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {APPROVED_DEPARTMENTS_18.map((d) => (
                    <tr key={d.code} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">{d.code}</td>
                      <td className="px-3 py-2 text-slate-800">{d.name}</td>
                      <td className="px-3 py-2 font-mono text-[#15803D]">{d.primaryModule}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right">{d.sourceRegisterRows}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right font-semibold">{d.canonicalActivitiesCount}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right">{d.duplicateGroupsConfirmed}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-right">{d.unitsRequiringConfirmation}</td>
                      <td className="px-3 py-2">
                        <StatusBadge
                          status={d.headValidationStatus === 'VERIFIED_WITH_HEAD' ? 'VERIFIED' : 'WARNING'}
                          label={d.headValidationStatus}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        )}

        {configSubTab === 'calendar' && (
          <div className="space-y-4">
            <InlineAlert tone="warning" title="Calendar Rules & Open Decisions (DEC-001 / DEC-006)">
              Timezone anchored to Africa/Addis_Ababa. EFY Q1–Q4 boundaries use the Hamle 1 – Sene 30 project implementation fixture pending official Bureau confirmation (DEC-001). Public holiday and working-day exclusions remain disabled pending DEC-006.
            </InlineAlert>
            <Card className="space-y-4">
              <SectionHeader title="Gregorian ISO <-> Ethiopian Civil & EFY Fiscal Converter" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 items-end">
                <FormField label="Gregorian ISO Date" htmlFor="cal-iso-input">
                  <StandardInput
                    id="cal-iso-input"
                    type="date"
                    value={calendarIsoInput}
                    onChange={(e) => setCalendarIsoInput(e.target.value)}
                    className="font-mono"
                  />
                </FormField>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs space-y-1">
                  {convertedCal.ok ? (
                    <>
                      <div>
                        <strong>Ethiopian Date:</strong>{' '}
                        <span className="font-mono font-semibold text-[#0F2942]">
                          {convertedCal.eth.year}-{String(convertedCal.eth.month).padStart(2, '0')}-
                          {String(convertedCal.eth.day).padStart(2, '0')}
                        </span>{' '}
                        ({convertedCal.monthEn} / {convertedCal.monthOm})
                      </div>
                      <div>
                        <strong>Fiscal Coordinate:</strong>{' '}
                        <span className="font-mono font-semibold text-[#15803D]">
                          EFY {convertedCal.fp.fiscalYearEfy} {convertedCal.fp.quarter}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="text-red-700">{convertedCal.error}</div>
                  )}
                </div>
              </div>
            </Card>

            <DataTableContainer
              title={`EFY ${selectedEfyYear} Quarterly Schedule (${efyRange.startIso} .. ${efyRange.endIso})`}
              subtitle="Implementation fixture schedule; period status CLOSED or ARCHIVED blocks new submissions locally (PERIOD_CLOSED)."
              toolbar={
                <div className="flex gap-1.5">
                  <Button
                    variant={selectedEfyYear === 2019 ? 'primary' : 'outline'}
                    size="sm"
                    onClick={() => setSelectedEfyYear(2019)}
                  >
                    EFY 2019
                  </Button>
                  <Button
                    variant={selectedEfyYear === 2020 ? 'primary' : 'outline'}
                    size="sm"
                    onClick={() => setSelectedEfyYear(2020)}
                  >
                    EFY 2020
                  </Button>
                </div>
              }
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Period Code</th>
                    <th className="px-4 py-2.5 font-semibold">Label</th>
                    <th className="px-4 py-2.5 font-semibold">Start (ISO)</th>
                    <th className="px-4 py-2.5 font-semibold">End (ISO)</th>
                    <th className="px-4 py-2.5 font-semibold">Submission Deadline</th>
                    <th className="px-4 py-2.5 font-semibold">Approval Deadline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {efyQuarters.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2 font-mono font-semibold text-[#0F2942]">{q.periodCode}</td>
                      <td className="px-4 py-2 text-slate-700">{q.label}</td>
                      <td className="px-4 py-2 font-mono">{q.startIso}</td>
                      <td className="px-4 py-2 font-mono">{q.endIso}</td>
                      <td className="px-4 py-2 font-mono">{q.submissionDeadlineIso}</td>
                      <td className="px-4 py-2 font-mono">{q.approvalDeadlineIso}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        )}

        {configSubTab === 'policy' && (
          <div className="space-y-4">
            <InlineAlert tone="danger" title="Draft Workflow Policy v0.4 & Post-Closure v0.1 — Production Activation Blocked (Fail-Closed)">
              Status: {policyValidation.status} · Structural check: {policyValidation.valid ? 'VALID_DRAFT' : 'INVALID'} · Blocked pending {policyValidation.blockingDecisions.length} open institutional decisions ({policyValidation.blockingDecisions.join(', ')}). Unapproved workflow policies cannot be activated in production.
            </InlineAlert>

            <DataTableContainer
              title="Workflow Policy Register (Active vs Draft Non-Activated)"
              subtitle="SQLite database constraint and local workflow guardrails block activation of draft v0.4 and reopening draft v0.1 until sign-off."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Policy Code</th>
                    <th className="px-4 py-2.5 font-semibold">Version</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Auto-Approve</th>
                    <th className="px-4 py-2.5 font-semibold">Authorization / Blocking Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {WORKFLOW_POLICY_REGISTER.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2">
                        <div className="font-mono font-bold text-[#0F2942]">{p.policyCode}</div>
                        <div className="text-[11px] text-slate-600">{p.name}</div>
                      </td>
                      <td className="px-4 py-2 font-mono tabular-nums">v{p.version}</td>
                      <td className="px-4 py-2">
                        <StatusBadge
                          status={p.isActive ? 'ACTIVE' : 'WARNING'}
                          label={p.isActive ? 'ACTIVE_AUTHORIZED' : p.status}
                        />
                      </td>
                      <td className="px-4 py-2 font-mono">{p.autoApproveAllowed ? 'ALLOWED' : 'PROHIBITED'}</td>
                      <td className="px-4 py-2 text-slate-600">{p.authorizationRef}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>

            <DataTableContainer
              title="Institutional Workflow Authorization Register (AUTH-WF-01 .. AUTH-WF-07)"
              subtitle="Separates live authorized workflow governance rules from unapproved BPR & reopening drafts."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Rule ID</th>
                    <th className="px-3 py-2.5 font-semibold">Workflow Domain</th>
                    <th className="px-3 py-2.5 font-semibold">Authority Status</th>
                    <th className="px-3 py-2.5 font-semibold">Active Rule & Decision Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {INSTITUTIONAL_WORKFLOW_AUTHORIZATION_REGISTER.map((r) => (
                    <tr key={r.ruleId}>
                      <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">{r.ruleId}</td>
                      <td className="px-3 py-2 font-semibold text-slate-800">{r.workflowDomain}</td>
                      <td className="px-3 py-2">
                        <StatusBadge
                          status={r.authorityStatus === 'AUTHORIZED_SPEC_V12' ? 'ACTIVE' : 'WARNING'}
                          label={r.authorityStatus}
                        />
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <div>{r.activeRule}</div>
                        {r.openDecisionRef && (
                          <div className="font-mono text-[11px] text-amber-800 mt-0.5">Pending: {r.openDecisionRef}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>

            <Card className="space-y-4">
              <SectionHeader
                title="Admin-Only Bounded Workflow Delegations"
                subtitle="Time-bounded, reason-backed, scope-constrained proxy authority. Delegations inherit creator/submitter SoD and never escalate M15/HR confidentiality."
                actions={
                  <div className="flex flex-wrap gap-2">
                    <UniversalTableQuickTrigger
                      tableName="workflow_delegations"
                      label="Delegations Table"
                      compact
                      onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
                    />
                    {getFormSchema('form-workflow-delegation') && (
                      <Button
                        type="button"
                        variant={useAutoDelegationForm ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setUseAutoDelegationForm((v) => !v)}
                      >
                        {useAutoDelegationForm ? 'Classic Layout' : 'Automated Form'}
                      </Button>
                    )}
                  </div>
                }
              />
              {useAutoDelegationForm && getFormSchema('form-workflow-delegation') ? (
                <AutomatedFormGenerator
                  schema={getFormSchema('form-workflow-delegation')!}
                  state={state}
                  currentUser={currentUser}
                  onCancel={() => setUseAutoDelegationForm(false)}
                  onSubmit={async (values) => {
                    const effFrom = Date.parse(String(values.startDate || '')) || Date.now();
                    const effTo = Date.parse(String(values.endDate || '')) || Date.now() + 7 * 86400000;
                    const payload = {
                      delegatorUserId: String(values.fromUserId || currentUser.id),
                      delegateUserId: String(values.toUserId || ''),
                      scopeType: 'GEOGRAPHIC' as const,
                      scopeLocationId: String(values.scopeLocationId || 'loc-oromia'),
                      scopeDepartmentId: null,
                      reason: String(values.reason || ''),
                      effectiveFrom: effFrom,
                      effectiveTo: effTo,
                    };
                    if (onCreateDelegation) {
                      const res = await onCreateDelegation(payload);
                      if (!res.ok) throw new Error(res.error);
                    }
                    setFeedback('Created workflow delegation via Automated Form.');
                    setUseAutoDelegationForm(false);
                  }}
                />
              ) : (
                <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                <FormField label="Delegator (Authority Holder)" htmlFor="del-delegator">
                  <StandardSelect
                    id="del-delegator"
                    value={delDelegatorId}
                    onChange={(e) => setDelDelegatorId(e.target.value)}
                  >
                    {state.users.filter((u) => u.active).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.roleCode})
                      </option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Delegate (Proxy Officer)" htmlFor="del-delegate">
                  <StandardSelect
                    id="del-delegate"
                    value={delDelegateId}
                    onChange={(e) => setDelDelegateId(e.target.value)}
                  >
                    {state.users.filter((u) => u.active).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.roleCode})
                      </option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Scope Type" htmlFor="del-scope-type">
                  <StandardSelect
                    id="del-scope-type"
                    value={delScopeType}
                    onChange={(e) => setDelScopeType(e.target.value as WorkflowDelegationRecord['scopeType'])}
                  >
                    <option value="GEOGRAPHIC">GEOGRAPHIC (Location Bound)</option>
                    <option value="DEPARTMENT">DEPARTMENT (Location + Dept)</option>
                    <option value="INSTITUTION">INSTITUTION (Regional)</option>
                  </StandardSelect>
                </FormField>
                <FormField label="Jurisdiction Scope" htmlFor="del-scope-loc">
                  <StandardSelect
                    id="del-scope-loc"
                    value={delScopeLocationId}
                    onChange={(e) => setDelScopeLocationId(e.target.value)}
                  >
                    {state.locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.level})
                      </option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Effective From" htmlFor="del-eff-from">
                  <StandardInput
                    id="del-eff-from"
                    type="date"
                    value={delEffectiveFrom}
                    onChange={(e) => setDelEffectiveFrom(e.target.value)}
                    className="font-mono"
                  />
                </FormField>
                <FormField label="Effective To" htmlFor="del-eff-to">
                  <StandardInput
                    id="del-eff-to"
                    type="date"
                    value={delEffectiveTo}
                    onChange={(e) => setDelEffectiveTo(e.target.value)}
                    className="font-mono"
                  />
                </FormField>
                {delScopeType === 'DEPARTMENT' && (
                  <FormField label="Department Scope" htmlFor="del-dept">
                    <StandardSelect
                      id="del-dept"
                      value={delScopeDepartmentId}
                      onChange={(e) => setDelScopeDepartmentId(e.target.value)}
                    >
                      <option value="">All Approved Departments</option>
                      {APPROVED_DEPARTMENTS_18.map((d) => (
                        <option key={d.code} value={d.code}>
                          {d.code} · {d.name}
                        </option>
                      ))}
                    </StandardSelect>
                  </FormField>
                )}
                <div className={delScopeType === 'DEPARTMENT' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                  <FormField label="Institutional Justification" htmlFor="del-reason" required>
                    <StandardInput
                      id="del-reason"
                      type="text"
                      value={delReason}
                      onChange={(e) => setDelReason(e.target.value)}
                      placeholder="Specify authorized leave/acting directive reference (minimum 5 chars)..."
                    />
                  </FormField>
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    const fromMs = new Date(`${delEffectiveFrom}T00:00:00.000Z`).getTime();
                    const toMs = new Date(`${delEffectiveTo}T23:59:59.999Z`).getTime();
                    const payload = {
                      delegatorUserId: delDelegatorId,
                      delegateUserId: delDelegateId,
                      scopeType: delScopeType,
                      scopeLocationId: delScopeLocationId,
                      scopeDepartmentId: delScopeDepartmentId || null,
                      reason: delReason.trim(),
                      effectiveFrom: fromMs,
                      effectiveTo: toMs,
                    };
                    if (onCreateDelegation) {
                      const res = await onCreateDelegation(payload);
                      if (!res.ok) {
                        setError(res.error);
                        return;
                      }
                      setError(null);
                      setDelReason('');
                      setFeedback(`Authorized bounded delegation ${res.delegation.id}.`);
                      return;
                    }
                    const res = createLocalDelegation({ ...state, delegations }, currentUser, payload);
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    setError(null);
                    setDelReason('');
                    setDelegations(res.nextState.delegations || []);
                    setFeedback(`Authorized bounded delegation ${res.delegation.id}.`);
                  }}
                >
                  Authorize Bounded Delegation
                </Button>
              </div>
                </>
              )}
            </Card>

            <DataTableContainer
              title={`Active & Historical Workflow Delegations (${delegations.length})`}
              subtitle="All bounded delegations enforce strict time windows, geographic/department boundaries, SoD inheritance, and M15/HR non-escalation."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Delegator &rarr; Delegate</th>
                    <th className="px-3 py-2.5 font-semibold">Scope</th>
                    <th className="px-3 py-2.5 font-semibold">Window</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Reason</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {delegations.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2">
                        <span className="font-semibold text-[#0F2942]">{d.delegatorName || d.delegatorUserId}</span>{' '}
                        &rarr; <span className="font-semibold">{d.delegateName || d.delegateUserId}</span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">
                        {d.scopeType} · {d.scopeLocationId}
                        {d.scopeDepartmentId ? ` · ${d.scopeDepartmentId}` : ''}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] tabular-nums">
                        {new Date(d.effectiveFrom).toLocaleDateString()} – {new Date(d.effectiveTo).toLocaleDateString()}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={d.status === 'ACTIVE' ? 'ACTIVE' : 'WARNING'} label={d.status} />
                      </td>
                      <td className="px-3 py-2 text-slate-600">{d.reason}</td>
                      <td className="px-3 py-2 text-right">
                        {d.status === 'ACTIVE' && (
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={async () => {
                              const reason = 'Revoked via Configuration Centre';
                              if (onRevokeDelegation) {
                                const res = await onRevokeDelegation(d.id, reason);
                                if (!res.ok) {
                                  setError(res.error);
                                  return;
                                }
                                setFeedback(`Revoked delegation ${d.id}.`);
                                return;
                              }
                              const res = revokeLocalDelegation(
                                { ...state, delegations },
                                currentUser,
                                d.id,
                                reason
                              );
                              if (!res.ok) {
                                setError(res.error);
                                return;
                              }
                              setDelegations(res.nextState.delegations || []);
                              setFeedback(`Revoked delegation ${d.id}.`);
                            }}
                          >
                            Revoke
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {delegations.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-4 text-center text-slate-500">
                        No bounded delegations authorized on this offline device yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </DataTableContainer>

            <DataTableContainer
              title="Separation-of-Duties (SoD) Matrix Across 7 Active Roles"
              subtitle="Non-self-approval and confidentiality clearance boundaries enforced on all workflow transitions."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Role</th>
                    <th className="px-3 py-2.5 font-semibold">Create / Submit</th>
                    <th className="px-3 py-2.5 font-semibold">Review / Verify</th>
                    <th className="px-3 py-2.5 font-semibold">Approve</th>
                    <th className="px-3 py-2.5 font-semibold">SoD Constraints</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {WORKFLOW_SOD_MATRIX.map((row) => (
                    <tr key={row.roleCode}>
                      <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">{row.roleCode}</td>
                      <td className="px-3 py-2 font-mono">{row.seats.CREATOR ? 'YES' : 'NO'} / {row.seats.SUBMITTER ? 'YES' : 'NO'}</td>
                      <td className="px-3 py-2 font-mono">{row.seats.REVIEWER ? 'YES' : 'NO'}</td>
                      <td className="px-3 py-2 font-mono">{row.seats.APPROVER ? 'YES' : 'NO'}</td>
                      <td className="px-3 py-2 text-slate-700">{row.constraints}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>

            <DataTableContainer
              title="Draft Approval Chain (v0.4 · Non-Activated Reference)"
              subtitle="5-tier conceptual workflow specification awaiting DEC-005 / DEC-007 / DEC-009 / DEC-010 institutional sign-off."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Tier</th>
                    <th className="px-4 py-2.5 font-semibold">Code</th>
                    <th className="px-4 py-2.5 font-semibold">Proposed Roles</th>
                    <th className="px-4 py-2.5 font-semibold">Scope</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {DRAFT_WORKFLOW_POLICY_V04.approvalChain.map((t) => (
                    <tr key={t.code}>
                      <td className="px-4 py-2 font-mono font-bold text-[#0F2942]">Tier {t.tier}</td>
                      <td className="px-4 py-2 font-mono">{t.code}</td>
                      <td className="px-4 py-2 font-mono text-slate-700">{t.roles.join(', ')}</td>
                      <td className="px-4 py-2 font-mono text-slate-600">{t.scope}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>

            <DataTableContainer
              title="Institutional Decision Register (DEC-001 .. DEC-011)"
              subtitle="All 11 institutional policy, fiscal calendar, unit harmonization, role, and reopening decisions remain explicitly tracked."
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">ID</th>
                    <th className="px-3 py-2.5 font-semibold">Topic</th>
                    <th className="px-3 py-2.5 font-semibold">Affected Feature</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Local Sign-Off Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {decisionsList.map((d) => (
                    <tr key={d.decision_id}>
                      <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">{d.decision_id}</td>
                      <td className="px-3 py-2 text-slate-800">{d.topic}</td>
                      <td className="px-3 py-2 text-slate-600">{d.affected_feature}</td>
                      <td className="px-3 py-2">
                        <StatusBadge
                          status={d.status === 'APPROVED' ? 'VERIFIED' : 'WARNING'}
                          label={d.status}
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                        {d.approval_attachment}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
        )}

        {configSubTab === 'baseline' && (
          <div className="space-y-4">
            <InlineAlert tone="warning" title="Authoritative Data Preservation Summary">
              Zero fabricated unit conversions, zero invented historical targets, and strict blank-vs-zero preservation across the authoritative baseline registers.
            </InlineAlert>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricCard label="Departments" value={String(AUTHORITATIVE_BASELINE_TOTALS.departmentsCount)} detail="D01–D18 preserved" tone="navy" />
              <MetricCard label="Source Register Rows" value={String(AUTHORITATIVE_BASELINE_TOTALS.sourceRegisterRows)} detail="Original workbook count" tone="default" />
              <MetricCard label="Canonical Activities" value={String(AUTHORITATIVE_BASELINE_TOTALS.canonicalActivitiesCount)} detail="264 dup groups · 299 consolidated" tone="green" />
              <MetricCard label="Unresolved Units / Markers" value={`${AUTHORITATIVE_BASELINE_TOTALS.unresolvedMeasurementUnits} / ${AUTHORITATIVE_BASELINE_TOTALS.historicalNonNumericMarkers}`} detail="641 blank units · 151 non-numeric" tone="warning" />
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------- NOTIFICATIONS ----------------
  if (mode === 'notifications') {
    const scopedNotifications = state.notifications.filter(
      (n) =>
        (!n.requiredRoles || n.requiredRoles.includes(currentUser.roleCode)) &&
        (!n.confidentiality || canReadConfidential(currentUser, n.confidentiality))
    );
    const activeList = scopedNotifications.filter((n) => !n.dismissed);
    const unreadList = activeList.filter((n) => !n.readAt);
    const dismissedList = scopedNotifications.filter((n) => n.dismissed);
    const visible =
      notifFilter === 'unread'
        ? unreadList
        : notifFilter === 'active'
          ? activeList
          : dismissedList;

    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow={t('gov.notifications.eyebrow')}
          title={t('gov.notifications.title')}
          subtitle={t('gov.notifications.subtitle')}
          meta={
            <StatusBadge
              status={unreadList.length > 0 ? 'WARNING' : 'COMPLIANT'}
              label={`${unreadList.length} unread · ${activeList.length} active`}
            />
          }
          actions={
            unreadList.length > 0 && onMarkAllNotificationsRead ? (
              <Button variant="outline" size="sm" onClick={onMarkAllNotificationsRead}>
                Mark All Read
              </Button>
            ) : undefined
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'unread', label: `Unread (${unreadList.length})` },
              { id: 'active', label: `All Active (${activeList.length})` },
              { id: 'dismissed', label: `Dismissed (${dismissedList.length})` },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.id}
              variant={notifFilter === tab.id ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setNotifFilter(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <Card>
          {visible.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5" />}
              title={
                notifFilter === 'unread'
                  ? 'No unread alerts'
                  : notifFilter === 'active'
                    ? 'No active alerts'
                    : 'No dismissed alerts'
              }
              description="All operational, stock, and workflow notifications for your role have been triaged."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {visible.map((n) => (
                <div
                  key={n.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.readAt && !n.dismissed && (
                        <span
                          aria-label="Unread alert"
                          className="h-2 w-2 rounded-full bg-amber-500 shrink-0"
                        />
                      )}
                      <StatusBadge status={n.severity} />
                      <span className="font-bold text-[#0F2942] text-sm">{n.title}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {new Date(n.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-slate-600">{n.message}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {n.targetRoute && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          if (!n.readAt && onMarkNotificationRead) {
                            onMarkNotificationRead(n.id);
                          }
                          onNavigate(
                            n.targetRoute!,
                            n.targetRoute === 'tasks' ? 'my_tasks' : undefined,
                            n.targetEntityId
                              ? {
                                  recordId: n.targetEntityId,
                                  taskId: n.targetRoute === 'tasks' ? n.targetEntityId : undefined,
                                }
                              : undefined
                          );
                        }}
                      >
                        Inspect
                      </Button>
                    )}
                    {!n.readAt && !n.dismissed && onMarkNotificationRead && (
                      <Button variant="outline" size="sm" onClick={() => onMarkNotificationRead(n.id)}>
                        Mark Read
                      </Button>
                    )}
                    {!n.dismissed && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => onSnoozeNotification(n.id)}>
                          Snooze 24h
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => onDismissNotification(n.id)}>
                          Dismiss
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // ---------------- GLOBAL SEARCH ----------------
  if (mode === 'search') {
    const categoryOptions: Array<{
      id: typeof searchCategory;
      label: string;
      count: number;
    }> = [
      { id: 'ALL', label: 'All', count: searchResults?.totalCount || 0 },
      { id: 'RECORDS', label: 'Records', count: searchResults?.records.length || 0 },
      {
        id: 'MODULES_TABLES',
        label: 'Modules & Tables',
        count: (searchResults?.modules.length || 0) + (searchResults?.tables.length || 0),
      },
      { id: 'KPIS', label: 'M&E KPIs', count: searchResults?.indicators.length || 0 },
      {
        id: 'PLANS_TASKS',
        label: 'Plans & Tasks',
        count:
          (searchResults?.tasks.length || 0) +
          (searchResults?.plans.length || 0) +
          (searchResults?.correctiveActions.length || 0),
      },
      {
        id: 'REPORTS',
        label: 'Reports',
        count:
          (searchResults?.reports.length || 0) +
          (searchResults?.o4Reports.length || 0) +
          (searchResults?.standardizedReports.length || 0),
      },
      {
        id: 'DOCS_LOCS',
        label: 'Docs & Locations',
        count:
          (searchResults?.docs.length || 0) +
          (searchResults?.documentDistributions.length || 0) +
          (searchResults?.locations.length || 0),
      },
      ...(roleProfile.canAccessHrPii
        ? [{ id: 'HR' as const, label: 'HR Registry', count: searchResults?.hr.length || 0 }]
        : []),
    ];

    const showCat = (cat: typeof searchCategory) =>
      searchCategory === 'ALL' || searchCategory === cat;

    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow={t('gov.search.eyebrow')}
          title={t('gov.search.title')}
          subtitle={t('gov.search.subtitle')}
          meta={
            searchResults ? (
              <StatusBadge
                status="ACTIVE"
                label={`${searchResults.totalCount} match(es)`}
                tone="info"
              />
            ) : undefined
          }
        />

        <FilterToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search farmers, stock SKUs, M&E indicators, modules, tables, Oromia woredas, tasks (min 2 chars)..."
        />

        {searchResults && (
          <div className="flex flex-wrap items-center gap-1.5">
            {categoryOptions.map((cat) => (
              <Button
                key={cat.id}
                variant={searchCategory === cat.id ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setSearchCategory(cat.id)}
              >
                {cat.label} ({cat.count})
              </Button>
            ))}
          </div>
        )}

        {!searchResults ? (
          <Card>
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title="Enter at least 2 characters to search"
              description="Results strictly enforce M15 confidentiality clearance, HR PII isolation, and geographic scoping."
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
            {showCat('RECORDS') && (
              <Card className="space-y-2.5">
                <SectionHeader title={`Operational Records (${searchResults.records.length})`} />
                <div className="divide-y divide-slate-100">
                  {searchResults.records.map((r) => {
                    const parentCode = getParentModuleCodeForModule(r.module);
                    const subDef = getSubModuleDefinition(r.module);
                    const targetRoute = MODULE_METADATA[r.module].route as RouteKey;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onNavigate(targetRoute, 'register', { recordId: r.id })}
                        className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono text-[10px] font-bold text-[#0F2942]">
                            {parentCode ? `${parentCode} · ${subDef?.subCode || r.module}` : r.module}
                          </span>{' '}
                          <span className="font-mono font-semibold text-[#15803D]">{r.referenceCode}</span>{' '}
                          — {r.title}
                        </div>
                        <StatusBadge status={r.status} />
                      </button>
                    );
                  })}
                  {searchResults.records.length === 0 && (
                    <div className="py-2 text-slate-400">No matching authorized operational records.</div>
                  )}
                </div>
              </Card>
            )}

            {showCat('MODULES_TABLES') && (
              <Card className="space-y-2.5">
                <SectionHeader
                  title={`Modules (${searchResults.modules.length}) & Data Tables (${searchResults.tables.length})`}
                />
                <div className="divide-y divide-slate-100">
                  {searchResults.modules.map((mod) => (
                    <button
                      key={`mod-${mod.key}`}
                      type="button"
                      onClick={() => onNavigate(mod.route)}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-bold text-[#0F2942]">{mod.code}</span> — {mod.name}
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 shrink-0">{mod.subtitle}</span>
                    </button>
                  ))}
                  {searchResults.tables.map((tbl) => (
                    <button
                      key={`tbl-${tbl.tableName}`}
                      type="button"
                      onClick={() => onNavigate('tables', tbl.tableName)}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-semibold text-[#15803D]">{tbl.tableName}</span> —{' '}
                        {tbl.displayName}
                      </div>
                      <span className="font-mono text-[10px] text-slate-500 shrink-0">{tbl.moduleCode}</span>
                    </button>
                  ))}
                  {searchResults.modules.length === 0 && searchResults.tables.length === 0 && (
                    <div className="py-2 text-slate-400">No matching authorized modules or tables.</div>
                  )}
                </div>
              </Card>
            )}

            {showCat('KPIS') && (
              <Card className="space-y-2.5">
                <SectionHeader title={`M14 Performance & M&E KPIs (${searchResults.indicators.length})`} />
                <div className="divide-y divide-slate-100">
                  {searchResults.indicators.map((ind) => (
                    <button
                      key={ind.id}
                      type="button"
                      onClick={() => onNavigate('m14', undefined, { recordId: ind.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-bold text-[#0F2942]">{ind.code}</span> — {ind.name}{' '}
                        <span className="font-mono text-slate-500">({ind.reportingPeriod})</span>
                      </div>
                      <StatusBadge status={ind.status} />
                    </button>
                  ))}
                  {searchResults.indicators.length === 0 && (
                    <div className="py-2 text-slate-400">No matching M14 indicators.</div>
                  )}
                </div>
              </Card>
            )}

            {showCat('DOCS_LOCS') && (
              <Card className="space-y-2.5">
                <SectionHeader
                  title={`Documents (${searchResults.docs.length}), Dispatches (${searchResults.documentDistributions.length}) & Locations (${searchResults.locations.length})`}
                />
                <div className="divide-y divide-slate-100">
                  {searchResults.docs.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigate('documents', 'register', { recordId: d.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-semibold text-[#0F2942]">{d.docCode}</span> —{' '}
                        {d.title}
                      </div>
                      <StatusBadge status={d.confidentiality} />
                    </button>
                  ))}
                  {searchResults.documentDistributions.map((dist) => (
                    <button
                      key={dist.id}
                      type="button"
                      onClick={() => onNavigate('documents', 'distributions', { recordId: dist.docId })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[10px] font-bold text-[#15803D]">DISPATCH</span>{' '}
                        <span className="font-mono font-semibold text-[#0F2942]">{dist.docCode}</span> —{' '}
                        {dist.docTitle} ({dist.recipientNames.join(', ')})
                      </div>
                      <StatusBadge status={dist.channel} size="sm" />
                    </button>
                  ))}
                  {searchResults.locations.slice(0, 8).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => onNavigate('locations', undefined, { locationId: l.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left text-slate-700 hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[#0F2942]">{l.level}:</span> {l.name}{' '}
                        <span className="font-mono text-slate-500">({l.officialCode || l.code})</span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">Open GIS / Directory</span>
                    </button>
                  ))}
                  {searchResults.docs.length === 0 &&
                    searchResults.documentDistributions.length === 0 &&
                    searchResults.locations.length === 0 && (
                      <div className="py-2 text-slate-400">No matching documents, dispatches, or administrative units.</div>
                    )}
                </div>
              </Card>
            )}

            {showCat('PLANS_TASKS') && (
              <Card className="space-y-2.5">
                <SectionHeader
                  title={`Tasks (${searchResults.tasks.length}), Plans (${searchResults.plans.length}) & CAPA (${searchResults.correctiveActions.length})`}
                />
                <div className="divide-y divide-slate-100">
                  {searchResults.tasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onNavigate('tasks', 'my_tasks', {
                          recordId: t.id,
                          taskId: t.id,
                          locationId: t.locationId,
                        })
                      }
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[#0F2942]">{t.title}</span> · {t.horizon}
                      </div>
                      <StatusBadge status={t.status} />
                    </button>
                  ))}
                  {searchResults.plans.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onNavigate('planning', undefined, { recordId: p.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[#0F2942]">{p.code}</span> — {p.title} ({p.kind})
                      </div>
                      <StatusBadge status={p.status} />
                    </button>
                  ))}
                  {searchResults.correctiveActions.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onNavigate('planning', 'corrective_actions', { recordId: c.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-amber-700">{c.actionCode}</span> — {c.title}
                      </div>
                      <StatusBadge status={c.status} />
                    </button>
                  ))}
                  {searchResults.tasks.length === 0 &&
                    searchResults.plans.length === 0 &&
                    searchResults.correctiveActions.length === 0 && (
                      <div className="py-2 text-slate-400">No matching tasks, plans, or corrective actions.</div>
                    )}
                </div>
              </Card>
            )}

            {showCat('REPORTS') && (
              <Card className="space-y-2.5">
                <SectionHeader
                  title={`Institutional (${searchResults.reports.length}), Standardized (${searchResults.standardizedReports.length}) & O4 (${searchResults.o4Reports.length})`}
                />
                <div className="divide-y divide-slate-100">
                  {searchResults.reports.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onNavigate('reports', 'register', { recordId: r.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[#15803D]">{r.reportCode}</span> — {r.title}
                      </div>
                      <StatusBadge status={r.status} />
                    </button>
                  ))}
                  {searchResults.standardizedReports.map((sr) => (
                    <button
                      key={sr.id}
                      type="button"
                      onClick={() => onNavigate('reports', sr.category, { recordId: sr.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[#15803D]">{sr.reportCode}</span> —{' '}
                        {sr.header.reportTitle} ({sr.header.reportingQuarter || sr.header.reportingMonth || sr.reportingPeriodId})
                      </div>
                      <StatusBadge status={sr.status} />
                    </button>
                  ))}
                  {searchResults.o4Reports.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => onNavigate('reports', 'o4', { recordId: o.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[#0F2942]">{o.o4ReportCode}</span> — {o.title}
                      </div>
                      <StatusBadge status={o.status} />
                    </button>
                  ))}
                  {searchResults.reports.length === 0 &&
                    searchResults.standardizedReports.length === 0 &&
                    searchResults.o4Reports.length === 0 && (
                      <div className="py-2 text-slate-400">No matching authorized reports.</div>
                    )}
                </div>
              </Card>
            )}

            {roleProfile.canAccessHrPii && showCat('HR') && (
              <Card className="space-y-2.5">
                <SectionHeader title={`Protected HR Registry (${searchResults.hr.length})`} />
                <div className="divide-y divide-slate-100">
                  {searchResults.hr.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onNavigate('hr', undefined, { recordId: s.id })}
                      className="w-full min-h-[40px] py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 rounded px-1.5 cursor-pointer"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-semibold text-[#15803D]">{s.staffCode}</span> —{' '}
                        {s.fullName} ({s.jobTitle})
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">HR Profile</span>
                    </button>
                  ))}
                  {searchResults.hr.length === 0 && (
                    <div className="py-2 text-slate-400">No matching HR records.</div>
                  )}
                </div>
              </Card>
            )}
          </div>
        )}
      </div>
    );
  }

  // ---------------- USER PROFILE & ROLE CONTEXT ----------------
  if (mode === 'profile') {
    const jurisdictionName =
      state.locations.find((l) => l.id === currentUser.assignedLocationId)?.name ||
      currentUser.assignedLocationId;
    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow={t('gov.profile.eyebrow')}
          title={t('gov.profile.title')}
          subtitle={t('gov.profile.subtitle')}
          meta={<StatusBadge status="ACTIVE" label={`${roleProfile.label} (${currentUser.roleCode})`} />}
        />

        <Card className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
              <div className="flex items-center gap-2 font-bold text-[#0F2942] text-sm">
                <UserCheck className="h-4 w-4 text-[#15803D]" /> Active Operator Credentials
              </div>
              <div className="space-y-1 text-slate-700">
                <div>
                  <strong>Name:</strong> {currentUser.name}
                </div>
                <div>
                  <strong>Email:</strong> <span className="font-mono">{currentUser.email}</span>
                </div>
                <div>
                  <strong>Active Role:</strong> {roleProfile.label} ({currentUser.roleCode})
                </div>
                <div>
                  <strong>Assigned Jurisdiction:</strong> {jurisdictionName}
                </div>
              </div>
              {onChangeTextScale && onChangeHighContrast && (
                <div className="pt-3 border-t border-slate-200 space-y-1.5">
                  <div className="font-semibold text-[#0F2942]">{t('a11y.displaySettings')}</div>
                  <LanguageAndA11yControls
                    language={language}
                    onChangeLanguage={setLanguage}
                    textScale={textScale}
                    onChangeTextScale={onChangeTextScale}
                    highContrast={highContrast}
                    onChangeHighContrast={onChangeHighContrast}
                  />
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-[#0F2942] text-xs flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-[#0F2942]" /> Session &amp; Passcode Security
                </div>
                {onLockSession && (
                  <Button variant="outline" size="sm" onClick={onLockSession}>
                    Lock &amp; Switch Operator
                  </Button>
                )}
              </div>
              <p className="text-[11px] text-slate-600">
                Role switching requires verified passcode sign-in on this device. {roleProfile.description}
              </p>
              {feedback && <InlineAlert tone="success">{feedback}</InlineAlert>}
              {error && <InlineAlert tone="danger">{error}</InlineAlert>}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <StandardInput
                  type="password"
                  placeholder="Current passcode"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                />
                <StandardInput
                  type="password"
                  placeholder="New passcode (≥6 chars)"
                  value={nextPin}
                  onChange={(e) => setNextPin(e.target.value)}
                />
                <StandardInput
                  type="password"
                  placeholder="Confirm new passcode"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    setError(null);
                    setFeedback(null);
                    if (currentUser.passcodeHash && currentUser.passcodeSalt) {
                      const valid = await verifyPasscodeCredential(
                        currentPin,
                        currentUser.passcodeHash,
                        currentUser.passcodeSalt
                      );
                      if (!valid) {
                        setError('Current passcode is incorrect.');
                        return;
                      }
                    }
                    if (nextPin.trim().length < 6 || nextPin !== confirmPin) {
                      setError('New passcode must be at least 6 characters and match confirmation.');
                      return;
                    }
                    const cred = await createPasscodeCredential(nextPin);
                    onSaveUser(
                      {
                        ...currentUser,
                        passcodeHash: cred.hash,
                        passcodeSalt: cred.salt,
                        passcodeUpdatedAt: Date.now(),
                      },
                      false,
                      nextPin
                    );
                    setCurrentPin('');
                    setNextPin('');
                    setConfirmPin('');
                    setFeedback('Operator passcode updated with salted PBKDF2 hash.');
                  }}
                >
                  Update My Passcode
                </Button>
              </div>
            </div>
          </div>

          <DataTableContainer
            title="Institutional 7-Role Permission Matrix"
            subtitle="Read-only enforcement reference across Create, Verify, Approve, M15 Confidential, HR PII, and Admin/Audit."
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                  <th className="px-4 py-2.5 font-semibold">Create</th>
                  <th className="px-4 py-2.5 font-semibold">Verify</th>
                  <th className="px-4 py-2.5 font-semibold">Approve</th>
                  <th className="px-4 py-2.5 font-semibold">M15 Conf.</th>
                  <th className="px-4 py-2.5 font-semibold">HR PII</th>
                  <th className="px-4 py-2.5 font-semibold">Admin / Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(Object.keys(ROLE_PERMISSION_MATRIX) as RoleCode[]).map((rc) => {
                  const p = ROLE_PERMISSION_MATRIX[rc];
                  const isCurrent = rc === currentUser.roleCode;
                  return (
                    <tr key={rc} className={isCurrent ? 'bg-emerald-50/60 font-semibold' : ''}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#0F2942]">{rc}</span>
                          {isCurrent && <StatusBadge status="ACTIVE" label="Current" />}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">{p.canCreateOperational ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2.5">{p.canVerify ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2.5">{p.canApprove ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2.5">{p.canAccessM15Confidential ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2.5">{p.canAccessHrPii ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2.5">
                        {p.canViewAudit ? 'Audit' : '—'} {p.canManageConfig ? '/ Config' : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DataTableContainer>
        </Card>
      </div>
    );
  }

  // ---------------- USER & ROLE ADMINISTRATION ----------------
  if (mode === 'users') {
    if (!roleProfile.canManageUsers) {
      return (
        <InlineAlert tone="danger" title="Restricted Governance Screen">
          User &amp; Role Administration requires the ADMIN role.
        </InlineAlert>
      );
    }

    const proposedRoles = roleReconList.filter((r) => r.sourceLayer === 'PROPOSED_SOURCE');
    const reconciledProposedCount = proposedRoles.filter(
      (r) => r.approvalStatus === 'RECONCILED_RUNTIME_MAPPED'
    ).length;
    const pendingProposedCount = proposedRoles.length - reconciledProposedCount;
    const roleDecisionEntries = decisionsList.filter(
      (d) => d.decision_id === 'DEC-005' || d.decision_id === 'DEC-007' || d.decision_id === 'DEC-011'
    );

    const handleApproveSingleProposedRole = async (entry: RoleReconciliationEntry) => {
      setError(null);
      setFeedback(null);
      const targetRole =
        reconTargetMap[entry.code] ||
        entry.mappedRuntimeRole ||
        PROPOSED_ROLE_RECOMMENDED_MAPPINGS[entry.code]?.mappedRuntimeRole ||
        'EXTENSION_OFFICER';
      const note = reconAuthNote.trim();
      const payload = {
        code: entry.code,
        mappedRuntimeRole: targetRole,
        approvalStatus: 'RECONCILED_RUNTIME_MAPPED' as const,
        authorizationNote: note,
        decisionRef: entry.decisionRef,
      };
      if (onReconcileProposedRole) {
        const res = await onReconcileProposedRole(payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        if (res.entry) {
          setRoleReconList((prev) =>
            prev.map((r) => (r.code === entry.code ? res.entry : r))
          );
        }
      } else {
        const res = reconcileLocalProposedRole(state, currentUser, payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setRoleReconList(res.nextState.roleReconciliation || roleReconList);
      }
      setFeedback(`Reconciled ${entry.code} -> ${targetRole} (${entry.decisionRef}).`);
    };

    const handleResetSingleProposedRole = async (entry: RoleReconciliationEntry) => {
      setError(null);
      setFeedback(null);
      const payload = {
        code: entry.code,
        mappedRuntimeRole: null,
        approvalStatus: 'PENDING_DEC_005_DEC_011' as const,
        authorizationNote: '',
        decisionRef: entry.decisionRef,
      };
      if (onReconcileProposedRole) {
        const res = await onReconcileProposedRole(payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        if (res.entry) {
          setRoleReconList((prev) =>
            prev.map((r) => (r.code === entry.code ? res.entry : r))
          );
        }
      } else {
        const res = reconcileLocalProposedRole(state, currentUser, payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setRoleReconList(res.nextState.roleReconciliation || roleReconList);
      }
      setFeedback(`Reverted ${entry.code} back to PENDING_DEC_005_DEC_011.`);
    };

    const handleCompleteAllPendingRoles = async () => {
      setError(null);
      setFeedback(null);
      const payload = {
        authorizationNote: reconAuthNote,
        customMappings: reconTargetMap,
        resolveDecisions: reconResolveDecisions,
      };
      if (onReconcileAllPendingRoles) {
        const res = await onReconcileAllPendingRoles(payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setFeedback(
          `Completed reconciliation for ${res.reconciledCount} pending proposed BPR role(s) onto active runtime roles.`
        );
      } else {
        const res = reconcileAllPendingProposedRoles(state, currentUser, payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        if (res.nextState.roleReconciliation) {
          setRoleReconList(res.nextState.roleReconciliation);
        }
        if (res.nextState.institutionalDecisions) {
          setDecisionsList(res.nextState.institutionalDecisions);
        }
        setFeedback(
          `Completed reconciliation for ${res.reconciledCount} pending proposed BPR role(s) onto active runtime roles.`
        );
      }
    };

    const handleDecisionToggle = async (
      decision: InstitutionalDecisionEntry,
      nextStatus: 'APPROVED' | 'REQUIRES_INSTITUTIONAL_DECISION'
    ) => {
      setError(null);
      setFeedback(null);
      const attach =
        (decisionAttachDraft[decision.decision_id] || '').trim() ||
        reconAuthNote.trim() ||
        decision.approval_attachment;
      const payload = {
        decisionId: decision.decision_id,
        status: nextStatus,
        approvalAttachment: attach,
      };
      if (onResolveDecision) {
        const res = await onResolveDecision(payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setDecisionsList((prev) =>
          prev.map((d) => (d.decision_id === decision.decision_id ? res.decision : d))
        );
      } else {
        const res = resolveLocalInstitutionalDecision(state, currentUser, payload);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        if (res.nextState.institutionalDecisions) {
          setDecisionsList(res.nextState.institutionalDecisions);
        }
      }
      setFeedback(`Decision ${decision.decision_id} updated to ${nextStatus}.`);
    };

    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow={t('gov.users.eyebrow')}
          title={t('gov.users.title')}
          subtitle={t('gov.users.subtitle')}
        />

        {feedback && <InlineAlert tone="success">{feedback}</InlineAlert>}
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard
            label="Active Operator Accounts"
            value={`${state.users.filter((u) => u.active).length} / ${state.users.length}`}
            detail="Salted PBKDF2-SHA256 local credentials"
            tone="navy"
          />
          <MetricCard
            label="Active Role Grants"
            value={String(roleGrants.filter((g) => isRoleGrantEffectiveAt(g)).length)}
            detail={`${roleGrants.length} total effective-dated grant(s)`}
            tone="green"
          />
          <MetricCard
            label="Reconciled Proposed Roles"
            value={`${reconciledProposedCount} / ${proposedRoles.length}`}
            detail={
              pendingProposedCount === 0
                ? 'All 8 BPR workflow roles mapped'
                : `${pendingProposedCount} awaiting runtime role mapping`
            }
            tone={pendingProposedCount === 0 ? 'green' : 'warning'}
          />
          <MetricCard
            label="Role Governance Decisions"
            value={`${roleDecisionEntries.filter((d) => d.status === 'APPROVED').length} / ${roleDecisionEntries.length}`}
            detail="DEC-005 · DEC-007 · DEC-011 sign-off"
            tone={
              roleDecisionEntries.every((d) => d.status === 'APPROVED') ? 'green' : 'warning'
            }
          />
        </div>

        <Card className="space-y-4">
          <SectionHeader
            title="Provision Institutional User Account"
            subtitle="Assign active runtime compatibility role, optional BPR workflow designation, 5-scope boundary, and initial PBKDF2 passcode."
            actions={
              <div className="flex flex-wrap gap-2">
                <UniversalTableQuickTrigger
                  tableName="users"
                  label="Users Table"
                  compact
                  onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
                />
                {getFormSchema('form-user-account') && (
                  <Button
                    type="button"
                    variant={useAutoUserForm ? 'primary' : 'outline'}
                    size="sm"
                    onClick={() => setUseAutoUserForm((v) => !v)}
                  >
                    {useAutoUserForm ? 'Classic Layout' : 'Automated Form'}
                  </Button>
                )}
              </div>
            }
          />
          {useAutoUserForm && getFormSchema('form-user-account') ? (
            <AutomatedFormGenerator
              schema={getFormSchema('form-user-account')!}
              state={state}
              currentUser={currentUser}
              onCancel={() => setUseAutoUserForm(false)}
              onSubmit={async (values) => {
                const rawPin = String(values.passcode || '2468');
                const cred = await createPasscodeCredential(rawPin);
                onSaveUser(
                  {
                    id: `usr-${Date.now()}`,
                    name: String(values.name || '').trim(),
                    email: String(values.email || '').trim(),
                    roleCode: (values.roleCode as RoleCode) || 'EXTENSION_OFFICER',
                    organizationUnitId: state.config.organizationUnitId,
                    departmentId: values.departmentCode ? String(values.departmentCode) : null,
                    scopeType: 'GEOGRAPHIC',
                    assignedLocationId: String(values.assignedLocationId || 'loc-oromia'),
                    active: true,
                    lastActiveAt: Date.now(),
                    passcodeHash: cred.hash,
                    passcodeSalt: cred.salt,
                    passcodeUpdatedAt: Date.now(),
                  },
                  true,
                  rawPin
                );
                setFeedback('Provisioned user account via Automated Form.');
                setUseAutoUserForm(false);
              }}
            />
          ) : (
            <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Full Name" htmlFor="new-user-name" required>
              <StandardInput
                id="new-user-name"
                type="text"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                placeholder="Full Name *"
              />
            </FormField>
            <FormField label="Institutional Email" htmlFor="new-user-email" required>
              <StandardInput
                id="new-user-email"
                type="email"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                placeholder="name@oromia.gov.et"
              />
            </FormField>
            <FormField label="BPR Workflow Role Title (Optional)" htmlFor="new-user-proposed-role">
              <StandardSelect
                id="new-user-proposed-role"
                value={newUserProposedRole}
                onChange={(e) => {
                  const code = e.target.value;
                  setNewUserProposedRole(code);
                  if (code) {
                    const entry = roleReconList.find((r) => r.code === code);
                    const rec = PROPOSED_ROLE_RECOMMENDED_MAPPINGS[code];
                    const mapped = entry?.mappedRuntimeRole || rec?.mappedRuntimeRole;
                    if (mapped) setNewUserRole(mapped);
                    if (rec?.defaultScopeType) setNewUserScope(rec.defaultScopeType);
                  }
                }}
              >
                <option value="">— Standard Runtime Role Only —</option>
                {proposedRoles.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.code} ({r.label.replace(/^Proposed:\s*/i, '')})
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Runtime Compatibility Role" htmlFor="new-user-role">
              <StandardSelect
                id="new-user-role"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as RoleCode)}
              >
                {(Object.keys(ROLE_PERMISSION_MATRIX) as RoleCode[]).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Organizational Scope" htmlFor="new-user-scope">
              <StandardSelect
                id="new-user-scope"
                value={newUserScope}
                onChange={(e) => setNewUserScope(e.target.value as ScopeType)}
              >
                <option value="GEOGRAPHIC">GEOGRAPHIC (Location Hierarchy)</option>
                <option value="DEPARTMENT">DEPARTMENT (D01–D18)</option>
                <option value="ORG_UNIT">ORG_UNIT (Unit / Child Units)</option>
                <option value="ASSIGNMENT">ASSIGNMENT (Assigned Records/Tasks)</option>
                <option value="INSTITUTION">INSTITUTION (Bureau-Wide)</option>
              </StandardSelect>
            </FormField>
            <FormField label="Department (Optional D01–D18)" htmlFor="new-user-dept">
              <StandardSelect
                id="new-user-dept"
                value={newUserDept}
                onChange={(e) => {
                  setNewUserDept(e.target.value);
                  if (e.target.value && !newUserOrgUnit) {
                    setNewUserOrgUnit(`org-dept-${e.target.value.toLowerCase()}`);
                  }
                }}
              >
                <option value="">— Bureau / Multi-Department —</option>
                {APPROVED_DEPARTMENTS_18.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.code} · {d.name}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Jurisdiction" htmlFor="new-user-loc">
              <StandardSelect
                id="new-user-loc"
                value={newUserLoc}
                onChange={(e) => setNewUserLoc(e.target.value)}
              >
                {state.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.level}: {l.name}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Assigned Activity IDs (Comma-Sep)" htmlFor="new-user-activities">
              <StandardInput
                id="new-user-activities"
                type="text"
                value={newUserActivityIds}
                onChange={(e) => setNewUserActivityIds(e.target.value)}
                placeholder="Optional: plan-1, rec-1"
                className="font-mono"
              />
            </FormField>
            <FormField label="Initial Passcode" htmlFor="new-user-passcode" required>
              <StandardInput
                id="new-user-passcode"
                type="password"
                value={newUserPasscode}
                onChange={(e) => setNewUserPasscode(e.target.value)}
                placeholder="Min 6 chars *"
              />
            </FormField>
          </div>
          {(newUserProposedRole === 'AUDITOR' || newUserProposedRole === 'READ_ONLY_MGMT') && (
            <InlineAlert tone="info" title="Read-Only Enforcement Active">
              Accounts provisioned under <strong>{newUserProposedRole}</strong> automatically enforce strict read-only permissions across operational, planning, indicator, and document mutations.
            </InlineAlert>
          )}
          <div className="flex justify-end">
            <Button
              variant="secondary"
              icon={<UserPlus className="h-4 w-4" />}
              disabled={
                newUserName.trim().length < 2 ||
                !newUserEmail.includes('@') ||
                newUserPasscode.trim().length < 6
              }
              onClick={async () => {
                setError(null);
                setFeedback(null);
                const cred = await createPasscodeCredential(newUserPasscode);
                const activityIds = newUserActivityIds
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                const rawPin = newUserPasscode;
                const isReadOnlyBpr =
                  newUserProposedRole === 'AUDITOR' || newUserProposedRole === 'READ_ONLY_MGMT';
                onSaveUser(
                  {
                    id: `usr-${Date.now()}`,
                    name: newUserName.trim(),
                    email: newUserEmail.trim(),
                    roleCode: newUserRole,
                    proposedRoleCode: newUserProposedRole || null,
                    readOnlyMode: isReadOnlyBpr,
                    organizationUnitId: state.config.organizationUnitId,
                    departmentId: newUserDept || null,
                    orgUnitId:
                      newUserOrgUnit ||
                      (newUserDept ? `org-dept-${newUserDept.toLowerCase()}` : null),
                    scopeType: newUserScope,
                    assignedActivityIds: activityIds,
                    assignedLocationId: newUserLoc,
                    active: true,
                    lastActiveAt: Date.now(),
                    passcodeHash: cred.hash,
                    passcodeSalt: cred.salt,
                    passcodeUpdatedAt: Date.now(),
                  },
                  true,
                  rawPin
                );
                setNewUserName('');
                setNewUserEmail('');
                setNewUserPasscode('');
                setNewUserActivityIds('');
                setNewUserOrgUnit('');
                setNewUserProposedRole('');
                setFeedback(
                  'Provisioned user account with salted PBKDF2 passcode, organizational scope, and baseline role grant.'
                );
              }}
            >
              Create User Account
            </Button>
          </div>
            </>
          )}
        </Card>

        {editingUserId && (
          <Card padding="sm" className="space-y-3 border-emerald-300 bg-emerald-50/40">
            <SectionHeader
              title={`Edit Role & Organizational Scope — ${editUserName}`}
              actions={
                <Button variant="ghost" size="sm" onClick={() => setEditingUserId(null)}>
                  Cancel
                </Button>
              }
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Full Name" htmlFor="edit-user-name">
                <StandardInput
                  id="edit-user-name"
                  type="text"
                  value={editUserName}
                  onChange={(e) => setEditUserName(e.target.value)}
                />
              </FormField>
              <FormField label="Email" htmlFor="edit-user-email">
                <StandardInput
                  id="edit-user-email"
                  type="email"
                  value={editUserEmail}
                  onChange={(e) => setEditUserEmail(e.target.value)}
                />
              </FormField>
              <FormField label="Runtime Role" htmlFor="edit-user-role">
                <StandardSelect
                  id="edit-user-role"
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value as RoleCode)}
                >
                  {(Object.keys(ROLE_PERMISSION_MATRIX) as RoleCode[]).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </StandardSelect>
              </FormField>
              <FormField label="Proposed BPR Role Designation" htmlFor="edit-user-bpr">
                <StandardSelect
                  id="edit-user-bpr"
                  value={editUserProposedRole}
                  onChange={(e) => {
                    const code = e.target.value;
                    setEditUserProposedRole(code);
                    if (code) {
                      const entry = roleReconList.find((r) => r.code === code);
                      const rec = PROPOSED_ROLE_RECOMMENDED_MAPPINGS[code];
                      const mapped = entry?.mappedRuntimeRole || rec?.mappedRuntimeRole;
                      if (mapped) setEditUserRole(mapped);
                      if (code === 'AUDITOR' || code === 'READ_ONLY_MGMT') {
                        setEditUserReadOnly(true);
                      } else {
                        setEditUserReadOnly(false);
                      }
                    } else {
                      setEditUserReadOnly(false);
                    }
                  }}
                >
                  <option value="">— None —</option>
                  {proposedRoles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} ({r.label.replace(/^Proposed:\s*/i, '')})
                    </option>
                  ))}
                </StandardSelect>
              </FormField>
              <FormField label="Organizational Scope" htmlFor="edit-user-scope">
                <StandardSelect
                  id="edit-user-scope"
                  value={editUserScope}
                  onChange={(e) => setEditUserScope(e.target.value as ScopeType)}
                >
                  <option value="GEOGRAPHIC">GEOGRAPHIC</option>
                  <option value="DEPARTMENT">DEPARTMENT</option>
                  <option value="ORG_UNIT">ORG_UNIT</option>
                  <option value="ASSIGNMENT">ASSIGNMENT</option>
                  <option value="INSTITUTION">INSTITUTION</option>
                </StandardSelect>
              </FormField>
              <FormField label="Department (D01–D18)" htmlFor="edit-user-dept">
                <StandardSelect
                  id="edit-user-dept"
                  value={editUserDept}
                  onChange={(e) => setEditUserDept(e.target.value)}
                >
                  <option value="">— Bureau / Multi-Department —</option>
                  {APPROVED_DEPARTMENTS_18.map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.code} · {d.name}
                    </option>
                  ))}
                </StandardSelect>
              </FormField>
              <FormField label="Jurisdiction" htmlFor="edit-user-loc">
                <StandardSelect
                  id="edit-user-loc"
                  value={editUserLoc}
                  onChange={(e) => setEditUserLoc(e.target.value)}
                >
                  {state.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.level}: {l.name}
                    </option>
                  ))}
                </StandardSelect>
              </FormField>
              <FormField label="Assigned Activity IDs" htmlFor="edit-user-acts">
                <StandardInput
                  id="edit-user-acts"
                  type="text"
                  value={editUserActivityIds}
                  onChange={(e) => setEditUserActivityIds(e.target.value)}
                  className="font-mono"
                />
              </FormField>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={editUserReadOnly}
                  onChange={(e) => setEditUserReadOnly(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Enforce strict Read-Only mode (recommended for AUDITOR &amp; READ_ONLY_MGMT)
              </label>
              <Button
                variant="primary"
                size="sm"
                disabled={editUserName.trim().length < 2 || !editUserEmail.includes('@')}
                onClick={() => {
                  const target = state.users.find((u) => u.id === editingUserId);
                  if (!target) return;
                  onSaveUser(
                    {
                      ...target,
                      name: editUserName.trim(),
                      email: editUserEmail.trim(),
                      roleCode: editUserRole,
                      proposedRoleCode: editUserProposedRole || null,
                      readOnlyMode: editUserReadOnly,
                      scopeType: editUserScope,
                      departmentId: editUserDept || null,
                      orgUnitId:
                        editUserOrgUnit ||
                        (editUserDept ? `org-dept-${editUserDept.toLowerCase()}` : target.orgUnitId),
                      assignedLocationId: editUserLoc || target.assignedLocationId,
                      assignedActivityIds: editUserActivityIds
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    },
                    false
                  );
                  setEditingUserId(null);
                  setFeedback(`Updated role, BPR designation, and scope for ${editUserName.trim()}.`);
                }}
              >
                Save Role &amp; Scope Changes
              </Button>
            </div>
          </Card>
        )}

        {resetTargetUserId && (
          <Card padding="sm" className="space-y-3 border-amber-200 bg-amber-50/40">
            <SectionHeader
              title={`Set / Reset Passcode — ${state.users.find((u) => u.id === resetTargetUserId)?.name || ''}`}
              actions={
                <Button variant="ghost" size="sm" onClick={() => setResetTargetUserId(null)}>
                  Cancel
                </Button>
              }
            />
            <div className="flex flex-wrap items-end gap-3">
              <FormField label="New Operator Passcode (min 6 chars)" htmlFor="admin-reset-pin" className="w-64">
                <StandardInput
                  id="admin-reset-pin"
                  type="password"
                  value={resetPasscodeValue}
                  onChange={(e) => setResetPasscodeValue(e.target.value)}
                  placeholder="Enter new passcode"
                />
              </FormField>
              <Button
                variant="primary"
                size="sm"
                disabled={resetPasscodeValue.trim().length < 6}
                onClick={async () => {
                  const target = state.users.find((u) => u.id === resetTargetUserId);
                  if (!target) return;
                  const cred = await createPasscodeCredential(resetPasscodeValue);
                  const rawPin = resetPasscodeValue;
                  onSaveUser(
                    {
                      ...target,
                      passcodeHash: cred.hash,
                      passcodeSalt: cred.salt,
                      passcodeUpdatedAt: Date.now(),
                    },
                    false,
                    rawPin
                  );
                  setResetPasscodeValue('');
                  setResetTargetUserId(null);
                  setFeedback(`Passcode provisioned for ${target.name}.`);
                }}
              >
                Save Passcode
              </Button>
            </div>
          </Card>
        )}

        <DataTableContainer
          title="Institutional User Accounts"
          subtitle={`${state.users.length} provisioned account(s)`}
        >
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Name</th>
                <th className="px-4 py-2.5 font-semibold">Email</th>
                <th className="px-4 py-2.5 font-semibold">Role &amp; BPR Title</th>
                <th className="px-4 py-2.5 font-semibold">Dept / Scope</th>
                <th className="px-4 py-2.5 font-semibold">Jurisdiction</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Access Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{u.email}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-[#0F2942]">{u.roleCode}</div>
                    {(u.proposedRoleCode || u.readOnlyMode) && (
                      <div className="mt-0.5 text-[11px] font-mono text-emerald-700">
                        {u.proposedRoleCode || 'CUSTOM'}
                        {u.readOnlyMode ? ' · READ-ONLY' : ''}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                    {u.departmentId || 'BUREAU'} · {u.scopeType || 'GEOGRAPHIC'}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {state.locations.find((l) => l.id === u.assignedLocationId)?.name ||
                      u.assignedLocationId}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        status={u.active ? 'ACTIVE' : 'LOCKED'}
                        label={u.active ? 'Active' : 'Suspended'}
                      />
                      <StatusBadge
                        status={u.passcodeHash ? 'VERIFIED' : 'WARNING'}
                        label={u.passcodeHash ? 'PIN Set' : 'No PIN'}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingUserId(u.id);
                        setEditUserName(u.name);
                        setEditUserEmail(u.email);
                        setEditUserRole(u.roleCode);
                        setEditUserProposedRole(u.proposedRoleCode || '');
                        setEditUserReadOnly(Boolean(u.readOnlyMode));
                        setEditUserScope((u.scopeType || 'GEOGRAPHIC') as ScopeType);
                        setEditUserDept(u.departmentId || '');
                        setEditUserOrgUnit(u.orgUnitId || '');
                        setEditUserLoc(u.assignedLocationId);
                        setEditUserActivityIds((u.assignedActivityIds || []).join(', '));
                      }}
                    >
                      Edit Role/Scope
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setResetTargetUserId(u.id);
                        setResetPasscodeValue('');
                      }}
                    >
                      {u.passcodeHash ? 'Reset PIN' : 'Set PIN'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onSaveUser({ ...u, active: !u.active }, false)}
                    >
                      {u.active ? 'Suspend' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTableContainer>

        <Card className="space-y-4">
          <SectionHeader
            title="Effective-Dated Role Grants & Scope Authorizations"
            subtitle="Issue time-bounded or ongoing scoped role grants reconciled with SQLite user_role_grants, or revoke active grants with audit justification."
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Operator Account" htmlFor="grant-user">
              <StandardSelect
                id="grant-user"
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
              >
                {state.users
                  .filter((u) => u.active)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.roleCode})
                    </option>
                  ))}
              </StandardSelect>
            </FormField>
            <FormField label="BPR Workflow Role (Optional)" htmlFor="grant-bpr-role">
              <StandardSelect
                id="grant-bpr-role"
                value={grantProposedRole}
                onChange={(e) => {
                  const code = e.target.value;
                  setGrantProposedRole(code);
                  if (code) {
                    const entry = roleReconList.find((r) => r.code === code);
                    const rec = PROPOSED_ROLE_RECOMMENDED_MAPPINGS[code];
                    const mapped = entry?.mappedRuntimeRole || rec?.mappedRuntimeRole;
                    if (mapped) setGrantRoleCode(mapped);
                    if (rec?.defaultScopeType) setGrantScopeType(rec.defaultScopeType);
                  }
                }}
              >
                <option value="">— Direct Runtime Role Grant —</option>
                {proposedRoles.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.code} ({r.label.replace(/^Proposed:\s*/i, '')})
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Granted Runtime Role" htmlFor="grant-role">
              <StandardSelect
                id="grant-role"
                value={grantRoleCode}
                onChange={(e) => setGrantRoleCode(e.target.value as RoleCode)}
              >
                {(Object.keys(ROLE_PERMISSION_MATRIX) as RoleCode[]).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Scope Type" htmlFor="grant-scope">
              <StandardSelect
                id="grant-scope"
                value={grantScopeType}
                onChange={(e) => setGrantScopeType(e.target.value as ScopeType)}
              >
                <option value="GEOGRAPHIC">GEOGRAPHIC</option>
                <option value="DEPARTMENT">DEPARTMENT</option>
                <option value="ORG_UNIT">ORG_UNIT</option>
                <option value="ASSIGNMENT">ASSIGNMENT</option>
                <option value="INSTITUTION">INSTITUTION</option>
              </StandardSelect>
            </FormField>
            <FormField label="Department (Optional)" htmlFor="grant-dept">
              <StandardSelect
                id="grant-dept"
                value={grantDept}
                onChange={(e) => setGrantDept(e.target.value)}
              >
                <option value="">— Bureau-Wide —</option>
                {APPROVED_DEPARTMENTS_18.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.code} · {d.name}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Jurisdiction Root" htmlFor="grant-loc">
              <StandardSelect
                id="grant-loc"
                value={grantLocId}
                onChange={(e) => setGrantLocId(e.target.value)}
              >
                {state.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.level}: {l.name}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Effective From" htmlFor="grant-from">
              <StandardInput
                id="grant-from"
                type="date"
                value={grantEffectiveFrom}
                onChange={(e) => setGrantEffectiveFrom(e.target.value)}
              />
            </FormField>
            <FormField label="Effective To (Optional)" htmlFor="grant-to">
              <StandardInput
                id="grant-to"
                type="date"
                value={grantEffectiveTo}
                onChange={(e) => setGrantEffectiveTo(e.target.value)}
              />
            </FormField>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <FormField
              label="Authorization / Directive Reason"
              htmlFor="grant-reason"
              required
              className="flex-1 min-w-[260px]"
            >
              <StandardInput
                id="grant-reason"
                type="text"
                value={grantReason}
                onChange={(e) => setGrantReason(e.target.value)}
                placeholder="e.g. Assigned D01 Departmental Head acting authority for EFY 2019"
              />
            </FormField>
            <Button
              variant="secondary"
              size="sm"
              disabled={!grantUserId || grantReason.trim().length < 4}
              onClick={async () => {
                setError(null);
                setFeedback(null);
                const fromMs = new Date(`${grantEffectiveFrom}T00:00:00`).getTime();
                const toMs = grantEffectiveTo
                  ? new Date(`${grantEffectiveTo}T23:59:59`).getTime()
                  : null;
                const payload = {
                  userId: grantUserId,
                  roleCode: grantRoleCode,
                  proposedRoleCode: grantProposedRole || null,
                  scopeType: grantScopeType,
                  scopeDepartmentId: grantDept || null,
                  scopeOrgUnitId: grantDept ? `org-dept-${grantDept.toLowerCase()}` : null,
                  scopeLocationId: grantLocId,
                  effectiveFrom: Number.isFinite(fromMs) ? fromMs : Date.now(),
                  effectiveTo: toMs && Number.isFinite(toMs) ? toMs : null,
                  grantReason,
                };
                if (onIssueRoleGrant) {
                  const res = await onIssueRoleGrant(payload);
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  setRoleGrants((prev) => [res.grant, ...prev]);
                } else {
                  const res = issueLocalUserRoleGrant(state, currentUser, payload);
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  setRoleGrants(res.nextState.userRoleGrants || []);
                }
                setGrantReason('');
                setGrantProposedRole('');
                setFeedback('Issued effective-dated user role grant.');
              }}
            >
              Issue Role Grant
            </Button>
          </div>

          {revokeGrantId && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border border-rose-200 bg-rose-50/60 p-3">
              <FormField
                label={`Revocation Reason for ${revokeGrantId}`}
                htmlFor="revoke-grant-reason"
                className="flex-1 min-w-[220px]"
              >
                <StandardInput
                  id="revoke-grant-reason"
                  type="text"
                  value={revokeGrantReason}
                  onChange={(e) => setRevokeGrantReason(e.target.value)}
                  placeholder="Mandatory reason (min 4 chars)"
                />
              </FormField>
              <Button
                variant="destructive"
                size="sm"
                disabled={revokeGrantReason.trim().length < 4}
                onClick={async () => {
                  setError(null);
                  setFeedback(null);
                  if (onRevokeRoleGrant) {
                    const res = await onRevokeRoleGrant(revokeGrantId, revokeGrantReason);
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    setRoleGrants((prev) =>
                      prev.map((g) =>
                        g.id === revokeGrantId
                          ? { ...g, active: false, revokedAt: Date.now(), revokeReason: revokeGrantReason }
                          : g
                      )
                    );
                  } else {
                    const res = revokeLocalUserRoleGrant(
                      { ...state, userRoleGrants: roleGrants },
                      currentUser,
                      revokeGrantId,
                      revokeGrantReason
                    );
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    setRoleGrants(res.nextState.userRoleGrants || []);
                  }
                  setRevokeGrantId(null);
                  setRevokeGrantReason('');
                  setFeedback('Revoked user role grant with audit entry.');
                }}
              >
                Confirm Revoke
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setRevokeGrantId(null)}>
                Cancel
              </Button>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Operator</th>
                  <th className="px-3 py-2 font-semibold">Granted Role</th>
                  <th className="px-3 py-2 font-semibold">Scope / Jurisdiction</th>
                  <th className="px-3 py-2 font-semibold">Effective Window</th>
                  <th className="px-3 py-2 font-semibold">Reason</th>
                  <th className="px-3 py-2 font-semibold">State</th>
                  <th className="px-3 py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roleGrants.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-4 text-center text-slate-500">
                      No effective-dated role grants recorded yet.
                    </td>
                  </tr>
                ) : (
                  roleGrants.map((g) => {
                    const usr = state.users.find((u) => u.id === g.userId);
                    const now = Date.now();
                    const isEffective = isRoleGrantEffectiveAt(g, now);
                    const statusLabel = !g.active || g.revokedAt !== null
                      ? 'REVOKED'
                      : now < g.effectiveFrom
                        ? 'FUTURE'
                        : g.effectiveTo !== null && now > g.effectiveTo
                          ? 'EXPIRED'
                          : 'EFFECTIVE';
                    return (
                      <tr key={g.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {usr?.name || g.userId}
                        </td>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0F2942]">
                          {g.roleCode}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {g.scopeType} · {g.scopeDepartmentId || 'BUREAU'} · {g.scopeLocationId}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {new Date(g.effectiveFrom).toISOString().slice(0, 10)} →{' '}
                          {g.effectiveTo ? new Date(g.effectiveTo).toISOString().slice(0, 10) : 'Ongoing'}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{g.revokeReason || g.grantReason}</td>
                        <td className="px-3 py-2">
                          <StatusBadge
                            status={isEffective ? 'VERIFIED' : statusLabel === 'FUTURE' ? 'WARNING' : 'LOCKED'}
                            label={statusLabel}
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          {g.active && g.revokedAt === null ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setRevokeGrantId(g.id);
                                setRevokeGrantReason('');
                              }}
                            >
                              Revoke
                            </Button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="space-y-4">
          <SectionHeader
            title="Complete Pending Proposed Role Mappings (DEC-005 / DEC-007 / DEC-011)"
            subtitle="Reconcile the 8 proposed workflow/BPR role titles onto active runtime compatibility profiles individually or in one audited step."
            actions={
              <StatusBadge
                status={pendingProposedCount === 0 ? 'VERIFIED' : 'WARNING'}
                label={
                  pendingProposedCount === 0
                    ? 'All 8 Roles Reconciled'
                    : `${pendingProposedCount} Pending Reconciliation`
                }
              />
            }
          />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <FormField
              label="Bureau Authorization / Migration Memo Reference"
              htmlFor="recon-auth-note"
              required
              className="md:col-span-2"
            >
              <StandardInput
                id="recon-auth-note"
                type="text"
                value={reconAuthNote}
                onChange={(e) => setReconAuthNote(e.target.value)}
                placeholder="Official authorization memo or offline admin sign-off reference"
              />
            </FormField>
            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={reconResolveDecisions}
                  onChange={(e) => setReconResolveDecisions(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Record local sign-off for DEC-005, DEC-007 &amp; DEC-011
              </label>
              <Button
                variant="primary"
                icon={<UserCheck className="h-4 w-4" />}
                disabled={reconAuthNote.trim().length < 4}
                onClick={handleCompleteAllPendingRoles}
              >
                {pendingProposedCount === 0
                  ? 'Re-apply All 8 Role Mappings'
                  : `Complete All ${pendingProposedCount} Pending Role Mappings`}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Decision</th>
                  <th className="px-3 py-2 font-semibold">Scope &amp; Required Evidence</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Local Sign-Off Reference</th>
                  <th className="px-3 py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roleDecisionEntries.map((d) => (
                  <tr key={d.decision_id}>
                    <td className="px-3 py-2 font-mono font-bold text-[#0F2942]">{d.decision_id}</td>
                    <td className="px-3 py-2 text-slate-700">
                      <div className="font-medium text-slate-900">{d.topic}</div>
                      <div className="text-[11px] text-slate-500">{d.evidence_required}</div>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge
                        status={d.status === 'APPROVED' ? 'VERIFIED' : 'WARNING'}
                        label={d.status}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <StandardInput
                        type="text"
                        value={
                          decisionAttachDraft[d.decision_id] ??
                          (d.status === 'APPROVED' ? d.approval_attachment : reconAuthNote)
                        }
                        onChange={(e) =>
                          setDecisionAttachDraft((prev) => ({
                            ...prev,
                            [d.decision_id]: e.target.value,
                          }))
                        }
                        className="h-8 text-xs font-mono"
                      />
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {d.status === 'APPROVED' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDecisionToggle(d, 'REQUIRES_INSTITUTIONAL_DECISION')}
                        >
                          Reopen
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleDecisionToggle(d, 'APPROVED')}
                        >
                          Record Sign-Off
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <DataTableContainer
          title="Role Reconciliation Register (7 Active Runtime Roles vs 8 Proposed Workflow Roles)"
          subtitle="Map and authorize each of the 8 proposed BPR roles onto verified active runtime compatibility profiles."
        >
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Code</th>
                <th className="px-3 py-2.5 font-semibold">Layer</th>
                <th className="px-3 py-2.5 font-semibold">Label &amp; Permissions Summary</th>
                <th className="px-3 py-2.5 font-semibold">Mapped Runtime Role</th>
                <th className="px-3 py-2.5 font-semibold">Approval Status</th>
                <th className="px-3 py-2.5 font-semibold">Decision Ref</th>
                <th className="px-3 py-2.5 text-right font-semibold">Admin Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roleReconList.map((r) => {
                const isProposed = r.sourceLayer === 'PROPOSED_SOURCE';
                const selectedMapping =
                  reconTargetMap[r.code] ||
                  r.mappedRuntimeRole ||
                  PROPOSED_ROLE_RECOMMENDED_MAPPINGS[r.code]?.mappedRuntimeRole ||
                  'EXTENSION_OFFICER';
                const badgeStatus =
                  r.approvalStatus === 'ACTIVE_RUNTIME_COMPATIBILITY'
                    ? 'ACTIVE'
                    : r.approvalStatus === 'RECONCILED_RUNTIME_MAPPED'
                      ? 'VERIFIED'
                      : 'WARNING';
                return (
                  <tr key={`${r.sourceLayer}-${r.code}`} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-mono font-semibold text-[#0F2942]">{r.code}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{r.sourceLayer}</td>
                    <td className="px-3 py-2 text-slate-800">
                      <div className="font-medium">{r.label}</div>
                      <div className="text-[11px] text-slate-500">{r.permissionsSummary}</div>
                    </td>
                    <td className="px-3 py-2">
                      {isProposed ? (
                        <StandardSelect
                          aria-label={`Mapped runtime role for ${r.code}`}
                          value={selectedMapping}
                          onChange={(e) =>
                            setReconTargetMap((prev) => ({
                              ...prev,
                              [r.code]: e.target.value as RoleCode,
                            }))
                          }
                          className="h-8 text-xs font-mono"
                        >
                          {(Object.keys(ROLE_PERMISSION_MATRIX) as RoleCode[]).map((rc) => (
                            <option key={rc} value={rc}>
                              {rc}
                            </option>
                          ))}
                        </StandardSelect>
                      ) : (
                        <span className="font-mono font-semibold text-[#0F2942]">
                          {r.mappedRuntimeRole || r.code}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={badgeStatus} label={r.approvalStatus} />
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-500">{r.decisionRef}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {isProposed ? (
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant={r.approvalStatus === 'RECONCILED_RUNTIME_MAPPED' ? 'outline' : 'secondary'}
                            size="sm"
                            disabled={reconAuthNote.trim().length < 4}
                            onClick={() => handleApproveSingleProposedRole(r)}
                          >
                            {r.approvalStatus === 'RECONCILED_RUNTIME_MAPPED'
                              ? 'Update Map'
                              : 'Approve & Map'}
                          </Button>
                          {r.approvalStatus === 'RECONCILED_RUNTIME_MAPPED' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleResetSingleProposedRole(r)}
                            >
                              Reset
                            </Button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] font-mono text-emerald-700">Active Runtime</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </DataTableContainer>
      </div>
    );
  }

  // ---------------- AUDIT TRAIL ----------------
  if (mode === 'audit') {
    if (!roleProfile.canViewAudit) {
      return (
        <InlineAlert tone="danger" title="Restricted Governance Screen">
          Audit Trail requires SUPERVISOR, CASE_OFFICER, HR_MANAGER, or ADMIN role.
        </InlineAlert>
      );
    }
    const entries = state.auditLog.filter((a) =>
      auditFilter.trim()
        ? a.action.toLowerCase().includes(auditFilter.toLowerCase()) ||
          a.summary.toLowerCase().includes(auditFilter.toLowerCase())
        : true
    );
    return (
      <div className="space-y-5">
        <PageHeader
          eyebrow={t('gov.audit.eyebrow')}
          title={t('gov.audit.title', { count: entries.length })}
          subtitle={t('gov.audit.subtitle')}
        />

        <FilterToolbar
          searchValue={auditFilter}
          onSearchChange={setAuditFilter}
          searchPlaceholder="Filter audit actions or summaries..."
        />

        <Card>
          {entries.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No matching audit entries"
              description="Adjust your search filter or clear it to inspect the full event ledger."
            />
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {entries.map((a) => {
                const readable = canReadConfidential(currentUser, a.confidentiality);
                const matchedModule = a.action.match(/(M\d{2})/)?.[1] as keyof typeof MODULE_METADATA | undefined;
                const auditParent = matchedModule ? getParentModuleCodeForModule(matchedModule) : null;
                return (
                  <div
                    key={a.id}
                    className="py-3 first:pt-0 last:pb-0 flex flex-wrap justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[#0F2942]">{a.action}</span>
                        {auditParent && (
                          <span className="font-mono text-[10px] font-bold text-slate-600">
                            [{auditParent} · {matchedModule}]
                          </span>
                        )}
                        <StatusBadge status={a.confidentiality} />
                        {readable && a.previousState && a.newState && (
                          <span className="font-mono text-[11px] text-slate-700">
                            {a.previousState} &rarr; {a.newState}
                          </span>
                        )}
                        {readable && a.revisionNumber != null && (
                          <span className="font-mono text-[11px] text-slate-500">v{a.revisionNumber}</span>
                        )}
                        {readable && a.workflowVersion && (
                          <span className="font-mono text-[11px] text-slate-500">wf {a.workflowVersion}</span>
                        )}
                        <span className="text-slate-600">
                          <strong className="text-slate-900">{a.userName}</strong> ({a.roleCode})
                        </span>
                      </div>
                      <div className="text-slate-600">
                        {readable
                          ? a.summary
                          : '[REDACTED — Confidential entry outside your role clearance]'}
                      </div>
                      {readable && a.justification && (
                        <div className="text-[11px] text-amber-800">
                          Justification: {a.justification}
                        </div>
                      )}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-slate-500 shrink-0">
                      {new Date(a.timestamp).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // ---------------- OFFLINE STORAGE & BACKUP / RESTORE ----------------
  const offlineOnly = isOfflineOnlyRuntime();
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={t('gov.storage.eyebrow')}
        title={t('gov.storage.title')}
        subtitle={t('gov.storage.subtitle')}
        actions={
          <UniversalTableQuickTrigger
            tableName="implementation_records"
            label="Open Table & Schema Centre"
            compact
            onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
          />
        }
        meta={
          <StatusBadge
            status={bridgeDiag.pendingWrites > 0 ? 'PENDING_WRITE' : 'OFFLINE'}
            label={
              bridgeDiag.isExpoWebView
                ? `Android SQLite Bridge · Rev ${bridgeDiag.currentRevision}`
                : `100% Offline Local Snapshot · Rev ${bridgeDiag.currentRevision}`
            }
          />
        }
      />

      {feedback && (
        <InlineAlert tone="success" title="Operation Complete">
          {feedback}
        </InlineAlert>
      )}
      {error && (
        <InlineAlert tone="danger" title="Storage / Backup Error">
          {error}
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Central State Key"
          value="BQQU_SMART_STATE"
          detail="Atomic LKG snapshot storage"
          tone="navy"
        />
        <MetricCard
          label="State JSON Footprint"
          value={`${(storageStats.stateJsonBytes / 1024).toFixed(1)} KB`}
          detail={`${storageStats.localStoragePercentOf5Mb}% of 5 MB local quota`}
          tone="default"
        />
        <MetricCard
          label={offlineOnly ? 'Android SQLite & Native Vault' : 'Expo AsyncStorage Bridge'}
          value={bridgeDiag.isExpoWebView ? 'Connected (SQLite)' : 'Browser / Standalone'}
          detail={`Rev ${bridgeDiag.currentRevision} · ACK ${bridgeDiag.lastAckRevision} · Pending ${bridgeDiag.pendingWrites}`}
          tone={bridgeDiag.pendingWrites > 0 ? 'warning' : 'green'}
        />
        <MetricCard
          label="Vault Keystore / Schema"
          value={`v${state.schemaVersion} · Epoch ${vaultKeyStatus.epoch}`}
          detail={
            vaultKeyStatus.backing === 'ANDROID_KEYSTORE_SECURESTORE'
              ? 'Android Keystore SecureStore'
              : 'Local WebCrypto Key'
          }
          tone="green"
        />
      </div>

      {/* Local Database & Mutation Integrity Ledger */}
      <Card className="space-y-4">
        <SectionHeader
          title={
            offlineOnly
              ? 'Local Database Integrity & Durable Mutation Ledger'
              : 'Canonical Offline Synchronization Queue & Conflict Resolution'
          }
          subtitle={
            offlineOnly
              ? `100% Offline-Only · Durable Local Mutations Logged: ${syncQueueEntries.length} · Zero remote network calls`
              : `Queued: ${syncDiag.queuedCount + syncDiag.localSavedCount} · Syncing: ${syncDiag.syncingCount} · Retry Required: ${syncDiag.retryRequiredCount} · Conflicts: ${syncDiag.conflictCount} · Rejected: ${syncDiag.rejectedCount} · Accepted: ${syncDiag.acceptedCount}`
          }
          actions={
            <div className="flex flex-wrap gap-2">
              {!offlineOnly && onTriggerSyncNow && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={syncDiag.syncingNow}
                  onClick={async () => {
                    await onTriggerSyncNow();
                    setFeedback('Synchronization cycle finished. Inspect queue statuses below.');
                  }}
                >
                  {syncDiag.syncingNow ? 'Syncing...' : 'Sync Now'}
                </Button>
              )}
              {!offlineOnly && syncDiag.acceptedCount > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const cleared = clearAcceptedSyncHistory();
                    setFeedback(`Cleared ${cleared} accepted sync receipt(s) from history.`);
                  }}
                >
                  Clear Accepted ({syncDiag.acceptedCount})
                </Button>
              )}
            </div>
          }
        />

        {nativeStorageInfo?.available && (
          <InlineAlert tone="info" title="Android Device Filesystem & SQLite Health">
            Mode: {nativeStorageInfo.storageMode}
            {nativeStorageInfo.sqliteDbBytes != null
              ? ` · SQLite DB: ${(nativeStorageInfo.sqliteDbBytes / (1024 * 1024)).toFixed(2)} MB`
              : ''}
            {' '}· Attachment files: {nativeStorageInfo.attachmentsDirFiles} (
            {(nativeStorageInfo.attachmentsDirBytes / 1024).toFixed(1)} KB)
            {nativeStorageInfo.freeDiskBytes !== null
              ? ` · Free storage: ${(nativeStorageInfo.freeDiskBytes / (1024 * 1024)).toFixed(1)} MB`
              : ''}
          </InlineAlert>
        )}

        {!offlineOnly && syncDiag.authExpired && (
          <InlineAlert tone="warning" title="Server Session Expired">
            Your bearer session token expired while offline or idle. Locally saved work remains intact; lock and sign in again when connected to resume upload.
          </InlineAlert>
        )}

        {!offlineOnly && syncDiag.latestActionableError && (
          <InlineAlert tone="danger" title="Synchronization Error Requiring Attention">
            {syncDiag.latestActionableError}
          </InlineAlert>
        )}

        {syncQueueEntries.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            {offlineOnly
              ? 'All local mutations are persisted directly inside your offline SQLite/IndexedDB state and encrypted vault.'
              : 'No queued, conflicted, or recent sync entries recorded. Offline edits automatically enter this queue when saved.'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Entity</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Timestamps / Rev</th>
                  <th className="px-3 py-2 font-semibold">Details</th>
                  <th className="px-3 py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {syncQueueEntries.slice(0, 30).map((entry) => (
                  <tr key={entry.clientMutationId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2">
                      <div className="font-mono font-semibold text-[#0F2942]">
                        {entry.entityType} · {entry.operation}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">
                        {entry.attachmentMeta ? entry.attachmentMeta.fileName : entry.entityId}
                        {entry.confidential ? ' [Encrypted Vault]' : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <StatusBadge
                        status={offlineOnly ? 'ACTIVE' : entry.status}
                        label={offlineOnly ? 'LOCAL_COMMITTED' : undefined}
                        size="sm"
                      />
                      {!offlineOnly && entry.conflictKind && (
                        <div className="mt-1 font-mono text-[10px] text-red-700">
                          {entry.conflictKind}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      <div>Saved: {new Date(entry.createdAt).toLocaleTimeString()}</div>
                      {!offlineOnly && entry.acceptedAt ? (
                        <div className="text-[#15803D]">
                          Accepted: {new Date(entry.acceptedAt).toLocaleTimeString()}
                          {entry.serverRevision ? ` (rev #${entry.serverRevision})` : ''}
                        </div>
                      ) : !offlineOnly && entry.retryCount > 0 ? (
                        <div className="text-amber-700">Retries: {entry.retryCount}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-slate-700 max-w-[260px]">
                      {offlineOnly ? (
                        <span className="text-slate-600">Committed durably in local offline store</span>
                      ) : (
                        entry.errorMessage || (
                          <span className="text-slate-500">
                            {entry.status === 'ACCEPTED'
                              ? `Server version v${entry.serverVersion || 1}`
                              : 'Ready for verification'}
                          </span>
                        )
                      )}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                      {!offlineOnly &&
                        (entry.status === 'CONFLICT' || entry.status === 'REJECTED') &&
                        entry.serverSnapshot &&
                        onAcceptServerSnapshot && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              onAcceptServerSnapshot(entry.clientMutationId);
                              setFeedback(`Accepted authoritative server snapshot for ${entry.entityId}.`);
                            }}
                          >
                            Accept Server
                          </Button>
                        )}
                      {!offlineOnly &&
                        (entry.status === 'CONFLICT' || entry.status === 'RETRY_REQUIRED') &&
                        onRebaseAndRetrySync && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              await onRebaseAndRetrySync(entry.clientMutationId);
                              setFeedback(`Re-queued ${entry.entityId} against latest base revision.`);
                            }}
                          >
                            Rebase &amp; Retry
                          </Button>
                        )}
                      {entry.status !== 'SYNCING' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            dismissSyncEntry(entry.clientMutationId);
                          }}
                        >
                          Dismiss
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="space-y-5">
        {(bridgeDiag.reconciliationNote || state.migrationReport) && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {bridgeDiag.reconciliationNote && (
              <InlineAlert tone="info" title="Native/Web Reconciliation Status">
                {bridgeDiag.reconciliationNote}
              </InlineAlert>
            )}
            {state.migrationReport && (
              <InlineAlert
                tone="info"
                title={`Migration Exception Report (v${state.migrationReport.fromVersion} → v${state.migrationReport.toVersion})`}
              >
                Preserved: {state.migrationReport.preservedRecords} · Repaired refs:{' '}
                {state.migrationReport.repairedReferences.length} · Quarantined:{' '}
                {state.migrationReport.quarantinedCount}
              </InlineAlert>
            )}
          </div>
        )}

        {(roleProfile.canManageConfig && (onRotateMasterKey || onCleanupOrphans)) && (
          <div className="flex flex-wrap gap-2">
            {onRotateMasterKey && (
              <Button
                variant="outline"
                size="sm"
                icon={<Lock className="h-3.5 w-3.5" />}
                onClick={async () => {
                  try {
                    await onRotateMasterKey();
                    setError(null);
                    setFeedback(
                      'Rotated AES-GCM vault master key and re-encrypted M15/HR confidential records.'
                    );
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Master key rotation failed.');
                  }
                }}
              >
                Rotate Encryption Master Key (Epoch {vaultKeyStatus.epoch})
              </Button>
            )}
            {onCleanupOrphans && (
              <Button
                variant="outline"
                size="sm"
                icon={<Database className="h-3.5 w-3.5" />}
                onClick={async () => {
                  const count = await onCleanupOrphans();
                  setFeedback(
                    `Attachment store integrity scan complete: removed ${count} orphaned file blob(s).`
                  );
                }}
              >
                Clean Orphan Attachments
              </Button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 border-t border-slate-100 pt-5">
          <div className="space-y-3">
            <div className="text-sm font-bold text-[#0F2942] flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-[#15803D]" /> Export Verified Offline Backup
            </div>
            <FormField
              label="Optional AES-GCM Encryption Passphrase"
              htmlFor="backup-passphrase"
              helperText="Leave blank to export a SHA-256 checksum-signed plain JSON package."
            >
              <StandardInput
                id="backup-passphrase"
                type="password"
                value={backupPassphrase}
                onChange={(e) => setBackupPassphrase(e.target.value)}
                placeholder="Optional AES-GCM encryption passphrase..."
              />
            </FormField>
            <Button
              variant="primary"
              icon={<Download className="h-4 w-4" />}
              onClick={handleDownloadBackup}
            >
              Export Backup Package
            </Button>
          </div>

          <div className="space-y-3">
            <div className="text-sm font-bold text-[#0F2942] flex items-center gap-1.5">
              <Upload className="h-4 w-4 text-[#15803D]" /> Restore from Backup Package
            </div>
            <FormField
              label="Decryption Passphrase"
              htmlFor="restore-passphrase"
              helperText="Required only if the backup package was AES-GCM encrypted."
            >
              <StandardInput
                id="restore-passphrase"
                type="password"
                value={restorePassphrase}
                onChange={(e) => setRestorePassphrase(e.target.value)}
                placeholder="Passphrase (if backup was encrypted)..."
              />
            </FormField>
            <div className="flex flex-wrap items-center gap-2">
              {bridgeDiag.isExpoWebView && (
                <Button
                  variant="secondary"
                  icon={<Upload className="h-4 w-4" />}
                  onClick={handleNativeBackupPick}
                >
                  Pick Backup from Phone Storage
                </Button>
              )}
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#166534] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#0F2942]">
                <Upload className="h-4 w-4" /> Select &amp; Verify Backup (.bqqubackup / .json)
                <input
                  type="file"
                  accept=".bqqubackup,.json,application/json,application/octet-stream"
                  onChange={handleRestoreUpload}
                  className="hidden"
                />
              </label>
              <Button
                variant="outline"
                size="sm"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => {
                  const snap = recoverPreRestoreSnapshot(state);
                  if (!snap) {
                    setError('No prior pre-restore rollback snapshot is currently stored.');
                    return;
                  }
                  setPendingRestore({
                    fileName: 'Pre-Restore Rollback Snapshot',
                    state: snap,
                    attachments: [],
                    isArchive: false,
                    skippedConfidentialAttachments: 0,
                  });
                }}
              >
                Recover Prior Snapshot
              </Button>
              <Button
                variant="outline"
                icon={<RotateCcw className="h-4 w-4" />}
                onClick={() => setConfirmResetSeed(true)}
              >
                Reset Seed State
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Concept 2: Layered Technical Architecture & Offline Data Flow */}
      <Card className="space-y-4">
        <SectionHeader
          title="Concept 2 Technical Architecture & Offline Data Flow"
          subtitle={`Schema v${state.schemaVersion} · Zero External Network Calls`}
          actions={<Layers className="h-5 w-5 text-[#15803D]" aria-hidden="true" />}
        />

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <div className="font-semibold text-[#0F2942] mb-1.5">
            Synchronous Offline Save &amp; Recovery Pipeline
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-700">
            <span>UI Action</span>
            <span>→</span>
            <span>Validation &amp; RBAC/SoD Check</span>
            <span>→</span>
            <span>CentralAppState Commit</span>
            <span>→</span>
            <span className="font-semibold text-[#15803D]">BQQU_SMART_STATE + LKG</span>
            <span>→</span>
            <span>
              {bridgeDiag.isExpoWebView ? 'Android SQLite + FileSystem Active' : 'Local SQLite / IndexedDB Ready'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
          {[
            {
              layer: 'L1 · Android Container',
              title: 'Expo WebView + SQLite Shell',
              detail: `${bridgeDiag.isExpoWebView ? 'Connected' : 'Browser Standalone'} · bqqu_smart.sqlite`,
            },
            {
              layer: 'L2 · Presentation',
              title: 'Concept 4 Institutional UI',
              detail: 'HomeScreen, DashboardView, 15 Modules (M01–M15)',
            },
            {
              layer: 'L3 · Domain & Security',
              title: 'RBAC, SoD & Validation',
              detail: '7 institutional roles, stock ledger & M14 parser',
            },
            {
              layer: 'L4 · Central State',
              title: 'Unified App Tree',
              detail: `${storageStats.recordCount} records · ${storageStats.documentCount} docs · ${state.auditLog.length} audits`,
            },
            {
              layer: 'L5 · Local Persistence',
              title: 'Atomic LKG Snapshots',
              detail: `BQQU_SMART_STATE (${(storageStats.stateJsonBytes / 1024).toFixed(1)} KB)`,
            },
            {
              layer: 'L6 · Crypto Vault',
              title: 'AES-GCM-256 & SHA-256',
              detail: 'PBKDF2 key derivation for M15/HR & backups',
            },
            {
              layer: 'L7 · Binary Store',
              title: 'IndexedDB Attachments',
              detail: 'bqqu_smart_attachments_v1 out-of-band blobs',
            },
            {
              layer: 'L8 · Backup & Restore',
              title: 'Signed Envelope Export',
              detail: 'Checksum-verified JSON & encrypted packages',
            },
            {
              layer: 'L9 · Schema Engine',
              title: `Migration v1–v3 → v${state.schemaVersion}`,
              detail: 'Non-destructive upgrade with audit logging',
            },
            {
              layer: 'L10 · Offline Oromia GIS',
              title: 'Leaflet + GeoValidator',
              detail: `${storageStats.locationCount} units · CSV/GeoJSON reconciliation`,
            },
          ].map((item) => (
            <div key={item.layer} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="font-mono text-[11px] font-semibold text-[#15803D]">{item.layer}</div>
              <div className="mt-1 font-bold text-[#0F2942]">{item.title}</div>
              <div className="mt-1 text-[11px] text-slate-600">{item.detail}</div>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        onClose={() => setPendingRestore(null)}
        onConfirm={async () => {
          if (!pendingRestore) return;
          const target = pendingRestore;
          try {
            const { restoredCount } = await commitRestoredAttachments(target.attachments);
            onRestoreState(target.state);
            setPendingRestore(null);
            setError(null);
            setFeedback(
              `Verified and restored "${target.fileName}" (${target.state.records.length} operational records, ${restoredCount} verified attachment(s), schema v${target.state.schemaVersion}). A pre-restore snapshot was saved.`
            );
          } catch (err) {
            setPendingRestore(null);
            setError(err instanceof Error ? err.message : 'Failed to restore attachment blobs from backup archive.');
          }
        }}
        title="Confirm Backup Restoration?"
        message={
          pendingRestore
            ? `Backup "${pendingRestore.fileName}" passed SHA-256 integrity & schema v${pendingRestore.state.schemaVersion} checks (${pendingRestore.state.records.length} records, ${pendingRestore.state.documents.length} documents, ${pendingRestore.attachments.length} verified attachment blob(s), ${pendingRestore.state.locations.length} locations). Replacing your current local data (${state.records.length} records) will save an automatic pre-restore snapshot first.`
            : ''
        }
        confirmLabel="Confirm & Restore Backup"
      />

      <ConfirmDialog
        open={confirmResetSeed}
        onClose={() => setConfirmResetSeed(false)}
        onConfirm={() => {
          onResetFactorySeed();
          setError(null);
          setFeedback('Restored initial Oromia institutional seed dataset.');
        }}
        title="Reset Local Institutional Seed State?"
        message="This will replace your current local BQQU_SMART_STATE data with the initial Oromia institutional seed dataset. Any unexported local changes will be lost."
        confirmLabel="Reset Seed State"
        destructive
      />
    </div>
  );
};

