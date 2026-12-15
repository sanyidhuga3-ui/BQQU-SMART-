import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Compass,
  Download,
  FileText,
  History,
  Link2,
  MapPin,
  ShieldCheck,
  X,
} from 'lucide-react';
import { loadAttachmentBlob } from '../../lib/offlineStorage';
import { MODULE_METADATA, triggerBinaryDownload } from '../../lib/validation';
import type {
  AuditEntry,
  DocumentVersion,
  LocationUnit,
  ModuleCode,
  MonitoringRecord,
  OperationalRecord,
  RouteKey,
  TaskRecord,
} from '../../types/bqqu';
import type { NavigationPrefillContext } from '../../lib/navigation';
import { Button, Card, StatusBadge } from '../ui';

export interface EvidenceDetailItem {
  id: string;
  entityId: string;
  sourceKind: 'DOCUMENT' | 'EVIDENCE_ATTACHMENT';
  title: string;
  code: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
  checksum: string | null;
  attachmentId?: string;
  module: ModuleCode | 'ALL';
  locationId: string;
  locationName: string;
  reportingPeriod?: string;
  coordinateQuality: 'VERIFIED_GPS' | 'CENTROID_ESTIMATED' | 'UNVERIFIED';
  latitude?: number;
  longitude?: number;
  status: string;
  verifiedIntegrity: boolean;
  uploadedAt: number;
  uploaderName: string;
  summary?: string;
  linkedTask?: TaskRecord;
  linkedRecord?: OperationalRecord;
  linkedMonitoring?: MonitoringRecord;
  versions?: DocumentVersion[];
  auditTrail?: AuditEntry[];
}

export interface EvidenceDetailPanelProps {
  item: EvidenceDetailItem | null;
  locationChain: LocationUnit[];
  departmentCode?: string;
  reportingPeriod?: string;
  onClose: () => void;
  onFocusLocationOnMap?: (locationId: string) => void;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
}

export const EvidenceDetailPanel: React.FC<EvidenceDetailPanelProps> = ({
  item,
  locationChain,
  departmentCode,
  reportingPeriod,
  onClose,
  onFocusLocationOnMap,
  onNavigate,
}) => {
  const [loadingBlob, setLoadingBlob] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [integrityCheckResult, setIntegrityCheckResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setPreviewDataUrl(null);
    setPreviewText(null);
    setIntegrityCheckResult(null);

    if (!item?.attachmentId) {
      return () => {
        active = false;
      };
    }

    setLoadingBlob(true);
    void loadAttachmentBlob(item.attachmentId, item.checksum || undefined)
      .then((dataUrl) => {
        if (!active) return;
        setLoadingBlob(false);
        if (!dataUrl) {
          setIntegrityCheckResult({
            ok: false,
            message: 'Binary file is not cached in local device IndexedDB storage yet.',
          });
          return;
        }
        setPreviewDataUrl(dataUrl);
        if (item.checksum) {
          setIntegrityCheckResult({
            ok: true,
            message: `Local IndexedDB payload verified against SHA-256 ${item.checksum.slice(0, 16)}…`,
          });
        }
        const lowerMime = (item.mimeType || '').toLowerCase();
        if (
          lowerMime.startsWith('text/') ||
          lowerMime === 'application/json' ||
          lowerMime === 'application/csv'
        ) {
          const commaIdx = dataUrl.indexOf(',');
          if (commaIdx !== -1 && dataUrl.slice(0, commaIdx).includes(';base64')) {
            try {
              const decoded = atob(dataUrl.slice(commaIdx + 1));
              setPreviewText(decoded.slice(0, 2400));
            } catch {
              setPreviewText(null);
            }
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadingBlob(false);
        setIntegrityCheckResult({
          ok: false,
          message:
            err instanceof Error ? err.message : 'Checksum verification failed on cached attachment.',
        });
      });

    return () => {
      active = false;
    };
  }, [item]);

  if (!item) return null;

  const isImagePreview =
    Boolean(previewDataUrl) &&
    ((item.mimeType || '').toLowerCase().startsWith('image/') ||
      Boolean(previewDataUrl?.startsWith('data:image/')));

  const handleVerifyIntegrity = async () => {
    if (!item.attachmentId) {
      setIntegrityCheckResult({
        ok: Boolean(item.checksum),
        message: item.checksum
          ? `Document metadata checksum recorded: ${item.checksum}`
          : 'Document record has metadata only; no attached binary payload.',
      });
      return;
    }
    setLoadingBlob(true);
    try {
      const dataUrl = await loadAttachmentBlob(item.attachmentId, item.checksum || undefined);
      setLoadingBlob(false);
      if (!dataUrl) {
        setIntegrityCheckResult({
          ok: false,
          message: 'Local attachment binary is absent from IndexedDB cache.',
        });
        return;
      }
      setPreviewDataUrl(dataUrl);
      setIntegrityCheckResult({
        ok: true,
        message: item.checksum
          ? `SHA-256 cryptographic verification passed (${item.checksum.slice(0, 20)}…).`
          : 'Local cached payload loaded cleanly.',
      });
    } catch (err) {
      setLoadingBlob(false);
      setIntegrityCheckResult({
        ok: false,
        message: err instanceof Error ? err.message : 'SHA-256 integrity verification failed.',
      });
    }
  };

  const handleDownload = async () => {
    if (previewDataUrl) {
      triggerBinaryDownload(item.fileName, previewDataUrl);
      return;
    }
    if (item.attachmentId) {
      const dataUrl = await loadAttachmentBlob(item.attachmentId);
      if (dataUrl) {
        triggerBinaryDownload(item.fileName, dataUrl);
        return;
      }
    }
    onNavigate?.('documents');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
      role="dialog"
      aria-modal="true"
      aria-label={`Evidence detail panel for ${item.title}`}
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl">
        {/* Sticky Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600">
              <span>{item.code}</span>
              <span>·</span>
              <span>
                {item.module}
                {item.module !== 'ALL' && MODULE_METADATA[item.module]
                  ? ` (${MODULE_METADATA[item.module].shortName})`
                  : ''}
              </span>
              {item.reportingPeriod && (
                <>
                  <span>·</span>
                  <span>{item.reportingPeriod}</span>
                </>
              )}
            </div>
            <h2 className="text-base font-bold text-[#0F2942] break-words">{item.title}</h2>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <StatusBadge status={item.status} size="sm" />
              <span className="text-[11px] text-slate-600">
                Uploaded {new Date(item.uploadedAt).toLocaleString()} · By {item.uploaderName}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Evidence Detail Panel"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* File Preview & Actions */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
                <FileText className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                Evidence File &amp; Integrity Preview
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  onClick={handleVerifyIntegrity}
                  disabled={loadingBlob}
                >
                  {loadingBlob ? 'Verifying…' : 'Verify SHA-256'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Download className="h-3.5 w-3.5" />}
                  onClick={handleDownload}
                >
                  {item.attachmentId ? 'Download File' : 'Open Document'}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
              <div>
                <div className="text-[10px] uppercase text-slate-500">File Name</div>
                <div className="font-mono font-semibold text-[#0F2942] break-all">
                  {item.fileName}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500">MIME Type &amp; Size</div>
                <div className="font-mono text-slate-700">
                  {item.mimeType || 'Document'} ·{' '}
                  {item.sizeBytes !== null ? `${(item.sizeBytes / 1024).toFixed(1)} KB` : 'Metadata'}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <div className="text-[10px] uppercase text-slate-500">Integrity Status</div>
                <div className="font-semibold text-[#15803D] flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {item.verifiedIntegrity ? 'SHA-256 Verified' : 'Metadata Logged'}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-mono text-slate-700 break-all">
              <span className="font-semibold text-slate-500">SHA-256 Digest: </span>
              {item.checksum || 'Not computed (document metadata entry)'}
            </div>

            {integrityCheckResult && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  integrityCheckResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                {integrityCheckResult.message}
              </div>
            )}

            {isImagePreview && previewDataUrl && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                <img
                  src={previewDataUrl}
                  alt={item.fileName}
                  className="max-h-64 w-full rounded object-contain bg-white"
                />
              </div>
            )}

            {previewText && (
              <pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800 whitespace-pre-wrap">
                {previewText}
              </pre>
            )}

            {item.summary && (
              <p className="text-xs text-slate-700 leading-relaxed">{item.summary}</p>
            )}
          </Card>

          {/* Coordinate & Administrative Provenance */}
          <Card className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
                <MapPin className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                Spatial Scope &amp; Coordinate Provenance
              </div>
              {onFocusLocationOnMap && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Compass className="h-3.5 w-3.5" />}
                  onClick={() => onFocusLocationOnMap(item.locationId)}
                >
                  Locate on Service Map
                </Button>
              )}
            </div>
            <div className="text-xs text-slate-700">
              {locationChain.length > 0
                ? locationChain.map((u) => u.name).join(' → ')
                : item.locationName}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span
                className={`rounded px-2 py-0.5 font-mono font-semibold ${
                  item.coordinateQuality === 'VERIFIED_GPS'
                    ? 'bg-emerald-50 text-[#15803D]'
                    : item.coordinateQuality === 'CENTROID_ESTIMATED'
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item.coordinateQuality}
              </span>
              {typeof item.latitude === 'number' && typeof item.longitude === 'number' && (
                <span className="font-mono tabular-nums text-slate-600">
                  Lat {item.latitude.toFixed(5)} · Lng {item.longitude.toFixed(5)}
                </span>
              )}
            </div>
          </Card>

          {/* Linked Task, Monitoring & Operational Traceability */}
          <Card className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
              <Link2 className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              Linked Operational, Task &amp; Monitoring Records
            </div>

            {!item.linkedTask && !item.linkedRecord && !item.linkedMonitoring ? (
              <div className="text-xs text-slate-500">
                No cross-linked task, monitoring observation, or field record attached to this item.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {item.linkedTask && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
                    <div>
                      <div className="font-mono text-[10px] text-slate-500">
                        LINKED TASK · {item.linkedTask.id}
                      </div>
                      <div className="font-semibold text-[#0F2942]">{item.linkedTask.title}</div>
                      <div className="text-[11px] text-slate-600">
                        Status {item.linkedTask.status} · Due {item.linkedTask.dueDate || '—'}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        onNavigate?.('tasks', 'my_tasks', {
                          taskId: item.linkedTask!.id,
                          locationId: item.locationId,
                          departmentCode,
                          reportingPeriod: item.reportingPeriod || reportingPeriod,
                        })
                      }
                    >
                      Open Task
                    </Button>
                  </div>
                )}

                {item.linkedRecord && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
                    <div>
                      <div className="font-mono text-[10px] text-slate-500">
                        FIELD RECORD · {item.linkedRecord.referenceCode}
                      </div>
                      <div className="font-semibold text-[#0F2942]">{item.linkedRecord.title}</div>
                      <div className="text-[11px] text-slate-600">
                        Status {item.linkedRecord.status} ·{' '}
                        {item.linkedRecord.coordinateSource || 'CENTROID_ESTIMATED'}
                      </div>
                    </div>
                    <StatusBadge status={item.linkedRecord.status} size="sm" />
                  </div>
                )}

                {item.linkedMonitoring && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3">
                    <div>
                      <div className="font-mono text-[10px] text-slate-500">
                        MONITORING OBSERVATION · {item.linkedMonitoring.reportingPeriod}
                      </div>
                      <div className="font-semibold text-[#0F2942]">
                        <span className="inline-flex items-center gap-1">
                          <ClipboardList className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                          {item.linkedMonitoring.fieldObservations}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono">
                        Actual {item.linkedMonitoring.actualQty ?? '—'} / Planned{' '}
                        {item.linkedMonitoring.plannedQty ?? '—'} {item.linkedMonitoring.unit}
                      </div>
                    </div>
                    <StatusBadge status={item.linkedMonitoring.verificationStatus} size="sm" />
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Version & Verification Audit Timeline */}
          <Card className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F2942]">
              <History className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              Version &amp; Verification Audit Timeline
            </div>

            {item.versions && item.versions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Document Versions ({item.versions.length})
                </div>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {item.versions.map((v) => (
                    <div key={v.versionNumber} className="px-3 py-2 space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-[#0F2942]">
                          v{v.versionNumber}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {new Date(v.savedAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-700">{v.changeNote}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Verification Events ({item.auditTrail?.length || 0})
              </div>
              {!item.auditTrail || item.auditTrail.length === 0 ? (
                <div className="text-xs text-slate-500">
                  No additional audit log events recorded for this evidence ID.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {item.auditTrail.slice(0, 8).map((ev) => (
                    <div key={ev.id} className="px-3 py-2 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#0F2942]">{ev.action}</span>
                        <span className="text-[11px] text-slate-500">
                          {new Date(ev.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-700">{ev.summary}</div>
                      <div className="text-[10px] text-slate-500">
                        Actor: {ev.userName} ({ev.roleCode})
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
