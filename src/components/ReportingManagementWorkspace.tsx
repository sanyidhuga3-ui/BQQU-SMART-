import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BarChart3,
  Calculator,
  ClipboardCheck,
  Download,
  Edit3,
  FilePlus2,
  FileSpreadsheet,
  GitBranch,
  History,
  Link2,
  Lock,
  Paperclip,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CentralAppState,
  ConfidentialityTier,
  ModuleCode,
  O4FieldDefinition,
  O4FieldType,
  O4FieldValue,
  O4Report,
  O4SectionDefinition,
  O4Template,
  Report,
  ReportAttachment,
  ReportLifecycleStatus,
  ReportTemplate,
  ReportTemplateCategory,
  ReportingFrequency,
  ReportingPeriod,
  SaveOperationResult,
  UserAccount,
} from '../types/bqqu';
import {
  canPerformReportingAction,
  canReadConfidential,
  canTransitionReportStatus,
  filterReadableDocuments,
  filterReadableO4Reports,
  filterReadableReports,
  getRoleProfile,
  hasPlanningReportingPermission,
  isWithinUserScope,
} from '../lib/permissions';
import { generateSecureId } from '../lib/idGenerator';
import {
  buildReportDataSummarySnapshot,
  dispatchInstitutionalPrint,
  exportExcelWorkbook,
  generateInstitutionalPrintHtml,
  populateAndRecalculateO4Fields,
  validateO4Template,
  validateReportDraft,
} from '../lib/planningReportingEngine';
import {
  APPROVED_DEPARTMENTS_18,
  applyO4ManualOverride,
  buildReportingDashboardReconciliation,
  checkReportingPeriodSubmissionWindow,
  clearO4ManualOverride,
  createInstitutionalReportRevisionDraft,
  createO4ReportRevisionDraft,
  evaluateReportWizardCompleteness,
  evaluateSafeO4Formula,
  validateReportingPeriodDates,
} from '../lib/reportingEngine';
import type { NavigationPrefillContext } from '../lib/navigation';
import { saveAttachmentBlob, loadAttachmentBlob } from '../lib/offlineStorage';
import { toCsvString, triggerBinaryDownload, triggerFileDownload } from '../lib/validation';
import { CascadingLocationSelector } from './CascadingLocationSelector';
import { ReportsAnalyticsView } from './PlanningHrLocationsReports';
import { useI18n } from '../i18n';
import {
  Button,
  Card,
  DataTableContainer,
  EmptyState,
  FilterToolbar,
  FormField,
  InlineAlert,
  MetricCard,
  PageHeader,
  SectionHeader,
  StandardInput,
  StandardSelect,
  StandardTabs,
  StandardTextarea,
  StatusBadge,
} from './ui';

export interface ReportingManagementProps {
  state: CentralAppState;
  currentUser: UserAccount;
  initialSubTab?: string;
  prefillContext?: NavigationPrefillContext;
  onSaveReportingPeriod: (period: ReportingPeriod, isNew: boolean) => Promise<SaveOperationResult> | void;
  onSaveReportTemplate: (tpl: ReportTemplate, isNew: boolean) => Promise<SaveOperationResult> | void;
  onSaveReport: (report: Report, isNew: boolean) => Promise<SaveOperationResult> | void;
  onSaveO4Template: (tpl: O4Template, isNew: boolean) => Promise<SaveOperationResult> | void;
  onSaveO4Report: (report: O4Report, isNew: boolean) => Promise<SaveOperationResult> | void;
}

type ReportingSubTab =
  | 'dashboard'
  | 'register'
  | 'wizard'
  | 'periods'
  | 'templates'
  | 'o4_workspace'
  | 'o4_builder'
  | 'analytics_8';

const CATEGORY_LABELS: Record<ReportTemplateCategory, string> = {
  A_INSTITUTIONAL: 'A · Institutional Reports',
  B_OPERATIONAL: 'B · Operational Activity',
  C_PLANNING: 'C · Planning & Performance',
  D_GEOGRAPHIC: 'D · Geographic Reports',
  E_MODULE: 'E · Module-Specific (M01–M15)',
  F_GOVERNANCE: 'F · Management & Governance',
};

const O4_FIELD_TYPES: O4FieldType[] = [
  'SHORT_TEXT',
  'LONG_TEXT',
  'INTEGER',
  'DECIMAL',
  'PERCENTAGE',
  'CURRENCY_ETB',
  'DATE',
  'DATE_RANGE',
  'DROPDOWN',
  'MULTI_SELECT',
  'CHECKBOX',
  'RADIO',
  'YES_NO',
  'GEOGRAPHIC_LOCATION',
  'NUMERIC_INDICATOR',
  'CALCULATED_FIELD',
  'REPEATING_TABLE',
  'FILE_ATTACHMENT',
  'SIGNATURE_APPROVAL',
];

export const ReportingManagementWorkspace: React.FC<ReportingManagementProps> = ({
  state,
  currentUser,
  initialSubTab,
  prefillContext,
  onSaveReportingPeriod,
  onSaveReportTemplate,
  onSaveReport,
  onSaveO4Template,
  onSaveO4Report,
}) => {
  const { t } = useI18n();
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const strictScope = state.config.enforceStrictLocationScope;
  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const resolveReportingSubTab = (raw?: string): ReportingSubTab => {
    if (raw === 'o4' || raw === 'o4_workspace') return 'o4_workspace';
    if (raw === 'o4_builder') return 'o4_builder';
    if (raw === 'register' || raw === 'legacy') return 'register';
    if (raw === 'wizard') return 'wizard';
    if (raw === 'periods') return 'periods';
    if (raw === 'templates') return 'templates';
    if (raw === 'analytics_8') return 'analytics_8';
    return 'dashboard';
  };

  const [subTab, setSubTab] = useState<ReportingSubTab>(() =>
    resolveReportingSubTab(initialSubTab)
  );
  useEffect(() => {
    if (initialSubTab) {
      setSubTab(resolveReportingSubTab(initialSubTab));
    }
  }, [initialSubTab]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters for Reporting Dashboard
  const [dashPeriodFilter, setDashPeriodFilter] = useState<string>('ALL');
  const [dashDeptFilter, setDashDeptFilter] = useState<string>('ALL');
  const [dashCategoryFilter, setDashCategoryFilter] = useState<string>('ALL');
  const [dashLocFilter, setDashLocFilter] = useState<string>('ALL');
  const [dashStatusFilter, setDashStatusFilter] = useState<string>('ALL');
  const [dashAuthorFilter, setDashAuthorFilter] = useState<string>('ALL');

  // Filters for Report Register
  const [rStatusFilter, setRStatusFilter] = useState<string>('ALL');
  const [rCategoryFilter, setRCategoryFilter] = useState<string>('ALL');
  const [rPeriodFilter, setRPeriodFilter] = useState<string>('ALL');
  const [rDeptFilter, setRDeptFilter] = useState<string>('ALL');
  const [rLocFilter, setRLocFilter] = useState<string>('ALL');
  const [rAuthorFilter, setRAuthorFilter] = useState<string>('ALL');
  const [rSearch, setRSearch] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    prefillContext?.recordId || null
  );

  const readableReports = useMemo(
    () => filterReadableReports(currentUser, state.reports, state.locations, strictScope),
    [currentUser, state.reports, state.locations, strictScope]
  );
  const readableO4Reports = useMemo(
    () => filterReadableO4Reports(currentUser, state.o4Reports, state.locations, strictScope),
    [currentUser, state.o4Reports, state.locations, strictScope]
  );
  const readableTemplates = useMemo(
    () =>
      state.reportTemplates.filter(
        (t) =>
          canReadConfidential(currentUser, t.confidentiality) &&
          (t.moduleScope !== 'M15' || roleProfile.canAccessM15Confidential)
      ),
    [state.reportTemplates, currentUser, roleProfile.canAccessM15Confidential]
  );
  const readableDocuments = useMemo(
    () => filterReadableDocuments(currentUser, state.documents, state.locations, strictScope),
    [currentUser, state.documents, state.locations, strictScope]
  );

  // Filtered Dashboard Slice
  const dashboardFilteredReports = useMemo(() => {
    return readableReports.filter((r) => {
      if (dashPeriodFilter !== 'ALL' && r.reportingPeriodId !== dashPeriodFilter) return false;
      if (
        dashDeptFilter !== 'ALL' &&
        (r.departmentCode || '').toUpperCase() !== dashDeptFilter &&
        !r.department.toLowerCase().includes(dashDeptFilter.toLowerCase())
      ) {
        return false;
      }
      if (dashCategoryFilter !== 'ALL' && r.category !== dashCategoryFilter) return false;
      if (dashLocFilter !== 'ALL' && r.locationId !== dashLocFilter) return false;
      if (dashStatusFilter !== 'ALL' && r.status !== dashStatusFilter) return false;
      if (dashAuthorFilter !== 'ALL' && r.createdByUserId !== dashAuthorFilter) return false;
      return true;
    });
  }, [
    readableReports,
    dashPeriodFilter,
    dashDeptFilter,
    dashCategoryFilter,
    dashLocFilter,
    dashStatusFilter,
    dashAuthorFilter,
  ]);

  const dashboardFilteredO4Reports = useMemo(() => {
    return readableO4Reports.filter((r) => {
      if (dashPeriodFilter !== 'ALL' && r.reportingPeriodId !== dashPeriodFilter) return false;
      if (
        dashDeptFilter !== 'ALL' &&
        (r.departmentCode || '').toUpperCase() !== dashDeptFilter &&
        !r.department.toLowerCase().includes(dashDeptFilter.toLowerCase())
      ) {
        return false;
      }
      if (dashLocFilter !== 'ALL' && r.locationId !== dashLocFilter) return false;
      if (dashStatusFilter !== 'ALL' && r.status !== dashStatusFilter) return false;
      if (dashAuthorFilter !== 'ALL' && r.createdByUserId !== dashAuthorFilter) return false;
      return true;
    });
  }, [readableO4Reports, dashPeriodFilter, dashDeptFilter, dashLocFilter, dashStatusFilter, dashAuthorFilter]);

  const dashboardReconciliation = useMemo(
    () =>
      buildReportingDashboardReconciliation(
        {
          locations: state.locations,
          organizationUnitId: state.config.organizationUnitId,
          enforceStrictLocationScope: strictScope,
          reportingPeriods: state.reportingPeriods,
          standardizedReports: state.standardizedReports,
          standardizedTemplates: state.standardizedTemplates,
          reports: dashboardFilteredReports,
          o4Reports: dashboardFilteredO4Reports,
          annualPlans: state.annualPlans,
          quarterlyPlans: state.quarterlyPlans,
          monthlyPlans: state.monthlyPlans,
          weeklyPlans: state.weeklyPlans,
          plannedActivities: state.plannedActivities,
          performanceIndicators: state.performanceIndicators,
          evidenceAttachments: state.evidenceAttachments,
        },
        currentUser,
        {
          locationId: dashLocFilter,
          departmentCode: dashDeptFilter,
          reportingPeriodId: dashPeriodFilter,
        }
      ),
    [state, currentUser, strictScope, dashboardFilteredReports, dashboardFilteredO4Reports, dashLocFilter, dashDeptFilter, dashPeriodFilter]
  );

  // 6.1 Reporting Dashboard Metrics
  const dashboardMetrics = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const total = dashboardFilteredReports.length;
    const draft = dashboardFilteredReports.filter((r) => r.status === 'DRAFT' || r.status === 'INCOMPLETE_DRAFT').length;
    const submitted = dashboardFilteredReports.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length;
    const verified = dashboardFilteredReports.filter((r) => r.status === 'VERIFIED').length;
    const approved = dashboardFilteredReports.filter((r) => r.status === 'APPROVED' || r.status === 'ARCHIVED').length;
    const returned = dashboardFilteredReports.filter((r) => r.status === 'RETURNED_FOR_CORRECTION').length;
    const incomplete = dashboardFilteredReports.filter((r) => r.isIncompleteSubmission).length;
    const openPeriods = state.reportingPeriods.filter((p) => p.status === 'OPEN' || p.status === 'GRACE_PERIOD').length;
    const overduePeriods = state.reportingPeriods.filter((p) => p.status === 'OPEN' && p.submissionDeadline < today).length;
    const o4Total = dashboardFilteredO4Reports.length;
    const o4Approved = dashboardFilteredO4Reports.filter((r) => r.status === 'APPROVED').length;
    const onTimeRate = total > 0 ? Math.round(((approved + verified + submitted) / total) * 100) : null;

    return {
      total,
      draft,
      submitted,
      verified,
      approved,
      returned,
      incomplete,
      openPeriods,
      overduePeriods,
      o4Total,
      o4Approved,
      onTimeRate,
      templatesCount: readableTemplates.length,
      o4TemplatesCount: state.o4Templates.length,
    };
  }, [dashboardFilteredReports, dashboardFilteredO4Reports, state.reportingPeriods, readableTemplates.length, state.o4Templates.length]);

  const categoryChartData = useMemo(() => {
    return (Object.keys(CATEGORY_LABELS) as ReportTemplateCategory[]).map((cat) => ({
      name: cat.split('_')[0],
      Reports: dashboardFilteredReports.filter((r) => r.category === cat).length,
      Templates: readableTemplates.filter((t) => t.category === cat).length,
    }));
  }, [dashboardFilteredReports, readableTemplates]);

  const filteredReports = useMemo(() => {
    return readableReports.filter((r) => {
      if (rStatusFilter !== 'ALL' && r.status !== rStatusFilter) return false;
      if (rCategoryFilter !== 'ALL' && r.category !== rCategoryFilter) return false;
      if (rPeriodFilter !== 'ALL' && r.reportingPeriodLabel !== rPeriodFilter) return false;
      if (
        rDeptFilter !== 'ALL' &&
        (r.departmentCode || '').toUpperCase() !== rDeptFilter &&
        !r.department.toLowerCase().includes(rDeptFilter.toLowerCase())
      ) {
        return false;
      }
      if (rLocFilter !== 'ALL' && r.locationId !== rLocFilter) return false;
      if (rAuthorFilter !== 'ALL' && r.createdByUserId !== rAuthorFilter) return false;
      if (rSearch.trim()) {
        const q = rSearch.toLowerCase();
        if (
          !r.title.toLowerCase().includes(q) &&
          !r.reportCode.toLowerCase().includes(q) &&
          !r.department.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [readableReports, rStatusFilter, rCategoryFilter, rPeriodFilter, rDeptFilter, rLocFilter, rAuthorFilter, rSearch]);

  const selectedReport = useMemo(
    () => filteredReports.find((r) => r.id === selectedReportId) || filteredReports[0] || null,
    [filteredReports, selectedReportId]
  );

  const selectedReportRevisionChain = useMemo(() => {
    if (!selectedReport) return [];
    const byId = new Map(readableReports.map((r) => [r.id, r]));
    const chain: Report[] = [selectedReport];
    let cur: Report | undefined = selectedReport;
    const seen = new Set<string>([selectedReport.id]);
    while (cur?.revisionOfReportId && !seen.has(cur.revisionOfReportId)) {
      const parent = byId.get(cur.revisionOfReportId);
      if (!parent) break;
      chain.unshift(parent);
      seen.add(parent.id);
      cur = parent;
    }
    for (const r of readableReports) {
      if (r.revisionOfReportId === selectedReport.id && !seen.has(r.id)) {
        chain.push(r);
        seen.add(r.id);
      }
    }
    return chain;
  }, [selectedReport, readableReports]);

  // ---------------- 6.3 10-Step Report Creation Wizard State ----------------
  const wizardDraftKey = `bqqu_reporting_wizard_draft_${currentUser.id}`;
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [wizTplId, setWizTplId] = useState<string>(readableTemplates[0]?.id || '');
  const [wizPeriodId, setWizPeriodId] = useState<string>(state.reportingPeriods[1]?.id || state.reportingPeriods[0]?.id || '');
  const [wizLocId, setWizLocId] = useState<string>(currentUser.assignedLocationId || 'loc-oromia');
  const [wizTitle, setWizTitle] = useState('');
  const [wizCode, setWizCode] = useState('');
  const [wizDeptCode, setWizDeptCode] = useState<string>('D01');
  const [wizDept, setWizDept] = useState('Agricultural Extension & Advisory');
  const [wizExecSummary, setWizExecSummary] = useState('');
  const [wizFindings, setWizFindings] = useState('');
  const [wizChallenges, setWizChallenges] = useState('');
  const [wizRecommendations, setWizRecommendations] = useState('');
  const [wizSectionResponses, setWizSectionResponses] = useState<Record<string, string>>({});
  const [wizAttachments, setWizAttachments] = useState<ReportAttachment[]>([]);
  const [wizLinkedDocIds, setWizLinkedDocIds] = useState<string[]>([]);
  const [wizAllowIncomplete, setWizAllowIncomplete] = useState(false);
  const [wizPeriodOverrideReason, setWizPeriodOverrideReason] = useState('');
  const [savedWizDraftAvailable, setSavedWizDraftAvailable] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(wizardDraftKey));
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const hasProgress =
      wizTitle.trim() ||
      wizCode.trim() ||
      wizExecSummary.trim() ||
      wizFindings.trim() ||
      wizRecommendations.trim() ||
      wizAttachments.length > 0 ||
      wizLinkedDocIds.length > 0 ||
      Object.keys(wizSectionResponses).length > 0 ||
      wizardStep > 1;
    if (!hasProgress) return;
    try {
      localStorage.setItem(
        wizardDraftKey,
        JSON.stringify({
          wizardStep,
          wizTplId,
          wizPeriodId,
          wizLocId,
          wizTitle,
          wizCode,
          wizDeptCode,
          wizDept,
          wizExecSummary,
          wizFindings,
          wizChallenges,
          wizRecommendations,
          wizSectionResponses,
          wizAttachments,
          wizLinkedDocIds,
          wizAllowIncomplete,
          wizPeriodOverrideReason,
          savedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage quota issues gracefully
    }
  }, [
    wizardDraftKey,
    wizardStep,
    wizTplId,
    wizPeriodId,
    wizLocId,
    wizTitle,
    wizCode,
    wizDeptCode,
    wizDept,
    wizExecSummary,
    wizFindings,
    wizChallenges,
    wizRecommendations,
    wizSectionResponses,
    wizAttachments,
    wizLinkedDocIds,
    wizAllowIncomplete,
    wizPeriodOverrideReason,
  ]);

  const handleRestoreWizardDraft = () => {
    try {
      const raw = localStorage.getItem(wizardDraftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (typeof parsed.wizardStep === 'number') setWizardStep(parsed.wizardStep);
      if (typeof parsed.wizTplId === 'string') setWizTplId(parsed.wizTplId);
      if (typeof parsed.wizPeriodId === 'string') setWizPeriodId(parsed.wizPeriodId);
      if (typeof parsed.wizLocId === 'string') setWizLocId(parsed.wizLocId);
      if (typeof parsed.wizTitle === 'string') setWizTitle(parsed.wizTitle);
      if (typeof parsed.wizCode === 'string') setWizCode(parsed.wizCode);
      if (typeof parsed.wizDeptCode === 'string') setWizDeptCode(parsed.wizDeptCode);
      if (typeof parsed.wizDept === 'string') setWizDept(parsed.wizDept);
      if (typeof parsed.wizExecSummary === 'string') setWizExecSummary(parsed.wizExecSummary);
      if (typeof parsed.wizFindings === 'string') setWizFindings(parsed.wizFindings);
      if (typeof parsed.wizChallenges === 'string') setWizChallenges(parsed.wizChallenges);
      if (typeof parsed.wizRecommendations === 'string') setWizRecommendations(parsed.wizRecommendations);
      if (parsed.wizSectionResponses && typeof parsed.wizSectionResponses === 'object') {
        setWizSectionResponses(parsed.wizSectionResponses as Record<string, string>);
      }
      if (Array.isArray(parsed.wizAttachments)) setWizAttachments(parsed.wizAttachments as ReportAttachment[]);
      if (Array.isArray(parsed.wizLinkedDocIds)) setWizLinkedDocIds(parsed.wizLinkedDocIds as string[]);
      if (typeof parsed.wizAllowIncomplete === 'boolean') setWizAllowIncomplete(parsed.wizAllowIncomplete);
      if (typeof parsed.wizPeriodOverrideReason === 'string') setWizPeriodOverrideReason(parsed.wizPeriodOverrideReason);
      setSavedWizDraftAvailable(false);
      setFeedback({ type: 'ok', text: 'Restored saved 10-step wizard draft from local device storage.' });
    } catch {
      setFeedback({ type: 'err', text: 'Unable to parse stored wizard draft.' });
    }
  };

  const handleDiscardWizardDraft = () => {
    try {
      localStorage.removeItem(wizardDraftKey);
    } catch {
      // Ignore
    }
    setSavedWizDraftAvailable(false);
    setWizardStep(1);
    setWizTitle('');
    setWizCode('');
    setWizExecSummary('');
    setWizFindings('');
    setWizChallenges('');
    setWizRecommendations('');
    setWizSectionResponses({});
    setWizAttachments([]);
    setWizLinkedDocIds([]);
    setWizAllowIncomplete(false);
    setWizPeriodOverrideReason('');
    setFeedback({ type: 'ok', text: 'Discarded local wizard draft.' });
  };

  const selectedWizTpl = useMemo(
    () => readableTemplates.find((t) => t.id === wizTplId) || readableTemplates[0],
    [readableTemplates, wizTplId]
  );
  const selectedWizPeriod = useMemo(
    () => state.reportingPeriods.find((p) => p.id === wizPeriodId) || state.reportingPeriods[0],
    [state.reportingPeriods, wizPeriodId]
  );
  const wizDataSnapshot = useMemo(
    () =>
      buildReportDataSummarySnapshot(
        state,
        currentUser,
        wizLocId,
        selectedWizPeriod?.periodCode || '2026-Q4'
      ),
    [state, currentUser, wizLocId, selectedWizPeriod]
  );
  const wizCompleteness = useMemo(
    () =>
      evaluateReportWizardCompleteness({
        title: wizTitle || (selectedWizTpl && selectedWizPeriod ? `${selectedWizTpl.name} (${selectedWizPeriod.periodCode})` : ''),
        templateId: selectedWizTpl?.id || '',
        period: selectedWizPeriod || null,
        locationId: wizLocId,
        moduleScope: selectedWizTpl?.moduleScope || 'ALL',
        confidentiality: selectedWizTpl?.confidentiality || 'PUBLIC_INTERNAL',
        executiveSummary: wizExecSummary,
        keyFindings: wizFindings,
        challengesAndBottlenecks: wizChallenges,
        recommendations: wizRecommendations,
        attachmentsCount: wizAttachments.length,
        sectionResponsesCount: Object.values(wizSectionResponses).filter((v) => v.trim().length > 0).length,
        expectedSectionsCount: selectedWizTpl?.versions[selectedWizTpl.versions.length - 1]?.sections.length || 0,
        snapshot: wizDataSnapshot,
        actor: currentUser,
        periodOverrideReason: wizPeriodOverrideReason,
      }),
    [
      wizTitle,
      selectedWizTpl,
      selectedWizPeriod,
      wizLocId,
      wizExecSummary,
      wizFindings,
      wizChallenges,
      wizRecommendations,
      wizAttachments.length,
      wizSectionResponses,
      wizDataSnapshot,
      currentUser,
      wizPeriodOverrideReason,
    ]
  );

  const handleWizardAttachmentUpload = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Attachment exceeds 5 MB offline limit.' });
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('File read error'));
      reader.readAsDataURL(file);
    });
    const attId = generateSecureId('repatt');
    const isConf = selectedWizTpl?.confidentiality === 'CONFIDENTIAL_M15';
    const { checksum } = await saveAttachmentBlob({
      id: attId,
      docId: `wiz-${wizCode || 'draft'}`,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      dataUrl,
      confidential: isConf,
    });
    setWizAttachments((prev) => [
      ...prev,
      {
        id: attId,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        checksum,
        addedAt: Date.now(),
        addedByUserId: currentUser.id,
      },
    ]);
    setFeedback({ type: 'ok', text: `Attached ${file.name} to offline draft.` });
  };

  const handleWizardSave = async (
    targetStatus: 'DRAFT' | 'INCOMPLETE_DRAFT' | 'VALIDATED' | 'SUBMITTED'
  ) => {
    if (!selectedWizTpl || !selectedWizPeriod) {
      setFeedback({ type: 'err', text: 'Select both a template and reporting period.' });
      return;
    }
    const perm = canPerformReportingAction(
      currentUser,
      targetStatus === 'SUBMITTED' || targetStatus === 'VALIDATED' ? 'submit_report' : 'create_report',
      selectedWizTpl.confidentiality,
      wizLocId,
      state.locations,
      strictScope,
      selectedWizTpl.moduleScope
    );
    if (!perm.allowed) {
      setFeedback({ type: 'err', text: perm.reason || 'Permission denied.' });
      return;
    }
    const winCheck = checkReportingPeriodSubmissionWindow(
      state.reportingPeriods,
      selectedWizPeriod.id,
      currentUser,
      wizPeriodOverrideReason
    );
    if (!winCheck.allowed) {
      setFeedback({ type: 'err', text: winCheck.reason || 'Selected reporting period is closed.' });
      return;
    }
    if (
      (targetStatus === 'SUBMITTED' || targetStatus === 'VALIDATED') &&
      wizAllowIncomplete &&
      !selectedWizPeriod.allowIncompleteSubmission
    ) {
      setFeedback({
        type: 'err',
        text: `Reporting period ${selectedWizPeriod.periodCode} does not permit incomplete submissions.`,
      });
      return;
    }
    const now = Date.now();
    const candidate: Report = {
      id: `rep-${now}`,
      reportCode: wizCode.trim() || `RPT-${selectedWizPeriod.periodCode}-${String(now).slice(-4)}`,
      title: wizTitle.trim() || `${selectedWizTpl.name} (${selectedWizPeriod.periodCode})`,
      templateId: selectedWizTpl.id,
      templateCode: selectedWizTpl.templateCode,
      templateVersion: selectedWizTpl.currentVersion,
      category: selectedWizTpl.category,
      moduleScope: selectedWizTpl.moduleScope || 'ALL',
      reportingPeriodId: selectedWizPeriod.id,
      reportingPeriodLabel: selectedWizPeriod.periodCode,
      reportingTier: selectedWizPeriod.frequency === 'ANNUAL' || selectedWizPeriod.frequency === 'QUARTERLY' || selectedWizPeriod.frequency === 'MONTHLY' || selectedWizPeriod.frequency === 'WEEKLY' ? selectedWizPeriod.frequency : undefined,
      locationId: wizLocId,
      departmentCode: wizDeptCode,
      department: wizDept,
      confidentiality: selectedWizTpl.confidentiality,
      status: targetStatus,
      revisionNumber: 1,
      linkedDocumentIds: wizLinkedDocIds,
      isIncompleteSubmission: targetStatus === 'INCOMPLETE_DRAFT' || wizAllowIncomplete,
      executiveSummary: wizExecSummary,
      keyFindings: wizFindings,
      challengesAndBottlenecks: wizChallenges,
      recommendations: wizRecommendations,
      sectionResponses: wizSectionResponses,
      dataSummarySnapshot: wizDataSnapshot,
      submissions:
        targetStatus === 'SUBMITTED'
          ? [
              {
                id: `sub-${now}`,
                submittedByUserId: currentUser.id,
                submittedByName: currentUser.name,
                submittedAt: now,
                completionPct: wizAllowIncomplete ? wizCompleteness.completionPct : 100,
                incompleteAcknowledgement: wizAllowIncomplete
                  ? 'Submitted with explicit incomplete acknowledgement under period rules.'
                  : undefined,
                note: winCheck.isClosed
                  ? `Submitted with Admin override: ${wizPeriodOverrideReason.trim()}`
                  : 'Submitted via 10-step Reporting Wizard.',
              },
            ]
          : [],
      reviews: [],
      approvals: [],
      attachments: wizAttachments,
      auditEvents: [
        {
          id: `rae-${now}`,
          action: targetStatus,
          actorUserId: currentUser.id,
          actorName: currentUser.name,
          timestamp: now,
          detail: `Created via 10-step wizard as ${targetStatus}.${winCheck.isClosed ? ` Period override: ${wizPeriodOverrideReason.trim()}` : ''}`,
        },
      ],
      organizationUnitId: state.config.organizationUnitId,
      createdByUserId: currentUser.id,
      createdAt: now,
      updatedAt: now,
    };

    const val = validateReportDraft(
      candidate,
      state.reports,
      (targetStatus === 'SUBMITTED' || targetStatus === 'VALIDATED') && !wizAllowIncomplete
    );
    if (!val.valid) {
      setFeedback({ type: 'err', text: val.errors.join(' ') });
      return;
    }

    const res = await onSaveReport(candidate, true);
    if (res && res.ok === false) {
      setFeedback({ type: 'err', text: res.error || 'Failed to save report offline.' });
      return;
    }
    try {
      localStorage.removeItem(wizardDraftKey);
    } catch {
      // Ignore
    }
    setSavedWizDraftAvailable(false);
    setSelectedReportId(candidate.id);
    setSubTab('register');
    setWizardStep(1);
    setFeedback({ type: 'ok', text: `Saved Report ${candidate.reportCode} (${targetStatus}).` });
  };

  // ---------------- 6.4 Reporting Period Creation & Editing ----------------
  const [showPeriodForm, setShowPeriodForm] = useState(false);
  const [editingPeriodId, setEditingPeriodId] = useState<string | null>(null);
  const [periodDraft, setPeriodDraft] = useState<ReportingPeriod>({
    id: `rp-${Date.now()}`,
    periodCode: '',
    label: '',
    frequency: 'MONTHLY',
    gregorianYear: '2026',
    ethiopianFiscalYear: 'EFY 2019',
    startDate: '2026-12-01',
    endDate: '2026-12-31',
    submissionDeadline: '2027-01-05',
    approvalDeadline: '2027-01-12',
    status: 'OPEN',
    allowIncompleteSubmission: true,
    responsibleUnit: 'Zone & Woreda Planning Desks',
  });

  // ---------------- 7. Report Template Builder ----------------
  const [showTplForm, setShowTplForm] = useState(false);
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [tplDraftCode, setTplDraftCode] = useState('');
  const [tplDraftName, setTplDraftName] = useState('');
  const [tplDraftDesc, setTplDraftDesc] = useState('Custom institutional report template.');
  const [tplDraftCat, setTplDraftCat] = useState<ReportTemplateCategory>('B_OPERATIONAL');
  const [tplDraftFreq, setTplDraftFreq] = useState<ReportingFrequency>('MONTHLY');
  const [tplDraftConf, setTplDraftConf] = useState<ConfidentialityTier>('PUBLIC_INTERNAL');
  const [tplDraftSecTitle, setTplDraftSecTitle] = useState('1. Activity Execution Summary');
  const [tplDraftChangeNote, setTplDraftChangeNote] = useState('Initial template version');

  // ---------------- 8. O4 Workspace & Builder State ----------------
  const [activeO4TemplateId, setActiveO4TemplateId] = useState<string>(state.o4Templates[0]?.id || '');
  const activeO4Template = useMemo(
    () => state.o4Templates.find((t) => t.id === activeO4TemplateId) || state.o4Templates[0],
    [state.o4Templates, activeO4TemplateId]
  );

  const [selectedO4ReportId, setSelectedO4ReportId] = useState<string>(
    readableO4Reports.find((r) => r.id === prefillContext?.recordId)?.id || readableO4Reports[0]?.id || ''
  );
  const activeO4Report = useMemo(
    () => readableO4Reports.find((r) => r.id === selectedO4ReportId) || readableO4Reports[0] || null,
    [readableO4Reports, selectedO4ReportId]
  );

  // O4 New Report Form & Workflow State
  const [showNewO4Form, setShowNewO4Form] = useState(false);
  const [newO4Code, setNewO4Code] = useState('');
  const [newO4Title, setNewO4Title] = useState('');
  const [newO4LocId, setNewO4LocId] = useState<string>(currentUser.assignedLocationId || 'loc-oromia');
  const [newO4PeriodId, setNewO4PeriodId] = useState<string>(state.reportingPeriods[2]?.id || state.reportingPeriods[0]?.id || '');
  const [o4ReviewComment, setO4ReviewComment] = useState('');
  const [o4OverrideTarget, setO4OverrideTarget] = useState<{
    field: O4FieldDefinition;
    reason: string;
    valueText: string;
  } | null>(null);

  // O4 Template Builder state (Section 8.1)
  const [builderChangeNote, setBuilderChangeNote] = useState('');
  const [builderNewSecTitle, setBuilderNewSecTitle] = useState('');
  const [builderFieldCode, setBuilderFieldCode] = useState('');
  const [builderFieldLabel, setBuilderFieldLabel] = useState('');
  const [builderFieldType, setBuilderFieldType] = useState<O4FieldType>('DECIMAL');
  const [builderFieldFormula, setBuilderFieldFormula] = useState('');
  const [builderFieldAutoKey, setBuilderFieldAutoKey] = useState('');
  const [builderFieldOptions, setBuilderFieldOptions] = useState('');
  const [builderFormulaTestExpr, setBuilderFormulaTestExpr] = useState('O4_TARGET_DONE / O4_TARGET_PLAN * 100');
  const [builderFormulaTestInputs, setBuilderFormulaTestInputs] = useState('O4_TARGET_DONE=85, O4_TARGET_PLAN=100');
  const [builderTargetSecId, setBuilderTargetSecId] = useState<string>(
    activeO4Template?.versions[activeO4Template.versions.length - 1]?.sections[0]?.id || ''
  );
  const [builderSectionsDraft, setBuilderSectionsDraft] = useState<O4SectionDefinition[]>(() => {
    const latestVer = activeO4Template?.versions[activeO4Template.versions.length - 1];
    return latestVer ? JSON.parse(JSON.stringify(latestVer.sections)) : [];
  });

  const handleLoadTemplateIntoBuilder = (tpl: O4Template) => {
    setActiveO4TemplateId(tpl.id);
    const latestVer = tpl.versions[tpl.versions.length - 1];
    const cloned = latestVer ? JSON.parse(JSON.stringify(latestVer.sections)) as O4SectionDefinition[] : [];
    setBuilderSectionsDraft(cloned);
    setBuilderTargetSecId(cloned[0]?.id || '');
  };

  const handleSaveO4TemplateVersion = async (targetStatus: 'DRAFT' | 'PUBLISHED' | 'RETIRED') => {
    if (!activeO4Template) return;
    if (!hasPlanningReportingPermission(currentUser, 'manage_o4_templates')) {
      setFeedback({ type: 'err', text: 'Only Institutional System Admins can manage O4 template versions.' });
      return;
    }
    if (targetStatus === 'RETIRED') {
      const updatedVersions = activeO4Template.versions.map((v) =>
        v.versionNumber === activeO4Template.currentVersion
          ? { ...v, status: 'RETIRED' as const }
          : v
      );
      const res = await onSaveO4Template(
        { ...activeO4Template, versions: updatedVersions, updatedAt: Date.now() },
        false
      );
      if (res && res.ok === false) {
        setFeedback({ type: 'err', text: res.error || 'Failed to retire O4 template version.' });
        return;
      }
      setFeedback({ type: 'ok', text: `Retired O4 Template v${activeO4Template.currentVersion}.` });
      return;
    }
    const val = validateO4Template(activeO4Template, builderSectionsDraft, state.o4Templates);
    if (!val.valid) {
      setFeedback({ type: 'err', text: val.errors.join(' ') });
      return;
    }
    const now = Date.now();
    const latestVer = activeO4Template.versions[activeO4Template.versions.length - 1];
    const hasDraftLatest = latestVer?.status === 'DRAFT';
    const nextVersion = hasDraftLatest ? latestVer.versionNumber : activeO4Template.currentVersion + 1;
    const nextVersionObj = {
      versionNumber: nextVersion,
      status: targetStatus,
      publishedAt: targetStatus === 'PUBLISHED' ? now : undefined,
      publishedByUserId: targetStatus === 'PUBLISHED' ? currentUser.id : undefined,
      changeNote:
        builderChangeNote.trim() ||
        `${targetStatus === 'DRAFT' ? 'Saved draft' : 'Published'} configurable O4 template v${nextVersion}`,
      sections: JSON.parse(JSON.stringify(builderSectionsDraft)),
    };
    const nextVersions = hasDraftLatest
      ? activeO4Template.versions.map((v) => (v.versionNumber === nextVersion ? nextVersionObj : v))
      : [...activeO4Template.versions, nextVersionObj];

    const updatedTpl: O4Template = {
      ...activeO4Template,
      currentVersion: nextVersion,
      versions: nextVersions,
      updatedAt: now,
    };
    const res = await onSaveO4Template(updatedTpl, false);
    if (res && res.ok === false) {
      setFeedback({ type: 'err', text: res.error || 'Failed to save O4 template.' });
      return;
    }
    setBuilderChangeNote('');
    setFeedback({
      type: 'ok',
      text:
        targetStatus === 'DRAFT'
          ? `Saved O4 Template v${nextVersion} as DRAFT.`
          : `Published O4 Template v${nextVersion}. Historical O4 reports remain locked to their original template versions.`,
    });
  };

  const handleCreateO4Report = async () => {
    if (!activeO4Template) return;
    const latestVer =
      activeO4Template.versions.find(
        (v) => v.versionNumber === activeO4Template.currentVersion && v.status !== 'RETIRED'
      ) ||
      activeO4Template.versions.find((v) => v.status === 'PUBLISHED') ||
      activeO4Template.versions[activeO4Template.versions.length - 1];
    if (!latestVer) return;
    const periodObj = state.reportingPeriods.find((p) => p.id === newO4PeriodId) || state.reportingPeriods[0];
    const perm = canPerformReportingAction(
      currentUser,
      'create_report',
      activeO4Template.defaultConfidentiality,
      newO4LocId,
      state.locations,
      strictScope
    );
    if (!perm.allowed) {
      setFeedback({ type: 'err', text: perm.reason || 'Permission denied.' });
      return;
    }
    if (periodObj) {
      const winCheck = checkReportingPeriodSubmissionWindow(state.reportingPeriods, periodObj.id, currentUser);
      if (!winCheck.allowed) {
        setFeedback({ type: 'err', text: winCheck.reason || 'Selected period is closed.' });
        return;
      }
    }
    const now = Date.now();
    const frozenSections: O4SectionDefinition[] = JSON.parse(JSON.stringify(latestVer.sections));
    const populatedValues = populateAndRecalculateO4Fields({
      sections: frozenSections,
      existingValues: {},
      state,
      currentUser,
      locationId: newO4LocId,
      reportingPeriodLabel: periodObj?.periodCode || '2026-Q4',
    });

    const rep: O4Report = {
      id: `o4rep-${now}`,
      o4ReportCode: newO4Code.trim() || `O4-${periodObj?.periodCode || '2026'}-${String(now).slice(-4)}`,
      title: newO4Title.trim() || `${activeO4Template.name} — ${locMap.get(newO4LocId)?.name || newO4LocId}`,
      o4TemplateId: activeO4Template.id,
      o4TemplateCode: activeO4Template.templateCode,
      o4TemplateName: activeO4Template.name,
      o4TemplateVersion: latestVer.versionNumber,
      frozenSectionsSnapshot: frozenSections,
      awaitingOfficialConfirmation: activeO4Template.awaitingOfficialConfirmation,
      reportingPeriodId: periodObj?.id || 'rp-2026-q4',
      reportingPeriodLabel: periodObj?.periodCode || '2026-Q4',
      locationId: newO4LocId,
      departmentCode: 'D17',
      department: 'Regional Planning & Extension Directorate',
      confidentiality: activeO4Template.defaultConfidentiality,
      status: 'DRAFT',
      fieldValues: populatedValues,
      narrativeNote: '',
      signOffPreparedBy: currentUser.name,
      attachments: [],
      reviews: [],
      approvals: [],
      organizationUnitId: state.config.organizationUnitId,
      createdByUserId: currentUser.id,
      createdAt: now,
      updatedAt: now,
    };

    const res = await onSaveO4Report(rep, true);
    if (res && res.ok === false) {
      setFeedback({ type: 'err', text: res.error || 'Failed to save O4 report offline.' });
      return;
    }
    setSelectedO4ReportId(rep.id);
    setShowNewO4Form(false);
    setNewO4Code('');
    setNewO4Title('');
    setFeedback({
      type: 'ok',
      text: `Created O4 Report ${rep.o4ReportCode} locked to template v${rep.o4TemplateVersion} with authorized auto-population.`,
    });
  };

  const handleUpdateO4Field = (
    report: O4Report,
    field: O4FieldDefinition,
    rawVal: O4FieldValue['value'],
    manualOverride: boolean,
    overrideReason?: string
  ) => {
    if (report.status === 'APPROVED' || report.status === 'ARCHIVED') {
      setFeedback({ type: 'err', text: `O4 Report ${report.o4ReportCode} is ${report.status} and locked. Create a revision draft to modify values.` });
      return;
    }
    const existingFv = report.fieldValues[field.fieldCode];
    const nextFieldVal: O4FieldValue = manualOverride
      ? applyO4ManualOverride({
          field,
          existingValue: existingFv,
          nextValue: rawVal,
          actor: currentUser,
          overrideReason: overrideReason || 'Manual adjustment in O4 workspace',
          templateVersion: report.o4TemplateVersion,
        })
      : {
          fieldId: field.id,
          fieldCode: field.fieldCode,
          value: rawVal,
          origin: existingFv?.origin && existingFv.origin !== 'UNAVAILABLE' ? existingFv.origin : 'MANUAL_ENTRY',
          manualOverride: false,
          templateVersion: report.o4TemplateVersion,
          computedAt: Date.now(),
        };

    const updatedValues: Record<string, O4FieldValue> = {
      ...report.fieldValues,
      [field.fieldCode]: nextFieldVal,
    };
    const recalculated = populateAndRecalculateO4Fields({
      sections: report.frozenSectionsSnapshot,
      existingValues: updatedValues,
      state,
      currentUser,
      locationId: report.locationId,
      reportingPeriodLabel: report.reportingPeriodLabel,
      onlyIfEmpty: true,
    });
    onSaveO4Report({ ...report, fieldValues: recalculated, updatedAt: Date.now() }, false);
  };

  const handleRevertO4FieldOverride = (report: O4Report, fieldCode: string) => {
    if (report.status === 'APPROVED' || report.status === 'ARCHIVED') return;
    const recalculated = clearO4ManualOverride({
      sections: report.frozenSectionsSnapshot,
      existingValues: report.fieldValues,
      fieldCode,
      state,
      currentUser,
      locationId: report.locationId,
      reportingPeriodLabel: report.reportingPeriodLabel,
    });
    onSaveO4Report({ ...report, fieldValues: recalculated, updatedAt: Date.now() }, false);
    setFeedback({ type: 'ok', text: `Reverted ${fieldCode} manual override back to authorized auto-calculation.` });
  };

  const handleRefreshO4AutoValues = (report: O4Report) => {
    if (report.status === 'APPROVED' || report.status === 'ARCHIVED') return;
    const recalculated = populateAndRecalculateO4Fields({
      sections: report.frozenSectionsSnapshot,
      existingValues: report.fieldValues,
      state,
      currentUser,
      locationId: report.locationId,
      reportingPeriodLabel: report.reportingPeriodLabel,
      onlyIfEmpty: false,
    });
    onSaveO4Report({ ...report, fieldValues: recalculated, updatedAt: Date.now() }, false);
    setFeedback({
      type: 'ok',
      text: 'Re-synced auto-retrieved and calculated fields from authorized modules (manual overrides preserved).',
    });
  };

  const handleTransitionO4Report = async (report: O4Report, nextStatus: ReportLifecycleStatus) => {
    const chk = canTransitionReportStatus(currentUser, report, nextStatus, state.locations, strictScope);
    if (!chk.allowed) {
      setFeedback({ type: 'err', text: chk.reason || 'Transition blocked.' });
      return;
    }
    if (nextStatus === 'RETURNED_FOR_CORRECTION' && o4ReviewComment.trim().length < 4) {
      setFeedback({ type: 'err', text: 'Enter a correction reason (min 4 chars) before returning an O4 report.' });
      return;
    }
    if (nextStatus === 'SUBMITTED') {
      const winCheck = checkReportingPeriodSubmissionWindow(state.reportingPeriods, report.reportingPeriodId, currentUser);
      if (!winCheck.allowed) {
        setFeedback({ type: 'err', text: winCheck.reason || 'Period is closed.' });
        return;
      }
    }
    const now = Date.now();
    const updated: O4Report = {
      ...report,
      status: nextStatus,
      returnReason: nextStatus === 'RETURNED_FOR_CORRECTION' ? o4ReviewComment.trim() : report.returnReason,
      signOffReviewedBy:
        nextStatus === 'VERIFIED' || nextStatus === 'UNDER_REVIEW' ? currentUser.name : report.signOffReviewedBy,
      signOffApprovedBy: nextStatus === 'APPROVED' ? currentUser.name : report.signOffApprovedBy,
      reviews:
        nextStatus === 'VERIFIED' || nextStatus === 'UNDER_REVIEW' || nextStatus === 'RETURNED_FOR_CORRECTION'
          ? [
              ...report.reviews,
              {
                id: `o4rev-${now}`,
                reviewerUserId: currentUser.id,
                reviewerName: currentUser.name,
                reviewerRole: currentUser.roleCode,
                decision:
                  nextStatus === 'VERIFIED'
                    ? 'VERIFIED'
                    : nextStatus === 'RETURNED_FOR_CORRECTION'
                      ? 'RETURNED'
                      : 'UNDER_REVIEW',
                comment: o4ReviewComment.trim() || `Marked ${nextStatus}`,
                reviewedAt: now,
              },
            ]
          : report.reviews,
      approvals:
        nextStatus === 'APPROVED'
          ? [
              ...report.approvals,
              {
                id: `o4app-${now}`,
                approverUserId: currentUser.id,
                approverName: currentUser.name,
                approverRole: currentUser.roleCode,
                decision: 'APPROVED',
                comment: o4ReviewComment.trim() || 'Approved official O4 report',
                approvedAt: now,
              },
            ]
          : report.approvals,
      updatedAt: now,
    };
    const res = await onSaveO4Report(updated, false);
    if (res && res.ok === false) {
      setFeedback({ type: 'err', text: res.error || 'Failed to save O4 status transition.' });
      return;
    }
    setO4ReviewComment('');
    setFeedback({ type: 'ok', text: `O4 Report ${report.o4ReportCode} transitioned to ${nextStatus}.` });
  };

  const handleCreateO4Revision = async (report: O4Report) => {
    if (!hasPlanningReportingPermission(currentUser, 'create_report')) {
      setFeedback({ type: 'err', text: 'Your role cannot branch O4 revisions.' });
      return;
    }
    const rev = createO4ReportRevisionDraft(
      report,
      currentUser,
      o4ReviewComment.trim() || 'Authorized post-approval O4 revision'
    );
    const res = await onSaveO4Report(rev, true);
    if (res && res.ok === false) {
      setFeedback({ type: 'err', text: res.error || 'Failed to create O4 revision draft.' });
      return;
    }
    setSelectedO4ReportId(rev.id);
    setO4ReviewComment('');
    setFeedback({ type: 'ok', text: `Created O4 revision draft ${rev.o4ReportCode} from ${report.o4ReportCode}.` });
  };

  const handleExportO4Excel = (report: O4Report) => {
    const fieldRows: Array<Array<string | number>> = [];
    for (const sec of report.frozenSectionsSnapshot) {
      for (const f of sec.fields) {
        const fv = report.fieldValues[f.fieldCode];
        const displayVal = Array.isArray(fv?.value)
          ? `${fv.value.length} item(s)`
          : fv?.value === null || fv?.value === undefined
            ? 'Unavailable / Not Recorded'
            : String(fv.value);
        fieldRows.push([
          sec.code,
          f.fieldCode,
          f.label,
          displayVal,
          f.unit || '',
          fv?.origin || 'UNAVAILABLE',
          fv?.manualOverride ? `Yes (${fv.overrideReason || 'Locked'})` : 'No',
          fv?.formulaUsed || '',
        ]);
      }
    }

    const repeatingSheets = report.frozenSectionsSnapshot
      .flatMap((s) => s.fields)
      .filter((f) => f.type === 'REPEATING_TABLE' && f.columns?.length)
      .map((f) => {
        const rowsVal = report.fieldValues[f.fieldCode]?.value;
        const arr = Array.isArray(rowsVal) ? (rowsVal as Array<Record<string, string | number>>) : [];
        return {
          name: f.fieldCode.slice(0, 28),
          headers: f.columns!.map((c) => c.label),
          rows: arr.map((r) => f.columns!.map((c) => r[c.colKey] ?? '')),
        };
      });

    const res = exportExcelWorkbook(
      `${report.o4ReportCode}-v${report.o4TemplateVersion}`,
      report.title,
      [
        ['O4 Report Code', report.o4ReportCode],
        ['O4 Template Version', `v${report.o4TemplateVersion}`],
        ['Confirmation Status', report.awaitingOfficialConfirmation ? 'Awaiting Official O4 Confirmation' : 'Official Verified'],
        ['Jurisdiction', locMap.get(report.locationId)?.name || report.locationId],
        ['Period', report.reportingPeriodLabel],
        ['Status', report.status],
      ],
      [
        {
          name: 'O4 Fields',
          headers: ['Section', 'Field Code', 'Label', 'Value', 'Unit', 'Origin', 'Manual Override', 'Formula'],
          rows: fieldRows,
        },
        ...repeatingSheets,
      ]
    );
    setFeedback({
      type: 'ok',
      text: res.method === 'ANDROID_SHARE' ? 'O4 Excel workbook dispatched to Android share sheet.' : `Downloaded ${report.o4ReportCode}.xls.`,
    });
  };

  const handlePrintO4Report = (report: O4Report) => {
    const html = generateInstitutionalPrintHtml({
      documentCode: report.o4ReportCode,
      title: report.title,
      subtitle: `${report.o4TemplateName} · Locked Template v${report.o4TemplateVersion}`,
      provisionalBanner: report.awaitingOfficialConfirmation
        ? 'PROVISIONAL O4 TEMPLATE NOTICE: Awaiting Official Bureau of Agriculture O4 Field-Code Specification Confirmation.'
        : undefined,
      metadata: [
        { label: 'Jurisdiction', value: locMap.get(report.locationId)?.name || report.locationId },
        { label: 'Reporting Period', value: report.reportingPeriodLabel },
        { label: 'Approval Status', value: report.status },
      ],
      sections: report.frozenSectionsSnapshot.map((sec) => ({
        heading: `${sec.code}: ${sec.title}`,
        paragraphs: [sec.description],
        tableHeaders: ['Field Code', 'Label', 'Value', 'Origin', 'Override'],
        tableRows: sec.fields.map((f) => {
          const fv = report.fieldValues[f.fieldCode];
          const val = Array.isArray(fv?.value)
            ? `${fv.value.length} row(s) / selection(s)`
            : fv?.value === null || fv?.value === undefined
              ? 'Unavailable / Not Recorded'
              : `${fv.value}${f.unit ? ` ${f.unit}` : ''}`;
          return [f.fieldCode, f.label, val, fv?.origin || 'UNAVAILABLE', fv?.manualOverride ? 'Manual Override' : 'Auto'];
        }),
      })),
      signatures: [
        { role: 'Prepared By', name: report.signOffPreparedBy || userMap.get(report.createdByUserId)?.name || report.createdByUserId },
        { role: 'Reviewed By', name: report.signOffReviewedBy || 'Pending Review' },
        { role: 'Approved By', name: report.signOffApprovedBy || 'Pending Approval' },
      ],
    });
    const mode = dispatchInstitutionalPrint(html, `${report.o4ReportCode}.html`);
    setFeedback({ type: 'ok', text: `O4 Printable Report ready (${mode}).` });
  };

  const handleTransitionStandardReport = async (report: Report, nextStatus: ReportLifecycleStatus) => {
    const chk = canTransitionReportStatus(currentUser, report, nextStatus, state.locations, strictScope);
    if (!chk.allowed) {
      setFeedback({ type: 'err', text: chk.reason || 'Transition blocked.' });
      return;
    }
    if (nextStatus === 'RETURNED_FOR_CORRECTION' && reviewComment.trim().length < 4) {
      setFeedback({ type: 'err', text: 'Enter a correction reason (min 4 chars) before returning a report.' });
      return;
    }
    const now = Date.now();
    const updated: Report = {
      ...report,
      status: nextStatus,
      approvedByUserId: nextStatus === 'APPROVED' ? currentUser.id : report.approvedByUserId,
      returnReason: nextStatus === 'RETURNED_FOR_CORRECTION' ? reviewComment.trim() : report.returnReason,
      reviews:
        nextStatus === 'VERIFIED' || nextStatus === 'UNDER_REVIEW' || nextStatus === 'RETURNED_FOR_CORRECTION'
          ? [
              ...report.reviews,
              {
                id: `rev-${now}`,
                reviewerUserId: currentUser.id,
                reviewerName: currentUser.name,
                reviewerRole: currentUser.roleCode,
                decision:
                  nextStatus === 'VERIFIED'
                    ? 'VERIFIED'
                    : nextStatus === 'RETURNED_FOR_CORRECTION'
                      ? 'RETURNED'
                      : 'UNDER_REVIEW',
                comment: reviewComment.trim() || `Marked ${nextStatus}`,
                reviewedAt: now,
              },
            ]
          : report.reviews,
      approvals:
        nextStatus === 'APPROVED'
          ? [
              ...report.approvals,
              {
                id: `app-${now}`,
                approverUserId: currentUser.id,
                approverName: currentUser.name,
                approverRole: currentUser.roleCode,
                decision: 'APPROVED',
                comment: reviewComment.trim() || 'Approved',
                approvedAt: now,
              },
            ]
          : report.approvals,
      auditEvents: [
        ...report.auditEvents,
        {
          id: `rae-${now}`,
          action: nextStatus,
          actorUserId: currentUser.id,
          actorName: currentUser.name,
          timestamp: now,
          detail: reviewComment.trim() || `Transitioned ${report.status} -> ${nextStatus}`,
        },
      ],
      updatedAt: now,
    };
    const res = await onSaveReport(updated, false);
    if (res && res.ok === false) {
      setFeedback({ type: 'err', text: res.error || 'Failed to save report status transition.' });
      return;
    }
    setReviewComment('');
    setFeedback({ type: 'ok', text: `Report ${report.reportCode} transitioned to ${nextStatus}.` });
  };

  return (
    <div className="space-y-5">
      {/* Header & Workspace Navigation */}
      <PageHeader
        className="no-print"
        eyebrow={t('reporting.eyebrow')}
        title={t('reporting.title')}
        subtitle={t('reporting.subtitle')}
        actions={
          <>
            {hasPlanningReportingPermission(currentUser, 'create_report') && (
              <Button
                variant="secondary"
                size="sm"
                icon={<FilePlus2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setSubTab('wizard');
                  setWizardStep(1);
                }}
              >
                {t('reporting.btn.new10Step')}
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              icon={<ClipboardCheck className="h-3.5 w-3.5" />}
              onClick={() => setSubTab('o4_workspace')}
            >
              {t('reporting.btn.o4Reports', { count: readableO4Reports.length })}
            </Button>
          </>
        }
      />

      <StandardTabs<ReportingSubTab>
        className="no-print"
        ariaLabel="Reporting workspace sections"
        variant="underline"
        activeTab={subTab}
        onChange={(id) => {
          setSubTab(id);
          setFeedback(null);
        }}
        tabs={[
          { id: 'dashboard', label: t('reporting.tab.dashboard') },
          { id: 'register', label: t('reporting.tab.register'), count: readableReports.length },
          { id: 'wizard', label: t('reporting.tab.wizard') },
          { id: 'periods', label: t('reporting.tab.periods'), count: state.reportingPeriods.length },
          { id: 'templates', label: t('reporting.tab.templates'), count: readableTemplates.length },
          { id: 'o4_workspace', label: t('reporting.tab.o4_workspace'), count: readableO4Reports.length },
          { id: 'o4_builder', label: t('reporting.tab.o4_builder'), count: state.o4Templates.length },
          { id: 'analytics_8', label: t('reporting.tab.analytics_8') },
        ]}
      />

      {feedback && (
        <InlineAlert
          className="no-print"
          tone={feedback.type === 'err' ? 'danger' : 'success'}
          action={
            <Button variant="ghost" size="sm" onClick={() => setFeedback(null)}>
              {t('common.dismiss')}
            </Button>
          }
        >
          {feedback.text}
        </InlineAlert>
      )}

      {/* ================= 6.1 REPORTING DASHBOARD ================= */}
      {subTab === 'dashboard' && (
        <div className="space-y-5">
          {/* Multi-Filter Bar */}
          <Card padding="sm" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
            <StandardSelect
              aria-label="Dashboard Period"
              value={dashPeriodFilter}
              onChange={(e) => setDashPeriodFilter(e.target.value)}
            >
              <option value="ALL">All Periods</option>
              {state.reportingPeriods.map((p) => (
                <option key={p.id} value={p.id}>{p.periodCode} · {p.label}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Dashboard Department"
              value={dashDeptFilter}
              onChange={(e) => setDashDeptFilter(e.target.value)}
            >
              <option value="ALL">All Departments (D01–D18)</option>
              {APPROVED_DEPARTMENTS_18.map((d) => (
                <option key={d.code} value={d.code}>{d.code} · {d.name}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Dashboard Category"
              value={dashCategoryFilter}
              onChange={(e) => setDashCategoryFilter(e.target.value)}
            >
              <option value="ALL">All Categories (A–F)</option>
              {(Object.keys(CATEGORY_LABELS) as ReportTemplateCategory[]).map((k) => (
                <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Dashboard Jurisdiction"
              value={dashLocFilter}
              onChange={(e) => setDashLocFilter(e.target.value)}
            >
              <option value="ALL">All Jurisdictions</option>
              {state.locations
                .filter((l) => isWithinUserScope(currentUser, l.id, state.locations, strictScope))
                .map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Dashboard Status"
              value={dashStatusFilter}
              onChange={(e) => setDashStatusFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              {['DRAFT', 'INCOMPLETE_DRAFT', 'VALIDATED', 'SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'APPROVED', 'RETURNED_FOR_CORRECTION', 'ARCHIVED'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Dashboard Author"
              value={dashAuthorFilter}
              onChange={(e) => setDashAuthorFilter(e.target.value)}
            >
              <option value="ALL">All Authors</option>
              {state.users.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </StandardSelect>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <MetricCard
              label="Total Reports"
              value={dashboardMetrics.total}
              detail="Click to drill-down"
              tone="navy"
              onClick={() => {
                setRStatusFilter('ALL');
                setSubTab('register');
              }}
            />
            <MetricCard
              label="Submitted / Review"
              value={dashboardMetrics.submitted}
              detail={`Draft ${dashboardMetrics.draft} · Incomplete ${dashboardMetrics.incomplete}`}
              tone="warning"
              onClick={() => {
                setRStatusFilter('SUBMITTED');
                setSubTab('register');
              }}
            />
            <MetricCard
              label="Approved & Verified"
              value={dashboardMetrics.approved + dashboardMetrics.verified}
              detail={`Returned ${dashboardMetrics.returned}`}
              tone="green"
              onClick={() => {
                setRStatusFilter('APPROVED');
                setSubTab('register');
              }}
            />
            <MetricCard
              label="Missing Reports"
              value={dashboardReconciliation.missingReportsCount}
              detail={`Open periods ${dashboardMetrics.openPeriods} · Overdue ${dashboardMetrics.overduePeriods}`}
              tone={dashboardReconciliation.missingReportsCount > 0 ? 'warning' : 'green'}
            />
            <MetricCard
              label="Data Quality Score"
              value={dashboardReconciliation.meanDataQualityScore !== null ? `${dashboardReconciliation.meanDataQualityScore}/100` : 'N/A'}
              detail={`Evidence ${dashboardReconciliation.evidenceSummary.completenessPct ?? 0}% · Blocked ${dashboardReconciliation.blockedQualityReportsCount}`}
            />
            <MetricCard
              label="O4 Reports"
              value={dashboardMetrics.o4Total}
              detail={`Approved ${dashboardMetrics.o4Approved} · On-Time ${dashboardMetrics.onTimeRate ?? 0}%`}
              tone="warning"
              onClick={() => setSubTab('o4_workspace')}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="space-y-3">
              <SectionHeader
                title="Reports & Templates by Category (A–F)"
                actions={<BarChart3 className="h-4 w-4 text-[#15803D]" aria-hidden="true" />}
              />
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="Reports" fill="#0F2942" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Templates" fill="#15803D" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="space-y-3 text-xs">
              <SectionHeader
                title={`Missing-Reports Alerts (${dashboardReconciliation.missingReportsCount}) & Period Deadlines`}
                actions={
                  <Button variant="outline" size="sm" onClick={() => setSubTab('wizard')}>
                    Launch Wizard →
                  </Button>
                }
              />
              {dashboardReconciliation.missingReports.length > 0 && (
                <InlineAlert tone="warning" title="Missing Period Submissions for Planned Departments">
                  <ul className="list-disc pl-4 space-y-0.5 mt-1">
                    {dashboardReconciliation.missingReports.slice(0, 6).map((m, idx) => (
                      <li key={`${m.reportingPeriodId}-${m.departmentCode}-${idx}`}>
                        <strong>{m.departmentCode}</strong> ({m.periodCode}): {m.reason}
                      </li>
                    ))}
                  </ul>
                </InlineAlert>
              )}
              <div className="divide-y divide-slate-100">
                {state.reportingPeriods.map((rp) => (
                  <div key={rp.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F2942]">{rp.periodCode} · {rp.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {rp.frequency} · {rp.ethiopianFiscalYear} · Deadline <span className="font-mono">{rp.submissionDeadline}</span>
                      </div>
                    </div>
                    <StatusBadge status={rp.status} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ================= 6.2 REPORT REGISTER ================= */}
      {subTab === 'register' && (
        <div className="space-y-5">
          <FilterToolbar
            searchValue={rSearch}
            onSearchChange={setRSearch}
            searchPlaceholder="Search report code, title, or department..."
            actions={
              <Button
                variant="outline"
                size="sm"
                icon={<Download className="h-3.5 w-3.5" />}
                onClick={() => {
                  const csv = toCsvString(
                    ['Report Code', 'Title', 'Category', 'Department', 'Period', 'Location', 'Author', 'Status', 'Updated At'],
                    filteredReports.map((r) => [
                      r.reportCode,
                      r.title,
                      r.category,
                      r.department,
                      r.reportingPeriodLabel,
                      locMap.get(r.locationId)?.name || r.locationId,
                      userMap.get(r.createdByUserId)?.name || r.createdByUserId,
                      r.status,
                      new Date(r.updatedAt).toISOString(),
                    ])
                  );
                  triggerFileDownload('bqqu-report-register.csv', csv, 'text/csv;charset=utf-8');
                  setFeedback({ type: 'ok', text: `Exported ${filteredReports.length} report(s) to CSV.` });
                }}
              >
                Export CSV
              </Button>
            }
          >
            <StandardSelect
              aria-label="Filter by category"
              value={rCategoryFilter}
              onChange={(e) => setRCategoryFilter(e.target.value)}
              className="w-auto min-w-[160px]"
            >
              <option value="ALL">All Categories (A–F)</option>
              {(Object.keys(CATEGORY_LABELS) as ReportTemplateCategory[]).map((k) => (
                <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Filter by department"
              value={rDeptFilter}
              onChange={(e) => setRDeptFilter(e.target.value)}
              className="w-auto min-w-[150px]"
            >
              <option value="ALL">All Depts</option>
              {APPROVED_DEPARTMENTS_18.map((d) => (
                <option key={d.code} value={d.code}>{d.code} · {d.name}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Filter by reporting period"
              value={rPeriodFilter}
              onChange={(e) => setRPeriodFilter(e.target.value)}
              className="w-auto min-w-[130px]"
            >
              <option value="ALL">All Periods</option>
              {Array.from(new Set(readableReports.map((r) => r.reportingPeriodLabel))).map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Filter by jurisdiction"
              value={rLocFilter}
              onChange={(e) => setRLocFilter(e.target.value)}
              className="w-auto min-w-[150px]"
            >
              <option value="ALL">All Locations</option>
              {state.locations
                .filter((l) => isWithinUserScope(currentUser, l.id, state.locations, strictScope))
                .map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Filter by author"
              value={rAuthorFilter}
              onChange={(e) => setRAuthorFilter(e.target.value)}
              className="w-auto min-w-[140px]"
            >
              <option value="ALL">All Authors</option>
              {state.users.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </StandardSelect>
            <StandardSelect
              aria-label="Filter by report status"
              value={rStatusFilter}
              onChange={(e) => setRStatusFilter(e.target.value)}
              className="w-auto min-w-[140px]"
            >
              <option value="ALL">All Statuses</option>
              {['DRAFT', 'INCOMPLETE_DRAFT', 'VALIDATED', 'SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'APPROVED', 'RETURNED_FOR_CORRECTION', 'ARCHIVED'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </StandardSelect>
          </FilterToolbar>

          <DataTableContainer
            title="Institutional Report Register"
            subtitle={`${filteredReports.length} report(s) matching current filters`}
          >
            {filteredReports.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No reports match active filters"
                  description="Clear filters or launch the 10-step Report Wizard to prepare a new institutional report."
                />
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Code</th>
                    <th className="px-4 py-2.5 font-semibold">Title &amp; Template</th>
                    <th className="px-4 py-2.5 font-semibold">Period</th>
                    <th className="px-4 py-2.5 font-semibold">Location</th>
                    <th className="px-4 py-2.5 font-semibold">Author</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReports.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedReportId(r.id)}
                      className={`cursor-pointer hover:bg-slate-50 ${selectedReport?.id === r.id ? 'bg-slate-50' : ''}`}
                    >
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#15803D]">
                        {r.reportCode}
                        {r.revisionNumber && r.revisionNumber > 1 ? ` (R${r.revisionNumber})` : ''}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#0F2942]">{r.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.templateCode} v{r.templateVersion} · {r.departmentCode || r.department} · {r.confidentiality}
                          {r.isIncompleteSubmission ? ' · Incomplete Submission' : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono">{r.reportingPeriodLabel}</td>
                      <td className="px-4 py-2.5">{locMap.get(r.locationId)?.name || r.locationId}</td>
                      <td className="px-4 py-2.5">{userMap.get(r.createdByUserId)?.name || r.createdByUserId}</td>
                      <td className="px-4 py-2.5 text-right">
                        <StatusBadge status={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </DataTableContainer>

          {selectedReport && (
            <Card className="space-y-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[#15803D]">
                      {selectedReport.reportCode} · {selectedReport.templateCode} v{selectedReport.templateVersion} · {selectedReport.reportingPeriodLabel}
                    </span>
                    <StatusBadge status={selectedReport.status} />
                  </div>
                  <h2 className="mt-1 text-base font-bold text-[#0F2942]">{selectedReport.title}</h2>
                  <div className="text-slate-500">
                    {locMap.get(selectedReport.locationId)?.name || selectedReport.locationId} · {selectedReport.department}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />}
                    onClick={() => {
                      const res = exportExcelWorkbook(
                        selectedReport.reportCode,
                        selectedReport.title,
                        [
                          ['Report Code', selectedReport.reportCode],
                          ['Period', selectedReport.reportingPeriodLabel],
                          ['Status', selectedReport.status],
                        ],
                        [
                          {
                            name: 'Report Summary',
                            headers: ['Section', 'Content'],
                            rows: [
                              ['Executive Summary', selectedReport.executiveSummary],
                              ['Key Findings', selectedReport.keyFindings],
                              ['Challenges', selectedReport.challengesAndBottlenecks],
                              ['Recommendations', selectedReport.recommendations],
                              ...Object.entries(selectedReport.sectionResponses).map(([k, v]) => [k, v]),
                            ],
                          },
                        ]
                      );
                      setFeedback({ type: 'ok', text: `Exported Excel (${res.method}).` });
                    }}
                  >
                    Excel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Printer className="h-3.5 w-3.5" />}
                    onClick={() => {
                      const html = generateInstitutionalPrintHtml({
                        documentCode: selectedReport.reportCode,
                        title: selectedReport.title,
                        subtitle: `${selectedReport.templateCode} v${selectedReport.templateVersion}`,
                        metadata: [
                          { label: 'Jurisdiction', value: locMap.get(selectedReport.locationId)?.name || selectedReport.locationId },
                          { label: 'Period', value: selectedReport.reportingPeriodLabel },
                          { label: 'Status', value: selectedReport.status },
                        ],
                        sections: [
                          { heading: 'Executive Summary', paragraphs: [selectedReport.executiveSummary] },
                          { heading: 'Key Findings', paragraphs: [selectedReport.keyFindings || '—'] },
                          { heading: 'Challenges & Bottlenecks', paragraphs: [selectedReport.challengesAndBottlenecks || '—'] },
                          { heading: 'Recommendations', paragraphs: [selectedReport.recommendations || '—'] },
                        ],
                        signatures: [
                          { role: 'Prepared By', name: userMap.get(selectedReport.createdByUserId)?.name || selectedReport.createdByUserId },
                          { role: 'Reviewed By', name: selectedReport.reviews[0]?.reviewerName || 'Pending' },
                          { role: 'Approved By', name: selectedReport.approvals[0]?.approverName || 'Pending' },
                        ],
                      });
                      const mode = dispatchInstitutionalPrint(html, `${selectedReport.reportCode}.html`);
                      setFeedback({ type: 'ok', text: `Report print dispatched (${mode}).` });
                    }}
                  >
                    Print / PDF
                  </Button>
                </div>
              </div>

              {selectedReport.dataSummarySnapshot.missingDataWarnings.length > 0 && (
                <InlineAlert tone="warning" title="Data Availability Notices">
                  <ul className="list-disc pl-5 mt-1 space-y-0.5">
                    {selectedReport.dataSummarySnapshot.missingDataWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </InlineAlert>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Card subtle padding="sm">
                  <div className="font-bold text-[#0F2942]">Executive Summary</div>
                  <p className="mt-1 text-slate-700">{selectedReport.executiveSummary || '—'}</p>
                </Card>
                <Card subtle padding="sm">
                  <div className="font-bold text-[#0F2942]">Recommendations &amp; Follow-Up</div>
                  <p className="mt-1 text-slate-700">{selectedReport.recommendations || '—'}</p>
                </Card>
              </div>

              {selectedReport.attachments.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-[#0F2942]">Attachments ({selectedReport.attachments.length})</div>
                  <div className="flex flex-wrap gap-2">
                    {selectedReport.attachments.map((att) => (
                      <Button
                        key={att.id}
                        variant="outline"
                        size="sm"
                        icon={<Paperclip className="h-3 w-3" />}
                        onClick={async () => {
                          const url = await loadAttachmentBlob(att.id, att.checksum);
                          if (url) {
                            triggerBinaryDownload(att.fileName, url, att.mimeType);
                          }
                        }}
                      >
                        {att.fileName}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Controlled Documents & Revision History */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 border-t border-slate-100 pt-3">
                <Card subtle padding="sm" className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F2942] inline-flex items-center gap-1.5">
                      <Link2 className="h-3.5 w-3.5 text-[#15803D]" /> Linked Controlled Documents ({selectedReport.linkedDocumentIds?.length || 0})
                    </span>
                  </div>
                  {(selectedReport.linkedDocumentIds || []).length === 0 ? (
                    <div className="text-[11px] text-slate-500">No controlled documents linked yet.</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedReport.linkedDocumentIds || []).map((docId) => {
                        const doc = readableDocuments.find((d) => d.id === docId);
                        return (
                          <span key={docId} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px]">
                            {doc ? `${doc.docCode} (v${doc.currentVersion})` : docId}
                            {selectedReport.status !== 'APPROVED' && selectedReport.status !== 'ARCHIVED' && (
                              <button
                                type="button"
                                className="text-red-600 hover:underline ml-1 cursor-pointer"
                                onClick={async () => {
                                  const nextIds = (selectedReport.linkedDocumentIds || []).filter((id) => id !== docId);
                                  await onSaveReport({ ...selectedReport, linkedDocumentIds: nextIds, updatedAt: Date.now() }, false);
                                }}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {selectedReport.status !== 'APPROVED' && selectedReport.status !== 'ARCHIVED' && (
                    <StandardSelect
                      aria-label="Link controlled document"
                      value=""
                      onChange={async (e) => {
                        const docId = e.target.value;
                        if (!docId) return;
                        const current = selectedReport.linkedDocumentIds || [];
                        if (current.includes(docId)) return;
                        const res = await onSaveReport(
                          { ...selectedReport, linkedDocumentIds: [...current, docId], updatedAt: Date.now() },
                          false
                        );
                        if (res && res.ok === false) {
                          setFeedback({ type: 'err', text: res.error || 'Failed to link document.' });
                        } else {
                          setFeedback({ type: 'ok', text: 'Linked controlled document to institutional report.' });
                        }
                      }}
                    >
                      <option value="">+ Link a Controlled Document...</option>
                      {readableDocuments
                        .filter((d) => !(selectedReport.linkedDocumentIds || []).includes(d.id))
                        .map((d) => (
                          <option key={d.id} value={d.id}>{d.docCode} — {d.title} ({d.status})</option>
                        ))}
                    </StandardSelect>
                  )}
                </Card>

                <Card subtle padding="sm" className="space-y-2">
                  <div className="font-bold text-[#0F2942] inline-flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-[#0F2942]" /> Revision Lineage ({selectedReportRevisionChain.length}) &amp; Audit Events
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedReportRevisionChain.map((rev) => (
                      <button
                        key={rev.id}
                        type="button"
                        onClick={() => setSelectedReportId(rev.id)}
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                          rev.id === selectedReport.id
                            ? 'border-[#0F2942] bg-[#0F2942] text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {rev.reportCode} ({rev.status})
                      </button>
                    ))}
                  </div>
                  <div className="max-h-24 overflow-y-auto divide-y divide-slate-200 text-[11px] text-slate-600">
                    {(selectedReport.auditEvents || []).slice(-5).reverse().map((ev) => (
                      <div key={ev.id} className="py-1 flex justify-between gap-2">
                        <span><strong>{ev.action}</strong> · {ev.detail}</span>
                        <span className="font-mono shrink-0">{ev.actorName}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>

              {/* Workflow Action Bar */}
              <div className="border-t border-slate-200 pt-3 space-y-2.5">
                <StandardInput
                  aria-label="Review, approval, or return comment"
                  type="text"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Review / approval / return / revision justification..."
                />
                <div className="flex flex-wrap gap-2">
                  {(selectedReport.status === 'DRAFT' || selectedReport.status === 'INCOMPLETE_DRAFT' || selectedReport.status === 'VALIDATED' || selectedReport.status === 'RETURNED_FOR_CORRECTION') && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleTransitionStandardReport(selectedReport, 'SUBMITTED')}
                    >
                      Submit for Review
                    </Button>
                  )}
                  {selectedReport.status === 'SUBMITTED' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleTransitionStandardReport(selectedReport, 'UNDER_REVIEW')}
                    >
                      Start Review
                    </Button>
                  )}
                  {(selectedReport.status === 'SUBMITTED' || selectedReport.status === 'UNDER_REVIEW') && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleTransitionStandardReport(selectedReport, 'VERIFIED')}
                    >
                      Verify Report
                    </Button>
                  )}
                  {(selectedReport.status === 'VERIFIED' || selectedReport.status === 'UNDER_REVIEW') && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTransitionStandardReport(selectedReport, 'APPROVED')}
                    >
                      Approve Official Report
                    </Button>
                  )}
                  {(selectedReport.status === 'SUBMITTED' || selectedReport.status === 'UNDER_REVIEW' || selectedReport.status === 'VERIFIED') && (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => handleTransitionStandardReport(selectedReport, 'RETURNED_FOR_CORRECTION')}
                    >
                      Return for Correction
                    </Button>
                  )}
                  {selectedReport.status === 'APPROVED' && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Archive className="h-3.5 w-3.5" />}
                      onClick={() => handleTransitionStandardReport(selectedReport, 'ARCHIVED')}
                    >
                      Archive Report
                    </Button>
                  )}
                  {(selectedReport.status === 'APPROVED' || selectedReport.status === 'ARCHIVED') &&
                    hasPlanningReportingPermission(currentUser, 'create_report') && (
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<GitBranch className="h-3.5 w-3.5" />}
                        onClick={async () => {
                          const rev = createInstitutionalReportRevisionDraft(
                            selectedReport,
                            currentUser,
                            reviewComment.trim() || 'Authorized post-approval revision'
                          );
                          const res = await onSaveReport(rev, true);
                          if (res && res.ok === false) {
                            setFeedback({ type: 'err', text: res.error || 'Failed to create revision draft.' });
                            return;
                          }
                          setSelectedReportId(rev.id);
                          setReviewComment('');
                          setFeedback({ type: 'ok', text: `Created revision draft ${rev.reportCode} (Rev ${rev.revisionNumber}).` });
                        }}
                      >
                        Create Revision Draft
                      </Button>
                    )}
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ================= 6.3 10-STEP REPORT CREATION WIZARD ================= */}
      {subTab === 'wizard' && (
        <Card className="space-y-5 text-xs">
          {savedWizDraftAvailable && (
            <InlineAlert
              tone="info"
              title="Saved Local Reporting Wizard Draft Detected"
              action={
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" onClick={handleRestoreWizardDraft}>
                    Restore Draft
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleDiscardWizardDraft}>
                    Discard
                  </Button>
                </div>
              }
            >
              An incomplete offline wizard draft is stored on this device. Restore it or discard to start clean.
            </InlineAlert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <SectionHeader
              title="10-Step Institutional Report Creation Wizard"
              subtitle={`Step ${wizardStep} of 10 · Auto-saved offline draft & field completeness validation (${wizCompleteness.completionPct}%)`}
            />
            <div className="flex flex-wrap gap-1">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setWizardStep(s)}
                  className={`h-8 w-8 rounded-lg font-mono font-bold cursor-pointer ${
                    wizardStep === s ? 'bg-[#0F2942] text-white' : wizardStep > s ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {wizardStep === 1 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 1: Select Standardized Report Template (Categories A–F)</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {readableTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setWizTplId(tpl.id)}
                    className={`rounded-xl border p-3.5 text-left cursor-pointer transition-colors ${wizTplId === tpl.id ? 'border-[#0F2942] bg-slate-50' : 'border-slate-200 hover:border-slate-300'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#15803D]">{tpl.templateCode} · v{tpl.currentVersion}</span>
                      <StatusBadge status={tpl.confidentiality} />
                    </div>
                    <div className="font-bold text-[#0F2942] mt-1">{tpl.name}</div>
                    <div className="text-slate-500 mt-0.5">{tpl.description}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 2: Select Reporting Period &amp; Report Code</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <FormField label="Reporting Period">
                  <StandardSelect value={wizPeriodId} onChange={(e) => setWizPeriodId(e.target.value)}>
                    {state.reportingPeriods.map((p) => (
                      <option key={p.id} value={p.id}>{p.periodCode} — {p.label} ({p.status})</option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Report Code">
                  <StandardInput type="text" placeholder="Auto if blank" value={wizCode} onChange={(e) => setWizCode(e.target.value)} />
                </FormField>
                <FormField label="Report Title" required>
                  <StandardInput type="text" placeholder="Report Title *" value={wizTitle} onChange={(e) => setWizTitle(e.target.value)} />
                </FormField>
              </div>
              {selectedWizPeriod && (selectedWizPeriod.status === 'CLOSED' || selectedWizPeriod.status === 'ARCHIVED') && (
                <InlineAlert tone="warning" title={`Closed Reporting Period (${selectedWizPeriod.status})`}>
                  <div className="space-y-2 mt-1">
                    <p>This period is locked for standard submissions. An authorized System Administrator may document a reopening override justification (min 5 chars).</p>
                    {(currentUser.roleCode === 'ADMIN' || roleProfile.canManageConfig) && (
                      <StandardInput
                        type="text"
                        value={wizPeriodOverrideReason}
                        onChange={(e) => setWizPeriodOverrideReason(e.target.value)}
                        placeholder="Admin reopening override justification..."
                      />
                    )}
                  </div>
                </InlineAlert>
              )}
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 3: Select Administrative Jurisdiction &amp; Department</div>
              <CascadingLocationSelector locations={state.locations} value={wizLocId} onChange={(sel) => setWizLocId(sel.effectiveLocationId)} compact />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Official Department (D01–D18)">
                  <StandardSelect
                    value={wizDeptCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setWizDeptCode(code);
                      const deptObj = APPROVED_DEPARTMENTS_18.find((d) => d.code === code);
                      if (deptObj) setWizDept(deptObj.name);
                    }}
                  >
                    {APPROVED_DEPARTMENTS_18.map((d) => (
                      <option key={d.code} value={d.code}>{d.code} · {d.name}</option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Department / Work Process Label">
                  <StandardInput type="text" value={wizDept} onChange={(e) => setWizDept(e.target.value)} placeholder="Department" />
                </FormField>
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div className="space-y-2">
              <div className="font-bold text-[#0F2942]">Step 4: Auto-Linked Plans &amp; Corrective Actions in Jurisdiction</div>
              <div>Linked Annual Plans: <strong>{wizDataSnapshot.linkedPlanIds.length}</strong></div>
              <div>Linked Corrective Actions: <strong>{wizDataSnapshot.linkedCorrectiveActionIds.length}</strong></div>
            </div>
          )}

          {wizardStep === 5 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 5: Reconciled Offline Data Snapshot (Permission-Scoped)</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MetricCard label="Authorized Records" value={wizDataSnapshot.recordsCount} />
                <MetricCard label="Verified Records" value={wizDataSnapshot.verifiedRecordsCount} tone="green" />
                <MetricCard label="Indicators" value={wizDataSnapshot.indicatorsCount} />
                <MetricCard
                  label="Expenditure"
                  value={wizDataSnapshot.totalActualEtb !== null ? `${wizDataSnapshot.totalActualEtb.toLocaleString()} ETB` : 'Unavailable'}
                />
              </div>
              {wizDataSnapshot.missingDataWarnings.map((w, i) => (
                <InlineAlert key={i} tone="warning">{w}</InlineAlert>
              ))}
            </div>
          )}

          {wizardStep === 6 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 6: Template Sections Narrative</div>
              {(selectedWizTpl?.versions[selectedWizTpl.versions.length - 1]?.sections || []).map((sec) => (
                <FormField key={sec.id} label={sec.title}>
                  <StandardTextarea
                    rows={2}
                    value={wizSectionResponses[sec.id] || ''}
                    onChange={(e) => setWizSectionResponses((p) => ({ ...p, [sec.id]: e.target.value }))}
                    placeholder={sec.description}
                  />
                </FormField>
              ))}
            </div>
          )}

          {wizardStep === 7 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 7: Executive Summary, Findings, Challenges &amp; Recommendations</div>
              <FormField label="Executive Summary" required>
                <StandardTextarea rows={2} placeholder="Executive Summary *" value={wizExecSummary} onChange={(e) => setWizExecSummary(e.target.value)} />
              </FormField>
              <FormField label="Key Findings">
                <StandardTextarea rows={2} placeholder="Key Findings" value={wizFindings} onChange={(e) => setWizFindings(e.target.value)} />
              </FormField>
              <FormField label="Challenges & Bottlenecks">
                <StandardTextarea rows={2} placeholder="Challenges & Bottlenecks" value={wizChallenges} onChange={(e) => setWizChallenges(e.target.value)} />
              </FormField>
              <FormField label="Recommendations" required>
                <StandardTextarea rows={2} placeholder="Recommendations *" value={wizRecommendations} onChange={(e) => setWizRecommendations(e.target.value)} />
              </FormField>
            </div>
          )}

          {wizardStep === 8 && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="font-bold text-[#0F2942]">Step 8: Supporting Offline Attachments &amp; Linked Controlled Documents</div>
                <input
                  type="file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleWizardAttachmentUpload(file);
                  }}
                  className="block text-xs"
                />
                <div>Attached Files: {wizAttachments.map((a) => a.fileName).join(', ') || 'None'}</div>
              </div>
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <div className="font-semibold text-[#0F2942]">Link Controlled Documents ({wizLinkedDocIds.length})</div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-40 overflow-y-auto">
                  {readableDocuments.map((doc) => (
                    <label key={doc.id} className="flex items-center gap-2 rounded border border-slate-200 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={wizLinkedDocIds.includes(doc.id)}
                        onChange={(e) => {
                          setWizLinkedDocIds((prev) =>
                            e.target.checked ? [...prev, doc.id] : prev.filter((id) => id !== doc.id)
                          );
                        }}
                      />
                      <span className="truncate font-mono">{doc.docCode}</span>
                      <span className="truncate text-slate-600">{doc.title}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {wizardStep === 9 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">
                Step 9: Field-Level Completeness &amp; Validation Matrix ({wizCompleteness.completionPct}%)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {wizCompleteness.items.map((item) => (
                  <Card key={item.key} subtle padding="sm" className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#0F2942]">{item.label}</div>
                      <div className="text-[11px] text-slate-600">{item.detail}</div>
                    </div>
                    <StatusBadge status={item.status} size="sm" />
                  </Card>
                ))}
              </div>
              {wizCompleteness.blockingErrors.length > 0 && (
                <InlineAlert tone="danger" title="Blocking Validation Issues">
                  {wizCompleteness.blockingErrors.join(' ')}
                </InlineAlert>
              )}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={wizAllowIncomplete}
                  onChange={(e) => setWizAllowIncomplete(e.target.checked)}
                />
                <span>Mark as Incomplete Report / Draft (allowed if selected period permits incomplete submission)</span>
              </label>
            </div>
          )}

          {wizardStep === 10 && (
            <div className="space-y-3">
              <div className="font-bold text-[#0F2942]">Step 10: Save Draft, Validate, or Submit Report</div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => handleWizardSave('DRAFT')}>
                  Save Complete Draft
                </Button>
                <Button variant="outline" size="sm" onClick={() => handleWizardSave('INCOMPLETE_DRAFT')}>
                  Save Incomplete Draft
                </Button>
                <Button variant="primary" size="sm" onClick={() => handleWizardSave('VALIDATED')}>
                  Save as Validated
                </Button>
                <Button variant="secondary" size="sm" onClick={() => handleWizardSave('SUBMITTED')}>
                  Submit Report
                </Button>
              </div>
            </div>
          )}

          <div className="flex justify-between border-t border-slate-200 pt-3">
            <Button
              variant="outline"
              size="sm"
              disabled={wizardStep <= 1}
              onClick={() => setWizardStep((s) => Math.max(1, s - 1))}
            >
              ← Previous
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={wizardStep >= 10}
              onClick={() => setWizardStep((s) => Math.min(10, s + 1))}
            >
              Next Step →
            </Button>
          </div>
        </Card>
      )}

      {/* ================= 6.4 REPORTING PERIODS ================= */}
      {subTab === 'periods' && (
        <div className="space-y-4 text-xs">
          <Card className="space-y-4">
            <SectionHeader
              title="Reporting Period & Ethiopian / Gregorian Calendar Management"
              subtitle="Supports Daily, Weekly, Monthly, Quarterly, Semi-Annual, Annual & Ad-Hoc schedules with date & deadline validation."
              actions={
                hasPlanningReportingPermission(currentUser, 'manage_report_templates') && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setEditingPeriodId(null);
                      setPeriodDraft({
                        id: `rp-${Date.now()}`,
                        periodCode: '',
                        label: '',
                        frequency: 'MONTHLY',
                        gregorianYear: '2026',
                        ethiopianFiscalYear: 'EFY 2019',
                        startDate: '2026-12-01',
                        endDate: '2026-12-31',
                        submissionDeadline: '2027-01-05',
                        approvalDeadline: '2027-01-12',
                        status: 'OPEN',
                        allowIncompleteSubmission: true,
                        responsibleUnit: 'Zone & Woreda Planning Desks',
                      });
                      setShowPeriodForm((v) => !v);
                    }}
                  >
                    Add Reporting Period
                  </Button>
                )
              }
            />

            {showPeriodForm && (
              <Card subtle padding="sm" className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <FormField label="Period Code" required>
                  <StandardInput
                    type="text"
                    placeholder="e.g. 2026-12"
                    value={periodDraft.periodCode}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, periodCode: e.target.value })}
                  />
                </FormField>
                <FormField label="Period Label" required className="sm:col-span-2">
                  <StandardInput
                    type="text"
                    placeholder="e.g. Tahsas 2019 / Dec 2026"
                    value={periodDraft.label}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, label: e.target.value })}
                  />
                </FormField>
                <FormField label="Frequency">
                  <StandardSelect
                    value={periodDraft.frequency}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, frequency: e.target.value as ReportingFrequency })}
                  >
                    {['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'ADHOC'].map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Gregorian Year">
                  <StandardInput
                    type="text"
                    value={periodDraft.gregorianYear}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, gregorianYear: e.target.value })}
                  />
                </FormField>
                <FormField label="Ethiopian Fiscal Year">
                  <StandardInput
                    type="text"
                    value={periodDraft.ethiopianFiscalYear}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, ethiopianFiscalYear: e.target.value })}
                  />
                </FormField>
                <FormField label="Start Date">
                  <StandardInput
                    type="date"
                    value={periodDraft.startDate}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, startDate: e.target.value })}
                  />
                </FormField>
                <FormField label="End Date">
                  <StandardInput
                    type="date"
                    value={periodDraft.endDate}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, endDate: e.target.value })}
                  />
                </FormField>
                <FormField label="Submission Deadline">
                  <StandardInput
                    type="date"
                    value={periodDraft.submissionDeadline}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, submissionDeadline: e.target.value })}
                  />
                </FormField>
                <FormField label="Approval Deadline">
                  <StandardInput
                    type="date"
                    value={periodDraft.approvalDeadline}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, approvalDeadline: e.target.value })}
                  />
                </FormField>
                <FormField label="Period Status">
                  <StandardSelect
                    value={periodDraft.status}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, status: e.target.value as ReportingPeriod['status'] })}
                  >
                    {(['UPCOMING', 'OPEN', 'GRACE_PERIOD', 'CLOSED', 'ARCHIVED'] as const).map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </StandardSelect>
                </FormField>
                <FormField label="Responsible Unit">
                  <StandardInput
                    type="text"
                    value={periodDraft.responsibleUnit}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, responsibleUnit: e.target.value })}
                  />
                </FormField>
                <label className="flex items-center gap-2 sm:col-span-4">
                  <input
                    type="checkbox"
                    checked={periodDraft.allowIncompleteSubmission}
                    onChange={(e) => setPeriodDraft({ ...periodDraft, allowIncompleteSubmission: e.target.checked })}
                  />
                  <span>Allow Incomplete Submission during open / grace windows</span>
                </label>
                <div className="sm:col-span-4 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowPeriodForm(false);
                      setEditingPeriodId(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const val = validateReportingPeriodDates(
                        periodDraft,
                        state.reportingPeriods,
                        editingPeriodId || undefined
                      );
                      if (!val.valid) {
                        setFeedback({ type: 'err', text: val.errors.join(' ') });
                        return;
                      }
                      const isNew = !editingPeriodId;
                      const payload: ReportingPeriod = {
                        ...periodDraft,
                        id: editingPeriodId || `rp-${Date.now()}`,
                        periodCode: periodDraft.periodCode.trim(),
                        label: periodDraft.label.trim(),
                      };
                      const res = await onSaveReportingPeriod(payload, isNew);
                      if (res && res.ok === false) {
                        setFeedback({ type: 'err', text: res.error || 'Failed to save reporting period.' });
                        return;
                      }
                      setShowPeriodForm(false);
                      setEditingPeriodId(null);
                      setFeedback({
                        type: 'ok',
                        text: `${isNew ? 'Added' : 'Updated'} reporting period ${payload.periodCode}.`,
                      });
                    }}
                  >
                    {editingPeriodId ? 'Update Period' : 'Save Period'}
                  </Button>
                </div>
              </Card>
            )}
          </Card>

          <DataTableContainer>
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Code</th>
                  <th className="px-4 py-2.5 font-semibold">Period Label</th>
                  <th className="px-4 py-2.5 font-semibold">Frequency</th>
                  <th className="px-4 py-2.5 font-semibold">Calendar Window</th>
                  <th className="px-4 py-2.5 font-semibold">Deadlines</th>
                  <th className="px-4 py-2.5 font-semibold">Incomplete</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.reportingPeriods.map((rp) => {
                  const canManagePeriods = hasPlanningReportingPermission(currentUser, 'manage_report_templates');
                  return (
                    <tr key={rp.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#15803D]">{rp.periodCode}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[#0F2942]">{rp.label}</div>
                        <div className="text-[11px] text-slate-500">{rp.responsibleUnit}</div>
                      </td>
                      <td className="px-4 py-2.5">{rp.frequency}</td>
                      <td className="px-4 py-2.5">
                        <div>{rp.gregorianYear} · {rp.ethiopianFiscalYear}</div>
                        <div className="font-mono text-[11px] text-slate-500">{rp.startDate} → {rp.endDate}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">
                        <div>Sub: {rp.submissionDeadline}</div>
                        <div className="text-slate-500">App: {rp.approvalDeadline}</div>
                      </td>
                      <td className="px-4 py-2.5">{rp.allowIncompleteSubmission ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2.5">
                        {canManagePeriods ? (
                          <StandardSelect
                            aria-label={`Status for ${rp.periodCode}`}
                            value={rp.status}
                            onChange={async (e) => {
                              const nextSt = e.target.value as ReportingPeriod['status'];
                              const res = await onSaveReportingPeriod({ ...rp, status: nextSt }, false);
                              if (res && res.ok === false) {
                                setFeedback({ type: 'err', text: res.error || 'Failed to update period status.' });
                                return;
                              }
                              setFeedback({ type: 'ok', text: `Period ${rp.periodCode} status set to ${nextSt}.` });
                            }}
                            className="min-h-[32px] py-1 text-[11px]"
                          >
                            {(['UPCOMING', 'OPEN', 'GRACE_PERIOD', 'CLOSED', 'ARCHIVED'] as const).map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </StandardSelect>
                        ) : (
                          <StatusBadge status={rp.status} />
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canManagePeriods && (
                          <Button
                            variant="outline"
                            size="sm"
                            icon={<Edit3 className="h-3 w-3" />}
                            onClick={() => {
                              setEditingPeriodId(rp.id);
                              setPeriodDraft({ ...rp });
                              setShowPeriodForm(true);
                            }}
                          >
                            Edit
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DataTableContainer>
        </div>
      )}

      {/* ================= 7. STANDARDIZED TEMPLATE LIBRARY (CATEGORIES A-F) ================= */}
      {subTab === 'templates' && (
        <Card className="space-y-4 text-xs">
          <SectionHeader
            title="Standardized Report Template Library (Categories A–F)"
            subtitle="Version-controlled institutional, operational, planning, geographic, M01–M15 & governance templates with Draft/Publish/Retire lifecycle."
            actions={
              hasPlanningReportingPermission(currentUser, 'manage_report_templates') && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setEditingTplId(null);
                    setTplDraftCode('');
                    setTplDraftName('');
                    setTplDraftDesc('Custom institutional report template.');
                    setTplDraftCat('B_OPERATIONAL');
                    setTplDraftFreq('MONTHLY');
                    setTplDraftConf('PUBLIC_INTERNAL');
                    setTplDraftSecTitle('1. Activity Execution Summary');
                    setTplDraftChangeNote('Initial template version');
                    setShowTplForm((v) => !v);
                  }}
                >
                  New Template
                </Button>
              )
            }
          />

          {showTplForm && (
            <Card subtle padding="sm" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StandardInput
                type="text"
                placeholder="Template Code *"
                value={tplDraftCode}
                onChange={(e) => setTplDraftCode(e.target.value)}
                disabled={Boolean(editingTplId)}
              />
              <StandardInput
                type="text"
                placeholder="Template Name *"
                value={tplDraftName}
                onChange={(e) => setTplDraftName(e.target.value)}
                className="sm:col-span-2"
              />
              <StandardSelect value={tplDraftCat} onChange={(e) => setTplDraftCat(e.target.value as ReportTemplateCategory)}>
                {(Object.keys(CATEGORY_LABELS) as ReportTemplateCategory[]).map((k) => (
                  <option key={k} value={k}>{CATEGORY_LABELS[k]}</option>
                ))}
              </StandardSelect>
              <StandardSelect value={tplDraftFreq} onChange={(e) => setTplDraftFreq(e.target.value as ReportingFrequency)}>
                {['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'ADHOC'].map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </StandardSelect>
              <StandardSelect value={tplDraftConf} onChange={(e) => setTplDraftConf(e.target.value as ConfidentialityTier)}>
                <option value="PUBLIC_INTERNAL">PUBLIC_INTERNAL</option>
                <option value="RESTRICTED_OPERATIONAL">RESTRICTED_OPERATIONAL</option>
                {roleProfile.canAccessM15Confidential && <option value="CONFIDENTIAL_M15">CONFIDENTIAL_M15</option>}
              </StandardSelect>
              <StandardInput
                type="text"
                placeholder="Template Description"
                value={tplDraftDesc}
                onChange={(e) => setTplDraftDesc(e.target.value)}
                className="sm:col-span-3"
              />
              <StandardInput
                type="text"
                placeholder="Primary Section Title"
                value={tplDraftSecTitle}
                onChange={(e) => setTplDraftSecTitle(e.target.value)}
                className="sm:col-span-2"
              />
              <StandardInput
                type="text"
                placeholder="Version Change Note"
                value={tplDraftChangeNote}
                onChange={(e) => setTplDraftChangeNote(e.target.value)}
              />
              <div className="sm:col-span-3 flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowTplForm(false);
                    setEditingTplId(null);
                  }}
                >
                  Cancel
                </Button>
                {(['DRAFT', 'PUBLISHED'] as const).map((verStatus) => (
                  <Button
                    key={verStatus}
                    variant={verStatus === 'PUBLISHED' ? 'primary' : 'outline'}
                    size="sm"
                    onClick={async () => {
                      if (!tplDraftCode.trim() || tplDraftName.trim().length < 3) {
                        setFeedback({ type: 'err', text: 'Template code and name (min 3 chars) are required.' });
                        return;
                      }
                      const now = Date.now();
                      const existing = editingTplId ? state.reportTemplates.find((t) => t.id === editingTplId) : null;
                      if (existing) {
                        const latest = existing.versions[existing.versions.length - 1];
                        const hasDraft = latest?.status === 'DRAFT';
                        const verNum = hasDraft ? latest.versionNumber : existing.currentVersion + 1;
                        const nextVer = {
                          versionNumber: verNum,
                          status: verStatus,
                          publishedAt: verStatus === 'PUBLISHED' ? now : undefined,
                          publishedByUserId: verStatus === 'PUBLISHED' ? currentUser.id : undefined,
                          changeNote: tplDraftChangeNote.trim() || `Updated template v${verNum}`,
                          sections: latest?.sections.length
                            ? latest.sections.map((s, idx) =>
                                idx === 0 ? { ...s, title: tplDraftSecTitle.trim() || s.title } : s
                              )
                            : [{ id: `sec-${now}`, title: tplDraftSecTitle.trim() || '1. Summary', order: 1, description: 'Structured section response', autoDataSource: 'RECORDS' as const }],
                        };
                        const nextVersions = hasDraft
                          ? existing.versions.map((v) => (v.versionNumber === verNum ? nextVer : v))
                          : [...existing.versions, nextVer];
                        const updated: ReportTemplate = {
                          ...existing,
                          name: tplDraftName.trim(),
                          description: tplDraftDesc.trim() || existing.description,
                          category: tplDraftCat,
                          frequency: tplDraftFreq,
                          confidentiality: tplDraftConf,
                          currentVersion: verNum,
                          versions: nextVersions,
                          updatedAt: now,
                        };
                        const res = await onSaveReportTemplate(updated, false);
                        if (res && res.ok === false) {
                          setFeedback({ type: 'err', text: res.error || 'Failed to save template revision.' });
                          return;
                        }
                        setShowTplForm(false);
                        setEditingTplId(null);
                        setFeedback({ type: 'ok', text: `Saved ${updated.templateCode} v${verNum} (${verStatus}).` });
                        return;
                      }

                      const tpl: ReportTemplate = {
                        id: `rtpl-${now}`,
                        templateCode: tplDraftCode.trim(),
                        name: tplDraftName.trim(),
                        category: tplDraftCat,
                        moduleScope: 'ALL',
                        frequency: tplDraftFreq,
                        confidentiality: tplDraftConf,
                        description: tplDraftDesc.trim() || 'Custom institutional report template.',
                        currentVersion: 1,
                        versions: [
                          {
                            versionNumber: 1,
                            status: verStatus,
                            publishedAt: verStatus === 'PUBLISHED' ? now : undefined,
                            publishedByUserId: verStatus === 'PUBLISHED' ? currentUser.id : undefined,
                            changeNote: tplDraftChangeNote.trim() || `Initial ${verStatus.toLowerCase()} version`,
                            sections: [
                              { id: `sec-${now}`, title: tplDraftSecTitle, order: 1, description: 'Structured section response', autoDataSource: 'RECORDS' },
                            ],
                          },
                        ],
                        createdByUserId: currentUser.id,
                        updatedAt: now,
                      };
                      const res = await onSaveReportTemplate(tpl, true);
                      if (res && res.ok === false) {
                        setFeedback({ type: 'err', text: res.error || 'Failed to create report template.' });
                        return;
                      }
                      setShowTplForm(false);
                      setFeedback({ type: 'ok', text: `Saved Report Template ${tpl.templateCode} v1 (${verStatus}).` });
                    }}
                  >
                    {editingTplId
                      ? verStatus === 'DRAFT'
                        ? 'Save Draft Revision'
                        : 'Publish Revision'
                      : verStatus === 'DRAFT'
                        ? 'Save Template v1 Draft'
                        : 'Publish Template v1'}
                  </Button>
                ))}
              </div>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {readableTemplates.map((tpl) => {
              const latestVer = tpl.versions[tpl.versions.length - 1];
              const canManage = hasPlanningReportingPermission(currentUser, 'manage_report_templates');
              return (
                <Card key={tpl.id} padding="sm" className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-semibold text-[#15803D]">{tpl.templateCode} · v{tpl.currentVersion}</span>
                      {latestVer && <StatusBadge status={latestVer.status} size="sm" />}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-600">{tpl.frequency}</span>
                      <StatusBadge status={tpl.confidentiality} />
                    </div>
                  </div>
                  <div className="font-bold text-[#0F2942]">{tpl.name}</div>
                  <div className="text-slate-600">{tpl.description}</div>

                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                      <History className="h-3 w-3" /> Version History ({tpl.versions.length})
                    </div>
                    {tpl.versions.map((v) => (
                      <div key={v.versionNumber} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-[#0F2942]">v{v.versionNumber} · {v.changeNote || 'Version update'}</span>
                        <StatusBadge status={v.status} size="sm" />
                      </div>
                    ))}
                  </div>

                  <div className="pt-1 flex flex-wrap justify-between items-center gap-2">
                    <span className="text-[11px] text-slate-500">{CATEGORY_LABELS[tpl.category]}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {canManage && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingTplId(tpl.id);
                              setTplDraftCode(tpl.templateCode);
                              setTplDraftName(tpl.name);
                              setTplDraftDesc(tpl.description);
                              setTplDraftCat(tpl.category);
                              setTplDraftFreq(tpl.frequency);
                              setTplDraftConf(tpl.confidentiality);
                              setTplDraftSecTitle(latestVer?.sections[0]?.title || '1. Summary');
                              setTplDraftChangeNote(`Revision of ${tpl.templateCode} v${tpl.currentVersion}`);
                              setShowTplForm(true);
                            }}
                          >
                            Edit / New Draft
                          </Button>
                          {latestVer?.status === 'DRAFT' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={async () => {
                                const now = Date.now();
                                const updated: ReportTemplate = {
                                  ...tpl,
                                  versions: tpl.versions.map((v) =>
                                    v.versionNumber === latestVer.versionNumber
                                      ? { ...v, status: 'PUBLISHED', publishedAt: now, publishedByUserId: currentUser.id }
                                      : v
                                  ),
                                  updatedAt: now,
                                };
                                const res = await onSaveReportTemplate(updated, false);
                                if (res && res.ok === false) {
                                  setFeedback({ type: 'err', text: res.error || 'Failed to publish template version.' });
                                  return;
                                }
                                setFeedback({ type: 'ok', text: `Published ${tpl.templateCode} v${latestVer.versionNumber}.` });
                              }}
                            >
                              Publish v{latestVer.versionNumber}
                            </Button>
                          )}
                          {latestVer?.status === 'PUBLISHED' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={async () => {
                                const now = Date.now();
                                const updated: ReportTemplate = {
                                  ...tpl,
                                  versions: tpl.versions.map((v) =>
                                    v.versionNumber === latestVer.versionNumber ? { ...v, status: 'RETIRED' } : v
                                  ),
                                  updatedAt: now,
                                };
                                const res = await onSaveReportTemplate(updated, false);
                                if (res && res.ok === false) {
                                  setFeedback({ type: 'err', text: res.error || 'Failed to retire template version.' });
                                  return;
                                }
                                setFeedback({ type: 'ok', text: `Retired ${tpl.templateCode} v${latestVer.versionNumber}.` });
                              }}
                            >
                              Retire
                            </Button>
                          )}
                        </>
                      )}
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setWizTplId(tpl.id);
                          setSubTab('wizard');
                          setWizardStep(2);
                        }}
                      >
                        Use in Wizard →
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </Card>
      )}

      {/* ================= 8.2–8.6 O4 REPORT GENERATOR & VIEWER ================= */}
      {subTab === 'o4_workspace' && (
        <div className="space-y-5">
          {/* Mandatory Honesty Banner (Section 8.1) */}
          <InlineAlert
            tone="warning"
            title="Configurable O4 Reporting Framework — Awaiting Official O4 Specification Confirmation"
          >
            No official O4 template specification was present in the repository. This O4 module provides a complete configurable builder, version-locked report history, authorized data auto-population, manual override locking, Excel SpreadsheetML export, and Print/PDF output while explicitly flagging templates as <strong>Awaiting Official Confirmation</strong> until official field codes are loaded.
          </InlineAlert>

          <Card className="space-y-4 text-xs">
            <SectionHeader
              title={`O4 Report Register (${readableO4Reports.length})`}
              actions={
                hasPlanningReportingPermission(currentUser, 'create_report') && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => setShowNewO4Form((v) => !v)}
                  >
                    Generate New O4 Report
                  </Button>
                )
              }
            />

            {showNewO4Form && (
              <Card subtle padding="sm" className="space-y-3">
                <div className="font-bold text-[#0F2942]">Generate O4 Report from Template v{activeO4Template?.currentVersion || 1}</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <StandardSelect value={activeO4TemplateId} onChange={(e) => setActiveO4TemplateId(e.target.value)}>
                    {state.o4Templates.map((t) => (
                      <option key={t.id} value={t.id}>{t.templateCode} (v{t.currentVersion})</option>
                    ))}
                  </StandardSelect>
                  <StandardInput type="text" placeholder="O4 Report Code (auto if blank)" value={newO4Code} onChange={(e) => setNewO4Code(e.target.value)} />
                  <StandardSelect value={newO4PeriodId} onChange={(e) => setNewO4PeriodId(e.target.value)}>
                    {state.reportingPeriods.map((p) => (
                      <option key={p.id} value={p.id}>{p.periodCode} — {p.label}</option>
                    ))}
                  </StandardSelect>
                  <StandardInput type="text" placeholder="O4 Report Title" value={newO4Title} onChange={(e) => setNewO4Title(e.target.value)} className="sm:col-span-3" />
                </div>
                <CascadingLocationSelector locations={state.locations} value={newO4LocId} onChange={(sel) => setNewO4LocId(sel.effectiveLocationId)} compact />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setShowNewO4Form(false)}>Cancel</Button>
                  <Button variant="primary" size="sm" onClick={handleCreateO4Report}>
                    Create &amp; Auto-Populate O4 Report
                  </Button>
                </div>
              </Card>
            )}

            <div className="flex flex-wrap gap-2">
              {readableO4Reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSelectedO4ReportId(r.id);
                    setO4OverrideTarget(null);
                  }}
                  className={`rounded-xl border px-3 py-2 text-left cursor-pointer transition-colors ${activeO4Report?.id === r.id ? 'border-[#0F2942] bg-slate-50 font-semibold' : 'border-slate-200 hover:border-slate-300'}`}
                >
                  <div className="font-mono text-[#15803D]">{r.o4ReportCode} · Template v{r.o4TemplateVersion}</div>
                  <div className="text-[#0F2942]">{r.title}</div>
                  <div className="mt-1 flex items-center gap-2">
                    <StatusBadge status={r.status} />
                    <span className="text-[11px] font-mono text-slate-500">{r.reportingPeriodLabel}</span>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          {activeO4Report && (() => {
            const isO4Locked = activeO4Report.status === 'APPROVED' || activeO4Report.status === 'ARCHIVED';
            const canSubmitO4 = canTransitionReportStatus(currentUser, activeO4Report, 'SUBMITTED', state.locations, strictScope).allowed;
            const canStartRevO4 = canTransitionReportStatus(currentUser, activeO4Report, 'UNDER_REVIEW', state.locations, strictScope).allowed;
            const canVerifyO4 = canTransitionReportStatus(currentUser, activeO4Report, 'VERIFIED', state.locations, strictScope).allowed;
            const canApproveO4 = canTransitionReportStatus(currentUser, activeO4Report, 'APPROVED', state.locations, strictScope).allowed;
            const canReturnO4 = canTransitionReportStatus(currentUser, activeO4Report, 'RETURNED_FOR_CORRECTION', state.locations, strictScope).allowed;
            const canArchiveO4 = canTransitionReportStatus(currentUser, activeO4Report, 'ARCHIVED', state.locations, strictScope).allowed;

            return (
              <Card className="space-y-5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#15803D]">
                        {activeO4Report.o4ReportCode} · Locked Template {activeO4Report.o4TemplateCode} v{activeO4Report.o4TemplateVersion}
                      </span>
                      <StatusBadge status={activeO4Report.status} />
                      {activeO4Report.revisionNumber && activeO4Report.revisionNumber > 1 && (
                        <StatusBadge status={`REV ${activeO4Report.revisionNumber}`} size="sm" />
                      )}
                    </div>
                    <h3 className="mt-1 text-base font-bold text-[#0F2942]">{activeO4Report.title}</h3>
                    <div className="text-slate-500">
                      Jurisdiction: {locMap.get(activeO4Report.locationId)?.name || activeO4Report.locationId} · Period: {activeO4Report.reportingPeriodLabel}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isO4Locked}
                      icon={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={() => handleRefreshO4AutoValues(activeO4Report)}
                    >
                      Re-Sync Auto Data
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />}
                      onClick={() => handleExportO4Excel(activeO4Report)}
                    >
                      Excel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Printer className="h-3.5 w-3.5" />}
                      onClick={() => handlePrintO4Report(activeO4Report)}
                    >
                      Print / PDF
                    </Button>
                  </div>
                </div>

                {isO4Locked && (
                  <InlineAlert tone="info" title={`Record Locked (${activeO4Report.status})`}>
                    Approved and archived O4 reports are permanently immutable for audit integrity. Use <strong>Create O4 Revision Draft</strong> to branch a new editable revision while retaining this approved baseline.
                  </InlineAlert>
                )}

                {activeO4Report.returnReason && (
                  <InlineAlert tone="warning" title="Returned for Correction">
                    {activeO4Report.returnReason}
                  </InlineAlert>
                )}

                {/* WF-09 O4 Governance Workflow Bar */}
                <Card subtle padding="sm" className="space-y-2.5 border border-slate-200">
                  <div className="font-semibold text-[#0F2942]">WF-09 O4 Review &amp; Approval Workflow</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StandardInput
                      type="text"
                      placeholder="Review note, approval remark, or mandatory correction reason..."
                      value={o4ReviewComment}
                      onChange={(e) => setO4ReviewComment(e.target.value)}
                      className="flex-1 min-w-[240px]"
                    />
                    {canSubmitO4 && (
                      <Button variant="primary" size="sm" onClick={() => handleTransitionO4Report(activeO4Report, 'SUBMITTED')}>
                        Submit for Review
                      </Button>
                    )}
                    {canStartRevO4 && (
                      <Button variant="outline" size="sm" onClick={() => handleTransitionO4Report(activeO4Report, 'UNDER_REVIEW')}>
                        Start Review
                      </Button>
                    )}
                    {canVerifyO4 && (
                      <Button variant="secondary" size="sm" onClick={() => handleTransitionO4Report(activeO4Report, 'VERIFIED')}>
                        Verify O4 Report
                      </Button>
                    )}
                    {canApproveO4 && (
                      <Button variant="primary" size="sm" onClick={() => handleTransitionO4Report(activeO4Report, 'APPROVED')}>
                        Approve Official O4 Report
                      </Button>
                    )}
                    {canReturnO4 && (
                      <Button variant="destructive" size="sm" onClick={() => handleTransitionO4Report(activeO4Report, 'RETURNED_FOR_CORRECTION')}>
                        Return for Correction
                      </Button>
                    )}
                    {canArchiveO4 && (
                      <Button variant="outline" size="sm" icon={<Archive className="h-3.5 w-3.5" />} onClick={() => handleTransitionO4Report(activeO4Report, 'ARCHIVED')}>
                        Archive
                      </Button>
                    )}
                    {(activeO4Report.status === 'APPROVED' || activeO4Report.status === 'RETURNED_FOR_CORRECTION') &&
                      hasPlanningReportingPermission(currentUser, 'create_report') && (
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<GitBranch className="h-3.5 w-3.5" />}
                          onClick={() => handleCreateO4Revision(activeO4Report)}
                        >
                          Create O4 Revision Draft
                        </Button>
                      )}
                  </div>
                </Card>

                {/* Inline Manual Override Reason Modal/Editor */}
                {o4OverrideTarget && !isO4Locked && (
                  <Card subtle padding="sm" className="space-y-2 border border-amber-300 bg-amber-50/40">
                    <div className="font-bold text-[#0F2942]">
                      Record Manual Override Justification — {o4OverrideTarget.field.label} ({o4OverrideTarget.field.fieldCode})
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <StandardInput
                        type="text"
                        placeholder="Adjusted value"
                        value={o4OverrideTarget.valueText}
                        onChange={(e) =>
                          setO4OverrideTarget((prev) => (prev ? { ...prev, valueText: e.target.value } : null))
                        }
                      />
                      <StandardInput
                        type="text"
                        placeholder="Mandatory override reason (min 4 chars) *"
                        value={o4OverrideTarget.reason}
                        onChange={(e) =>
                          setO4OverrideTarget((prev) => (prev ? { ...prev, reason: e.target.value } : null))
                        }
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setO4OverrideTarget(null)}>Cancel</Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          if (o4OverrideTarget.reason.trim().length < 4) {
                            setFeedback({ type: 'err', text: 'Provide a clear justification (min 4 chars) before locking a manual override.' });
                            return;
                          }
                          const isNum = ['INTEGER', 'DECIMAL', 'PERCENTAGE', 'CURRENCY_ETB', 'NUMERIC_INDICATOR'].includes(
                            o4OverrideTarget.field.type
                          );
                          const nextVal = isNum
                            ? o4OverrideTarget.valueText.trim() === ''
                              ? null
                              : Number(o4OverrideTarget.valueText)
                            : o4OverrideTarget.valueText;
                          handleUpdateO4Field(
                            activeO4Report,
                            o4OverrideTarget.field,
                            nextVal,
                            true,
                            o4OverrideTarget.reason.trim()
                          );
                          setO4OverrideTarget(null);
                        }}
                      >
                        Lock Manual Override
                      </Button>
                    </div>
                  </Card>
                )}

                {/* Render Frozen Historical Template Sections & All 19 Field Types */}
                {activeO4Report.frozenSectionsSnapshot.map((sec) => (
                  <Card key={sec.id} padding="sm" className="space-y-3">
                    <div className="border-b border-slate-100 pb-2">
                      <div className="font-bold text-[#0F2942]">{sec.code}: {sec.title}</div>
                      <div className="text-[11px] text-slate-500">{sec.description}</div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {sec.fields.map((field) => {
                        const fv = activeO4Report.fieldValues[field.fieldCode];
                        const isNumeric = ['INTEGER', 'DECIMAL', 'PERCENTAGE', 'CURRENCY_ETB', 'NUMERIC_INDICATOR'].includes(field.type);

                        if (field.type === 'REPEATING_TABLE' && field.columns) {
                          const rows = Array.isArray(fv?.value) ? (fv.value as Array<Record<string, string | number>>) : [];
                          return (
                            <div key={field.id} className="md:col-span-2 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#0F2942]">{field.label} ({field.fieldCode})</span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={isO4Locked}
                                  onClick={() => {
                                    const blank: Record<string, string | number> = {};
                                    field.columns!.forEach((c) => {
                                      blank[c.colKey] = c.type === 'TEXT' ? 'New Row' : 0;
                                    });
                                    handleUpdateO4Field(activeO4Report, field, [...rows, blank], true);
                                  }}
                                >
                                  + Add Table Row
                                </Button>
                              </div>
                              <DataTableContainer>
                                <table className="w-full text-left text-xs">
                                  <thead className="bg-slate-50 border-b border-slate-200">
                                    <tr>
                                      {field.columns.map((col) => (
                                        <th key={col.colKey} className="p-2 font-semibold text-slate-600">{col.label}</th>
                                      ))}
                                      <th className="p-2 text-right font-semibold text-slate-600">Action</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {rows.map((row, idx) => (
                                      <tr key={idx}>
                                        {field.columns!.map((col) => (
                                          <td key={col.colKey} className="p-1.5">
                                            <StandardInput
                                              type={col.type === 'TEXT' ? 'text' : 'number'}
                                              disabled={isO4Locked}
                                              value={row[col.colKey] ?? ''}
                                              onChange={(e) => {
                                                const nextRows = rows.map((r, i) =>
                                                  i === idx
                                                    ? { ...r, [col.colKey]: col.type === 'TEXT' ? e.target.value : Number(e.target.value) }
                                                    : r
                                                );
                                                handleUpdateO4Field(activeO4Report, field, nextRows, true);
                                              }}
                                              className="min-h-[34px] py-1"
                                            />
                                          </td>
                                        ))}
                                        <td className="p-1.5 text-right">
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            disabled={isO4Locked}
                                            onClick={() => {
                                              const nextRows = rows.filter((_, i) => i !== idx);
                                              handleUpdateO4Field(activeO4Report, field, nextRows, true);
                                            }}
                                          >
                                            Remove
                                          </Button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </DataTableContainer>
                            </div>
                          );
                        }

                        return (
                          <div key={field.id} className="space-y-1.5 rounded-lg border border-slate-100 p-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="font-semibold text-[#0F2942]">
                                {field.label}{' '}
                                <span className="font-mono text-[10px] text-slate-400">
                                  ({field.fieldCode} · {field.type}{field.unit ? ` · ${field.unit}` : ''})
                                </span>
                              </label>
                              <div className="flex items-center gap-1.5">
                                {!isO4Locked && field.type !== 'CALCULATED_FIELD' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (fv?.manualOverride) {
                                        handleRevertO4FieldOverride(activeO4Report, field.fieldCode);
                                      } else {
                                        setO4OverrideTarget({
                                          field,
                                          reason: '',
                                          valueText:
                                            fv?.value === null || fv?.value === undefined
                                              ? ''
                                              : Array.isArray(fv.value)
                                                ? fv.value.join(', ')
                                                : String(fv.value),
                                        });
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-600 hover:text-[#0F2942] cursor-pointer"
                                    title={fv?.manualOverride ? 'Revert Manual Override' : 'Enter Manual Override with Reason'}
                                  >
                                    {fv?.manualOverride ? (
                                      <>
                                        <RotateCcw className="h-3 w-3 text-amber-700" />
                                        <span className="text-amber-800">Revert Override</span>
                                      </>
                                    ) : (
                                      <>
                                        <Unlock className="h-3 w-3" />
                                        <span>Override</span>
                                      </>
                                    )}
                                  </button>
                                )}
                                <span className="font-mono text-[10px] text-slate-500">
                                  {fv?.manualOverride && <Lock className="inline h-3 w-3 text-amber-700 mr-0.5" />}
                                  {fv?.origin || 'UNAVAILABLE'}
                                </span>
                              </div>
                            </div>

                            {field.type === 'LONG_TEXT' ? (
                              <StandardTextarea
                                rows={2}
                                disabled={isO4Locked}
                                value={typeof fv?.value === 'string' ? fv.value : ''}
                                onChange={(e) => handleUpdateO4Field(activeO4Report, field, e.target.value, true)}
                              />
                            ) : field.type === 'CALCULATED_FIELD' ? (
                              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[#0F2942] tabular-nums">
                                {fv?.value !== null && fv?.value !== undefined ? `${fv.value} ${field.unit || ''}` : 'Unavailable'}
                                <div className="text-[10px] text-slate-500">Formula: {field.formula}</div>
                              </div>
                            ) : field.type === 'DATE_RANGE' ? (() => {
                              const rawRange = typeof fv?.value === 'string' ? fv.value : '';
                              const [startPart = '', endPart = ''] = rawRange.split('..').map((p) => p.trim());
                              return (
                                <div className="grid grid-cols-2 gap-2">
                                  <StandardInput
                                    type="date"
                                    disabled={isO4Locked}
                                    value={startPart}
                                    onChange={(e) =>
                                      handleUpdateO4Field(activeO4Report, field, `${e.target.value} .. ${endPart}`.trim(), true)
                                    }
                                  />
                                  <StandardInput
                                    type="date"
                                    disabled={isO4Locked}
                                    value={endPart}
                                    onChange={(e) =>
                                      handleUpdateO4Field(activeO4Report, field, `${startPart} .. ${e.target.value}`.trim(), true)
                                    }
                                  />
                                </div>
                              );
                            })() : field.type === 'DROPDOWN' ? (
                              <StandardSelect
                                disabled={isO4Locked}
                                value={typeof fv?.value === 'string' ? fv.value : ''}
                                onChange={(e) => handleUpdateO4Field(activeO4Report, field, e.target.value, true)}
                              >
                                <option value="">Select option...</option>
                                {(field.options || ['Option A', 'Option B']).map((opt) => (
                                  <option key={opt} value={opt}>{opt}</option>
                                ))}
                              </StandardSelect>
                            ) : field.type === 'MULTI_SELECT' ? (() => {
                              const selected = Array.isArray(fv?.value) ? (fv.value as string[]) : [];
                              const opts = field.options || ['Baseline Verified', 'Field Audited', 'Submitted On Time'];
                              return (
                                <div className="flex flex-wrap gap-2">
                                  {opts.map((opt) => (
                                    <label key={opt} className="inline-flex items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-[11px] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        disabled={isO4Locked}
                                        checked={selected.includes(opt)}
                                        onChange={(e) => {
                                          const next = e.target.checked
                                            ? [...selected, opt]
                                            : selected.filter((s) => s !== opt);
                                          handleUpdateO4Field(activeO4Report, field, next, true);
                                        }}
                                      />
                                      <span>{opt}</span>
                                    </label>
                                  ))}
                                </div>
                              );
                            })() : field.type === 'CHECKBOX' ? (
                              <label className="inline-flex items-center gap-2 py-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={isO4Locked}
                                  checked={Boolean(fv?.value)}
                                  onChange={(e) => handleUpdateO4Field(activeO4Report, field, e.target.checked, true)}
                                />
                                <span>{fv?.value ? 'Confirmed / Yes' : 'Not Confirmed / No'}</span>
                              </label>
                            ) : field.type === 'RADIO' ? (
                              <div className="flex flex-wrap gap-3 py-1">
                                {(field.options || ['Standard', 'Priority', 'Emergency']).map((opt) => (
                                  <label key={opt} className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="radio"
                                      name={`radio-${field.fieldCode}`}
                                      disabled={isO4Locked}
                                      checked={fv?.value === opt}
                                      onChange={() => handleUpdateO4Field(activeO4Report, field, opt, true)}
                                    />
                                    <span>{opt}</span>
                                  </label>
                                ))}
                              </div>
                            ) : field.type === 'YES_NO' ? (
                              <div className="flex gap-2 py-0.5">
                                {(['YES', 'NO'] as const).map((yn) => (
                                  <Button
                                    key={yn}
                                    variant={fv?.value === yn ? 'primary' : 'outline'}
                                    size="sm"
                                    disabled={isO4Locked}
                                    onClick={() => handleUpdateO4Field(activeO4Report, field, yn, true)}
                                  >
                                    {yn}
                                  </Button>
                                ))}
                              </div>
                            ) : field.type === 'GEOGRAPHIC_LOCATION' ? (
                              <StandardSelect
                                disabled={isO4Locked}
                                value={typeof fv?.value === 'string' ? fv.value : ''}
                                onChange={(e) => handleUpdateO4Field(activeO4Report, field, e.target.value, true)}
                              >
                                <option value="">Select Administrative Unit...</option>
                                {state.locations
                                  .filter((l) => isWithinUserScope(currentUser, l.id, state.locations))
                                  .map((l) => (
                                    <option key={l.id} value={l.id}>{l.name} ({l.level})</option>
                                  ))}
                              </StandardSelect>
                            ) : field.type === 'FILE_ATTACHMENT' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                {!isO4Locked && (
                                  <input
                                    type="file"
                                    className="block text-[11px]"
                                    onChange={async (e) => {
                                      const file = e.target.files?.[0];
                                      if (!file) return;
                                      const dataUrl = await new Promise<string>((resolve, reject) => {
                                        const reader = new FileReader();
                                        reader.onload = () => resolve(String(reader.result || ''));
                                        reader.onerror = () => reject(new Error('File read error'));
                                        reader.readAsDataURL(file);
                                      });
                                      const attId = `o4att-${Date.now()}`;
                                      await saveAttachmentBlob({
                                        id: attId,
                                        docId: activeO4Report.id,
                                        fileName: file.name,
                                        mimeType: file.type || 'application/octet-stream',
                                        sizeBytes: file.size,
                                        dataUrl,
                                        confidential: activeO4Report.confidentiality === 'CONFIDENTIAL_M15',
                                      });
                                      handleUpdateO4Field(activeO4Report, field, `${attId}::${file.name}`, true);
                                    }}
                                  />
                                )}
                                {typeof fv?.value === 'string' && fv.value && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    icon={<Paperclip className="h-3 w-3" />}
                                    onClick={async () => {
                                      const [attId, fileName] = String(fv.value).split('::');
                                      const dataUrl = await loadAttachmentBlob(attId);
                                      if (dataUrl) {
                                        triggerFileDownload(fileName || 'attachment', dataUrl);
                                      } else {
                                        setFeedback({ type: 'ok', text: `Stored file reference: ${fv.value}` });
                                      }
                                    }}
                                  >
                                    {String(fv.value).split('::')[1] || String(fv.value)}
                                  </Button>
                                )}
                              </div>
                            ) : field.type === 'SIGNATURE_APPROVAL' ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                                <span className="font-mono text-[11px] text-[#0F2942]">
                                  {typeof fv?.value === 'string' && fv.value ? fv.value : 'Pending Officer Signature'}
                                </span>
                                {!isO4Locked && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      handleUpdateO4Field(
                                        activeO4Report,
                                        field,
                                        `${currentUser.name} (${currentUser.roleCode}) · ${new Date().toISOString().slice(0, 16)}`,
                                        true
                                      )
                                    }
                                  >
                                    Sign Digitally
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <StandardInput
                                type={field.type === 'DATE' ? 'date' : isNumeric ? 'number' : 'text'}
                                disabled={isO4Locked}
                                value={
                                  Array.isArray(fv?.value)
                                    ? fv.value.join(', ')
                                    : fv?.value === null || fv?.value === undefined
                                      ? ''
                                      : String(fv.value)
                                }
                                onChange={(e) => {
                                  const val = isNumeric
                                    ? e.target.value === ''
                                      ? null
                                      : Number(e.target.value)
                                    : e.target.value;
                                  handleUpdateO4Field(activeO4Report, field, val, true);
                                }}
                                placeholder={fv?.value === null ? 'Unavailable / Not Recorded' : undefined}
                              />
                            )}

                            {fv?.manualOverride && (
                              <div className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-900">
                                Override by <strong>{fv.overriddenByName || 'Officer'}</strong>
                                {fv.overrideReason ? ` — Reason: ${fv.overrideReason}` : ''}
                                {fv.originalAutoValue !== undefined && fv.originalAutoValue !== null
                                  ? ` (Original auto value: ${String(fv.originalAutoValue)})`
                                  : ''}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                ))}
              </Card>
            );
          })()}
        </div>
      )}

      {/* ================= 8.1 O4 TEMPLATE BUILDER ================= */}
      {subTab === 'o4_builder' && (
        <div className="space-y-4 text-xs">
          <Card className="space-y-4">
            <SectionHeader
              title="Configurable O4 Template Builder (All 19 Field Types & Version Control)"
              subtitle="Supports DRAFT, PUBLISHED & RETIRED template versions; historical O4 reports remain locked to their original frozen schema."
              actions={
                <div className="flex flex-wrap gap-2">
                  {state.o4Templates.map((t) => (
                    <Button
                      key={t.id}
                      variant={activeO4Template?.id === t.id ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => handleLoadTemplateIntoBuilder(t)}
                    >
                      {t.templateCode} (v{t.currentVersion})
                    </Button>
                  ))}
                </div>
              }
            />

            {/* Template Version History */}
            {activeO4Template && (
              <Card subtle padding="sm" className="space-y-1.5">
                <div className="font-bold text-[#0F2942] flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-[#15803D]" />
                  Template Version History ({activeO4Template.templateCode})
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {activeO4Template.versions.map((ver) => (
                    <div key={ver.versionNumber} className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5">
                      <div>
                        <span className="font-mono font-semibold text-[#0F2942]">v{ver.versionNumber}</span> · {ver.changeNote}
                      </div>
                      <StatusBadge status={ver.status} size="sm" />
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* Add Section */}
            <Card subtle padding="sm" className="flex flex-wrap items-center gap-2">
              <StandardInput
                type="text"
                placeholder="New Section Title (e.g. Section 4: Extension Indicators)"
                value={builderNewSecTitle}
                onChange={(e) => setBuilderNewSecTitle(e.target.value)}
                className="flex-1 min-w-[240px]"
              />
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  if (!builderNewSecTitle.trim()) return;
                  const newSecId = `o4-sec-${Date.now()}`;
                  setBuilderSectionsDraft((prev) => [
                    ...prev,
                    {
                      id: newSecId,
                      code: `O4-S${prev.length + 1}`,
                      title: builderNewSecTitle.trim(),
                      order: prev.length + 1,
                      description: 'Custom configurable O4 template section.',
                      fields: [],
                    },
                  ]);
                  setBuilderTargetSecId(newSecId);
                  setBuilderNewSecTitle('');
                }}
              >
                Add Section
              </Button>
            </Card>

            {/* Add Field across all 19 types */}
            <Card padding="sm" className="space-y-3">
              <div className="font-bold text-[#0F2942]">Add Field to Section</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <StandardSelect value={builderTargetSecId} onChange={(e) => setBuilderTargetSecId(e.target.value)}>
                  {builderSectionsDraft.map((s) => (
                    <option key={s.id} value={s.id}>{s.code}: {s.title}</option>
                  ))}
                </StandardSelect>
                <StandardInput type="text" placeholder="Field Code (e.g. O4_FARMERS_TOTAL) *" value={builderFieldCode} onChange={(e) => setBuilderFieldCode(e.target.value)} className="font-mono" />
                <StandardInput type="text" placeholder="Field Label *" value={builderFieldLabel} onChange={(e) => setBuilderFieldLabel(e.target.value)} />
                <StandardSelect value={builderFieldType} onChange={(e) => setBuilderFieldType(e.target.value as O4FieldType)}>
                  {O4_FIELD_TYPES.map((ft) => (
                    <option key={ft} value={ft}>{ft}</option>
                  ))}
                </StandardSelect>
                <StandardInput type="text" placeholder="Auto Source Key (optional e.g. REGISTERED_FARMERS_COUNT)" value={builderFieldAutoKey} onChange={(e) => setBuilderFieldAutoKey(e.target.value)} />
                <StandardInput type="text" placeholder="Formula (for CALCULATED_FIELD)" value={builderFieldFormula} onChange={(e) => setBuilderFieldFormula(e.target.value)} className="font-mono" />
                <StandardInput
                  type="text"
                  placeholder="Options comma-separated (for DROPDOWN / MULTI_SELECT / RADIO)"
                  value={builderFieldOptions}
                  onChange={(e) => setBuilderFieldOptions(e.target.value)}
                  className="sm:col-span-3"
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  if (!builderFieldCode.trim() || !builderFieldLabel.trim() || !builderTargetSecId) {
                    setFeedback({ type: 'err', text: 'Target section, field code, and field label are required.' });
                    return;
                  }
                  const parsedOptions = builderFieldOptions
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const newField: O4FieldDefinition = {
                    id: `o4f-${Date.now()}`,
                    fieldCode: builderFieldCode.trim().toUpperCase(),
                    label: builderFieldLabel.trim(),
                    type: builderFieldType,
                    required: false,
                    autoSourceKey: builderFieldAutoKey.trim() || undefined,
                    formula: builderFieldType === 'CALCULATED_FIELD' ? builderFieldFormula.trim() : undefined,
                    options: parsedOptions.length > 0 ? parsedOptions : undefined,
                  };
                  setBuilderSectionsDraft((prev) =>
                    prev.map((s) => (s.id === builderTargetSecId ? { ...s, fields: [...s.fields, newField] } : s))
                  );
                  setBuilderFieldCode('');
                  setBuilderFieldLabel('');
                  setBuilderFieldFormula('');
                  setBuilderFieldAutoKey('');
                  setBuilderFieldOptions('');
                }}
              >
                Append Field
              </Button>
            </Card>

            {/* Safe Formula Validator & Test Calculator */}
            {(() => {
              const parsedVars: Record<string, number | null> = {};
              builderFormulaTestInputs
                .split(',')
                .map((pair) => pair.trim())
                .filter(Boolean)
                .forEach((pair) => {
                  const [k, v] = pair.split('=').map((p) => p.trim());
                  if (k) parsedVars[k] = v === '' || v === undefined ? null : Number(v);
                });
              const testEval = evaluateSafeO4Formula(builderFormulaTestExpr, parsedVars);
              return (
                <Card subtle padding="sm" className="space-y-2 border border-slate-200">
                  <div className="font-bold text-[#0F2942] flex items-center gap-1.5">
                    <Calculator className="h-3.5 w-3.5 text-[#15803D]" />
                    Safe Arithmetic Formula Validator (CSP-Safe Evaluator)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <StandardInput
                      type="text"
                      value={builderFormulaTestExpr}
                      onChange={(e) => setBuilderFormulaTestExpr(e.target.value)}
                      placeholder="e.g. O4_TARGET_DONE / O4_TARGET_PLAN * 100"
                      className="font-mono"
                    />
                    <StandardInput
                      type="text"
                      value={builderFormulaTestInputs}
                      onChange={(e) => setBuilderFormulaTestInputs(e.target.value)}
                      placeholder="e.g. O4_TARGET_DONE=85, O4_TARGET_PLAN=100"
                      className="font-mono"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <span className="font-mono font-semibold text-[#0F2942]">
                      Result: {testEval.value !== null ? testEval.value : 'null / Unavailable'}
                    </span>
                    {testEval.error ? (
                      <span className="text-red-700 font-medium">{testEval.error}</span>
                    ) : (
                      <span className="text-[#15803D] font-medium">Syntax valid</span>
                    )}
                  </div>
                </Card>
              );
            })()}

            {/* Section & Field Preview */}
            <div className="space-y-2">
              {builderSectionsDraft.map((s) => (
                <Card key={s.id} padding="sm">
                  <div className="font-bold text-[#0F2942]">{s.code}: {s.title} ({s.fields.length} fields)</div>
                  <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {s.fields.map((f) => (
                      <div key={f.id} className="text-[11px] text-slate-600">
                        <span className="font-mono font-semibold text-[#15803D]">{f.fieldCode}</span> · {f.label} ({f.type})
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>

            {/* Save Draft / Publish / Retire Version Controls */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
              <StandardInput
                type="text"
                placeholder="Version change note (e.g. Added Bedeno watershed field)..."
                value={builderChangeNote}
                onChange={(e) => setBuilderChangeNote(e.target.value)}
                className="flex-1 min-w-[240px]"
              />
              <Button variant="outline" size="md" onClick={() => handleSaveO4TemplateVersion('DRAFT')}>
                Save Draft Version
              </Button>
              <Button variant="primary" size="md" onClick={() => handleSaveO4TemplateVersion('PUBLISHED')}>
                Publish Version
              </Button>
              <Button variant="destructive" size="md" onClick={() => handleSaveO4TemplateVersion('RETIRED')}>
                Retire Active Version
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* ================= PRESERVED 8 ANALYTICAL CATEGORIES ================= */}
      {subTab === 'analytics_8' && <ReportsAnalyticsView state={state} currentUser={currentUser} />}
    </div>
  );
};
