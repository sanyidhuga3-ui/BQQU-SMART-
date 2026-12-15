import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Database,
  Download,
  Eye,
  FileText,
  Filter,
  FolderOpen,
  Layers,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  APPROVED_DEPARTMENTS_18,
  DEPARTMENT_MODULE_RELATIONS,
} from '../../data/approvedBaseline/referenceRegisters';
import { generateSecureId } from '../../lib/idGenerator';
import { getLocationPath } from '../../lib/locationHierarchy';
import type { NavigationPrefillContext } from '../../lib/navigation';
import { loadAttachmentBlob, saveAttachmentBlob } from '../../lib/offlineStorage';
import {
  canReadConfidential,
  getRoleProfile,
  isReadOnlyAccount,
  isWithinUserScope,
} from '../../lib/permissions';
import {
  evaluateM14IndicatorFormula,
  MODULE_METADATA,
  triggerBinaryDownload,
} from '../../lib/validation';
import type {
  CentralAppState,
  DocumentAttachmentMeta,
  DocumentRecord,
  ModuleCode,
  MonitoringRecord,
  RouteKey,
  SaveOperationResult,
  UserAccount,
} from '../../types/bqqu';
import { OromiaMapView, type OromiaMapLayerConfig } from '../OromiaMapView';
import {
  Button,
  Card,
  DataTableContainer,
  EmptyState,
  FormField,
  InlineAlert,
  StandardInput,
  StandardSelect,
  StatusBadge,
} from '../ui';
import { EvidenceDetailPanel, type EvidenceDetailItem } from './EvidenceDetailPanel';
import { FieldMonitoringWorkspace } from './FieldMonitoringWorkspace';
import { GeographicLayersPanel } from './GeographicLayersPanel';
import { OfflineGisSyncPanel } from './OfflineGisSyncPanel';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export type ServiceMapCenterMode =
  | 'map'
  | 'layers'
  | 'monitoring'
  | 'evidence'
  | 'offline_sync';

export interface ServiceMapEvidenceCenterProps {
  state: CentralAppState;
  currentUser: UserAccount;
  mode: ServiceMapCenterMode;
  onChangeMode: (nextMode: ServiceMapCenterMode) => void;
  selectedLocationId: string;
  onSelectLocation: (locId: string) => void;
  prefillContext?: NavigationPrefillContext;
  onOpenLocationRegister?: () => void;
  onSaveMonitoringRecord?: (
    rec: MonitoringRecord,
    isNew: boolean
  ) => Promise<SaveOperationResult> | SaveOperationResult;
  onSaveDocument?: (
    doc: DocumentRecord,
    isNew: boolean
  ) => Promise<SaveOperationResult> | SaveOperationResult;
  onAttachmentSaved?: (
    doc: DocumentRecord,
    meta: DocumentAttachmentMeta
  ) => Promise<SaveOperationResult> | SaveOperationResult;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
}

export const ServiceMapEvidenceCenter: React.FC<ServiceMapEvidenceCenterProps> = ({
  state,
  currentUser,
  mode,
  onChangeMode,
  selectedLocationId,
  onSelectLocation,
  prefillContext,
  onOpenLocationRegister,
  onSaveMonitoringRecord,
  onSaveDocument,
  onAttachmentSaved,
  onNavigate,
}) => {
  const [departmentFilter, setDepartmentFilter] = useState<string>(
    () => prefillContext?.departmentCode || 'ALL'
  );
  const [periodFilter, setPeriodFilter] = useState<string>(
    () => prefillContext?.reportingPeriod || 'ALL'
  );
  const [activityFilter, setActivityFilter] = useState<string>('ALL');
  const [evidenceSearch, setEvidenceSearch] = useState<string>(
    () => prefillContext?.taskId || ''
  );
  const [coordFilter, setCoordFilter] = useState<
    'ALL' | 'VERIFIED_GPS' | 'CENTROID_ESTIMATED' | 'UNVERIFIED'
  >('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  const [layerConfig, setLayerConfig] = useState<OromiaMapLayerConfig>({
    showBoundaries: true,
    showVerifiedGps: true,
    showEstimatedCentroids: true,
    showAdminPoints: true,
    showGrid: true,
    clusterMarkers: true,
  });

  const [selectedEvidenceItem, setSelectedEvidenceItem] = useState<EvidenceDetailItem | null>(
    null
  );

  // Evidence Upload drawer/form state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadModule, setUploadModule] = useState<ModuleCode>('M01');
  const [uploadLocationId, setUploadLocationId] = useState<string>(
    selectedLocationId || 'loc-oromia'
  );
  const [uploadPeriod, setUploadPeriod] = useState<string>(
    state.config.activeReportingPeriod || '2026-Q4'
  );
  const [uploadLinkedEntityId, setUploadLinkedEntityId] = useState<string>('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{
    tone: 'success' | 'danger';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!prefillContext) return;
    if (prefillContext.departmentCode) {
      setDepartmentFilter(prefillContext.departmentCode);
    }
    if (prefillContext.reportingPeriod) {
      setPeriodFilter(prefillContext.reportingPeriod);
    }
    if (
      prefillContext.locationId &&
      isWithinUserScope(
        currentUser,
        prefillContext.locationId,
        state.locations,
        state.config.enforceStrictLocationScope
      )
    ) {
      onSelectLocation(prefillContext.locationId);
      setUploadLocationId(prefillContext.locationId);
    }
    if (prefillContext.moduleCode && prefillContext.moduleCode !== 'M15') {
      setUploadModule(prefillContext.moduleCode);
    }
    if (prefillContext.taskId) {
      setEvidenceSearch(prefillContext.taskId);
      setUploadLinkedEntityId(prefillContext.taskId);
    }
  }, [
    prefillContext,
    currentUser,
    state.locations,
    state.config.enforceStrictLocationScope,
    onSelectLocation,
  ]);

  const strictScope = state.config.enforceStrictLocationScope;
  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const descendantIds = useMemo(() => {
    if (!selectedLocationId || selectedLocationId === 'loc-oromia') {
      return new Set(state.locations.map((l) => l.id));
    }
    const set = new Set<string>([selectedLocationId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const l of state.locations) {
        if (l.parentId && set.has(l.parentId) && !set.has(l.id)) {
          set.add(l.id);
          changed = true;
        }
      }
    }
    return set;
  }, [selectedLocationId, state.locations]);

  const allowedDeptModules = useMemo(() => {
    if (departmentFilter === 'ALL') return null;
    return new Set<ModuleCode>(
      (DEPARTMENT_MODULE_RELATIONS[departmentFilter] || []).filter((m) => m !== 'M15')
    );
  }, [departmentFilter]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    for (const p of state.reportingPeriods || []) {
      if (p.periodCode) set.add(p.periodCode);
    }
    for (const r of state.records) {
      if (r.module !== 'M15' && r.reportingPeriod) set.add(r.reportingPeriod);
    }
    return Array.from(set).sort().reverse();
  }, [state.reportingPeriods, state.records]);

  const safeActivities = useMemo(() => {
    return (state.plannedActivities || []).filter((a) => {
      if (a.module === 'M15') return false;
      if (allowedDeptModules && !allowedDeptModules.has(a.module)) return false;
      return true;
    });
  }, [state.plannedActivities, allowedDeptModules]);

  const selectedActivityObj = useMemo(
    () => safeActivities.find((a) => a.id === activityFilter),
    [safeActivities, activityFilter]
  );

  // Strict non-M15 / non-HR-confidential datasets in user scope + selected hierarchy + filters
  const safeRecords = useMemo(() => {
    return state.records.filter(
      (r) =>
        r.module !== 'M15' &&
        r.confidentiality !== 'CONFIDENTIAL_M15' &&
        r.confidentiality !== 'CONFIDENTIAL_HR' &&
        isWithinUserScope(currentUser, r.locationId, state.locations, strictScope) &&
        descendantIds.has(r.locationId) &&
        (!allowedDeptModules || allowedDeptModules.has(r.module)) &&
        (periodFilter === 'ALL' || r.reportingPeriod === periodFilter) &&
        (!selectedActivityObj || r.module === selectedActivityObj.module)
    );
  }, [
    state.records,
    currentUser,
    state.locations,
    strictScope,
    descendantIds,
    allowedDeptModules,
    periodFilter,
    selectedActivityObj,
  ]);

  const verifiedGpsCount = useMemo(
    () =>
      safeRecords.filter(
        (r) =>
          typeof r.latitude === 'number' &&
          typeof r.longitude === 'number' &&
          r.coordinateSource === 'VERIFIED_GPS'
      ).length,
    [safeRecords]
  );

  const centroidCount = safeRecords.length - verifiedGpsCount;

  const safeTasks = useMemo(() => {
    return state.tasks
      .filter(
        (t) =>
          t.module !== 'M15' &&
          isWithinUserScope(currentUser, t.locationId, state.locations, strictScope) &&
          descendantIds.has(t.locationId) &&
          (!allowedDeptModules || allowedDeptModules.has(t.module)) &&
          (!selectedActivityObj || t.module === selectedActivityObj.module)
      )
      .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  }, [
    state.tasks,
    currentUser,
    state.locations,
    strictScope,
    descendantIds,
    allowedDeptModules,
    selectedActivityObj,
  ]);

  const safeWorkstreamIndicators = useMemo(() => {
    const items: Array<{
      id: string;
      code: string;
      name: string;
      module: ModuleCode;
      actualLabel: string;
      targetLabel: string;
      progressPct: number | null;
    }> = [];

    for (const pi of state.performanceIndicators) {
      if (pi.module === 'M15') continue;
      if (!isWithinUserScope(currentUser, pi.locationId, state.locations, strictScope)) continue;
      if (allowedDeptModules && !allowedDeptModules.has(pi.module)) continue;
      if (periodFilter !== 'ALL' && pi.reportingPeriod !== periodFilter) continue;
      const pct =
        typeof pi.actual === 'number' && typeof pi.target === 'number' && pi.target > 0
          ? Math.min(100, Math.max(0, Math.round((pi.actual / pi.target) * 100)))
          : null;
      items.push({
        id: pi.id,
        code: pi.code,
        name: pi.name,
        module: pi.module,
        actualLabel: pi.actual !== null && pi.actual !== undefined ? `${pi.actual} ${pi.unit}` : '—',
        targetLabel: pi.target !== null && pi.target !== undefined ? `${pi.target} ${pi.unit}` : '—',
        progressPct: pct,
      });
    }

    for (const ind of state.indicators) {
      if (ind.module === 'M15') continue;
      if (!isWithinUserScope(currentUser, ind.locationId, state.locations, strictScope)) continue;
      if (allowedDeptModules && !allowedDeptModules.has(ind.module)) continue;
      if (periodFilter !== 'ALL' && ind.reportingPeriod !== periodFilter) continue;
      const evalRes = evaluateM14IndicatorFormula(ind.formula, {
        actual: ind.actual,
        target: ind.target,
        baseline: ind.baseline,
        previousActual: ind.previousActual,
      });
      const computedValue = evalRes.value;
      const pct =
        computedValue !== null && typeof ind.target === 'number' && ind.target > 0
          ? Math.min(100, Math.max(0, Math.round((computedValue / ind.target) * 100)))
          : typeof ind.actual === 'number' && typeof ind.target === 'number' && ind.target > 0
            ? Math.min(100, Math.max(0, Math.round((ind.actual / ind.target) * 100)))
            : null;
      items.push({
        id: ind.id,
        code: ind.code,
        name: ind.name,
        module: ind.module,
        actualLabel:
          ind.actual !== null && ind.actual !== undefined
            ? `${ind.actual} ${ind.unit}`
            : computedValue !== null
              ? `${computedValue.toFixed(1)} ${ind.unit}`
              : '—',
        targetLabel: typeof ind.target === 'number' ? `${ind.target} ${ind.unit}` : '—',
        progressPct: pct,
      });
    }

    return items;
  }, [
    state.performanceIndicators,
    state.indicators,
    currentUser,
    state.locations,
    strictScope,
    allowedDeptModules,
    periodFilter,
  ]);

  const safeAlerts = useMemo(() => {
    return state.notifications
      .filter(
        (n) =>
          !n.dismissed &&
          n.confidentiality !== 'CONFIDENTIAL_M15' &&
          n.confidentiality !== 'CONFIDENTIAL_HR' &&
          (!n.confidentiality || canReadConfidential(currentUser, n.confidentiality))
      )
      .slice(0, 4);
  }, [state.notifications, currentUser]);

  // Unified non-confidential Evidence & Document Register
  const evidenceRows = useMemo<EvidenceDetailItem[]>(() => {
    const rows: EvidenceDetailItem[] = [];
    const safeAudit = state.auditLog.filter(
      (a) =>
        a.confidentiality !== 'CONFIDENTIAL_M15' &&
        a.confidentiality !== 'CONFIDENTIAL_HR'
    );

    const resolveSpatialInfo = (locationId: string, linkedRecId?: string) => {
      const loc = locMap.get(locationId);
      if (linkedRecId) {
        const rec = state.records.find(
          (r) =>
            r.id === linkedRecId &&
            r.module !== 'M15' &&
            r.confidentiality !== 'CONFIDENTIAL_M15' &&
            r.confidentiality !== 'CONFIDENTIAL_HR'
        );
        if (rec?.coordinateSource === 'VERIFIED_GPS') {
          return {
            coordinateQuality: 'VERIFIED_GPS' as const,
            latitude: rec.latitude ?? loc?.latitude,
            longitude: rec.longitude ?? loc?.longitude,
          };
        }
      }
      if (loc?.coordinateQuality === 'VERIFIED_GPS') {
        return {
          coordinateQuality: 'VERIFIED_GPS' as const,
          latitude: loc.latitude,
          longitude: loc.longitude,
        };
      }
      if (loc?.coordinateQuality === 'CENTROID_ESTIMATED') {
        return {
          coordinateQuality: 'CENTROID_ESTIMATED' as const,
          latitude: loc.latitude,
          longitude: loc.longitude,
        };
      }
      return {
        coordinateQuality:
          loc?.verificationStatus === 'VERIFIED'
            ? ('CENTROID_ESTIMATED' as const)
            : ('UNVERIFIED' as const),
        latitude: loc?.latitude,
        longitude: loc?.longitude,
      };
    };

    const resolveLinks = (entityId?: string) => {
      if (!entityId) return {};
      const linkedTask = state.tasks.find((t) => t.id === entityId && t.module !== 'M15');
      const linkedRecord = state.records.find(
        (r) =>
          r.id === entityId &&
          r.module !== 'M15' &&
          r.confidentiality !== 'CONFIDENTIAL_M15' &&
          r.confidentiality !== 'CONFIDENTIAL_HR'
      );
      const linkedMonitoring = (state.monitoringRecords || []).find(
        (m) => m.id === entityId && m.module !== 'M15'
      );
      return { linkedTask, linkedRecord, linkedMonitoring };
    };

    for (const doc of state.documents) {
      if (
        doc.module === 'M15' ||
        doc.confidentiality === 'CONFIDENTIAL_M15' ||
        doc.confidentiality === 'CONFIDENTIAL_HR'
      ) {
        continue;
      }
      if (!canReadConfidential(currentUser, doc.confidentiality)) continue;
      if (!isWithinUserScope(currentUser, doc.locationId, state.locations, strictScope)) continue;
      if (!descendantIds.has(doc.locationId)) continue;
      if (allowedDeptModules && !allowedDeptModules.has(doc.module)) continue;
      if (periodFilter !== 'ALL' && doc.reportingPeriod !== periodFilter) continue;
      if (selectedActivityObj && doc.module !== selectedActivityObj.module) continue;

      const locName = locMap.get(doc.locationId)?.name || doc.locationId;
      const spatial = resolveSpatialInfo(doc.locationId, doc.linkedRecordId);
      const uploaderName = userMap.get(doc.createdByUserId)?.name || doc.createdByUserId;
      const firstAtt = doc.attachments[0];
      const links = resolveLinks(doc.linkedRecordId);

      rows.push({
        id: `doc-${doc.id}`,
        entityId: doc.id,
        sourceKind: 'DOCUMENT',
        title: doc.title,
        code: doc.docCode,
        fileName: firstAtt?.fileName || `${doc.docCode}.pdf`,
        mimeType: firstAtt?.mimeType || doc.templateType,
        sizeBytes: firstAtt?.sizeBytes ?? null,
        checksum: firstAtt?.checksum ?? null,
        attachmentId: firstAtt?.id,
        module: doc.module,
        locationId: doc.locationId,
        locationName: locName,
        reportingPeriod: doc.reportingPeriod,
        coordinateQuality: spatial.coordinateQuality,
        latitude: spatial.latitude,
        longitude: spatial.longitude,
        status: doc.status,
        verifiedIntegrity: Boolean(firstAtt?.checksum),
        uploadedAt: doc.updatedAt || doc.createdAt,
        uploaderName,
        summary: doc.summary,
        ...links,
        versions: doc.versions,
        auditTrail: safeAudit.filter((a) => a.entityId === doc.id || a.entityId === doc.linkedRecordId),
      });
    }

    for (const ev of state.evidenceAttachments || []) {
      if (
        ev.module === 'M15' ||
        ev.confidentiality === 'CONFIDENTIAL_M15' ||
        ev.confidentiality === 'CONFIDENTIAL_HR'
      ) {
        continue;
      }
      if (!canReadConfidential(currentUser, ev.confidentiality)) continue;
      if (!isWithinUserScope(currentUser, ev.locationId, state.locations, strictScope)) continue;
      if (!descendantIds.has(ev.locationId)) continue;
      if (allowedDeptModules && ev.module !== 'ALL' && !allowedDeptModules.has(ev.module)) {
        continue;
      }
      if (selectedActivityObj && ev.module !== 'ALL' && ev.module !== selectedActivityObj.module) {
        continue;
      }

      const locName = locMap.get(ev.locationId)?.name || ev.locationId;
      const spatial = resolveSpatialInfo(ev.locationId, ev.entityId);
      const links = resolveLinks(ev.entityId);
      rows.push({
        id: `ev-${ev.id}`,
        entityId: ev.entityId,
        sourceKind: 'EVIDENCE_ATTACHMENT',
        title: ev.fileName,
        code: ev.entityId,
        fileName: ev.fileName,
        mimeType: ev.mimeType,
        sizeBytes: ev.sizeBytes,
        checksum: ev.sha256Checksum,
        attachmentId: ev.id,
        module: ev.module,
        locationId: ev.locationId,
        locationName: locName,
        coordinateQuality: spatial.coordinateQuality,
        latitude: spatial.latitude,
        longitude: spatial.longitude,
        status: ev.verifiedIntegrity ? 'VERIFIED' : 'PENDING_REVIEW',
        verifiedIntegrity: ev.verifiedIntegrity,
        uploadedAt: ev.uploadedAt,
        uploaderName: userMap.get(ev.uploadedByUserId)?.name || ev.uploadedByUserId,
        ...links,
        auditTrail: safeAudit.filter((a) => a.entityId === ev.entityId || a.entityId === ev.id),
      });
    }

    return rows.sort((a, b) => b.uploadedAt - a.uploadedAt);
  }, [
    state.documents,
    state.evidenceAttachments,
    state.records,
    state.tasks,
    state.monitoringRecords,
    state.auditLog,
    currentUser,
    state.locations,
    strictScope,
    descendantIds,
    allowedDeptModules,
    periodFilter,
    selectedActivityObj,
    locMap,
    userMap,
  ]);

  const filteredEvidenceRows = useMemo(() => {
    const q = evidenceSearch.trim().toLowerCase();
    return evidenceRows.filter((row) => {
      if (coordFilter !== 'ALL' && row.coordinateQuality !== coordFilter) return false;
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (q) {
        const hay = `${row.title} ${row.code} ${row.fileName} ${row.checksum || ''} ${row.locationName} ${row.module} ${row.linkedTask?.id || ''} ${row.linkedTask?.title || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [evidenceRows, coordFilter, statusFilter, evidenceSearch]);

  const selectedUnit = locMap.get(selectedLocationId);
  const canUploadEvidence =
    !isReadOnlyAccount(currentUser) &&
    getRoleProfile(currentUser.roleCode).canCreateOperational &&
    Boolean(onSaveDocument);

  const handleDownloadEvidence = async (row: EvidenceDetailItem) => {
    setDownloadFeedback(null);
    if (!row.attachmentId) {
      setSelectedEvidenceItem(row);
      return;
    }
    const blob = await loadAttachmentBlob(row.attachmentId);
    if (!blob) {
      setDownloadFeedback(
        `Binary payload for "${row.fileName}" is not cached locally on this device (checksum ${row.checksum ? `${row.checksum.slice(0, 12)}…` : 'unavailable'}).`
      );
      return;
    }
    triggerBinaryDownload(row.fileName, blob);
  };

  const handleUploadEvidenceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveDocument) return;
    if (!uploadFile) {
      setUploadFeedback({ tone: 'danger', text: 'Select an evidence file to upload.' });
      return;
    }
    if (uploadFile.size > MAX_ATTACHMENT_BYTES) {
      setUploadFeedback({
        tone: 'danger',
        text: 'Evidence file exceeds the 5 MB offline attachment limit.',
      });
      return;
    }
    if (uploadModule === 'M15') {
      setUploadFeedback({
        tone: 'danger',
        text: 'M15 confidential intake documents must be uploaded inside the protected M15 Safeguard workspace.',
      });
      return;
    }

    setUploadBusy(true);
    setUploadFeedback(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read local evidence file.'));
        reader.readAsDataURL(uploadFile);
      });

      const now = Date.now();
      const docId = generateSecureId('doc');
      const attId = generateSecureId('att');
      const { checksum } = await saveAttachmentBlob({
        id: attId,
        docId,
        fileName: uploadFile.name,
        mimeType: uploadFile.type || 'application/octet-stream',
        sizeBytes: uploadFile.size,
        dataUrl,
        confidential: false,
      });

      const meta: DocumentAttachmentMeta = {
        id: attId,
        docId,
        fileName: uploadFile.name,
        mimeType: uploadFile.type || 'application/octet-stream',
        sizeBytes: uploadFile.size,
        checksum,
        confidential: false,
        source: 'UPLOAD',
        addedAt: now,
        addedByUserId: currentUser.id,
      };

      const targetLocId = uploadLocationId || selectedLocationId || 'loc-oromia';
      const titleText = uploadTitle.trim() || `Field Evidence — ${uploadFile.name}`;
      const newDoc: DocumentRecord = {
        id: docId,
        docCode: `EVD-${docId.slice(-6).toUpperCase()}`,
        title: titleText,
        summary: `Field evidence uploaded for ${locMap.get(targetLocId)?.name || targetLocId}${
          uploadLinkedEntityId ? ` (linked to ${uploadLinkedEntityId})` : ''
        }.`,
        templateType: 'FIELD_REPORT',
        module: uploadModule,
        locationId: targetLocId,
        reportingPeriod: uploadPeriod,
        confidentiality: 'PUBLIC_INTERNAL',
        status: 'DRAFT',
        content: `Evidence Title: ${titleText}\nFile: ${uploadFile.name}\nSHA-256: ${checksum}\nLinked Entity: ${uploadLinkedEntityId || 'None'}`,
        linkedRecordId: uploadLinkedEntityId || undefined,
        currentVersion: 1,
        versions: [
          {
            versionNumber: 1,
            savedAt: now,
            savedByUserId: currentUser.id,
            changeNote: 'Uploaded in Service Map & Evidence Center',
            title: titleText,
            summary: `Evidence attachment SHA-256 ${checksum.slice(0, 12)}…`,
            content: `Evidence Title: ${titleText}\nFile: ${uploadFile.name}\nSHA-256: ${checksum}\nLinked Entity: ${uploadLinkedEntityId || 'None'}`,
          },
        ],
        attachments: [meta],
        recipients: [],
        organizationUnitId: state.config.organizationUnitId,
        createdByUserId: currentUser.id,
        createdAt: now,
        updatedAt: now,
      };

      const saveRes = await onSaveDocument(newDoc, true);
      if (!saveRes.ok) {
        setUploadFeedback({
          tone: 'danger',
          text: saveRes.error || 'Document permission check blocked evidence upload.',
        });
        setUploadBusy(false);
        return;
      }

      if (onAttachmentSaved) {
        await onAttachmentSaved(newDoc, meta);
      }

      setUploadTitle('');
      setUploadFile(null);
      setShowUploadForm(false);
      setUploadFeedback({
        tone: 'success',
        text: `Evidence "${titleText}" saved with SHA-256 ${checksum.slice(0, 12)}… and queued for offline sync.`,
      });
    } catch (err) {
      setUploadFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Unable to save field evidence attachment.',
      });
    } finally {
      setUploadBusy(false);
    }
  };

  const singleModuleFilter =
    allowedDeptModules && allowedDeptModules.size === 1
      ? Array.from(allowedDeptModules)[0]
      : selectedActivityObj?.module || 'ALL';

  const headerTitle =
    mode === 'evidence'
      ? 'Field Evidence & Document Center'
      : mode === 'layers'
        ? 'Geographic Layers & Spatial Provenance'
        : mode === 'monitoring'
          ? 'Field Monitoring Workspace'
          : mode === 'offline_sync'
            ? 'Offline GIS & Synchronization'
            : 'Service Map & Evidence Center';

  return (
    <div className="space-y-5">
      {/* Top Institutional Service Map & Evidence Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Spatial Intelligence &amp; Field Evidence</span>
              <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold normal-case text-amber-900">
                <Lock className="h-3 w-3" aria-hidden="true" />
                M15 Safeguard &amp; HR PII Strictly Excluded
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#0F2942] tracking-tight">
              {headerTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              People · Water · Land · Agriculture · Field Evidence · Selected Scope:{' '}
              <strong className="text-[#0F2942]">
                {selectedUnit?.name || 'Oromia Regional State'}
              </strong>
              {selectedUnit?.coordinateQuality && (
                <span className="ml-2 font-mono text-[11px] text-slate-500">
                  ({selectedUnit.coordinateQuality})
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs gap-0.5"
              role="tablist"
              aria-label="Service Map and Evidence modes"
            >
              {[
                { id: 'map' as const, label: 'Service Map', icon: MapPin },
                { id: 'layers' as const, label: 'Geographic Layers', icon: Layers },
                { id: 'monitoring' as const, label: 'Field Monitoring', icon: ClipboardList },
                {
                  id: 'evidence' as const,
                  label: `Evidence Center (${evidenceRows.length})`,
                  icon: FolderOpen,
                },
                { id: 'offline_sync' as const, label: 'Offline GIS & Sync', icon: Database },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChangeMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? tab.id === 'evidence'
                          ? 'bg-[#15803D] text-white'
                          : 'bg-[#0F2942] text-white'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
            {onOpenLocationRegister && (
              <Button variant="outline" size="sm" onClick={onOpenLocationRegister}>
                Location Register
              </Button>
            )}
          </div>
        </div>

        {/* Context-Preserving Department, Activity, and Reporting-Period Filter Strip */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <StandardSelect
            aria-label="Filter Service Map and Evidence by Department"
            value={departmentFilter}
            onChange={(e) => {
              setDepartmentFilter(e.target.value);
              setActivityFilter('ALL');
            }}
            className="text-xs"
          >
            <option value="ALL">All Departments (D01–D18)</option>
            {APPROVED_DEPARTMENTS_18.map((d) => (
              <option key={d.code} value={d.code}>
                {d.code} — {d.name}
              </option>
            ))}
          </StandardSelect>

          <StandardSelect
            aria-label="Filter Service Map and Evidence by Activity"
            value={activityFilter}
            onChange={(e) => setActivityFilter(e.target.value)}
            className="text-xs"
          >
            <option value="ALL">All Planned Activities ({safeActivities.length})</option>
            {safeActivities.map((act) => (
              <option key={act.id} value={act.id}>
                {act.activityCode} — {act.title} ({act.module})
              </option>
            ))}
          </StandardSelect>

          <StandardSelect
            aria-label="Filter Service Map and Evidence by Reporting Period"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="text-xs"
          >
            <option value="ALL">All Reporting Periods</option>
            {availablePeriods.map((p) => (
              <option key={p} value={p}>
                Period: {p}
              </option>
            ))}
          </StandardSelect>
        </div>

        {/* 6-Step Institutional Traceability Flow */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-[11px] text-slate-600">
          <span className="font-bold uppercase tracking-wider text-slate-500 mr-1">
            Traceability:
          </span>
          <button
            type="button"
            onClick={() =>
              onNavigate?.('home', undefined, {
                locationId: selectedLocationId,
                departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
              })
            }
            className="font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            1. Institution
          </button>
          <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <button
            type="button"
            onClick={() =>
              onNavigate?.('department', departmentFilter !== 'ALL' ? departmentFilter : undefined, {
                locationId: selectedLocationId,
                departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
              })
            }
            className="font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            2. Department (D01–D18)
          </button>
          <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onChangeMode('monitoring')}
            className="font-semibold text-[#15803D] hover:underline cursor-pointer"
          >
            3. Field Monitoring ({safeRecords.length} spatial records)
          </button>
          <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <button
            type="button"
            onClick={() =>
              onNavigate?.('tasks', 'my_tasks', {
                locationId: selectedLocationId,
                departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
              })
            }
            className="font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            4. Field Tasks ({safeTasks.length})
          </button>
          <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onChangeMode('evidence')}
            className="font-semibold text-[#15803D] hover:underline cursor-pointer"
          >
            5. Evidence &amp; Reports ({evidenceRows.length})
          </button>
          <ArrowRight className="h-3 w-3 text-slate-400" aria-hidden="true" />
          <button
            type="button"
            onClick={() =>
              onNavigate?.('dashboard', undefined, {
                locationId: selectedLocationId,
                departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
              })
            }
            className="font-semibold text-[#0F2942] hover:underline cursor-pointer"
          >
            6. Performance
          </button>
        </div>
      </div>

      {downloadFeedback && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          {downloadFeedback}
        </div>
      )}

      {/* ================= 1. GEOGRAPHIC OVERVIEW (SERVICE MAP) ================= */}
      {mode === 'map' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Left Rail: Coverage Summary & Assigned Field Tasks */}
          <div className="xl:col-span-3 space-y-4">
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2942] flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                  Coverage Overview
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('department')}
                  className="text-[11px] font-semibold text-[#15803D] hover:underline"
                >
                  Departments →
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] text-slate-500 uppercase">Departments</div>
                  <div className="font-mono text-sm font-bold text-[#0F2942]">D01–D18</div>
                  <div className="text-[10px] text-slate-500">18 directories</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] text-slate-500 uppercase">Public Streams</div>
                  <div className="font-mono text-sm font-bold text-[#15803D]">M01–M14</div>
                  <div className="text-[10px] text-slate-500">M15 excluded</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] text-slate-500 uppercase">Records in Scope</div>
                  <div className="font-mono text-base font-bold tabular-nums text-[#0F2942]">
                    {safeRecords.length}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {verifiedGpsCount} GPS · {centroidCount} Centroid
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                  <div className="text-[10px] text-slate-500 uppercase">Evidence Items</div>
                  <div className="font-mono text-base font-bold tabular-nums text-[#15803D]">
                    {evidenceRows.length}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {evidenceRows.filter((e) => e.verifiedIntegrity).length} checksummed
                  </div>
                </div>
              </div>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2942]">Field Tasks in Scope</span>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate?.('tasks', 'my_tasks', {
                      locationId: selectedLocationId,
                      departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                      reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                    })
                  }
                  className="text-[11px] font-semibold text-[#15803D] hover:underline"
                >
                  Board →
                </button>
              </div>
              {safeTasks.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No field tasks matching the active department and location scope.
                </div>
              ) : (
                <ul className="space-y-2 text-xs">
                  {safeTasks.slice(0, 5).map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate?.('tasks', 'my_tasks', {
                            taskId: t.id,
                            locationId: t.locationId,
                            departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                            reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                          })
                        }
                        className="w-full text-left rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-2 space-y-1 hover:border-[#0F2942]"
                      >
                        <div className="font-semibold text-[#0F2942] leading-snug">{t.title}</div>
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                          <span className="font-mono">
                            {t.module} · Due {t.dueDate || '—'}
                          </span>
                          <StatusBadge status={t.status} size="sm" />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() =>
                  onNavigate?.('tasks', 'my_tasks', {
                    locationId: selectedLocationId,
                    departmentCode: departmentFilter !== 'ALL' ? departmentFilter : undefined,
                    reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                  })
                }
              >
                Open Operations Board ({safeTasks.length})
              </Button>
            </Card>
          </div>

          {/* Center Viewport: Interactive Offline + Satellite Map & Spatial Alerts */}
          <div className="xl:col-span-6 space-y-4">
            <OromiaMapView
              locations={state.locations}
              geoJsonBoundaries={state.geoJsonBoundaries}
              records={safeRecords}
              currentUser={currentUser}
              selectedLocationId={selectedLocationId}
              onSelectLocation={onSelectLocation}
              heightClass="h-[480px]"
              layerConfig={layerConfig}
              onLayerConfigChange={setLayerConfig}
              externalModuleFilter={singleModuleFilter}
              externalPeriodFilter={periodFilter}
            />

            <Card className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2942] flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  Recent Field &amp; Verification Alerts
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {safeAlerts.length} active notice(s)
                </span>
              </div>
              {safeAlerts.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No unread operational alerts in the selected jurisdiction.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                  {safeAlerts.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 space-y-0.5"
                    >
                      <div className="font-semibold text-[#0F2942]">{n.title}</div>
                      <div className="text-[11px] text-slate-600 line-clamp-2">{n.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Right Rail: Workstream Indicators & Recent Evidence */}
          <div className="xl:col-span-3 space-y-4">
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2942] flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                  Workstream Indicators
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('planning', 'monitoring_indicators')}
                  className="text-[11px] font-semibold text-[#15803D] hover:underline"
                >
                  All →
                </button>
              </div>
              {safeWorkstreamIndicators.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No recorded indicator values in this scope.
                </div>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {safeWorkstreamIndicators.slice(0, 5).map((ind) => (
                    <div
                      key={ind.id}
                      className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[10px] text-[#15803D] font-bold">
                            {ind.code} · {ind.module}
                          </div>
                          <div className="font-semibold text-[#0F2942] truncate">{ind.name}</div>
                        </div>
                        <span className="font-mono font-bold tabular-nums text-[#0F2942] shrink-0">
                          {ind.actualLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Target: {ind.targetLabel}</span>
                        <span className="font-mono font-semibold">
                          {ind.progressPct !== null ? `${ind.progressPct}%` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-[#15803D]"
                          style={{ width: `${ind.progressPct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F2942] flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                  Recent Evidence &amp; Docs
                </span>
                <button
                  type="button"
                  onClick={() => onChangeMode('evidence')}
                  className="text-[11px] font-semibold text-[#15803D] hover:underline"
                >
                  View All →
                </button>
              </div>
              {evidenceRows.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No field evidence documents recorded in this location scope.
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {evidenceRows.slice(0, 4).map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEvidenceItem(ev)}
                      className="w-full text-left rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5 space-y-1 hover:border-[#0F2942]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 font-semibold text-[#0F2942] truncate">
                          <FileText className="h-3 w-3 shrink-0 text-[#15803D]" aria-hidden="true" />
                          <span className="truncate">{ev.title}</span>
                        </span>
                        <StatusBadge status={ev.status} size="sm" />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500">
                        <span>
                          {ev.locationName} · {ev.coordinateQuality}
                        </span>
                        <span className="font-mono">
                          {ev.checksum ? `SHA ${ev.checksum.slice(0, 8)}…` : ev.code}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={() => onChangeMode('evidence')}
              >
                Open Evidence Register ({evidenceRows.length})
              </Button>
            </Card>
          </div>
        </div>
      )}

      {/* ================= 3. GEOGRAPHIC LAYERS VIEW ================= */}
      {mode === 'layers' && (
        <GeographicLayersPanel
          state={state}
          safeRecords={safeRecords}
          selectedLocationId={selectedLocationId}
          layerConfig={layerConfig}
          onChangeLayerConfig={setLayerConfig}
          onOpenMapWithLayers={() => onChangeMode('map')}
          onOpenLocationRegister={onOpenLocationRegister}
        />
      )}

      {/* ================= 4. FIELD MONITORING WORKSPACE ================= */}
      {mode === 'monitoring' && (
        <FieldMonitoringWorkspace
          state={state}
          currentUser={currentUser}
          selectedLocationId={selectedLocationId}
          descendantIds={descendantIds}
          allowedDeptModules={allowedDeptModules}
          periodFilter={periodFilter}
          activityFilter={activityFilter}
          safeRecords={safeRecords}
          safeTasks={safeTasks}
          onSaveMonitoringRecord={onSaveMonitoringRecord}
          onFocusLocationOnMap={(locId) => {
            onSelectLocation(locId);
            onChangeMode('map');
          }}
          onNavigate={onNavigate}
        />
      )}

      {/* ================= 5. EVIDENCE CENTER VIEW ================= */}
      {mode === 'evidence' && (
        <div className="space-y-4">
          {uploadFeedback && (
            <InlineAlert tone={uploadFeedback.tone}>{uploadFeedback.text}</InlineAlert>
          )}

          {/* Evidence Filters Bar */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Filter className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Evidence &amp; Spatial Provenance Filters</span>
              </div>
              {canUploadEvidence && (
                <Button
                  variant={showUploadForm ? 'outline' : 'secondary'}
                  size="sm"
                  icon={<Upload className="h-3.5 w-3.5" />}
                  onClick={() => setShowUploadForm((v) => !v)}
                >
                  {showUploadForm ? 'Close Upload Form' : 'Upload Field Evidence'}
                </Button>
              )}
            </div>

            {showUploadForm && canUploadEvidence && (
              <form
                onSubmit={handleUploadEvidenceSubmit}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs"
              >
                <div className="font-bold text-[#0F2942]">
                  Attach SHA-256 Verified Field Evidence (Public Internal M01–M14)
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <FormField label="Evidence Title" htmlFor="ev-upload-title" required>
                    <StandardInput
                      id="ev-upload-title"
                      type="text"
                      value={uploadTitle}
                      onChange={(e) => setUploadTitle(e.target.value)}
                      placeholder="e.g. Adaa Irrigation Site Verification Photo"
                    />
                  </FormField>

                  <FormField label="Workstream (M01–M14)" htmlFor="ev-upload-module">
                    <StandardSelect
                      id="ev-upload-module"
                      value={uploadModule}
                      onChange={(e) => setUploadModule(e.target.value as ModuleCode)}
                    >
                      {Object.values(MODULE_METADATA)
                        .filter((m) => m.code !== 'M15')
                        .map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.code}: {m.shortName}
                          </option>
                        ))}
                    </StandardSelect>
                  </FormField>

                  <FormField label="Administrative Unit" htmlFor="ev-upload-loc">
                    <StandardSelect
                      id="ev-upload-loc"
                      value={uploadLocationId}
                      onChange={(e) => setUploadLocationId(e.target.value)}
                    >
                      {state.locations
                        .filter((l) => descendantIds.has(l.id))
                        .slice(0, 120)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.level}: {l.name}
                          </option>
                        ))}
                    </StandardSelect>
                  </FormField>

                  <FormField label="Reporting Period" htmlFor="ev-upload-period">
                    <StandardSelect
                      id="ev-upload-period"
                      value={uploadPeriod}
                      onChange={(e) => setUploadPeriod(e.target.value)}
                    >
                      {(availablePeriods.length > 0
                        ? availablePeriods
                        : ['2026-Q4', '2026-Q3', '2026-Q2']
                      ).map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </StandardSelect>
                  </FormField>

                  <FormField
                    label="Link to Task or Spatial Record"
                    htmlFor="ev-upload-link"
                    className="sm:col-span-2"
                  >
                    <StandardSelect
                      id="ev-upload-link"
                      value={uploadLinkedEntityId}
                      onChange={(e) => setUploadLinkedEntityId(e.target.value)}
                    >
                      <option value="">No direct entity link (Jurisdiction-scoped)</option>
                      {safeTasks.slice(0, 25).map((t) => (
                        <option key={t.id} value={t.id}>
                          Task: {t.title} ({t.module})
                        </option>
                      ))}
                      {safeRecords.slice(0, 25).map((r) => (
                        <option key={r.id} value={r.id}>
                          Record: {r.referenceCode} — {r.title}
                        </option>
                      ))}
                    </StandardSelect>
                  </FormField>

                  <FormField
                    label="Evidence File (max 5 MB, SHA-256 hashed)"
                    htmlFor="ev-upload-file"
                    className="sm:col-span-2"
                    required
                  >
                    <input
                      id="ev-upload-file"
                      type="file"
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                      className="block w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#0F2942]"
                    />
                  </FormField>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowUploadForm(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="secondary" disabled={uploadBusy}>
                    {uploadBusy ? 'Hashing & Saving…' : 'Hash & Attach Evidence'}
                  </Button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <StandardInput
                  type="search"
                  aria-label="Search evidence by title, filename, checksum, or location"
                  placeholder="Search title, file, SHA-256, or location..."
                  value={evidenceSearch}
                  onChange={(e) => setEvidenceSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
              <StandardSelect
                aria-label="Filter evidence by coordinate provenance"
                value={coordFilter}
                onChange={(e) =>
                  setCoordFilter(
                    e.target.value as
                      | 'ALL'
                      | 'VERIFIED_GPS'
                      | 'CENTROID_ESTIMATED'
                      | 'UNVERIFIED'
                  )
                }
              >
                <option value="ALL">All Coordinate Sources</option>
                <option value="VERIFIED_GPS">Verified Field GPS</option>
                <option value="CENTROID_ESTIMATED">Estimated Admin Centroid</option>
                <option value="UNVERIFIED">Unverified Location</option>
              </StandardSelect>
              <StandardSelect
                aria-label="Filter evidence by verification status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Document / Evidence Statuses</option>
                <option value="APPROVED">Approved</option>
                <option value="VERIFIED">Verified</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="DRAFT">Draft</option>
                <option value="RETURNED">Returned</option>
              </StandardSelect>
            </div>
          </Card>

          {/* Evidence Register Table */}
          <DataTableContainer
            title={`Evidence & Spatial Verification Register (${filteredEvidenceRows.length})`}
            subtitle="Consolidated register with SHA-256 integrity hashes, coordinate provenance, and detail inspection. Confidential M15 & HR documents are excluded."
            toolbar={
              <Button variant="outline" size="sm" onClick={() => onNavigate?.('documents')}>
                Open Document Manager
              </Button>
            }
          >
            {filteredEvidenceRows.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  title="No Evidence Items Matching Active Filters"
                  description="Attach field evidence above, via Operations Board Tasks, or via Document Manager, or adjust department/coordinate filters."
                />
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Evidence / Document</th>
                    <th className="px-3 py-2.5 font-semibold">Workstream &amp; Link</th>
                    <th className="px-3 py-2.5 font-semibold">Location &amp; Coordinates</th>
                    <th className="px-3 py-2.5 font-semibold">SHA-256 Integrity</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvidenceRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F2942]">{row.title}</div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {row.code} · {row.fileName}
                          {row.sizeBytes !== null
                            ? ` (${(row.sizeBytes / 1024).toFixed(1)} KB)`
                            : ''}{' '}
                          · By {row.uploaderName}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[11px]">
                        <div className="font-mono text-[#15803D]">
                          {row.module}
                          {row.module !== 'ALL' && MODULE_METADATA[row.module]
                            ? ` · ${MODULE_METADATA[row.module].shortName}`
                            : ''}
                        </div>
                        {row.linkedTask && (
                          <div className="text-[10px] text-slate-500">
                            Task: {row.linkedTask.title}
                          </div>
                        )}
                        {!row.linkedTask && row.linkedRecord && (
                          <div className="text-[10px] text-slate-500">
                            Record: {row.linkedRecord.referenceCode}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-800">{row.locationName}</div>
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            row.coordinateQuality === 'VERIFIED_GPS'
                              ? 'bg-emerald-50 text-[#15803D]'
                              : row.coordinateQuality === 'CENTROID_ESTIMATED'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {row.coordinateQuality}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-slate-700">
                        {row.checksum ? (
                          <span className="inline-flex items-center gap-1 text-[#15803D]">
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {row.checksum.slice(0, 16)}…
                          </span>
                        ) : (
                          <span className="text-slate-400">Document metadata only</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={row.status} size="sm" />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            icon={<Eye className="h-3.5 w-3.5" />}
                            onClick={() => setSelectedEvidenceItem(row)}
                          >
                            Inspect
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            icon={
                              row.attachmentId ? (
                                <Download className="h-3.5 w-3.5" />
                              ) : (
                                <FileText className="h-3.5 w-3.5" />
                              )
                            }
                            onClick={() => handleDownloadEvidence(row)}
                          >
                            {row.attachmentId ? 'Download' : 'Open'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </DataTableContainer>
        </div>
      )}

      {/* ================= 7. OFFLINE GIS & SYNCHRONIZATION ================= */}
      {mode === 'offline_sync' && (
        <OfflineGisSyncPanel
          state={state}
          currentUser={currentUser}
        />
      )}

      {/* ================= 6. EVIDENCE DETAIL PANEL ================= */}
      <EvidenceDetailPanel
        item={selectedEvidenceItem}
        locationChain={
          selectedEvidenceItem
            ? getLocationPath(selectedEvidenceItem.locationId, state.locations)
            : []
        }
        departmentCode={departmentFilter !== 'ALL' ? departmentFilter : undefined}
        reportingPeriod={periodFilter !== 'ALL' ? periodFilter : undefined}
        onClose={() => setSelectedEvidenceItem(null)}
        onFocusLocationOnMap={(locId) => {
          onSelectLocation(locId);
          setSelectedEvidenceItem(null);
          onChangeMode('map');
        }}
        onNavigate={onNavigate}
      />
    </div>
  );
};
