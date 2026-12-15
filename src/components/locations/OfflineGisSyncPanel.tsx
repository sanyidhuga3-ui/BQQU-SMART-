import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { isIndexedDbActive } from '../../lib/indexedDbRepository';
import {
  getSyncDiagnostics,
  promoteLocalSavedToQueued,
  readSyncQueueV2,
  rebaseAndRetryMutationDurable,
  recoverInterruptedSyncItemsDurable,
  resolveConflictAcceptServerDurable,
  runCanonicalSyncCycle,
  subscribeSyncState,
  type SyncQueueEntry,
} from '../../lib/syncEngine';
import type { CentralAppState, UserAccount } from '../../types/bqqu';
import {
  Button,
  Card,
  DataTableContainer,
  InlineAlert,
  MetricCard,
  SectionHeader,
  StatusBadge,
} from '../ui';

export interface OfflineGisSyncPanelProps {
  state: CentralAppState;
  currentUser: UserAccount;
  onAfterSyncPull?: () => void;
}

function isConfidentialSyncEntry(entry: SyncQueueEntry): boolean {
  if (entry.confidential) return true;
  if (entry.entityType === 'HR') return true;
  const payload = entry.payload || {};
  if (payload.module === 'M15') return true;
  if (
    payload.confidentiality === 'CONFIDENTIAL_M15' ||
    payload.confidentiality === 'CONFIDENTIAL_HR'
  ) {
    return true;
  }
  if (entry.attachmentMeta?.module === 'M15') return true;
  if (
    entry.attachmentMeta?.confidentiality === 'CONFIDENTIAL_M15' ||
    entry.attachmentMeta?.confidentiality === 'CONFIDENTIAL_HR'
  ) {
    return true;
  }
  return false;
}

export const OfflineGisSyncPanel: React.FC<OfflineGisSyncPanelProps> = ({
  state,
  onAfterSyncPull,
}) => {
  const [syncTick, setSyncTick] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'success' | 'warning' | 'danger';
    text: string;
  } | null>(null);

  useEffect(() => subscribeSyncState(() => setSyncTick((t) => t + 1)), []);

  const syncDiag = useMemo(() => getSyncDiagnostics(), [syncTick, state.lastSavedAt]);
  const allEntries = useMemo(() => readSyncQueueV2(), [syncTick, state.lastSavedAt]);

  // Strictly redact & exclude M15 / CONFIDENTIAL_HR entries even for ADMIN / CASE_OFFICER
  const publicGisQueueEntries = useMemo(
    () =>
      allEntries
        .filter((entry) => !isConfidentialSyncEntry(entry))
        .sort((a, b) => {
          const prio = (s: SyncQueueEntry['status']) =>
            s === 'CONFLICT'
              ? 0
              : s === 'RETRY_REQUIRED'
                ? 1
                : s === 'REJECTED'
                  ? 2
                  : s === 'QUEUED' || s === 'LOCAL_SAVED'
                    ? 3
                    : 4;
          const d = prio(a.status) - prio(b.status);
          return d !== 0 ? d : b.createdAt - a.createdAt;
        }),
    [allEntries]
  );

  const publicConflictEntries = useMemo(
    () =>
      publicGisQueueEntries.filter(
        (e) => e.status === 'CONFLICT' || e.status === 'RETRY_REQUIRED' || e.status === 'REJECTED'
      ),
    [publicGisQueueEntries]
  );

  const pendingFieldQueueCount = useMemo(
    () =>
      publicGisQueueEntries.filter(
        (e) =>
          e.status === 'LOCAL_SAVED' ||
          e.status === 'QUEUED' ||
          e.status === 'SYNCING' ||
          e.status === 'RETRY_REQUIRED'
      ).length,
    [publicGisQueueEntries]
  );

  const nonConfidentialAttachmentCount = useMemo(() => {
    const docAtts = state.documents
      .filter(
        (d) =>
          d.module !== 'M15' &&
          d.confidentiality !== 'CONFIDENTIAL_M15' &&
          d.confidentiality !== 'CONFIDENTIAL_HR'
      )
      .reduce((acc, d) => acc + d.attachments.length, 0);
    const evAtts = (state.evidenceAttachments || []).filter(
      (e) =>
        e.module !== 'M15' &&
        e.confidentiality !== 'CONFIDENTIAL_M15' &&
        e.confidentiality !== 'CONFIDENTIAL_HR'
    ).length;
    return Math.max(docAtts, evAtts);
  }, [state.documents, state.evidenceAttachments]);

  const isBrowserOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const idbDurable = isIndexedDbActive();

  const handleRunSync = async (forceRetry: boolean) => {
    setBusyAction(forceRetry ? 'retry' : 'sync');
    setStatusFeedback(null);
    try {
      if (forceRetry) {
        promoteLocalSavedToQueued();
      }
      const res = await runCanonicalSyncCycle({
        forceRetry,
        includePull: true,
      });
      if (!res.executed) {
        setStatusFeedback({
          tone: 'warning',
          text:
            res.authExpired
              ? 'Authentication session expired. Re-authenticate before syncing queued offline changes.'
              : 'Device is offline or sync cycle deferred. Local IndexedDB cache remains intact.',
        });
      } else {
        onAfterSyncPull?.();
        setStatusFeedback({
          tone: res.conflictedMutationIds.length > 0 ? 'warning' : 'success',
          text: `Sync complete: ${res.acceptedMutationIds.length} accepted, ${res.conflictedMutationIds.length} conflict(s), ${res.retryRequiredMutationIds.length} scheduled for retry.`,
        });
      }
    } catch (err) {
      setStatusFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Synchronization run failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecoverInterrupted = async () => {
    setBusyAction('recover');
    setStatusFeedback(null);
    try {
      const res = await recoverInterruptedSyncItemsDurable();
      setStatusFeedback({
        tone: 'success',
        text: `Recovered ${res.recoveredCount} interrupted sync item(s) back to QUEUED state.`,
      });
    } catch (err) {
      setStatusFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to recover interrupted queue items.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRebaseRetry = async (clientMutationId: string) => {
    setBusyAction(clientMutationId);
    setStatusFeedback(null);
    const res = await rebaseAndRetryMutationDurable(clientMutationId);
    setBusyAction(null);
    if (!res.ok) {
      setStatusFeedback({
        tone: 'danger',
        text: res.errorMessage || 'Failed to rebase conflicted mutation.',
      });
      return;
    }
    setStatusFeedback({
      tone: 'success',
      text: 'Local mutation rebased onto latest server version and re-queued for sync.',
    });
  };

  const handleAcceptServer = async (clientMutationId: string) => {
    setBusyAction(clientMutationId);
    setStatusFeedback(null);
    const res = await resolveConflictAcceptServerDurable(clientMutationId);
    setBusyAction(null);
    if (!res.ok) {
      setStatusFeedback({
        tone: 'danger',
        text: res.errorMessage || 'Failed to accept server snapshot.',
      });
      return;
    }
    setStatusFeedback({
      tone: 'success',
      text: 'Server version accepted and local conflicting queue item cleared cleanly.',
    });
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Cached Admin Units & Polygons"
          value={`${state.locations.length} / ${state.geoJsonBoundaries.features.length}`}
          detail={`Dataset ${state.config.geoDatasetVersion} · Offline Ready`}
          tone="navy"
        />
        <MetricCard
          label="Cached Evidence Attachments"
          value={nonConfidentialAttachmentCount}
          detail={idbDurable ? 'IndexedDB Durable Storage' : 'Offline Memory Compatibility'}
          tone="green"
        />
        <MetricCard
          label="Pending Field Sync Items"
          value={pendingFieldQueueCount}
          detail={
            syncDiag.lastSuccessfulSyncAt
              ? `Last sync ${new Date(syncDiag.lastSuccessfulSyncAt).toLocaleTimeString()}`
              : 'Not yet synchronized in this session'
          }
          tone={pendingFieldQueueCount > 0 ? 'warning' : 'green'}
        />
        <MetricCard
          label="Conflicts & Recoveries"
          value={publicConflictEntries.length}
          detail={isBrowserOnline ? 'Network link reachable' : 'Offline field mode active'}
          tone={publicConflictEntries.length > 0 ? 'danger' : 'green'}
        />
      </div>

      {statusFeedback && (
        <InlineAlert tone={statusFeedback.tone}>{statusFeedback.text}</InlineAlert>
      )}

      <Card className="space-y-4">
        <SectionHeader
          title="Offline GIS Cache & Field Synchronization Controls"
          subtitle="Synchronize field monitoring logs, spatial records, administrative edits, and SHA-256 evidence payloads without exposing M15 or HR records."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={handleRecoverInterrupted}
                disabled={busyAction !== null}
              >
                Recover Interrupted
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => handleRunSync(true)}
                disabled={busyAction !== null}
              >
                Retry Queued Items
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => handleRunSync(false)}
                disabled={busyAction !== null || syncDiag.syncingNow}
              >
                {syncDiag.syncingNow ? 'Synchronizing…' : 'Sync Now'}
              </Button>
            </div>
          }
        />

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
              {isBrowserOnline ? (
                <Wifi className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              )}
              Connectivity &amp; Vector Basemap
            </div>
            <div className="text-[11px] text-slate-600">
              {isBrowserOnline
                ? 'Online — Satellite/Hybrid tiles available alongside offline GeoJSON boundaries.'
                : 'Offline — Leaflet vector grid and cached Oromia GeoJSON boundaries active.'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
              <HardDrive className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
              Durable Offline Persistence
            </div>
            <div className="text-[11px] text-slate-600">
              {idbDurable
                ? 'IndexedDB stores active for state snapshots, SHA-256 attachment blobs, and sync ledger.'
                : 'Fallback in-memory cache active for unit test / restricted environment.'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[#0F2942]">
              <Lock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              Confidential Cache Redaction
            </div>
            <div className="text-[11px] text-slate-600">
              M15 and CONFIDENTIAL_HR payloads are encrypted separately and strictly omitted from GIS offline sync previews.
            </div>
          </div>
        </div>
      </Card>

      {/* Conflict Resolution Workspace */}
      {publicConflictEntries.length > 0 && (
        <DataTableContainer
          title={`Synchronization Conflicts & Recovery (${publicConflictEntries.length})`}
          subtitle="Resolve stale version conflicts or permanent validation errors without losing offline field observations"
        >
          <div className="divide-y divide-slate-200">
            {publicConflictEntries.map((entry) => (
              <div key={entry.clientMutationId} className="p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                      <span className="font-mono font-bold text-[#0F2942]">
                        {entry.entityType} · {entry.entityId}
                      </span>
                      <StatusBadge status={entry.status} size="sm" />
                    </div>
                    <div className="text-slate-700">
                      {entry.errorMessage || 'Synchronization conflict requires operator decision.'}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      Local Base v{entry.baseVersion ?? 1} · Server v{entry.serverVersion ?? '—'} ·
                      Key {entry.idempotencyKey}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleRebaseRetry(entry.clientMutationId)}
                      disabled={busyAction !== null}
                    >
                      Rebase &amp; Retry Local
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleAcceptServer(entry.clientMutationId)}
                      disabled={busyAction !== null}
                    >
                      Accept Server Version
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </DataTableContainer>
      )}

      {/* Public GIS / Evidence Sync Ledger */}
      <DataTableContainer
        title={`Field Observation & Evidence Sync Queue (${publicGisQueueEntries.length})`}
        subtitle="Filtered durable mutation ledger for spatial records, monitoring logs, locations, and public evidence attachments"
      >
        {publicGisQueueEntries.length === 0 ? (
          <div className="p-5 flex items-center gap-2.5 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
            <span>
              No pending offline field monitoring, GIS, or public evidence items in the sync queue.
            </span>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Entity &amp; Operation</th>
                <th className="px-3 py-2.5 font-semibold">Target ID / File</th>
                <th className="px-3 py-2.5 font-semibold">Queued Time</th>
                <th className="px-3 py-2.5 font-semibold">Retries</th>
                <th className="px-4 py-2.5 text-right font-semibold">Sync State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {publicGisQueueEntries.slice(0, 25).map((entry) => (
                <tr key={entry.clientMutationId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-mono text-[#0F2942] font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <Database className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {entry.entityType} · {entry.operation}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-mono text-slate-800">
                      {entry.attachmentMeta?.fileName || entry.entityId}
                    </div>
                    {entry.attachmentMeta?.checksum && (
                      <div className="font-mono text-[10px] text-[#15803D] flex items-center gap-1">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        SHA {entry.attachmentMeta.checksum.slice(0, 12)}…
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">
                    {new Date(entry.queuedAt || entry.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600">
                    {entry.retryCount}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <StatusBadge status={entry.status} size="sm" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DataTableContainer>
    </div>
  );
};
