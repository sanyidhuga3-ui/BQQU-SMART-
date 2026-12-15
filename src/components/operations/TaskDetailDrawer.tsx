import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  History,
  Lock,
  MapPin,
  Paperclip,
  RotateCcw,
  ShieldCheck,
  Upload,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  APPROVED_DEPARTMENTS_18,
  DEPARTMENT_MODULE_RELATIONS,
} from '../../data/approvedBaseline/referenceRegisters';
import { generateSecureId } from '../../lib/idGenerator';
import { getLocationPath } from '../../lib/locationHierarchy';
import type { NavigationPrefillContext } from '../../lib/navigation';
import {
  deleteAttachmentBlob,
  loadAttachmentBlob,
  saveAttachmentBlob,
} from '../../lib/offlineStorage';
import {
  canMutateTaskRecord,
  canReadConfidential,
  canTransitionTask,
  getRoleProfile,
  isReadOnlyAccount,
} from '../../lib/permissions';
import { MODULE_METADATA, triggerBinaryDownload } from '../../lib/validation';
import type {
  CentralAppState,
  DocumentAttachmentMeta,
  DocumentRecord,
  ModuleCode,
  RouteKey,
  SaveOperationResult,
  TaskRecord,
  UserAccount,
} from '../../types/bqqu';
import {
  Button,
  IconButton,
  InlineAlert,
  StandardInput,
  StandardSelect,
  StandardTextarea,
  StatusBadge,
} from '../ui';

const ALLOWED_TASK_EVIDENCE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/csv',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export interface TaskDetailDrawerProps {
  task: TaskRecord | null;
  open: boolean;
  onClose: () => void;
  state: CentralAppState;
  currentUser: UserAccount;
  reportingPeriod?: string;
  onSaveTask: (task: TaskRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onSaveDocument?: (doc: DocumentRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onAttachmentSaved?: (
    doc: DocumentRecord,
    meta: DocumentAttachmentMeta
  ) => Promise<SaveOperationResult> | void;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
}

function computeDeadlineDeltaDays(dueDate?: string): number | null {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}/.test(dueDate)) return null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const dueMs = Date.parse(`${dueDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dueMs)) return null;
  return Math.round((dueMs - todayMs) / 86400000);
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  task,
  open,
  onClose,
  state,
  currentUser,
  reportingPeriod,
  onSaveTask,
  onSaveDocument,
  onAttachmentSaved,
  onNavigate,
}) => {
  const titleId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const [progressDraft, setProgressDraft] = useState<number>(0);
  const [returnReason, setReturnReason] = useState<string>('');
  const [supervisorComments, setSupervisorComments] = useState<string>('');
  const [assigneeDraft, setAssigneeDraft] = useState<string>('');
  const [teamDraft, setTeamDraft] = useState<string>('');
  const [dueDateDraft, setDueDateDraft] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!task) return;
    setProgressDraft(task.completionPct ?? (task.status === 'COMPLETED' ? 100 : 0));
    setReturnReason(task.returnReason || '');
    setSupervisorComments(task.supervisorComments || '');
    setAssigneeDraft(task.assigneeUserId);
    setTeamDraft(task.assignedTeam || '');
    setDueDateDraft(task.dueDate || '');
    setFeedback(null);
  }, [task?.id, task?.updatedAt]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const linkedDocuments = useMemo(() => {
    if (!task) return [];
    const docIds = new Set(task.supportingDocIds || []);
    return state.documents.filter(
      (d) =>
        canReadConfidential(currentUser, d.confidentiality) &&
        (d.module !== 'M15' || currentUser.roleCode === 'CASE_OFFICER' || currentUser.roleCode === 'ADMIN') &&
        (docIds.has(d.id) || d.linkedRecordId === task.id)
    );
  }, [task, state.documents, currentUser]);

  const linkedEvidenceRecords = useMemo(() => {
    if (!task) return [];
    const docIds = new Set(linkedDocuments.map((d) => d.id));
    return (state.evidenceAttachments || []).filter(
      (ev) =>
        canReadConfidential(currentUser, ev.confidentiality) &&
        (ev.module !== 'M15' || currentUser.roleCode === 'CASE_OFFICER' || currentUser.roleCode === 'ADMIN') &&
        (ev.entityId === task.id ||
          (task.linkedRecordId && ev.entityId === task.linkedRecordId) ||
          docIds.has(ev.entityId))
    );
  }, [task, linkedDocuments, state.evidenceAttachments, currentUser]);

  const taskAuditEntries = useMemo(() => {
    if (!task) return [];
    return state.auditLog
      .filter((a) => a.entityType === 'TASK' && a.entityId === task.id)
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [task, state.auditLog]);

  if (!open || !task) return null;

  const isReadOnly = isReadOnlyAccount(currentUser);
  const isCompleted = task.status === 'COMPLETED';
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const moduleMeta = MODULE_METADATA[task.module];
  const deptMatches = APPROVED_DEPARTMENTS_18.filter((d) =>
    (DEPARTMENT_MODULE_RELATIONS[d.code] || [])
      .filter((m): m is ModuleCode => m !== 'M15')
      .includes(task.module)
  );
  const primaryDeptCode = deptMatches[0]?.code;

  const locationChain = getLocationPath(task.locationId, state.locations);
  const leafLocation = locationChain[locationChain.length - 1];
  const locationPathLabel =
    locationChain.length > 0
      ? locationChain.map((l) => l.name).join(' → ')
      : task.locationId;
  const locationCode = leafLocation?.officialCode || leafLocation?.code;

  const assignee = userMap.get(task.assigneeUserId);
  const creator = userMap.get(task.createdByUserId);
  const approver = task.approvedByUserId ? userMap.get(task.approvedByUserId) : undefined;
  const linkedPlan = task.parentPlanId
    ? state.annualPlans.find((p) => p.id === task.parentPlanId) ||
      state.quarterlyPlans.find((p) => p.id === task.parentPlanId) ||
      state.monthlyPlans.find((p) => p.id === task.parentPlanId) ||
      state.weeklyPlans.find((p) => p.id === task.parentPlanId)
    : undefined;

  const approveGuard = canTransitionTask(currentUser, task, 'APPROVED');
  const returnGuard = canTransitionTask(currentUser, task, 'RETURNED');
  const startGuard = canTransitionTask(currentUser, task, 'IN_PROGRESS');
  const submitGuard = canTransitionTask(currentUser, task, 'SUBMITTED');
  const completeGuard = canTransitionTask(currentUser, task, 'COMPLETED');

  const mutateGuard = canMutateTaskRecord(
    currentUser,
    task,
    false,
    task,
    state.locations,
    state.config.enforceStrictLocationScope
  );
  const canManageAssignment =
    !isReadOnly &&
    !isCompleted &&
    mutateGuard.allowed &&
    (roleProfile.canApprove ||
      roleProfile.planningReporting.review_plan ||
      task.createdByUserId === currentUser.id);

  const deltaDays = computeDeadlineDeltaDays(task.dueDate);
  const isTaskOverdue =
    task.status !== 'COMPLETED' && task.status !== 'APPROVED' && deltaDays !== null && deltaDays < 0;
  const isTaskDueSoon =
    task.status !== 'COMPLETED' &&
    task.status !== 'APPROVED' &&
    deltaDays !== null &&
    deltaDays >= 0 &&
    deltaDays <= Math.max(1, Number(state.preferences?.reminderLeadDays ?? 3));

  const assignmentDirty =
    assigneeDraft !== task.assigneeUserId ||
    teamDraft.trim() !== (task.assignedTeam || '').trim() ||
    dueDateDraft !== (task.dueDate || '');

  const handleSaveProgress = async () => {
    if (isReadOnly || isCompleted) return;
    setBusy(true);
    try {
      const clamped = Math.min(100, Math.max(0, Number(progressDraft) || 0));
      const res = await onSaveTask(
        {
          ...task,
          completionPct: clamped,
          supervisorComments: supervisorComments.trim() || task.supervisorComments,
          updatedAt: Date.now(),
        },
        false
      );
      if (res && res.ok === false) {
        setFeedback({ type: 'err', text: res.error || 'Failed to save progress.' });
      } else {
        setFeedback({ type: 'ok', text: `Saved progress (${clamped}%) for "${task.title}".` });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAssignmentAndDeadline = async () => {
    if (!canManageAssignment) {
      setFeedback({
        type: 'err',
        text: 'Only authorized supervisors, planners, or the task creator can reassign ownership or adjust deadlines.',
      });
      return;
    }
    if (!assigneeDraft) {
      setFeedback({ type: 'err', text: 'Select an authorized assignee before saving accountability changes.' });
      return;
    }
    setBusy(true);
    try {
      const res = await onSaveTask(
        {
          ...task,
          assigneeUserId: assigneeDraft,
          assignedTeam: teamDraft.trim() || undefined,
          dueDate: dueDateDraft || task.dueDate,
          supervisorComments: supervisorComments.trim() || task.supervisorComments,
          updatedAt: Date.now(),
        },
        false
      );
      if (res && res.ok === false) {
        setFeedback({ type: 'err', text: res.error || 'Failed to save assignment & deadline.' });
      } else {
        const nextOwner = userMap.get(assigneeDraft)?.name || assigneeDraft;
        setFeedback({
          type: 'ok',
          text: `Updated task accountability: Owner ${nextOwner} · Due ${dueDateDraft || '—'}.`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (nextStatus: TaskRecord['status']) => {
    const chk = canTransitionTask(currentUser, task, nextStatus);
    if (!chk.allowed) {
      setFeedback({ type: 'err', text: chk.reason || 'Workflow transition denied.' });
      return;
    }
    if (nextStatus === 'RETURNED' && returnReason.trim().length < 4) {
      setFeedback({
        type: 'err',
        text: 'Return reason must be at least 4 characters before returning a task.',
      });
      return;
    }
    setBusy(true);
    try {
      const nextPct =
        nextStatus === 'COMPLETED'
          ? 100
          : nextStatus === 'SUBMITTED'
            ? Math.max(progressDraft, 90)
            : nextStatus === 'IN_PROGRESS'
              ? Math.max(progressDraft, 25)
              : progressDraft;
      const res = await onSaveTask(
        {
          ...task,
          status: nextStatus,
          completionPct: nextPct,
          approvedByUserId: nextStatus === 'APPROVED' ? currentUser.id : task.approvedByUserId,
          returnReason: nextStatus === 'RETURNED' ? returnReason.trim() : task.returnReason,
          supervisorComments: supervisorComments.trim() || task.supervisorComments,
          updatedAt: Date.now(),
        },
        false
      );
      if (res && res.ok === false) {
        setFeedback({ type: 'err', text: res.error || 'Task transition failed.' });
      } else {
        setFeedback({
          type: 'ok',
          text:
            nextStatus === 'APPROVED'
              ? 'Task approved (ready for closeout). Mark Completed when physical closeout is verified.'
              : `Task transitioned to ${nextStatus}.`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAttachEvidenceFile = async (file: File) => {
    if (isReadOnly || isCompleted) return;
    if (!ALLOWED_TASK_EVIDENCE_MIME.has(file.type)) {
      setFeedback({
        type: 'err',
        text: `Unsupported file type "${file.type || 'unknown'}". Allowed: JPEG, PNG, WebP, PDF, CSV, TXT, XLSX, DOCX.`,
      });
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setFeedback({ type: 'err', text: 'Evidence file exceeds 5 MB offline limit.' });
      return;
    }
    if (!onSaveDocument) {
      setFeedback({ type: 'err', text: 'Document attachment service is unavailable in this preview context.' });
      return;
    }

    setBusy(true);
    const attId = generateSecureId('att');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read local evidence file.'));
        reader.readAsDataURL(file);
      });

      const docId = `doc-task-${task.id}`;
      const existingDoc = state.documents.find((d) => d.id === docId);
      const isNewDoc = !existingDoc;
      const confidential = task.module === 'M15';

      const { checksum } = await saveAttachmentBlob({
        id: attId,
        docId,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        dataUrl,
        confidential,
      });

      const meta: DocumentAttachmentMeta = {
        id: attId,
        docId,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        checksum,
        confidential,
        source: 'UPLOAD',
        addedAt: Date.now(),
        addedByUserId: currentUser.id,
      };

      const now = Date.now();
      const targetDoc: DocumentRecord = existingDoc
        ? {
            ...existingDoc,
            attachments: [...existingDoc.attachments, meta],
            updatedAt: now,
          }
        : {
            id: docId,
            docCode: `EVD-${task.id.slice(-6).toUpperCase()}`,
            title: `Field Evidence — ${task.title}`,
            summary: `Task verification evidence attached to ${task.title}.`,
            templateType: 'FIELD_REPORT',
            module: task.module,
            locationId: task.locationId,
            reportingPeriod: reportingPeriod || state.config.activeReportingPeriod || '2026-Q4',
            confidentiality: confidential ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
            status: 'DRAFT',
            content: `Task ID: ${task.id}\nTask Title: ${task.title}\nAttached File: ${file.name}\nSHA-256: ${checksum}`,
            linkedRecordId: task.id,
            currentVersion: 1,
            versions: [
              {
                versionNumber: 1,
                savedAt: now,
                savedByUserId: currentUser.id,
                changeNote: 'Task evidence uploaded from Operations Board Drawer',
                title: `Field Evidence — ${task.title}`,
                summary: `Task verification evidence attached to ${task.title}.`,
                content: `Task ID: ${task.id}\nAttached File: ${file.name}\nSHA-256: ${checksum}`,
              },
            ],
            attachments: [meta],
            recipients: [],
            organizationUnitId: task.organizationUnitId,
            createdByUserId: currentUser.id,
            createdAt: now,
            updatedAt: now,
          };

      const docRes = await onSaveDocument(targetDoc, isNewDoc);
      if (docRes && docRes.ok === false) {
        await deleteAttachmentBlob(attId).catch(() => {});
        setFeedback({ type: 'err', text: docRes.error || 'Failed to save evidence document.' });
        return;
      }

      if (onAttachmentSaved) {
        const qRes = await onAttachmentSaved(targetDoc, meta);
        if (qRes && qRes.ok === false) {
          await deleteAttachmentBlob(attId).catch(() => {});
          setFeedback({ type: 'err', text: qRes.error || 'Failed to queue evidence attachment.' });
          return;
        }
      }

      const nextSupportingIds = Array.from(new Set([...(task.supportingDocIds || []), docId]));
      const taskRes = await onSaveTask(
        {
          ...task,
          supportingDocIds: nextSupportingIds,
          updatedAt: Date.now(),
        },
        false
      );
      if (taskRes && taskRes.ok === false) {
        setFeedback({ type: 'err', text: taskRes.error || 'Saved evidence doc, but failed to link to task.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Attached "${file.name}" (SHA-256: ${checksum.slice(0, 12)}…) to task.`,
      });
    } catch (err) {
      await deleteAttachmentBlob(attId).catch(() => {});
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to attach evidence.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadAttachment = async (att: DocumentAttachmentMeta) => {
    const blob = await loadAttachmentBlob(att.id);
    if (!blob) {
      setFeedback({
        type: 'err',
        text: `Attachment "${att.fileName}" binary payload is not cached on this device (checksum ${att.checksum.slice(0, 12)}…).`,
      });
      return;
    }
    triggerBinaryDownload(att.fileName, blob);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        ref={drawerRef}
        className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-[#F8FAFC] px-5 py-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-[#0F2942]">
                {task.id}
              </span>
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#15803D]">
                {task.module} · {task.horizon}
              </span>
              <StatusBadge status={task.status} size="sm" />
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                  task.priority === 'CRITICAL'
                    ? 'bg-rose-100 text-rose-800'
                    : task.priority === 'HIGH'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {task.priority}
              </span>
              {isTaskOverdue && deltaDays !== null && (
                <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-800">
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  OVERDUE ({Math.abs(deltaDays)}d)
                </span>
              )}
              {!isTaskOverdue && isTaskDueSoon && deltaDays !== null && (
                <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-800">
                  DUE IN {deltaDays}d
                </span>
              )}
            </div>
            <h2 id={titleId} className="text-base sm:text-lg font-bold text-[#0F2942] leading-snug">
              {task.title}
            </h2>
          </div>
          <IconButton aria-label="Close task detail drawer" onClick={onClose} size="sm">
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {feedback && (
            <InlineAlert tone={feedback.type === 'ok' ? 'success' : 'danger'} title={feedback.type === 'ok' ? 'Task Updated' : 'Action Blocked'}>
              {feedback.text}
            </InlineAlert>
          )}

          {task.status === 'RETURNED' && task.returnReason && (
            <InlineAlert tone="warning" title="Returned for Rework">
              <div className="font-medium">{task.returnReason}</div>
            </InlineAlert>
          )}

          {task.status === 'APPROVED' && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-emerald-900">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D] mt-0.5" aria-hidden="true" />
              <div>
                <strong>Approved — Pending Final Closeout:</strong> Supervisor approval has been
                recorded. Verify deliverables and click <em>Mark Completed</em> to finalize.
              </div>
            </div>
          )}

          {/* Location Hierarchy & Operational Metadata */}
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
            {task.description && (
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{task.description}</p>
            )}
            {task.expectedResult && (
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                <span className="font-bold text-[#0F2942]">Expected Deliverable: </span>
                {task.expectedResult}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1 text-[11px]">
              <div className="flex items-start gap-2 text-slate-700 sm:col-span-2">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#15803D] mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <div>
                    Jurisdiction Path: <strong>{locationPathLabel}</strong>
                    {locationCode && (
                      <span className="ml-1.5 font-mono text-[10px] text-slate-500">
                        ({locationCode})
                      </span>
                    )}
                  </div>
                  {leafLocation?.coordinateQuality && (
                    <div className="text-[10px] text-slate-500 font-mono">
                      Geo quality: {leafLocation.coordinateQuality}
                      {leafLocation.latitude != null && leafLocation.longitude != null
                        ? ` · ${leafLocation.latitude.toFixed(4)}, ${leafLocation.longitude.toFixed(4)}`
                        : ''}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <Calendar className="h-3.5 w-3.5 text-[#0F2942]" aria-hidden="true" />
                <span>
                  Due Date: <strong className="font-mono">{task.dueDate || '—'}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2 text-slate-700">
                <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>
                  Last Updated:{' '}
                  <strong className="font-mono">
                    {new Date(task.updatedAt).toLocaleDateString()}
                  </strong>
                </span>
              </div>
            </div>
            {(deptMatches.length > 0 || linkedPlan || onNavigate) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600">
                <div className="space-y-0.5">
                  {deptMatches.length > 0 && (
                    <div>
                      Module: <strong className="text-slate-800">{moduleMeta?.name || task.module}</strong> ·{' '}
                      <span className="font-mono">
                        {deptMatches.map((d) => `${d.code} (${d.name})`).join(', ')}
                      </span>
                    </div>
                  )}
                  {linkedPlan && (
                    <div>
                      Parent Plan:{' '}
                      <span className="font-mono font-semibold text-[#15803D]">
                        {linkedPlan.planCode}
                      </span>{' '}
                      — {linkedPlan.title}
                    </div>
                  )}
                </div>
                {onNavigate && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<MapPin className="h-3.5 w-3.5 text-[#15803D]" />}
                      onClick={() =>
                        onNavigate('locations', 'evidence', {
                          locationId: task.locationId,
                          moduleCode: task.module,
                          taskId: task.id,
                          departmentCode: primaryDeptCode,
                          reportingPeriod: reportingPeriod || state.config.activeReportingPeriod,
                        })
                      }
                    >
                      Location &amp; Evidence Center
                    </Button>
                    {(task.status === 'SUBMITTED' ||
                      task.status === 'RETURNED' ||
                      task.status === 'APPROVED') && (
                      <Button
                        variant="outline"
                        size="sm"
                        icon={<CheckCircle2 className="h-3.5 w-3.5 text-[#0F2942]" />}
                        onClick={() =>
                          onNavigate('approvals', undefined, {
                            taskId: task.id,
                            recordId: task.id,
                            departmentCode: primaryDeptCode,
                            locationId: task.locationId,
                            reportingPeriod: reportingPeriod || state.config.activeReportingPeriod,
                          })
                        }
                      >
                        Open in Approvals
                      </Button>
                    )}
                    {primaryDeptCode && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<ArrowUpRight className="h-3.5 w-3.5" />}
                        onClick={() =>
                          onNavigate('department', primaryDeptCode, {
                            departmentCode: primaryDeptCode,
                            locationId: task.locationId,
                            reportingPeriod: reportingPeriod || state.config.activeReportingPeriod,
                          })
                        }
                      >
                        {primaryDeptCode} Hub
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Task Assignment & Accountability Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3" data-testid="task-accountability-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[#0F2942]">
                <UserCheck className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                <span>Assignment &amp; Accountability</span>
              </div>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                Verification: {task.verificationStatus || 'UNVERIFIED'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Created By</div>
                <div className="mt-0.5 font-semibold text-[#0F2942]">
                  {creator?.name || task.createdByUserId}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {creator?.roleCode || 'Creator'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Assigned Owner</div>
                <div className="mt-0.5 font-semibold text-[#0F2942]">
                  {assignee?.name || task.assigneeUserId}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {assignee?.roleCode || 'Assignee'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Reviewer / Approver</div>
                <div className="mt-0.5 font-semibold text-[#0F2942]">
                  {approver?.name || (task.approvedByUserId ? task.approvedByUserId : 'Pending Supervisor')}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {approver?.roleCode || (task.approvedByUserId ? 'Approved' : 'SoD Enforced')}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
              <div>
                <label
                  htmlFor="task-drawer-assignee"
                  className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600"
                >
                  <User className="h-3 w-3" aria-hidden="true" />
                  Reassign Owner
                </label>
                <StandardSelect
                  id="task-drawer-assignee"
                  aria-label="Task assigned owner"
                  disabled={!canManageAssignment || busy}
                  value={assigneeDraft}
                  onChange={(e) => setAssigneeDraft(e.target.value)}
                >
                  {state.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.roleCode})
                    </option>
                  ))}
                </StandardSelect>
              </div>
              <div>
                <label
                  htmlFor="task-drawer-team"
                  className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600"
                >
                  <Users className="h-3 w-3" aria-hidden="true" />
                  Assigned Team
                </label>
                <StandardInput
                  id="task-drawer-team"
                  type="text"
                  aria-label="Task assigned team"
                  disabled={!canManageAssignment || busy}
                  placeholder="Field unit / team"
                  value={teamDraft}
                  onChange={(e) => setTeamDraft(e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="task-drawer-duedate"
                  className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600"
                >
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  Target Due Date
                </label>
                <StandardInput
                  id="task-drawer-duedate"
                  type="date"
                  aria-label="Task target due date"
                  disabled={!canManageAssignment || busy}
                  value={dueDateDraft}
                  onChange={(e) => setDueDateDraft(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {canManageAssignment
                  ? 'Changes to ownership or due dates are recorded in the task audit trail.'
                  : isCompleted
                    ? 'Completed tasks are locked from reassignment.'
                    : 'Reassignment requires supervisor/planner authority or task creator privilege.'}
              </span>
              {canManageAssignment && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!assignmentDirty || busy}
                  onClick={handleSaveAssignmentAndDeadline}
                >
                  Save Accountability &amp; Deadline
                </Button>
              )}
            </div>
          </div>

          {/* Progress Control */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0F2942]">Implementation Progress</span>
              <span className="font-mono font-bold tabular-nums text-[#15803D]">
                {progressDraft}%
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={isReadOnly || isCompleted || busy}
                aria-label="Task progress percentage slider"
                value={progressDraft}
                onChange={(e) => setProgressDraft(Number(e.target.value))}
                className="flex-1 min-w-[140px] accent-[#15803D]"
              />
              <input
                type="number"
                min={0}
                max={100}
                disabled={isReadOnly || isCompleted || busy}
                aria-label="Task progress percentage numeric"
                value={progressDraft}
                onChange={(e) =>
                  setProgressDraft(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                }
                className="min-h-[44px] w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-bold text-[#0F2942]"
              />
              <Button
                variant="outline"
                size="sm"
                disabled={isReadOnly || isCompleted || busy}
                onClick={handleSaveProgress}
              >
                Save Progress
              </Button>
            </div>
          </div>

          {/* Evidence Attachments */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[#0F2942]">
                <Paperclip className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                <span>
                  Evidence &amp; Supporting Documents ({linkedDocuments.length + linkedEvidenceRecords.length})
                </span>
              </div>
              {!isReadOnly && !isCompleted && (
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#0F2942] hover:bg-slate-100">
                  <Upload className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                  <span>Attach Evidence</span>
                  <input
                    type="file"
                    className="sr-only"
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.csv,.txt,.xlsx,.docx"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void handleAttachEvidenceFile(f);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>

            {linkedDocuments.length === 0 && linkedEvidenceRecords.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-[11px] text-slate-500">
                No evidence documents attached yet. Supported formats: JPG, PNG, WebP, PDF, CSV, TXT, XLSX, DOCX (max 5 MB, SHA-256 checksummed).
              </div>
            ) : (
              <div className="space-y-2">
                {linkedDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-[#0F2942] truncate">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#15803D]" aria-hidden="true" />
                        <span className="truncate">{doc.title}</span>
                      </span>
                      <StatusBadge status={doc.status} size="sm" />
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {doc.docCode} · {doc.attachments.length} file(s)
                    </div>
                    {doc.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 truncate">{att.fileName}</div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {(att.sizeBytes / 1024).toFixed(1)} KB · SHA-256: {att.checksum.slice(0, 16)}…
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Download className="h-3.5 w-3.5" />}
                          onClick={() => handleDownloadAttachment(att)}
                        >
                          Open
                        </Button>
                      </div>
                    ))}
                  </div>
                ))}
                {linkedEvidenceRecords.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F2942] truncate">{ev.fileName}</div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {(ev.sizeBytes / 1024).toFixed(1)} KB · SHA-256: {ev.sha256Checksum.slice(0, 16)}… ·{' '}
                        {ev.verifiedIntegrity ? 'Verified' : 'Unverified'}
                      </div>
                    </div>
                    <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                      {ev.entityType}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Supervisor Review / Return Reason & WF-04 Actions */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="font-bold text-[#0F2942]">Workflow Review &amp; Transition (WF-04)</div>

            {task.status === 'SUBMITTED' && task.createdByUserId === currentUser.id && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Segregation of Duties:</strong> You created this task and cannot approve or
                  return your own submission. Another authorized reviewer must act.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="task-drawer-return-reason"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Return Reason (required, min 4 chars for Return)
                </label>
                <StandardTextarea
                  id="task-drawer-return-reason"
                  rows={2}
                  disabled={isReadOnly || isCompleted || busy}
                  placeholder="Specify correction details if returning..."
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="task-drawer-comments"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Supervisor / Field Comments
                </label>
                <StandardTextarea
                  id="task-drawer-comments"
                  rows={2}
                  disabled={isReadOnly || isCompleted || busy}
                  placeholder="Optional inspection or verification note..."
                  value={supervisorComments}
                  onChange={(e) => setSupervisorComments(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(task.status === 'OPEN' || task.status === 'RETURNED') && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!startGuard.allowed || isReadOnly || busy}
                  icon={task.status === 'RETURNED' ? <RotateCcw className="h-3.5 w-3.5" /> : undefined}
                  onClick={() => handleTransition('IN_PROGRESS')}
                >
                  {task.status === 'RETURNED' ? 'Resume / Rework' : 'Start Task'}
                </Button>
              )}

              {(task.status === 'OPEN' || task.status === 'IN_PROGRESS') && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!submitGuard.allowed || isReadOnly || busy}
                  onClick={() => handleTransition('SUBMITTED')}
                >
                  Submit for Review
                </Button>
              )}

              {task.status === 'SUBMITTED' && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!approveGuard.allowed || isReadOnly || busy}
                    title={approveGuard.allowed ? undefined : approveGuard.reason}
                    onClick={() => handleTransition('APPROVED')}
                  >
                    Approve (Ready to Close)
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!returnGuard.allowed || isReadOnly || busy}
                    title={returnGuard.allowed ? undefined : returnGuard.reason}
                    onClick={() => handleTransition('RETURNED')}
                  >
                    Return for Rework
                  </Button>
                </>
              )}

              {task.status === 'APPROVED' && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!completeGuard.allowed || isReadOnly || busy}
                  icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => handleTransition('COMPLETED')}
                >
                  Mark Completed
                </Button>
              )}

              {task.status === 'COMPLETED' && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Task Completed &amp; Closed (100%)</span>
                </div>
              )}
            </div>
          </div>

          {/* Audit Timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5 font-bold text-[#0F2942]">
              <History className="h-4 w-4 text-[#0F2942]" aria-hidden="true" />
              <span>Task Audit Timeline ({taskAuditEntries.length})</span>
            </div>
            {taskAuditEntries.length === 0 ? (
              <div className="text-[11px] text-slate-500">
                No audit transitions recorded yet for this task in the local audit ledger.
              </div>
            ) : (
              <ol className="space-y-2 border-l-2 border-slate-200 pl-3">
                {taskAuditEntries.map((entry) => (
                  <li key={entry.id} className="space-y-0.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F2942]">
                        {entry.userName} ({entry.roleCode})
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {new Date(entry.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-slate-700">{entry.summary}</div>
                    {entry.previousState && entry.newState && (
                      <div className="font-mono text-[10px] text-[#15803D]">
                        {entry.previousState} → {entry.newState}
                      </div>
                    )}
                    {entry.justification && (
                      <div className="rounded bg-amber-50 px-2 py-0.5 text-amber-900">
                        Note: {entry.justification}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
