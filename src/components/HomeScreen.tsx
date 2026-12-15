import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Compass,
  Database,
  Droplets,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  HeartPulse,
  Kanban,
  Landmark,
  Layers,
  LayoutGrid,
  Leaf,
  Lock,
  MapPin,
  Plus,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sprout,
  Tractor,
  Trees,
  UserCheck,
  Users,
  Warehouse,
} from 'lucide-react';
import type { CentralAppState, LocationUnit, ModuleCode, RouteKey, UserAccount } from '../types/bqqu';
import {
  canAccessDepartment,
  canAccessModule,
  canReadConfidential,
  filterReadableCorrectiveActions,
  filterReadableDocuments,
  filterReadableIndicators,
  filterReadableO4Reports,
  filterReadableRecords,
  filterReadableReports,
  getRoleProfile,
  isWithinUserScope,
  resolveUserAuthorizedDepartments,
} from '../lib/permissions';
import { APPROVED_DEPARTMENTS_18, DEPARTMENT_MODULE_RELATIONS } from '../data/approvedBaseline/referenceRegisters';
import { MODULE_METADATA } from '../lib/validation';
import { computeMeanDataQualityScore } from '../lib/standardizedCalculations';
import { estimateStorageFootprintBytes } from '../lib/offlineStorage';
import { resolveUxProfile } from '../lib/informationArchitecture';
import { APPROVED_CANONICAL_ACTIVITIES } from '../lib/reportingEngine';
import type { NavigationPrefillContext } from '../lib/navigation';
import { useI18n } from '../i18n';
import {
  Button,
  Card,
  DepartmentSelector,
  EmptyState,
  EndToEndJourneyBar,
  SaveStatusIndicator,
  SectionHeader,
  StandardInput,
  StandardSelect,
  StatusBadge,
} from './ui';

const HERO_CAMPUS_SRC = '/src/assets/images/hero_bqqu_campus_1797353263810.jpg';
const SEAL_IMAGE_SRC = '/src/assets/images/bqqu_institutional_seal_1797353263046.jpg';

const DEPARTMENT_ICON_MAP: Record<string, React.ReactNode> = {
  D01: <Sprout className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D02: <Compass className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D03: <BookOpen className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D04: <Droplets className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />,
  D05: <Warehouse className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D06: <Tractor className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D07: <Trees className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D08: <HeartPulse className="h-4 w-4 text-[#B45309]" aria-hidden="true" />,
  D09: <Leaf className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D10: <Layers className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D11: <Activity className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D12: <Building2 className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D13: <MapPin className="h-4 w-4 text-[#15803D]" aria-hidden="true" />,
  D14: <ShieldCheck className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D15: <Briefcase className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D16: <Landmark className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D17: <Scale className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
  D18: <Users className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />,
};

function formatEatDateContext(timestamp: number): { dateLabel: string; timeLabel: string } {
  try {
    const dt = new Date(timestamp || Date.now());
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(dt);
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Addis_Ababa',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return { dateLabel, timeLabel };
  } catch {
    return { dateLabel: 'Oromia Regional Calendar', timeLabel: 'EAT (UTC+3)' };
  }
}

export interface HomeScreenProps {
  state: CentralAppState;
  currentUser: UserAccount;
  onNavigate: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
  onUpdatePeriodFilter: (period: string) => void;
  activeDepartmentCode?: string;
  onUpdateDepartmentContext?: (departmentCode: string) => void;
  onUpdateDefaultLocation?: (locationId: string) => void;
  onToggleReminders?: (enabled: boolean) => void;
  onLockSession?: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  state,
  currentUser,
  onNavigate,
  onUpdatePeriodFilter,
  activeDepartmentCode = 'ALL',
  onUpdateDepartmentContext,
  onUpdateDefaultLocation,
  onToggleReminders,
  onLockSession,
}) => {
  const { t } = useI18n();
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const uxProfile = resolveUxProfile(currentUser.roleCode);
  const [workQueueView, setWorkQueueView] = useState<'list' | 'board'>('list');
  const [deptSearch, setDeptSearch] = useState<string>('');
  const [showAllDepts, setShowAllDepts] = useState<boolean>(true);
  const [heroImgFailed, setHeroImgFailed] = useState<boolean>(false);
  const [sealImgFailed, setSealImgFailed] = useState<boolean>(false);

  const periodFilter = state.preferences.activeReportingPeriodFilter || 'ALL';
  const strictScope = state.config.enforceStrictLocationScope;

  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);
  const preferredLocationId = state.preferences.defaultLocationId || currentUser.assignedLocationId || 'loc-oromia';
  const activeJurisdictionUnit =
    locMap.get(preferredLocationId) || locMap.get(currentUser.assignedLocationId) || locMap.get('loc-oromia');

  const jurisdictionChain = useMemo(() => {
    const chain: LocationUnit[] = [];
    let cursor = activeJurisdictionUnit;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      chain.unshift(cursor);
      cursor = cursor.parentId ? locMap.get(cursor.parentId) : undefined;
    }
    return chain;
  }, [activeJurisdictionUnit, locMap]);

  const selectableLocations = useMemo(
    () =>
      state.locations
        .filter(
          (l) =>
            (l.level === 'REGION' || l.level === 'ZONE' || l.level === 'WOREDA') &&
            isWithinUserScope(currentUser, l.id, state.locations, strictScope)
        )
        .slice(0, 120),
    [currentUser, strictScope, state.locations]
  );

  const baseReadableRecords = useMemo(
    () => filterReadableRecords(currentUser, state.records, state.locations, strictScope),
    [currentUser, state.records, state.locations, strictScope]
  );

  const readableRecords = useMemo(
    () =>
      periodFilter === 'ALL'
        ? baseReadableRecords
        : baseReadableRecords.filter((r) => r.reportingPeriod === periodFilter),
    [baseReadableRecords, periodFilter]
  );

  const readableDocs = useMemo(
    () => filterReadableDocuments(currentUser, state.documents, state.locations, strictScope),
    [currentUser, state.documents, state.locations, strictScope]
  );

  const readableIndicators = useMemo(
    () => filterReadableIndicators(currentUser, state.indicators, state.locations, strictScope),
    [currentUser, state.indicators, state.locations, strictScope]
  );

  const readableReports = useMemo(
    () => filterReadableReports(currentUser, state.reports, state.locations, strictScope),
    [currentUser, state.reports, state.locations, strictScope]
  );

  const readableO4Reports = useMemo(
    () => filterReadableO4Reports(currentUser, state.o4Reports, state.locations, strictScope),
    [currentUser, state.o4Reports, state.locations, strictScope]
  );

  const scopedTasks = useMemo(
    () =>
      state.tasks.filter(
        (tk) =>
          isWithinUserScope(currentUser, tk.locationId, state.locations, strictScope) &&
          (tk.module !== 'M15' || roleProfile.canAccessM15Confidential)
      ),
    [state.tasks, currentUser, state.locations, strictScope, roleProfile.canAccessM15Confidential]
  );

  const scopedAnnualPlans = useMemo(
    () =>
      state.annualPlans.filter(
        (p) =>
          isWithinUserScope(currentUser, p.locationId, state.locations, strictScope) &&
          (p.module !== 'M15' || roleProfile.canAccessM15Confidential)
      ),
    [state.annualPlans, currentUser, state.locations, strictScope, roleProfile.canAccessM15Confidential]
  );

  const scopedQuarterlyPlans = useMemo(
    () =>
      state.quarterlyPlans.filter(
        (p) =>
          isWithinUserScope(currentUser, p.locationId, state.locations, strictScope) &&
          (p.module !== 'M15' || roleProfile.canAccessM15Confidential)
      ),
    [state.quarterlyPlans, currentUser, state.locations, strictScope, roleProfile.canAccessM15Confidential]
  );

  const scopedStandardizedReports = useMemo(
    () =>
      roleProfile.planningReporting.view_reports
        ? (state.standardizedReports || []).filter(
            (r) =>
              canReadConfidential(currentUser, r.confidentiality) &&
              ((r as { moduleScope?: string }).moduleScope !== 'M15' || roleProfile.canAccessM15Confidential) &&
              isWithinUserScope(currentUser, r.locationId, state.locations, strictScope)
          )
        : [],
    [
      state.standardizedReports,
      currentUser,
      state.locations,
      strictScope,
      roleProfile.planningReporting.view_reports,
      roleProfile.canAccessM15Confidential,
    ]
  );

  const scopedCorrectiveActions = useMemo(
    () =>
      filterReadableCorrectiveActions(currentUser, state.correctiveActions, state.locations, strictScope),
    [state.correctiveActions, currentUser, state.locations, strictScope]
  );

  const periodOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const rp of state.reportingPeriods || []) {
      const dateSpan = rp.startDate && rp.endDate ? ` (${rp.startDate}..${rp.endDate})` : '';
      map.set(rp.periodCode, `${rp.periodCode} · ${rp.label}${dateSpan} [${rp.status}]`);
    }
    if (state.config.activeReportingPeriod && !map.has(state.config.activeReportingPeriod)) {
      map.set(state.config.activeReportingPeriod, state.config.activeReportingPeriod);
    }
    for (const r of baseReadableRecords) {
      if (r.reportingPeriod && !map.has(r.reportingPeriod)) {
        map.set(r.reportingPeriod, r.reportingPeriod);
      }
    }
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => b.value.localeCompare(a.value));
  }, [baseReadableRecords, state.reportingPeriods, state.config.activeReportingPeriod]);

  const kpis = useMemo(() => {
    let verifiedOrApproved = 0;
    let pendingApprovalRecords = 0;
    const activeZones = new Set<string>();

    for (const r of readableRecords) {
      if (r.status === 'VERIFIED' || r.status === 'APPROVED') verifiedOrApproved += 1;
      if (r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW') pendingApprovalRecords += 1;
      const z = r.zoneId || locMap.get(r.locationId)?.zoneId;
      if (z) activeZones.add(z);
    }

    const pendingTasks = scopedTasks.filter(
      (tk) =>
        tk.status === 'SUBMITTED' ||
        tk.status === 'OPEN' ||
        tk.status === 'IN_PROGRESS' ||
        tk.status === 'RETURNED'
    ).length;

    const pendingDocs = readableDocs.filter(
      (d) => d.status === 'SUBMITTED' || d.status === 'UNDER_REVIEW'
    ).length;

    const pendingPlans =
      scopedAnnualPlans.filter((p) =>
        ['DEPARTMENT_REVIEW', 'SUPERVISOR_REVIEW', 'BUDGET_REVIEW'].includes(p.status)
      ).length +
      scopedQuarterlyPlans.filter((p) =>
        ['DEPARTMENT_REVIEW', 'SUPERVISOR_REVIEW', 'BUDGET_REVIEW'].includes(p.status)
      ).length;

    const pendingReportsCount =
      readableReports.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length +
      readableO4Reports.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length;

    return {
      totalRecords: readableRecords.length,
      verifiedOrApproved,
      pendingApprovalsTotal: pendingApprovalRecords + pendingDocs + pendingPlans + pendingReportsCount,
      pendingTasks,
      activeZonesCovered: activeZones.size,
      approvedIndicators: readableIndicators.filter(
        (i) => i.status === 'APPROVED' || i.status === 'VERIFIED'
      ).length,
      totalIndicators: readableIndicators.length,
    };
  }, [
    readableRecords,
    readableDocs,
    readableReports,
    readableO4Reports,
    readableIndicators,
    scopedTasks,
    scopedAnnualPlans,
    scopedQuarterlyPlans,
    locMap,
  ]);

  const planningAndReportingHealth = useMemo(() => {
    const approvedPlans =
      scopedAnnualPlans.filter((p) => p.status === 'APPROVED' || p.status === 'ACTIVE').length +
      scopedQuarterlyPlans.filter((p) => p.status === 'APPROVED' || p.status === 'ACTIVE').length;
    const totalPlans = scopedAnnualPlans.length + scopedQuarterlyPlans.length;
    const avgQuality = computeMeanDataQualityScore(scopedStandardizedReports);
    const approvedStd = scopedStandardizedReports.filter(
      (r) => r.status === 'APPROVED' || r.status === 'VERIFIED'
    ).length;

    return {
      approvedPlans,
      totalPlans,
      stdTotal: scopedStandardizedReports.length,
      approvedStd,
      avgQuality,
      openCorrectiveActions: scopedCorrectiveActions.filter((c) => c.status !== 'CLOSED').length,
    };
  }, [scopedAnnualPlans, scopedQuarterlyPlans, scopedStandardizedReports, scopedCorrectiveActions]);

  const myWorkQueue = useMemo(
    () =>
      scopedTasks
        .filter((tk) => tk.status !== 'COMPLETED')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 5),
    [scopedTasks]
  );

  const pendingApprovals = useMemo(() => {
    const items: Array<{
      id: string;
      kind: string;
      title: string;
      status: string;
      route: RouteKey;
      sub?: string;
      date: number;
    }> = [];
    for (const p of scopedAnnualPlans) {
      if (['DEPARTMENT_REVIEW', 'SUPERVISOR_REVIEW', 'BUDGET_REVIEW'].includes(p.status)) {
        items.push({
          id: p.id,
          kind: 'Annual Plan',
          status: p.status,
          title: `${p.planCode} — ${p.title}`,
          route: 'planning',
          sub: 'approvals',
          date: p.updatedAt,
        });
      }
    }
    for (const q of scopedQuarterlyPlans) {
      if (['DEPARTMENT_REVIEW', 'SUPERVISOR_REVIEW', 'BUDGET_REVIEW'].includes(q.status)) {
        items.push({
          id: q.id,
          kind: `Quarterly Plan (${q.quarter})`,
          status: q.status,
          title: `${q.planCode} — ${q.title}`,
          route: 'planning',
          sub: 'approvals',
          date: q.updatedAt,
        });
      }
    }
    for (const rep of readableReports) {
      if (rep.status === 'SUBMITTED' || rep.status === 'UNDER_REVIEW') {
        items.push({
          id: rep.id,
          kind: 'Institutional Report',
          status: rep.status,
          title: `${rep.reportCode} — ${rep.title}`,
          route: 'reports',
          date: rep.updatedAt,
        });
      }
    }
    for (const o4 of readableO4Reports) {
      if (o4.status === 'SUBMITTED' || o4.status === 'UNDER_REVIEW') {
        items.push({
          id: o4.id,
          kind: 'O4 Report',
          status: o4.status,
          title: `${o4.o4ReportCode} — ${o4.title}`,
          route: 'reports',
          sub: 'o4',
          date: o4.updatedAt,
        });
      }
    }
    for (const r of readableRecords) {
      if (r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW') {
        items.push({
          id: r.id,
          kind: `${r.module} Record`,
          status: r.status,
          title: r.title,
          route: MODULE_METADATA[r.module].route as RouteKey,
          date: r.updatedAt,
        });
      }
    }
    for (const d of readableDocs) {
      if (d.status === 'SUBMITTED' || d.status === 'UNDER_REVIEW') {
        items.push({
          id: d.id,
          kind: 'Document',
          status: d.status,
          title: `${d.docCode} — ${d.title}`,
          route: 'documents',
          date: d.updatedAt,
        });
      }
    }
    for (const i of readableIndicators) {
      if (i.status === 'SUBMITTED' || i.status === 'UNDER_REVIEW') {
        items.push({
          id: i.id,
          kind: 'M&E Indicator',
          status: i.status,
          title: `${i.code} — ${i.name}`,
          route: 'm14',
          date: i.updatedAt,
        });
      }
    }
    return items.sort((a, b) => b.date - a.date).slice(0, 6);
  }, [
    readableRecords,
    readableDocs,
    readableReports,
    readableO4Reports,
    readableIndicators,
    scopedAnnualPlans,
    scopedQuarterlyPlans,
  ]);

  const activeAlerts = useMemo(
    () =>
      state.notifications.filter(
        (n) =>
          !n.dismissed &&
          (!n.snoozedUntil || n.snoozedUntil < Date.now()) &&
          (!n.requiredRoles || n.requiredRoles.includes(currentUser.roleCode)) &&
          (!n.confidentiality || canReadConfidential(currentUser, n.confidentiality))
      ),
    [state.notifications, currentUser]
  );

  const unreadAlertsCount = useMemo(
    () => activeAlerts.filter((n) => !n.readAt).length,
    [activeAlerts]
  );

  const recentAuthorizedActivity = useMemo(
    () =>
      state.auditLog
        .filter((entry) => {
          if (!canReadConfidential(currentUser, entry.confidentiality)) return false;
          if (entry.entityType === 'HR' && !roleProfile.canAccessHrPii) return false;
          if (!roleProfile.canAccessM15Confidential) {
            if (entry.entityType === 'M15_CASE') return false;
            const text = `${entry.action} ${entry.summary} ${entry.entityId || ''}`.toUpperCase();
            if (text.includes('M15') || text.includes('CONFIDENTIAL_M15') || text.includes('SAFEGUARD')) {
              return false;
            }
          }
          return true;
        })
        .slice(-4)
        .reverse(),
    [state.auditLog, currentUser, roleProfile.canAccessM15Confidential, roleProfile.canAccessHrPii]
  );

  const deadlineItems = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const items: Array<{
      id: string;
      kind: 'TASK' | 'PERIOD';
      title: string;
      dueDate: string;
      overdue: boolean;
      detail: string;
      route: RouteKey;
      subTab?: string;
    }> = [];
    for (const tk of scopedTasks) {
      if (tk.status === 'COMPLETED' || tk.status === 'APPROVED') continue;
      items.push({
        id: tk.id,
        kind: 'TASK',
        title: tk.title,
        dueDate: tk.dueDate,
        overdue: tk.dueDate < todayIso,
        detail: `${tk.module} · ${tk.priority} · ${tk.status}`,
        route: 'tasks',
      });
    }
    for (const rp of state.reportingPeriods || []) {
      if (rp.status === 'OPEN' || rp.status === 'GRACE_PERIOD') {
        const due = rp.submissionDeadline || rp.endDate;
        items.push({
          id: rp.id,
          kind: 'PERIOD',
          title: `${rp.periodCode} (${rp.label}) Submission Window`,
          dueDate: due,
          overdue: due < todayIso,
          detail: `Approval by ${rp.approvalDeadline} · Status: ${rp.status}`,
          route: 'reports',
          subTab: 'periods',
        });
      }
    }
    return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6);
  }, [scopedTasks, state.reportingPeriods]);

  const storageStats = useMemo(() => estimateStorageFootprintBytes(state), [state]);

  const authorizedModules = useMemo(
    () =>
      (Object.keys(MODULE_METADATA) as ModuleCode[]).filter((code) =>
        canAccessModule(currentUser, code)
      ),
    [currentUser]
  );

  const authorizedDeptCodes = useMemo(
    () => new Set(resolveUserAuthorizedDepartments(currentUser)),
    [currentUser]
  );

  // Pre-aggregate counts by module in a single pass so rendering 18 department cards stays O(N)
  const moduleCounts = useMemo(() => {
    const recMap = new Map<ModuleCode, number>();
    for (const r of readableRecords) {
      if (r.module === 'M15') continue;
      recMap.set(r.module, (recMap.get(r.module) || 0) + 1);
    }
    const taskMap = new Map<ModuleCode, number>();
    for (const tk of scopedTasks) {
      if (tk.status === 'COMPLETED') continue;
      taskMap.set(tk.module, (taskMap.get(tk.module) || 0) + 1);
    }
    return { recMap, taskMap };
  }, [readableRecords, scopedTasks]);

  const departmentDirectoryEntries = useMemo(() => {
    const query = deptSearch.trim().toLowerCase();
    return APPROVED_DEPARTMENTS_18.filter((dept) => authorizedDeptCodes.has(dept.code))
      .filter((dept) =>
        query
          ? dept.code.toLowerCase().includes(query) ||
            dept.name.toLowerCase().includes(query) ||
            dept.primaryModule.toLowerCase().includes(query)
          : true
      )
      .map((dept) => {
        const relatedModules = (DEPARTMENT_MODULE_RELATIONS[dept.code] || [dept.primaryModule]).filter(
          (code) => code !== 'M15' && canAccessModule(currentUser, code)
        );
        let recordCount = 0;
        let taskCount = 0;
        for (const modCode of relatedModules) {
          recordCount += moduleCounts.recMap.get(modCode) || 0;
          taskCount += moduleCounts.taskMap.get(modCode) || 0;
        }
        return {
          ...dept,
          relatedModules,
          recordCount,
          taskCount,
        };
      });
  }, [authorizedDeptCodes, currentUser, deptSearch, moduleCounts]);

  const primaryDepartmentCode = useMemo(() => {
    if (activeDepartmentCode !== 'ALL' && canAccessDepartment(currentUser, activeDepartmentCode).allowed) {
      return activeDepartmentCode;
    }
    return departmentDirectoryEntries[0]?.code || 'D01';
  }, [activeDepartmentCode, currentUser, departmentDirectoryEntries]);

  const roleDashboardCards = useMemo(() => {
    const draftOrReturnedDocs = readableDocs.filter(
      (d) => d.status === 'DRAFT' || d.status === 'RETURNED'
    );
    const todayIso = new Date().toISOString().slice(0, 10);
    const overdueTasks = scopedTasks.filter(
      (tk) => tk.status !== 'COMPLETED' && tk.status !== 'APPROVED' && tk.dueDate < todayIso
    );
    const m15Count = roleProfile.canAccessM15Confidential
      ? readableRecords.filter((r) => r.module === 'M15').length
      : 0;
    const hrCount = roleProfile.canAccessHrPii ? state.hrStaff.length : 0;

    if (uxProfile.id === 'PROFILE_A_FIELD_EXPERT') {
      return [
        {
          id: 'assigned-work',
          title: 'Assigned Work & Due Dates',
          value: `${kpis.pendingTasks} Active`,
          detail: `${overdueTasks.length} overdue · ${myWorkQueue[0]?.dueDate ? `Next due ${myWorkQueue[0].dueDate}` : 'Queue clear'}`,
          cta: 'Open Operations Board',
          route: 'tasks' as RouteKey,
        },
        {
          id: 'progress-entry',
          title: 'Implementation & Activity Details',
          value: `${kpis.totalRecords} Entries`,
          detail: `${kpis.verifiedOrApproved} verified · Ready for department execution`,
          cta: 'Open Dept. Workspace',
          route: 'department' as RouteKey,
          subTab: primaryDepartmentCode,
        },
        {
          id: 'evidence-docs',
          title: 'Evidence & Document Drafts',
          value: `${draftOrReturnedDocs.length} Pending`,
          detail: `${readableDocs.length} accessible field dossiers`,
          cta: 'Service Map & Evidence',
          route: 'locations' as RouteKey,
          subTab: 'map',
        },
        {
          id: 'offline-sync',
          title: 'Local SQLite & Vault Storage',
          value: 'Offline-Only Ready',
          detail: `Rev #${state.saveRevision || 0} · AES-GCM Protected`,
          cta: 'Local DB & Backup',
          route: 'storage' as RouteKey,
        },
      ];
    }

    if (uxProfile.id === 'PROFILE_B_TEAM_MANAGER') {
      return [
        {
          id: 'team-workload',
          title: 'Team Workload & Open Queue',
          value: `${kpis.pendingTasks} Tasks`,
          detail: `${overdueTasks.length} past due date across scoped units`,
          cta: 'Open Operations Board',
          route: 'tasks' as RouteKey,
        },
        {
          id: 'missing-submissions',
          title: 'Reporting Completion',
          value:
            planningAndReportingHealth.stdTotal > 0
              ? `${Math.round((planningAndReportingHealth.approvedStd / planningAndReportingHealth.stdTotal) * 100)}%`
              : '—',
          detail: `${planningAndReportingHealth.approvedStd}/${planningAndReportingHealth.stdTotal} approved · ${state.config.activeReportingPeriod}`,
          cta: 'Inspect Reports',
          route: 'reports' as RouteKey,
        },
        {
          id: 'scoped-reviews',
          title: 'Scoped Verification Inbox',
          value: `${kpis.pendingApprovalsTotal} Queued`,
          detail: 'Records, Plans, Docs & Reports awaiting review (SoD)',
          cta: 'Review Approvals',
          route: 'approvals' as RouteKey,
        },
        {
          id: 'exceptions',
          title: 'Data Quality & SLA Exceptions',
          value: `${planningAndReportingHealth.openCorrectiveActions} Open`,
          detail: `Mean Quality: ${planningAndReportingHealth.avgQuality ?? '—'}/100`,
          cta: 'Corrective Actions',
          route: 'planning' as RouteKey,
          subTab: 'actions',
        },
      ];
    }

    if (uxProfile.id === 'PROFILE_C_DEPT_LEADERSHIP') {
      return [
        {
          id: 'dept-perf',
          title: 'Departmental & KPI Performance',
          value: `${kpis.approvedIndicators}/${kpis.totalIndicators} KPIs`,
          detail: `${kpis.activeZonesCovered} zones · ${planningAndReportingHealth.approvedPlans}/${planningAndReportingHealth.totalPlans} plans active`,
          cta: 'Open Department Center',
          route: 'department' as RouteKey,
          subTab: primaryDepartmentCode,
        },
        {
          id: 'specialist-vault',
          title: roleProfile.canAccessM15Confidential
            ? 'M15 Confidential Casework Vault'
            : 'HR Staffing Registry Vault',
          value: roleProfile.canAccessM15Confidential
            ? `${m15Count} Sealed Cases`
            : `${hrCount} Staff Records`,
          detail: roleProfile.canAccessM15Confidential
            ? 'Isolated AES-GCM safeguard & grievance register'
            : 'Restricted personnel deployment & duty stations',
          cta: roleProfile.canAccessM15Confidential ? 'Open M15 Cases' : 'Open HR Vault',
          route: (roleProfile.canAccessM15Confidential ? 'm15' : 'hr') as RouteKey,
        },
        {
          id: 'consolidated-plans',
          title: 'Consolidated Plans & Reporting',
          value: `${planningAndReportingHealth.approvedStd}/${planningAndReportingHealth.stdTotal} Reports`,
          detail: `Quality Score: ${planningAndReportingHealth.avgQuality ?? '—'}/100`,
          cta: 'Open Planning & Reports',
          route: 'reports' as RouteKey,
        },
        {
          id: 'authorized-decisions',
          title: 'Authorized Governance Decisions',
          value: `${kpis.pendingApprovalsTotal} Pending`,
          detail: `${state.auditLog.length} institutional audit events logged`,
          cta: 'Open Approvals',
          route: 'approvals' as RouteKey,
        },
      ];
    }

    return [
      {
        id: 'admin-users',
        title: 'User & Role Provisioning',
        value: `${state.users.filter((u) => u.active).length}/${state.users.length} Active`,
        detail: '7 authoritative institutional role profiles enforced',
        cta: 'Manage Users',
        route: 'users' as RouteKey,
      },
      {
        id: 'admin-config',
        title: 'Institutional Config & EFY Calendar',
        value: state.config.activeReportingPeriod,
        detail: state.config.enforceStrictLocationScope ? 'Strict location scope ON' : 'Flexible scope',
        cta: 'Open Configuration',
        route: 'configuration' as RouteKey,
      },
      {
        id: 'admin-audit',
        title: 'Institutional Audit Trail',
        value: `${state.auditLog.length} Events`,
        detail: 'Immutable SoD, workflow, config & RBAC denial log',
        cta: 'Inspect Audit Log',
        route: 'audit' as RouteKey,
      },
      {
        id: 'admin-diagnostics',
        title: 'Reporting Completion & Diagnostics',
        value:
          planningAndReportingHealth.stdTotal > 0
            ? `${Math.round((planningAndReportingHealth.approvedStd / planningAndReportingHealth.stdTotal) * 100)}%`
            : '—',
        detail: `${storageStats.locationCount} Geo Units · Rev #${state.saveRevision || 0}`,
        cta: 'Storage & Diagnostics',
        route: 'storage' as RouteKey,
      },
    ];
  }, [
    uxProfile.id,
    roleProfile,
    kpis,
    scopedTasks,
    myWorkQueue,
    readableDocs,
    readableRecords,
    state,
    planningAndReportingHealth,
    storageStats.locationCount,
    primaryDepartmentCode,
  ]);

  const journeySteps = useMemo(() => {
    const sampleActivity = APPROVED_CANONICAL_ACTIVITIES[0];
    const deptCtx = activeDepartmentCode !== 'ALL' ? activeDepartmentCode : sampleActivity?.departmentCode;
    return [
      {
        id: 'step-1-activity',
        label: 'Approved Activity',
        route: 'planning' as RouteKey,
        subTab: 'annual',
        completed: APPROVED_CANONICAL_ACTIVITIES.length > 0,
        count: APPROVED_CANONICAL_ACTIVITIES.length,
      },
      {
        id: 'step-2-plan',
        label: 'Plan',
        route: 'planning' as RouteKey,
        subTab: 'quarterly_monthly',
        completed: planningAndReportingHealth.approvedPlans > 0,
        count: planningAndReportingHealth.totalPlans,
      },
      {
        id: 'step-3-assignment',
        label: 'Assignment',
        route: 'tasks' as RouteKey,
        subTab: 'my_tasks',
        completed: scopedTasks.length > 0,
        count: scopedTasks.length,
      },
      {
        id: 'step-4-activities',
        label: 'Dept. Workspace',
        route: 'department' as RouteKey,
        subTab: deptCtx || primaryDepartmentCode,
        completed: departmentDirectoryEntries.length > 0,
        count: departmentDirectoryEntries.length,
      },
      {
        id: 'step-5-implementation',
        label: 'Implementation',
        route: 'department' as RouteKey,
        subTab: deptCtx || primaryDepartmentCode,
        completed: readableRecords.length > 0,
        count: readableRecords.length,
      },
      {
        id: 'step-6-evidence',
        label: 'Evidence',
        route: 'documents' as RouteKey,
        completed: readableDocs.length > 0,
        count: readableDocs.length,
      },
      {
        id: 'step-7-reporting',
        label: 'Reporting',
        route: 'reports' as RouteKey,
        subTab: 'std_ag',
        completed: scopedStandardizedReports.length > 0,
        count: scopedStandardizedReports.length,
      },
      {
        id: 'step-8-review-perf',
        label: 'Review & Perf.',
        route: 'approvals' as RouteKey,
        completed: kpis.verifiedOrApproved > 0,
        count: kpis.pendingApprovalsTotal,
      },
    ].map((s) => ({
      ...s,
      context: {
        departmentCode: deptCtx,
        canonicalActivityId: sampleActivity?.canonicalActivityId,
        canonicalActivityLabel: sampleActivity?.sourceWording,
        reportingPeriod: periodFilter !== 'ALL' ? periodFilter : state.config.activeReportingPeriod,
      },
    }));
  }, [
    activeDepartmentCode,
    primaryDepartmentCode,
    departmentDirectoryEntries.length,
    planningAndReportingHealth,
    scopedTasks.length,
    readableRecords.length,
    readableDocs.length,
    scopedStandardizedReports.length,
    kpis.verifiedOrApproved,
    kpis.pendingApprovalsTotal,
    periodFilter,
    state.config.activeReportingPeriod,
  ]);

  const activeContext: NavigationPrefillContext = useMemo(
    () => ({
      locationId: activeJurisdictionUnit?.id || currentUser.assignedLocationId,
      reportingPeriod:
        periodFilter !== 'ALL' ? periodFilter : state.config.activeReportingPeriod || '2026-Q4',
      departmentCode: activeDepartmentCode !== 'ALL' ? activeDepartmentCode : undefined,
    }),
    [
      activeJurisdictionUnit?.id,
      currentUser.assignedLocationId,
      periodFilter,
      state.config.activeReportingPeriod,
      activeDepartmentCode,
    ]
  );

  // Focused, non-redundant Service Discovery tiles routing to the 5 destinations & authorized portals
  const serviceTiles = useMemo(() => {
    const tiles: Array<{
      id: string;
      title: string;
      subtitle: string;
      cta: string;
      route: RouteKey;
      subTab?: string;
      icon: React.ReactNode;
      tone?: 'default' | 'primary' | 'confidential';
    }> = [
      {
        id: 'svc-dept',
        title: t('nav.dest.department'),
        subtitle: `${departmentDirectoryEntries.length} authorized D01–D18 command centers`,
        cta: t('home.openCommandCenter'),
        route: 'department',
        subTab: primaryDepartmentCode,
        icon: <Building2 className="h-5 w-5 text-[#15803D]" aria-hidden="true" />,
        tone: 'primary',
      },
      {
        id: 'svc-board',
        title: `${t('nav.dest.activities')} · Operations Board`,
        subtitle: `${kpis.pendingTasks} active tasks · WF-04 Kanban & department work queue`,
        cta: 'Open Operations Board',
        route: 'tasks',
        icon: <Kanban className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />,
      },
      {
        id: 'svc-agtools',
        title: 'Agricultural Utilities',
        subtitle: 'Crop calendar, weather cache & field calculation tools',
        cta: 'Open Utilities',
        route: 'agtools',
        icon: <LayoutGrid className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />,
      },
      {
        id: 'svc-planning',
        title: t('nav.dest.planningReports'),
        subtitle: `${planningAndReportingHealth.approvedPlans}/${planningAndReportingHealth.totalPlans} plans · ${planningAndReportingHealth.stdTotal} reports`,
        cta: 'Open Planning & Reports',
        route: 'reports',
        icon: <CheckSquare className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />,
      },
      {
        id: 'svc-approvals',
        title: t('nav.dest.approvals'),
        subtitle: `${kpis.pendingApprovalsTotal} submissions awaiting review`,
        cta: 'Open Approvals',
        route: 'approvals',
        icon: <ClipboardCheck className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />,
      },
      {
        id: 'svc-performance',
        title: `${t('nav.dest.performance')} & M14`,
        subtitle: `${kpis.approvedIndicators}/${kpis.totalIndicators} verified M&E indicators`,
        cta: 'Open Performance',
        route: 'dashboard',
        icon: <BarChart3 className="h-5 w-5 text-[#15803D]" aria-hidden="true" />,
      },
      {
        id: 'svc-map',
        title: 'Service Map & Evidence Center',
        subtitle: `${kpis.activeZonesCovered} covered zones · ${readableDocs.length} dossiers`,
        cta: 'Open Service Map',
        route: 'locations',
        subTab: 'map',
        icon: <MapPin className="h-5 w-5 text-[#15803D]" aria-hidden="true" />,
      },
      {
        id: 'svc-docs',
        title: 'Document Control & Dossiers',
        subtitle: `${readableDocs.length} versioned documents & dispatch logs`,
        cta: 'Open Documents',
        route: 'documents',
        icon: <FolderOpen className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />,
      },
    ];

    if (roleProfile.canAccessM15Confidential) {
      tiles.push({
        id: 'svc-m15',
        title: 'M15 Confidential Safeguards',
        subtitle: 'Encrypted case intake & protected grievance resolution',
        cta: 'Open M15 Vault',
        route: 'm15',
        icon: <ShieldAlert className="h-5 w-5 text-red-700" aria-hidden="true" />,
        tone: 'confidential',
      });
    }

    if (roleProfile.canAccessHrPii) {
      tiles.push({
        id: 'svc-hr',
        title: 'Human Resources Registry',
        subtitle: `${state.hrStaff.length} staff records & duty stations`,
        cta: 'Open HR Vault',
        route: 'hr',
        icon: <Users className="h-5 w-5 text-[#0F2942]" aria-hidden="true" />,
        tone: 'confidential',
      });
    }

    return tiles;
  }, [
    authorizedModules.length,
    departmentDirectoryEntries.length,
    kpis.activeZonesCovered,
    kpis.approvedIndicators,
    kpis.pendingApprovalsTotal,
    kpis.pendingTasks,
    kpis.totalIndicators,
    planningAndReportingHealth.approvedPlans,
    planningAndReportingHealth.totalPlans,
    primaryDepartmentCode,
    readableDocs.length,
    roleProfile.canAccessHrPii,
    roleProfile.canAccessM15Confidential,
    state.hrStaff.length,
    state.standardizedReports.length,
    t,
  ]);

  const remindersEnabled = state.preferences.remindersEnabled ?? true;
  const visibleDepts = showAllDepts ? departmentDirectoryEntries : departmentDirectoryEntries.slice(0, 6);
  const eatDateTime = useMemo(() => formatEatDateContext(state.lastSavedAt || Date.now()), [state.lastSavedAt]);

  return (
    <div className="space-y-6">
      {/* 1. Institutional Hero Banner & Operator Context Bar */}
      <Card padding="none" className="overflow-hidden">
        <div className="relative overflow-hidden border-b border-slate-200 bg-[#0F2942] text-white">
          {!heroImgFailed && (
            <img
              src={HERO_CAMPUS_SRC}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#0F2942]/95 via-[#0F2942]/82 to-[#15803D]/70"
          />

          <div className="relative z-10 flex flex-col gap-5 px-5 py-6 sm:px-7 sm:py-7 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 max-w-3xl space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-200">
                {!sealImgFailed && (
                  <img
                    src={SEAL_IMAGE_SRC}
                    alt="BQQU Seal"
                    referrerPolicy="no-referrer"
                    onError={() => setSealImgFailed(true)}
                    className="h-6 w-6 rounded-full border border-emerald-300/40 bg-white object-cover"
                  />
                )}
                <span className="font-semibold text-emerald-300">{state.config.organizationName}</span>
                <span aria-hidden="true">·</span>
                <span>{state.config.regionalHeadquarters}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-slate-200">
                  v1.1 · Build 2026.12 · Schema v{state.schemaVersion}
                </span>
              </div>

              <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl lg:text-3xl [text-wrap:balance]">
                {t('home.title')}
              </h1>

              <p className="text-xs sm:text-sm text-slate-100/90 leading-relaxed max-w-2xl">
                {t('home.portalSubtitle')}
              </p>
            </div>

            <div className="flex flex-col items-start gap-3 lg:items-end shrink-0">
              <div className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 backdrop-blur-xs text-left lg:text-right">
                <div className="text-xs font-semibold text-white tabular-nums">{eatDateTime.dateLabel}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-emerald-200 lg:justify-end tabular-nums">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>{eatDateTime.timeLabel} · Ethiopian Time (EAT)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Building2 className="h-4 w-4" />}
                  onClick={() =>
                    onNavigate('department', primaryDepartmentCode, {
                      ...activeContext,
                      departmentCode: primaryDepartmentCode,
                    })
                  }
                >
                  {primaryDepartmentCode} · {t('home.openCommandCenter')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  icon={<BarChart3 className="h-4 w-4" />}
                  className="border-white/30 bg-white/10 text-white hover:bg-white/20"
                  onClick={() => onNavigate('dashboard', undefined, activeContext)}
                >
                  {t('home.analyticsBtn')}
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Context & Scope Controls Strip */}
        <div className="bg-white px-5 py-4 sm:px-6">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Operator Profile & Credentials */}
            <div className="lg:col-span-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
                  <UserCheck className="h-3.5 w-3.5 text-[#15803D] shrink-0" aria-hidden="true" />
                  <span className="truncate">{currentUser.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">({currentUser.id})</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600 truncate">
                  {roleProfile.label} · {t(`profile.${uxProfile.id}` as const)}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button variant="outline" size="sm" onClick={() => onNavigate('profile')}>
                  Profile
                </Button>
                {onLockSession && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Lock className="h-3 w-3" />}
                    onClick={onLockSession}
                  >
                    Lock
                  </Button>
                )}
              </div>
            </div>

            {/* Jurisdiction Scope */}
            <div className="lg:col-span-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-slate-500">
                  {t('home.jurisdictionLabel')} (Region › Zone › Woreda › Kebele)
                </div>
                <div className="mt-0.5 font-medium text-slate-900 truncate">
                  {jurisdictionChain.map((u) => u.name).join(' › ') || 'Oromia Regional State'}
                </div>
              </div>
              {onUpdateDefaultLocation && selectableLocations.length > 1 && (
                <StandardSelect
                  aria-label="Active operational jurisdiction scope"
                  value={activeJurisdictionUnit?.id || 'loc-oromia'}
                  onChange={(e) => onUpdateDefaultLocation(e.target.value)}
                  className="w-auto max-w-[165px] min-h-[36px] text-xs"
                >
                  {selectableLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.level}: {loc.name}
                    </option>
                  ))}
                </StandardSelect>
              )}
            </div>

            {/* Department & Reporting Period Filters */}
            <div className="lg:col-span-3 flex flex-col justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <label htmlFor="home-period-filter" className="text-[11px] font-semibold text-slate-600 shrink-0">
                  {t('home.periodLabel')}
                </label>
                <StandardSelect
                  id="home-period-filter"
                  value={periodFilter}
                  onChange={(e) => onUpdatePeriodFilter(e.target.value)}
                  className="w-full min-h-[34px] text-xs"
                >
                  <option value="ALL">{t('home.allPeriods')}</option>
                  {periodOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </StandardSelect>
              </div>
              {onUpdateDepartmentContext && (
                <div className="flex items-center gap-2">
                  <label htmlFor="home-dept-context" className="text-[11px] font-semibold text-slate-600 shrink-0">
                    Dept
                  </label>
                  <DepartmentSelector
                    id="home-dept-context"
                    value={activeDepartmentCode}
                    onChange={onUpdateDepartmentContext}
                    className="w-full min-h-[34px] text-xs"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* 2. Offline & Local SQLite Persistence Strip */}
      <SaveStatusIndicator
        lastSavedAt={state.lastSavedAt}
        saveRevision={state.saveRevision}
        isOnline={false}
        quarantinedCount={state.migrationReport?.quarantinedCount || 0}
        onOpenStorage={() => onNavigate('storage')}
      />

      {/* 3. Role-Oriented Portal Focus & Concise Institutional Status */}
      <section aria-label={uxProfile.profileTitle}>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#0F2942]">{uxProfile.profileTitle}</h2>
            <p className="text-xs text-slate-600">{uxProfile.summaryFocus}</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>
              Reporting Completion:{' '}
              <strong className="font-mono tabular-nums text-[#0F2942]">
                {planningAndReportingHealth.stdTotal > 0
                  ? `${Math.round((planningAndReportingHealth.approvedStd / planningAndReportingHealth.stdTotal) * 100)}%`
                  : '—'}
              </strong>
            </span>
            <StatusBadge
              status={kpis.pendingApprovalsTotal > 0 || unreadAlertsCount > 0 ? 'WARNING' : 'COMPLIANT'}
              label={kpis.pendingApprovalsTotal > 0 || unreadAlertsCount > 0 ? 'Action required' : 'On track'}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 bqqu-grid-min-0">
          {roleDashboardCards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.route, card.subTab, activeContext)}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-[var(--bqqu-shadow-card)] hover:border-[#0F2942] cursor-pointer transition-colors"
            >
              <div>
                <div className="text-xs font-semibold text-slate-600">{card.title}</div>
                <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#0F2942]">
                  {card.value}
                </div>
                <p className="mt-1 text-xs text-slate-600">{card.detail}</p>
              </div>
              <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                <span>{card.cta}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 4. Core Portal Workspace: Department Directory (D01–D18) + Service Discovery & Quick Actions */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 bqqu-grid-min-0">
        {/* Left: Authoritative D01–D18 Department Directory */}
        <Card className="xl:col-span-7 flex flex-col justify-between">
          <div>
            <SectionHeader
              title={t('home.deptDirectoryTitle')}
              subtitle={t('home.deptDirectorySubtitle')}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <StandardInput
                      aria-label={t('home.searchDepartments')}
                      value={deptSearch}
                      onChange={(e) => setDeptSearch(e.target.value)}
                      placeholder={t('home.searchDepartments')}
                      className="pl-8 min-h-[38px] text-xs w-44 sm:w-52"
                    />
                  </div>
                  {departmentDirectoryEntries.length > 6 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAllDepts((prev) => !prev)}
                    >
                      {showAllDepts ? t('home.showLessDepartments') : t('home.viewAllDepartments')}
                    </Button>
                  )}
                </div>
              }
            />

            {visibleDepts.length === 0 ? (
              <EmptyState
                title="No matching authorized departments"
                description="Adjust the department search filter or contact your administrator to verify departmental scope."
                className="mt-4 py-8"
              />
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 bqqu-grid-min-0">
                {visibleDepts.map((dept) => {
                  const isSelected = activeDepartmentCode === dept.code;
                  return (
                    <button
                      key={dept.code}
                      type="button"
                      onClick={() => {
                        onUpdateDepartmentContext?.(dept.code);
                        onNavigate('department', dept.code, {
                          ...activeContext,
                          departmentCode: dept.code,
                        });
                      }}
                      className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-colors cursor-pointer min-h-[104px] ${
                        isSelected
                          ? 'border-[#15803D] bg-emerald-50/40'
                          : 'border-slate-200 bg-slate-50/60 hover:border-[#0F2942] hover:bg-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white border border-slate-200 shrink-0">
                              {DEPARTMENT_ICON_MAP[dept.code] || (
                                <Building2 className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
                              )}
                            </span>
                            <span className="font-mono text-xs font-bold text-[#0F2942]">{dept.code}</span>
                          </span>
                          <span className="font-mono text-[11px] font-medium text-[#15803D]">
                            {dept.primaryModule}
                          </span>
                        </div>
                        <div className="mt-2 text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">
                          {dept.name}
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500 border-t border-slate-200/70 pt-1.5">
                        <span>{dept.recordCount} rec</span>
                        <span aria-hidden="true">·</span>
                        <span>{dept.taskCount} tasks</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        {/* Right: Service Discovery & Workspaces + Role-Authorized Quick Actions */}
        <Card className="xl:col-span-5 flex flex-col justify-between gap-5">
          <div>
            <SectionHeader
              title={t('home.serviceDiscoveryTitle')}
              subtitle="Direct entry into the five approved destinations and authorized operational centers."
            />
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 bqqu-grid-min-0">
              {serviceTiles.map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => onNavigate(tile.route, tile.subTab, activeContext)}
                  className={`flex flex-col justify-between rounded-xl border p-3.5 text-left cursor-pointer transition-colors ${
                    tile.tone === 'confidential'
                      ? 'border-red-200 bg-red-50/40 hover:border-red-400'
                      : tile.tone === 'primary'
                        ? 'border-[#15803D]/35 bg-emerald-50/35 hover:border-[#15803D]'
                        : 'border-slate-200 bg-white hover:border-[#0F2942]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      {tile.icon}
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    </div>
                    <div className="mt-2 text-xs sm:text-sm font-bold text-[#0F2942]">{tile.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-600 leading-snug">{tile.subtitle}</div>
                  </div>
                  <div className="mt-2.5 text-[11px] font-semibold text-[#15803D]">{tile.cta} →</div>
                </button>
              ))}
            </div>
          </div>

          {/* Role-Authorized Quick Actions */}
          <div className="border-t border-slate-200 pt-4">
            <div className="mb-2 text-xs font-bold text-[#0F2942]">{t('home.quickActions')}</div>
            <div className="flex flex-wrap items-center gap-2">
              {canAccessModule(currentUser, 'M01') && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Plus className="h-3.5 w-3.5 text-[#15803D]" />}
                  onClick={() => onNavigate('m01', 'create', activeContext)}
                >
                  Register Farmer
                </Button>
              )}
              {canAccessModule(currentUser, 'M02') && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Plus className="h-3.5 w-3.5 text-[#15803D]" />}
                  onClick={() => onNavigate('m02', 'create', activeContext)}
                >
                  Log Field Visit
                </Button>
              )}
              {canAccessModule(currentUser, 'M04') && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Plus className="h-3.5 w-3.5 text-[#15803D]" />}
                  onClick={() => onNavigate('m04', 'create', activeContext)}
                >
                  Stock Movement
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={<Kanban className="h-3.5 w-3.5 text-[#0F2942]" />}
                onClick={() => onNavigate('tasks', undefined, activeContext)}
              >
                Operations Board
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<FileSpreadsheet className="h-3.5 w-3.5 text-[#0F2942]" />}
                onClick={() => onNavigate('reports', 'std_ag', activeContext)}
              >
                Ag &amp; Land Report
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<FileText className="h-3.5 w-3.5 text-[#0F2942]" />}
                onClick={() => onNavigate('documents', 'create', activeContext)}
              >
                New Document
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<MapPin className="h-3.5 w-3.5 text-[#15803D]" />}
                onClick={() => onNavigate('locations', 'map', activeContext)}
              >
                Service Map &amp; Evidence
              </Button>
            </div>
          </div>
        </Card>
      </div>

      {/* 5. Personal Priority Panel (Work Queue, Deadlines & Reminders, Pending Approvals, Recent Activities & Notices) */}
      <section aria-labelledby="home-priority-heading" className="space-y-3">
        <h2 id="home-priority-heading" className="text-sm sm:text-base font-bold text-[#0F2942]">
          {t('home.personalPriorityTitle')}
        </h2>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-4 bqqu-grid-min-0">
          <Card padding="md">
            <SectionHeader
              title="Work Queue"
              actions={
                <div className="flex items-center gap-1">
                  <Button
                    variant={workQueueView === 'list' ? 'primary' : 'ghost'}
                    size="sm"
                    onClick={() => setWorkQueueView('list')}
                  >
                    List
                  </Button>
                  <Button
                    variant={workQueueView === 'board' ? 'primary' : 'ghost'}
                    size="sm"
                    onClick={() => setWorkQueueView('board')}
                  >
                    Board
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => onNavigate('tasks', 'my_tasks', activeContext)}>
                    All
                  </Button>
                </div>
              }
            />
            {workQueueView === 'list' ? (
              <div className="mt-3 divide-y divide-slate-100">
                {myWorkQueue.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() =>
                      onNavigate('tasks', 'my_tasks', {
                        ...activeContext,
                        taskId: task.id,
                        locationId: task.locationId,
                      })
                    }
                    className="block w-full py-2.5 text-left text-xs hover:bg-slate-50 rounded px-1 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">{task.title}</span>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                        Due {task.dueDate}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        {task.module} · {task.horizon} · {task.priority}
                      </span>
                      <StatusBadge status={task.status} />
                    </div>
                  </button>
                ))}
                {myWorkQueue.length === 0 && (
                  <EmptyState
                    title="No pending tasks"
                    description="All assigned tasks are completed."
                    className="my-2 py-6"
                  />
                )}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                {(['OPEN', 'IN_PROGRESS'] as const).map((lane) => {
                  const laneTasks = myWorkQueue.filter(
                    (tk) => tk.status === lane || (lane === 'OPEN' && tk.status === 'RETURNED')
                  );
                  return (
                    <div key={lane} className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
                      <div className="font-bold text-slate-600">
                        {lane.replace('_', ' ')} ({laneTasks.length})
                      </div>
                      {laneTasks.map((tk) => (
                        <button
                          key={tk.id}
                          type="button"
                          onClick={() =>
                            onNavigate('tasks', 'my_tasks', {
                              ...activeContext,
                              taskId: tk.id,
                              locationId: tk.locationId,
                            })
                          }
                          className="block w-full rounded border border-slate-200 bg-white p-1.5 text-left hover:border-[#0F2942] cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 truncate">{tk.title}</div>
                          <div className="font-mono text-[10px] text-slate-500 tabular-nums">{tk.dueDate}</div>
                        </button>
                      ))}
                      {laneTasks.length === 0 && <div className="text-slate-400">Clear</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card padding="md">
            <SectionHeader
              title="Deadlines & Reminders"
              actions={
                onToggleReminders && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={remindersEnabled}
                      onChange={(e) => onToggleReminders(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#15803D]"
                    />
                    <span>Alerts {remindersEnabled ? 'On' : 'Paused'}</span>
                  </label>
                )
              }
            />
            <div className="mt-3 divide-y divide-slate-100">
              {deadlineItems.map((dl) => (
                <button
                  key={dl.id}
                  type="button"
                  onClick={() => onNavigate(dl.route, dl.subTab, activeContext)}
                  className="block w-full rounded-lg px-2 py-2.5 text-left text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 min-w-0">
                      <CalendarClock
                        className={`h-3.5 w-3.5 shrink-0 ${dl.overdue ? 'text-red-600' : 'text-[#0F2942]'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{dl.title}</span>
                    </span>
                    <StatusBadge
                      status={dl.overdue ? 'WARNING' : 'ACTIVE'}
                      label={dl.overdue ? 'OVERDUE' : dl.dueDate}
                    />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 truncate">{dl.detail}</div>
                </button>
              ))}
              {deadlineItems.length === 0 && (
                <EmptyState
                  title="No active deadlines"
                  description="No upcoming tasks or open reporting submission windows."
                  className="my-2 py-6"
                />
              )}
            </div>
          </Card>

          <Card padding="md">
            <SectionHeader
              title="Pending Approvals"
              actions={
                <Button variant="ghost" size="sm" onClick={() => onNavigate('approvals', undefined, activeContext)}>
                  Review Inbox
                </Button>
              }
            />
            <div className="mt-3 divide-y divide-slate-100">
              {pendingApprovals.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    onNavigate(item.route, item.sub, {
                      ...activeContext,
                      recordId: item.id,
                    })
                  }
                  className="block w-full rounded-lg px-2 py-2.5 text-left text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">{item.title}</span>
                    <StatusBadge status={item.status} />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {item.kind} · Updated {new Date(item.date).toLocaleDateString()}
                  </div>
                </button>
              ))}
              {pendingApprovals.length === 0 && (
                <EmptyState
                  title="Queue Clear"
                  description="All authorized submissions are verified."
                  className="my-2 py-6"
                />
              )}
            </div>
          </Card>

          <Card padding="md">
            <SectionHeader
              title={t('home.recentActivities')}
              actions={
                <Button variant="ghost" size="sm" onClick={() => onNavigate('notifications', undefined, activeContext)}>
                  Triage ({unreadAlertsCount}/{activeAlerts.length})
                </Button>
              }
            />
            <div className="mt-3 divide-y divide-slate-100">
              {activeAlerts.slice(0, 3).map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() =>
                    onNavigate(
                      alert.targetRoute || 'notifications',
                      undefined,
                      alert.targetEntityId
                        ? { ...activeContext, recordId: alert.targetEntityId }
                        : activeContext
                    )
                  }
                  className="block w-full rounded-lg px-2 py-2.5 text-left text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate ${
                        alert.readAt ? 'font-medium text-slate-600' : 'font-bold text-slate-900'
                      }`}
                    >
                      {alert.title}
                    </span>
                    <StatusBadge status={alert.severity} />
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600 line-clamp-2">{alert.message}</div>
                </button>
              ))}
              {recentAuthorizedActivity.slice(0, 2).map((evt) => (
                <div key={evt.id} className="px-2 py-2 text-[11px] text-slate-600">
                  <div className="font-medium text-slate-800 truncate">{evt.summary}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                    {evt.userName} · {new Date(evt.timestamp).toLocaleDateString()}
                  </div>
                </div>
              ))}
              {activeAlerts.length === 0 && recentAuthorizedActivity.length === 0 && (
                <EmptyState
                  title="No active notices"
                  description="All institutional alerts have been addressed."
                  className="my-2 py-6"
                />
              )}
            </div>
          </Card>
        </div>
      </section>

      {/* 6. End-to-End Institutional Flow */}
      <EndToEndJourneyBar
        title={t('home.journeyTitle')}
        subtitle={t('home.journeySubtitle')}
        steps={journeySteps}
        onStepClick={(step) =>
          onNavigate(
            step.route,
            step.subTab,
            (step as { context?: NavigationPrefillContext }).context
          )
        }
      />

      {/* 7. Secondary Utilities & Offline Device Footer */}
      <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          {roleProfile.canAccessHrPii && (
            <button
              type="button"
              onClick={() => onNavigate('hr', undefined, activeContext)}
              className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942] hover:underline cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" /> Human Resources
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('m14', undefined, activeContext)}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            <Sprout className="h-3.5 w-3.5" aria-hidden="true" /> M&amp;E Indicators
          </button>
          <button
            type="button"
            onClick={() => onNavigate('tables', undefined, activeContext)}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" /> Table Management
          </button>
          <button
            type="button"
            onClick={() => onNavigate('storage', undefined, activeContext)}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" /> Offline Storage ({(storageStats.stateJsonBytes / 1024).toFixed(1)} KB)
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings', undefined, activeContext)}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" /> My Settings
          </button>
          <button
            type="button"
            onClick={() => onNavigate('notifications', undefined, activeContext)}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" /> Alerts ({unreadAlertsCount})
          </button>
          {roleProfile.canAccessM15Confidential && (
            <button
              type="button"
              onClick={() => onNavigate('m15', undefined, activeContext)}
              className="inline-flex items-center gap-1.5 font-semibold text-red-700 hover:underline cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> M15 Confidential Safeguards
            </button>
          )}
        </div>
        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
          Schema v{state.schemaVersion} · Strict Local State Calculation · {storageStats.locationCount} Geo Units
        </div>
      </Card>
    </div>
  );
};
