import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  DashboardReportingReconciliation,
  DashboardSummaryReadModel,
  ReportRevisionDto,
} from '../../src/lib/apiContracts.ts';
import {
  APPROVED_DEPARTMENTS_18,
  DEPARTMENT_MODULE_RELATIONS,
  type ApprovedDepartmentBaseline,
} from '../../src/data/approvedBaseline/referenceRegisters.ts';
import {
  canAccessDepartment,
  canAccessModule,
  canDeleteOperationalRecord,
  canMutateIndicatorRecord,
  canMutateOperationalRecord,
  canMutateStandardizedReport,
  canPerformPlanningAction,
  canPerformReportingAction,
  canReadConfidential,
  canTransitionIndicatorRecord,
  canTransitionOperationalRecord,
  canTransitionReportStatus,
  getRoleProfile,
  isWithinUserScope,
  resolveDepartmentBaseline,
} from '../../src/lib/permissions.ts';
import {
  canTransitionCorrectiveActionStatus,
  getCanonicalActivityById,
  validateBudgetAllocation,
  validateCorrectiveAction,
  validatePerformanceIndicator,
} from '../../src/lib/planningEngine.ts';
import {
  assertIndicatorFormulaEditable,
  buildNextFormulaVersionHistory,
} from '../../src/lib/validation.ts';
import { getParentModuleCodeForModule } from '../../src/lib/moduleConsolidation.ts';
import {
  DEPARTMENT_REPORTING_CONFIGS,
  REPORTING_FIELD_CONTRACT_GAPS,
  REPORTING_FIELD_CONTRACT_REGISTRY,
  buildReportingDashboardReconciliation,
  createAuthorizedReportRevisionDraft,
  createInstitutionalReportRevisionDraft,
  evaluateReportEvidenceCompleteness,
  getDepartmentReportingConfig,
} from '../../src/lib/reportingEngine.ts';
import type {
  AnnualPlan,
  BudgetAllocation,
  ConfidentialityTier,
  CorrectiveAction,
  IndicatorRecord,
  ModuleCode,
  MonitoringRecord,
  MonthlyPlan,
  O4Report,
  O4Template,
  OperationalRecord,
  PerformanceIndicator,
  QuarterlyPlan,
  RecordVerificationStatus,
  Report,
  ReportLifecycleStatus,
  ReportReview,
  ReportTemplate,
  ReportingPeriod,
  StandardizedReportInstance,
  StrategicPlan,
  UserAccount,
  WeeklyPlan,
} from '../../src/types/bqqu';
import type { ReportingTier } from '../../src/types/standardizedReporting.ts';
import { bumpServerRevision, runInTransaction } from '../db/database.ts';
import {
  assertEntityScope,
  assertLocationScope,
  isEntityWithinScope,
  loadLocationsForScope,
  loadOrgUnitParentMap,
  resolveLegacyDepartmentFk,
} from '../middleware/auth.ts';
import {
  ACTIVE_WORKFLOW_DEFINITION_ID,
  ACTIVE_WORKFLOW_VERSION,
  classifyWorkflowActionName,
} from '../../src/lib/workflowEngine.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  appendAuditEvent,
  emitWorkflowNotification,
  listAttachments,
  listAuditEvents,
  listDocuments,
  listNotificationsForUser,
  listUnifiedApprovals,
  recordUnifiedApproval,
  type WorkflowExecutionContext,
} from './evidenceAndGovernanceService.ts';
import {
  assertPeriodOpenForSubmission,
  listAssignments,
  listFiscalPeriods,
  listPlans,
} from './activityAndPlanningService.ts';

function mapPermissionsCode(reason?: string): 'SOD_VIOLATION' | 'SCOPE_VIOLATION' | 'CONFIDENTIALITY_VIOLATION' | 'FORBIDDEN' {
  if (!reason) return 'FORBIDDEN';
  if (reason.includes('Segregation of Duties') || reason.includes('creator') || reason.includes('preparer')) {
    return 'SOD_VIOLATION';
  }
  if (reason.includes('Geographic') || reason.includes('jurisdiction')) {
    return 'SCOPE_VIOLATION';
  }
  if (reason.includes('Confidentiality')) {
    return 'CONFIDENTIALITY_VIOLATION';
  }
  return 'FORBIDDEN';
}

// ---------- Implementation Records M01–M15 (SVC-08) ----------

export function listOperationalRecords(
  db: DatabaseSync,
  caller: UserAccount,
  filter?: {
    module?: string;
    status?: string;
    reportingPeriod?: string;
    locationId?: string;
    departmentCode?: string;
  }
): OperationalRecord[] {
  let targetDeptCode: string | null = null;
  let deptModulesSet: Set<ModuleCode> | null = null;
  if (filter?.departmentCode && filter.departmentCode !== 'ALL') {
    const access = canAccessDepartment(caller, filter.departmentCode);
    if (!access.allowed || !access.normalizedCode) {
      throw new AppError(403, 'SCOPE_VIOLATION', access.reason || 'Department access restricted.');
    }
    targetDeptCode = access.normalizedCode;
    const rawMods = (DEPARTMENT_MODULE_RELATIONS[targetDeptCode] || []).filter((m) => m !== 'M15');
    deptModulesSet = new Set<ModuleCode>(rawMods);
  }

  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filter?.module) {
    clauses.push('module = ?');
    params.push(filter.module);
  }
  if (filter?.status) {
    clauses.push('status = ?');
    params.push(filter.status);
  }
  if (filter?.reportingPeriod && filter.reportingPeriod !== 'ALL') {
    clauses.push('reporting_period = ?');
    params.push(filter.reportingPeriod);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT id, payload_json, module, confidentiality, location_id, organization_unit_id, department_id, created_by_user_id
       FROM implementation_records ${where} ORDER BY updated_at DESC`
    )
    .all(...params) as Array<{
    id: string;
    payload_json: string;
    module: ModuleCode;
    confidentiality: ConfidentialityTier;
    location_id: string;
    organization_unit_id: string;
    department_id: string | null;
    created_by_user_id: string;
  }>;

  const canM15 = getRoleProfile(caller.roleCode).canAccessM15Confidential;
  const result: OperationalRecord[] = [];
  for (const r of rows) {
    if (!canReadConfidential(caller, r.confidentiality)) continue;
    if (r.module === 'M15' && !canM15) continue;
    if (filter?.locationId && r.location_id !== filter.locationId) continue;
    const parsed = JSON.parse(r.payload_json) as OperationalRecord & {
      departmentCode?: string;
      departmentId?: string;
      orgUnitId?: string;
      activityId?: string;
      assigneeUserId?: string;
    };
    if (
      !isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          organizationUnitId: r.organization_unit_id,
          departmentId: parsed.departmentId ?? r.department_id,
          orgUnitId: parsed.orgUnitId ?? r.department_id,
          createdByUserId: r.created_by_user_id,
          assigneeUserId: parsed.assigneeUserId,
          entityId: r.id,
          activityId: parsed.activityId,
        },
        scopeCtx
      )
    ) {
      continue;
    }
    if (targetDeptCode && deptModulesSet) {
      if (r.module === 'M15' || r.confidentiality !== 'PUBLIC_INTERNAL' && r.confidentiality !== 'RESTRICTED_OPERATIONAL') {
        continue;
      }
      const explicitCode =
        resolveDepartmentBaseline(parsed.departmentCode)?.code ??
        resolveDepartmentBaseline(parsed.departmentId ?? r.department_id)?.code ??
        null;
      const matchesDept = explicitCode ? explicitCode === targetDeptCode : deptModulesSet.has(r.module);
      if (!matchesDept) continue;
    }
    result.push(parsed);
  }
  return result;
}

export function upsertOperationalRecord(
  db: DatabaseSync,
  caller: UserAccount,
  rec: OperationalRecord & {
    departmentId?: string;
    orgUnitId?: string;
    activityId?: string;
    periodOverrideReason?: string;
  },
  requestId?: string,
  idempotencyKey?: string
): OperationalRecord {
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const normalized =
    rec.module === 'M15' ? { ...rec, confidentiality: 'CONFIDENTIAL_M15' as const } : rec;

  const existingRow = db
    .prepare('SELECT payload_json, department_id, organization_unit_id FROM implementation_records WHERE id = ?')
    .get(normalized.id) as
    | { payload_json: string; department_id: string | null; organization_unit_id: string }
    | undefined;
  const existing = existingRow
    ? (JSON.parse(existingRow.payload_json) as OperationalRecord & { departmentId?: string; orgUnitId?: string })
    : undefined;
  const isNew = !existing;

  const guard = canMutateOperationalRecord(
    caller,
    normalized,
    isNew,
    existing,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: isNew ? `PERMISSION_DENIED_CREATE_${normalized.module}` : `PERMISSION_DENIED_UPDATE_${normalized.module}`,
      entityType: 'RECORD',
      entityId: normalized.id,
      confidentiality: normalized.confidentiality,
      summary: guard.reason || 'Record mutation denied.',
      requestId,
      idempotencyKey,
    });
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Operational record mutation denied.');
  }

  const resolvedDeptId =
    normalized.departmentId !== undefined
      ? normalized.departmentId
      : existing?.departmentId ?? existingRow?.department_id ?? caller.departmentId ?? null;
  const resolvedOrgUnitId = normalized.orgUnitId ?? existing?.orgUnitId ?? caller.orgUnitId ?? resolvedDeptId;
  const fkDepartmentId = resolveLegacyDepartmentFk(db, resolvedDeptId);

  assertEntityScope(db, caller, {
    locationId: normalized.locationId,
    organizationUnitId: normalized.organizationUnitId || caller.organizationUnitId,
    departmentId: resolvedDeptId,
    orgUnitId: resolvedOrgUnitId,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    entityId: normalized.id,
    activityId: normalized.activityId,
  });

  if (existing && existingRow) {
    assertEntityScope(db, caller, {
      locationId: existing.locationId,
      organizationUnitId: existingRow.organization_unit_id,
      departmentId: existing.departmentId ?? existingRow.department_id,
      orgUnitId: existing.orgUnitId ?? existingRow.department_id,
      createdByUserId: existing.createdByUserId,
      entityId: existing.id,
    });
  }

  assertPeriodOpenForSubmission(
    db,
    caller,
    normalized.reportingPeriod || '2026-Q4',
    normalized.periodOverrideReason
  );

  const now = Date.now();
  const parentModuleCode = getParentModuleCodeForModule(normalized.module) ?? null;
  const stored: OperationalRecord & { departmentId?: string; orgUnitId?: string } = {
    ...normalized,
    ...(parentModuleCode ? { parentModuleCode } : {}),
    ...(resolvedDeptId ? { departmentId: resolvedDeptId } : {}),
    ...(resolvedOrgUnitId ? { orgUnitId: resolvedOrgUnitId } : {}),
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    createdAt: existing ? existing.createdAt : normalized.createdAt || now,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO implementation_records (
        id, module, parent_module_code, reference_code, title, summary, status, confidentiality,
        location_id, region_id, zone_id, woreda_id, kebele_id, latitude, longitude,
        coordinate_source, quantity, unit, financial_amount_etb, reporting_period,
        department_id, encrypted_payload, is_sealed, payload_json, organization_unit_id,
        created_by_user_id, verified_by_user_id, approved_by_user_id, return_reason, version_number, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        parent_module_code = COALESCE(excluded.parent_module_code, implementation_records.parent_module_code),
        title = excluded.title, summary = excluded.summary, status = excluded.status,
        location_id = excluded.location_id, quantity = excluded.quantity, unit = excluded.unit,
        financial_amount_etb = excluded.financial_amount_etb, reporting_period = excluded.reporting_period,
        department_id = COALESCE(excluded.department_id, implementation_records.department_id),
        encrypted_payload = excluded.encrypted_payload, payload_json = excluded.payload_json,
        verified_by_user_id = excluded.verified_by_user_id, approved_by_user_id = excluded.approved_by_user_id,
        return_reason = excluded.return_reason, version_number = implementation_records.version_number + 1, updated_at = excluded.updated_at`
    ).run(
      stored.id,
      stored.module,
      parentModuleCode,
      stored.referenceCode,
      stored.title,
      stored.summary,
      stored.status,
      stored.confidentiality,
      stored.locationId,
      stored.regionId ?? null,
      stored.zoneId ?? null,
      stored.woredaId ?? null,
      stored.kebeleId ?? null,
      stored.latitude ?? null,
      stored.longitude ?? null,
      stored.coordinateSource ?? null,
      stored.quantity ?? null,
      stored.unit ?? null,
      stored.financialAmountEtb ?? null,
      stored.reportingPeriod || '2026-Q4',
      fkDepartmentId,
      stored.encryptedPayload ?? null,
      0,
      JSON.stringify(stored),
      stored.organizationUnitId || caller.organizationUnitId,
      stored.createdByUserId,
      stored.verifiedByUserId ?? null,
      stored.approvedByUserId ?? null,
      stored.returnReason ?? null,
      stored.createdAt,
      stored.updatedAt
    );

    const currentVerRow = db.prepare('SELECT version_number FROM implementation_records WHERE id = ?').get(stored.id) as
      | { version_number: number }
      | undefined;
    const revNum = Number(currentVerRow?.version_number || 1);
    const prevRecStatus = existing ? existing.status : 'NEW';
    const recDecision = existing && existing.status !== stored.status
      ? classifyWorkflowActionName(existing.status, stored.status)
      : isNew
        ? 'CREATE'
        : 'UPDATE';

    if (existing && existing.status !== stored.status) {
      recordUnifiedApproval(db, {
        entityType: 'RECORD',
        entityId: stored.id,
        entityRevision: revNum,
        fromStatus: existing.status,
        toStatus: stored.status,
        action: stored.status,
        decision: recDecision,
        justification: stored.returnReason || '',
        workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
        workflowVersion: ACTIVE_WORKFLOW_VERSION,
        actorUserId: caller.id,
        actorName: caller.name,
        actorRole: caller.roleCode,
        comment: stored.returnReason || `Record ${existing.status} -> ${stored.status}`,
        createdByUserId: stored.createdByUserId,
      });
      emitWorkflowNotification(db, {
        actor: caller,
        entityKind: stored.module === 'M15' ? 'M15_CASE' : 'RECORD',
        entityId: stored.id,
        entityCode: stored.referenceCode,
        entityTitle: stored.title,
        module: stored.module,
        confidentiality: stored.confidentiality,
        fromStatus: existing.status,
        toStatus: stored.status,
        comment: stored.returnReason,
      });
    } else if (isNew && stored.status === 'SUBMITTED') {
      emitWorkflowNotification(db, {
        actor: caller,
        entityKind: stored.module === 'M15' ? 'M15_CASE' : 'RECORD',
        entityId: stored.id,
        entityCode: stored.referenceCode,
        entityTitle: stored.title,
        module: stored.module,
        confidentiality: stored.confidentiality,
        fromStatus: 'DRAFT',
        toStatus: 'SUBMITTED',
      });
    }

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: isNew ? `CREATE_${stored.module}` : existing && existing.status !== stored.status ? `TRANSITION_${stored.module}_${stored.status}` : `UPDATE_${stored.module}`,
      entityType: 'RECORD',
      entityId: stored.id,
      confidentiality: stored.confidentiality,
      summary: `${isNew ? 'Created' : 'Updated'} ${stored.referenceCode} (${stored.module === 'M15' ? 'Confidential M15 Case' : stored.title}).`,
      previousState: prevRecStatus,
      newState: stored.status,
      revisionNumber: revNum,
      decision: recDecision,
      justification: stored.returnReason,
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      requestId,
      idempotencyKey,
    });
    bumpServerRevision(db);
  });

  return stored;
}

export function listReportTemplates(db: DatabaseSync, caller: UserAccount): ReportTemplate[] {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='report_templates'")
    .get();
  if (!hasTable) return [];
  const profile = getRoleProfile(caller.roleCode);
  const rows = db
    .prepare('SELECT payload_json, default_confidentiality, module_scope FROM report_templates ORDER BY updated_at DESC')
    .all() as Array<{ payload_json: string; default_confidentiality: ConfidentialityTier; module_scope: string }>;
  return rows
    .filter((r) => {
      if (!canReadConfidential(caller, r.default_confidentiality)) return false;
      if (r.module_scope === 'M15' && !profile.canAccessM15Confidential) return false;
      return true;
    })
    .map((r) => JSON.parse(r.payload_json) as ReportTemplate);
}

export function upsertReportTemplate(
  db: DatabaseSync,
  caller: UserAccount,
  tpl: ReportTemplate
): ReportTemplate {
  const profile = getRoleProfile(caller.roleCode);
  if (!profile.canManageConfig && !profile.planningReporting.manage_report_templates && caller.roleCode !== 'SUPERVISOR') {
    throw new AppError(403, 'FORBIDDEN', 'Authorization denied: cannot manage institutional report templates.');
  }
  if (!tpl.id || !tpl.templateCode?.trim() || !tpl.name?.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Report template id, templateCode, and name are required.');
  }
  const now = Date.now();
  const stored: ReportTemplate = {
    ...tpl,
    createdByUserId: tpl.createdByUserId || caller.id,
    updatedAt: now,
  };
  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO report_templates (
        id, template_code, name, category, module_scope, current_version,
        default_confidentiality, payload_json, created_by_user_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        template_code = excluded.template_code, name = excluded.name, category = excluded.category,
        module_scope = excluded.module_scope, current_version = excluded.current_version,
        default_confidentiality = excluded.default_confidentiality,
        payload_json = excluded.payload_json, updated_at = excluded.updated_at`
    ).run(
      stored.id,
      stored.templateCode,
      stored.name,
      stored.category,
      stored.moduleScope || 'ALL',
      stored.currentVersion || 1,
      stored.defaultConfidentiality || stored.confidentiality || 'PUBLIC_INTERNAL',
      JSON.stringify(stored),
      stored.createdByUserId,
      stored.updatedAt
    );
    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: 'REPORT_TEMPLATE_SAVED',
      entityType: 'CONFIG',
      entityId: stored.id,
      confidentiality: stored.defaultConfidentiality || stored.confidentiality || 'PUBLIC_INTERNAL',
      summary: `Saved report template ${stored.templateCode} v${stored.currentVersion}.`,
      revisionNumber: stored.currentVersion,
    });
    bumpServerRevision(db);
  });
  return stored;
}

export function listO4Templates(db: DatabaseSync, caller: UserAccount): O4Template[] {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='o4_templates'")
    .get();
  if (!hasTable) return [];
  const rows = db
    .prepare('SELECT payload_json, default_confidentiality FROM o4_templates ORDER BY updated_at DESC')
    .all() as Array<{ payload_json: string; default_confidentiality: ConfidentialityTier }>;
  return rows
    .filter((r) => canReadConfidential(caller, r.default_confidentiality))
    .map((r) => JSON.parse(r.payload_json) as O4Template);
}

export function upsertO4Template(
  db: DatabaseSync,
  caller: UserAccount,
  tpl: O4Template
): O4Template {
  const profile = getRoleProfile(caller.roleCode);
  if (!profile.canManageConfig && !profile.planningReporting.manage_report_templates && caller.roleCode !== 'SUPERVISOR') {
    throw new AppError(403, 'FORBIDDEN', 'Authorization denied: cannot manage O4 templates.');
  }
  if (!tpl.id || !tpl.templateCode?.trim() || !tpl.name?.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'O4 template id, templateCode, and name are required.');
  }
  const now = Date.now();
  const stored: O4Template = {
    ...tpl,
    createdByUserId: tpl.createdByUserId || caller.id,
    updatedAt: now,
  };
  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO o4_templates (
        id, template_code, name, official_reference_status, awaiting_official_confirmation,
        current_version, default_confidentiality, payload_json, created_by_user_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        template_code = excluded.template_code, name = excluded.name,
        official_reference_status = excluded.official_reference_status,
        awaiting_official_confirmation = excluded.awaiting_official_confirmation,
        current_version = excluded.current_version,
        default_confidentiality = excluded.default_confidentiality,
        payload_json = excluded.payload_json, updated_at = excluded.updated_at`
    ).run(
      stored.id,
      stored.templateCode,
      stored.name,
      stored.officialReferenceStatus,
      stored.awaitingOfficialConfirmation ? 1 : 0,
      stored.currentVersion || 1,
      stored.defaultConfidentiality || 'PUBLIC_INTERNAL',
      JSON.stringify(stored),
      stored.createdByUserId,
      stored.updatedAt
    );
    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: 'O4_TEMPLATE_SAVED',
      entityType: 'CONFIG',
      entityId: stored.id,
      confidentiality: stored.defaultConfidentiality || 'PUBLIC_INTERNAL',
      summary: `Saved O4 template ${stored.templateCode} v${stored.currentVersion}.`,
      revisionNumber: stored.currentVersion,
    });
    bumpServerRevision(db);
  });
  return stored;
}

export function transitionOperationalRecord(
  db: DatabaseSync,
  caller: UserAccount,
  recordId: string,
  nextStatus: RecordVerificationStatus,
  reason = '',
  workflowCtx?: WorkflowExecutionContext
): OperationalRecord {
  const permActor = workflowCtx?.effectiveActor ?? caller;
  const row = db
    .prepare('SELECT payload_json, department_id, organization_unit_id, version_number FROM implementation_records WHERE id = ?')
    .get(recordId) as
    | { payload_json: string; department_id: string | null; organization_unit_id: string; version_number?: number }
    | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', `Operational record "${recordId}" not found.`);
  }
  const existing = JSON.parse(row.payload_json) as OperationalRecord & { departmentId?: string; orgUnitId?: string };
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);

  const guard = canTransitionOperationalRecord(
    permActor,
    existing,
    nextStatus,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Record transition denied.');
  }
  assertEntityScope(db, permActor, {
    locationId: existing.locationId,
    organizationUnitId: row.organization_unit_id,
    departmentId: existing.departmentId ?? row.department_id,
    orgUnitId: existing.orgUnitId ?? row.department_id,
    createdByUserId: existing.createdByUserId,
    entityId: recordId,
  });
  if ((nextStatus === 'RETURNED' || nextStatus === 'REJECTED') && !reason.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Returning or rejecting a record requires a reason.');
  }

  const now = Date.now();
  const nextVer = Number(row.version_number || 1) + 1;
  const updated: OperationalRecord = {
    ...existing,
    status: nextStatus,
    verifiedByUserId: nextStatus === 'VERIFIED' ? caller.id : existing.verifiedByUserId,
    approvedByUserId: nextStatus === 'APPROVED' ? caller.id : existing.approvedByUserId,
    returnReason: nextStatus === 'RETURNED' || nextStatus === 'REJECTED' ? reason.trim() : existing.returnReason,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `UPDATE implementation_records SET
        status = ?, verified_by_user_id = ?, approved_by_user_id = ?, return_reason = ?, payload_json = ?, version_number = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      updated.status,
      updated.verifiedByUserId ?? null,
      updated.approvedByUserId ?? null,
      updated.returnReason ?? null,
      JSON.stringify(updated),
      nextVer,
      now,
      recordId
    );

    const decision = classifyWorkflowActionName(existing.status, nextStatus);
    recordUnifiedApproval(db, {
      entityType: 'RECORD',
      entityId: recordId,
      entityRevision: nextVer,
      fromStatus: existing.status,
      toStatus: nextStatus,
      action: nextStatus,
      decision,
      justification: reason.trim(),
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      onBehalfOfUserId: workflowCtx?.onBehalfOfUserId ?? null,
      delegationId: workflowCtx?.delegationId ?? null,
      scopeType: workflowCtx?.scopeType ?? caller.scopeType ?? null,
      actorUserId: caller.id,
      actorName: caller.name,
      actorRole: caller.roleCode,
      comment: reason || `Record ${existing.status} -> ${nextStatus}`,
      createdByUserId: existing.createdByUserId,
    });

    emitWorkflowNotification(db, {
      actor: caller,
      entityKind: existing.module === 'M15' ? 'M15_CASE' : 'RECORD',
      entityId: recordId,
      entityCode: existing.referenceCode,
      entityTitle: existing.title,
      module: existing.module,
      confidentiality: existing.confidentiality,
      fromStatus: existing.status,
      toStatus: nextStatus,
      comment: reason.trim() || undefined,
    });

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: `TRANSITION_${existing.module}_${nextStatus}`,
      entityType: 'RECORD',
      entityId: recordId,
      confidentiality: existing.confidentiality,
      summary: `${existing.referenceCode} transitioned ${existing.status} -> ${nextStatus}${workflowCtx?.delegationId ? ` [delegated via ${workflowCtx.delegationId} for ${workflowCtx.onBehalfOfUserName || workflowCtx.onBehalfOfUserId}]` : ''}.`,
      previousState: existing.status,
      newState: nextStatus,
      revisionNumber: nextVer,
      decision,
      justification: reason.trim() || undefined,
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      requestId: workflowCtx?.requestId,
      idempotencyKey: workflowCtx?.idempotencyKey,
    });
    bumpServerRevision(db);
  });

  return updated;
}

export function deleteOperationalRecord(db: DatabaseSync, caller: UserAccount, recordId: string): { deletedId: string } {
  const row = db
    .prepare('SELECT payload_json, department_id, organization_unit_id FROM implementation_records WHERE id = ?')
    .get(recordId) as
    | { payload_json: string; department_id: string | null; organization_unit_id: string }
    | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', `Operational record "${recordId}" not found.`);
  }
  const existing = JSON.parse(row.payload_json) as OperationalRecord & { departmentId?: string; orgUnitId?: string };
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const guard = canDeleteOperationalRecord(caller, existing, locations, enforceStrictLocationScope);
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Record deletion denied.');
  }
  assertEntityScope(db, caller, {
    locationId: existing.locationId,
    organizationUnitId: row.organization_unit_id,
    departmentId: existing.departmentId ?? row.department_id,
    orgUnitId: existing.orgUnitId ?? row.department_id,
    createdByUserId: existing.createdByUserId,
    entityId: recordId,
  });
  runInTransaction(db, () => {
    db.prepare('DELETE FROM implementation_records WHERE id = ?').run(recordId);
    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: `DELETE_${existing.module}`,
      entityType: 'RECORD',
      entityId: recordId,
      confidentiality: existing.confidentiality,
      summary: `Deleted record ${existing.referenceCode}.`,
    });
    bumpServerRevision(db);
  });
  return { deletedId: recordId };
}

// ---------- M14 Indicators & Monitoring Observations ----------

export function listIndicators(db: DatabaseSync, caller: UserAccount): IndicatorRecord[] {
  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const rows = db
    .prepare(
      'SELECT id, payload_json, module, location_id, organization_unit_id, department_id, created_by_user_id FROM indicators ORDER BY updated_at DESC'
    )
    .all() as Array<{
    id: string;
    payload_json: string;
    module: ModuleCode;
    location_id: string;
    organization_unit_id: string;
    department_id: string | null;
    created_by_user_id: string;
  }>;
  const result: IndicatorRecord[] = [];
  for (const r of rows) {
    if (!canAccessModule(caller, r.module)) continue;
    const parsed = JSON.parse(r.payload_json) as IndicatorRecord & { departmentId?: string; orgUnitId?: string };
    if (
      isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          organizationUnitId: r.organization_unit_id,
          departmentId: parsed.departmentId ?? r.department_id,
          orgUnitId: parsed.orgUnitId ?? r.department_id,
          createdByUserId: r.created_by_user_id,
          entityId: r.id,
        },
        scopeCtx
      )
    ) {
      result.push(parsed);
    }
  }
  return result;
}

export function upsertIndicator(
  db: DatabaseSync,
  caller: UserAccount,
  ind: IndicatorRecord & { departmentId?: string; orgUnitId?: string }
): IndicatorRecord {
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const guard = canMutateIndicatorRecord(caller, ind, locations, enforceStrictLocationScope);
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Indicator mutation denied.');
  }

  assertEntityScope(db, caller, {
    locationId: ind.locationId,
    organizationUnitId: ind.organizationUnitId || caller.organizationUnitId,
    departmentId: ind.departmentId ?? caller.departmentId ?? null,
    orgUnitId: ind.orgUnitId ?? caller.orgUnitId ?? null,
    createdByUserId: caller.id,
    entityId: ind.id,
  });

  const existingRow = db.prepare('SELECT payload_json FROM indicators WHERE id = ?').get(ind.id) as
    | { payload_json: string }
    | undefined;
  const existing = existingRow ? (JSON.parse(existingRow.payload_json) as IndicatorRecord) : undefined;
  const formulaPerm = assertIndicatorFormulaEditable(existing, ind.formula, caller.roleCode);
  if (!formulaPerm.allowed) {
    throw new AppError(403, 'FORBIDDEN', formulaPerm.reason || 'KPI formula is locked post-verification.');
  }

  const now = Date.now();
  const formulaVersions = buildNextFormulaVersionHistory(
    existing?.formulaVersions ?? ind.formulaVersions,
    existing?.formula,
    ind.formula,
    { id: caller.id, name: caller.name },
    existing && existing.formula !== ind.formula ? 'Formula updated' : 'Indicator formula saved'
  );
  const stored: IndicatorRecord = {
    ...ind,
    formulaVersions,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    createdAt: existing ? existing.createdAt : ind.createdAt || now,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO indicators (
        id, code, name, module, location_id, reporting_period, unit,
        baseline, target, actual, formula, formula_locked, evidence_ref, status, return_reason,
        payload_json, organization_unit_id, created_by_user_id, verified_by_user_id, approved_by_user_id, version_number, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name, target = excluded.target, actual = excluded.actual,
        formula = excluded.formula, formula_locked = excluded.formula_locked, status = excluded.status,
        payload_json = excluded.payload_json, version_number = indicators.version_number + 1, updated_at = excluded.updated_at`
    ).run(
      stored.id, stored.code, stored.name, stored.module, stored.locationId, stored.reportingPeriod, stored.unit,
      stored.baseline, stored.target, stored.actual, stored.formula, stored.formulaLocked ? 1 : 0,
      stored.evidenceRef ?? null, stored.status, stored.returnReason ?? null, JSON.stringify(stored),
      stored.organizationUnitId || caller.organizationUnitId, stored.createdByUserId,
      stored.verifiedByUserId ?? null, stored.approvedByUserId ?? null, stored.createdAt, stored.updatedAt
    );

    const indVerRow = db.prepare('SELECT version_number FROM indicators WHERE id = ?').get(stored.id) as
      | { version_number?: number }
      | undefined;
    const indRev = Number(indVerRow?.version_number || 1);

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: existing ? 'INDICATOR_UPDATED' : 'INDICATOR_CREATED',
      entityType: 'INDICATOR',
      entityId: stored.id,
      confidentiality: 'PUBLIC_INTERNAL',
      summary: `${existing ? 'Updated' : 'Created'} indicator ${stored.code} (${stored.actual}/${stored.target} ${stored.unit}).`,
      previousState: existing ? existing.status : 'NEW',
      newState: stored.status,
      revisionNumber: indRev,
      decision: existing ? 'UPDATE' : 'CREATE',
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
    });
    bumpServerRevision(db);
  });

  return stored;
}

export function transitionIndicator(
  db: DatabaseSync,
  caller: UserAccount,
  indicatorId: string,
  nextStatus: RecordVerificationStatus,
  reason = '',
  workflowCtx?: WorkflowExecutionContext
): IndicatorRecord {
  const permActor = workflowCtx?.effectiveActor ?? caller;
  const row = db.prepare('SELECT payload_json, version_number FROM indicators WHERE id = ?').get(indicatorId) as
    | { payload_json: string; version_number?: number }
    | undefined;
  if (!row) throw new AppError(404, 'NOT_FOUND', `Indicator "${indicatorId}" not found.`);

  const existing = JSON.parse(row.payload_json) as IndicatorRecord & {
    departmentId?: string;
    orgUnitId?: string;
  };
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const guard = canTransitionIndicatorRecord(permActor, existing, nextStatus, locations, enforceStrictLocationScope);
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Indicator transition denied.');
  }
  assertEntityScope(db, permActor, {
    locationId: existing.locationId,
    organizationUnitId: existing.organizationUnitId,
    departmentId: existing.departmentId,
    orgUnitId: existing.orgUnitId ?? existing.departmentId,
    createdByUserId: existing.createdByUserId,
    entityId: indicatorId,
  });

  if ((nextStatus === 'RETURNED' || nextStatus === 'REJECTED') && !reason.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Returning or rejecting an indicator requires a reason.');
  }

  const now = Date.now();
  const nextVer = Number(row.version_number || 1) + 1;
  const updated: IndicatorRecord = {
    ...existing,
    status: nextStatus,
    formulaLocked: nextStatus === 'VERIFIED' || nextStatus === 'APPROVED' ? true : existing.formulaLocked,
    verifiedByUserId: nextStatus === 'VERIFIED' ? caller.id : existing.verifiedByUserId,
    approvedByUserId: nextStatus === 'APPROVED' ? caller.id : existing.approvedByUserId,
    returnReason: nextStatus === 'RETURNED' || nextStatus === 'REJECTED' ? reason.trim() : existing.returnReason,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `UPDATE indicators SET status = ?, formula_locked = ?, verified_by_user_id = ?, approved_by_user_id = ?, return_reason = ?, payload_json = ?, version_number = ?, updated_at = ? WHERE id = ?`
    ).run(
      updated.status, updated.formulaLocked ? 1 : 0, updated.verifiedByUserId ?? null,
      updated.approvedByUserId ?? null, updated.returnReason ?? null, JSON.stringify(updated), nextVer, now, indicatorId
    );
    const decision = classifyWorkflowActionName(existing.status, nextStatus);
    recordUnifiedApproval(db, {
      entityType: 'INDICATOR',
      entityId: indicatorId,
      entityRevision: nextVer,
      fromStatus: existing.status,
      toStatus: nextStatus,
      action: nextStatus,
      decision,
      justification: reason.trim(),
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      onBehalfOfUserId: workflowCtx?.onBehalfOfUserId ?? null,
      delegationId: workflowCtx?.delegationId ?? null,
      scopeType: workflowCtx?.scopeType ?? caller.scopeType ?? null,
      actorUserId: caller.id,
      actorName: caller.name,
      actorRole: caller.roleCode,
      comment: reason || `Indicator ${existing.status} -> ${nextStatus}`,
      createdByUserId: existing.createdByUserId,
    });
    emitWorkflowNotification(db, {
      actor: caller,
      entityKind: 'INDICATOR',
      entityId: indicatorId,
      entityCode: existing.code,
      entityTitle: existing.name,
      module: existing.module,
      confidentiality: 'PUBLIC_INTERNAL',
      fromStatus: existing.status,
      toStatus: nextStatus,
      comment: reason.trim() || undefined,
      targetRoute: 'm14',
    });
    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: `INDICATOR_TRANSITION_${nextStatus}`,
      entityType: 'INDICATOR',
      entityId: indicatorId,
      confidentiality: 'PUBLIC_INTERNAL',
      summary: `Indicator ${existing.code} transitioned ${existing.status} -> ${nextStatus}${workflowCtx?.delegationId ? ` [delegated via ${workflowCtx.delegationId} for ${workflowCtx.onBehalfOfUserName || workflowCtx.onBehalfOfUserId}]` : ''}.`,
      previousState: existing.status,
      newState: nextStatus,
      revisionNumber: nextVer,
      decision,
      justification: reason.trim() || undefined,
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      requestId: workflowCtx?.requestId,
      idempotencyKey: workflowCtx?.idempotencyKey,
    });
    bumpServerRevision(db);
  });

  return updated;
}

export function listMonitoringObservations(db: DatabaseSync, caller: UserAccount): MonitoringRecord[] {
  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const canM15 = getRoleProfile(caller.roleCode).canAccessM15Confidential;
  const rows = db
    .prepare('SELECT id, module, location_id, monitored_by_user_id, payload_json FROM monitoring_observations ORDER BY updated_at DESC')
    .all() as Array<{ id: string; module: string; location_id: string; monitored_by_user_id: string; payload_json: string }>;
  const result: MonitoringRecord[] = [];
  for (const r of rows) {
    const parsed = JSON.parse(r.payload_json) as MonitoringRecord & { departmentId?: string; orgUnitId?: string };
    if ((r.module === 'M15' || parsed.module === 'M15') && !canM15) {
      continue;
    }
    if (
      isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          departmentId: parsed.departmentId,
          orgUnitId: parsed.orgUnitId ?? parsed.departmentId,
          createdByUserId: r.monitored_by_user_id,
          entityId: parsed.planId || r.id,
        },
        scopeCtx
      )
    ) {
      result.push(parsed);
    }
  }
  return result;
}

export function upsertMonitoringObservation(
  db: DatabaseSync,
  caller: UserAccount,
  obs: MonitoringRecord & { departmentId?: string; orgUnitId?: string }
): MonitoringRecord {
  if (
    obs.module === 'M15' &&
    (!getRoleProfile(caller.roleCode).canAccessM15Confidential || !canAccessModule(caller, 'M15'))
  ) {
    throw new AppError(403, 'CONFIDENTIALITY_VIOLATION', 'M15 Safeguarding monitoring observations are restricted to CASE_OFFICER and ADMIN.');
  }
  assertLocationScope(db, caller, obs.locationId);
  assertEntityScope(db, caller, {
    locationId: obs.locationId,
    departmentId: obs.departmentId ?? caller.departmentId ?? null,
    orgUnitId: obs.orgUnitId ?? caller.orgUnitId ?? null,
    createdByUserId: caller.id,
    entityId: obs.planId || obs.id,
  });
  if (!getRoleProfile(caller.roleCode).planningReporting.update_implementation_progress) {
    throw new AppError(403, 'FORBIDDEN', 'Role cannot record implementation monitoring observations.');
  }
  const now = Date.now();
  const stored: MonitoringRecord = {
    ...obs,
    monitoredByUserId: caller.id,
    updatedAt: now,
    createdAt: obs.createdAt || now,
  };
  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO monitoring_observations (
        id, plan_id, plan_level, activity_id, location_id, module, monitoring_date, reporting_period,
        planned_qty, actual_qty, unit, planned_budget_etb, actual_expenditure_etb, expenditure_ledger_available,
        field_observations, bottlenecks, verification_status, monitored_by_user_id, verified_by_user_id,
        payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        actual_qty = excluded.actual_qty, actual_expenditure_etb = excluded.actual_expenditure_etb,
        field_observations = excluded.field_observations, bottlenecks = excluded.bottlenecks,
        verification_status = excluded.verification_status, payload_json = excluded.payload_json,
        updated_at = excluded.updated_at`
    ).run(
      stored.id, stored.planId, stored.planLevel, stored.activityId ?? null, stored.locationId,
      stored.module, stored.monitoringDate, stored.reportingPeriod, stored.plannedQty ?? null,
      stored.actualQty ?? null, stored.unit, stored.plannedBudgetEtb ?? null,
      stored.actualExpenditureEtb ?? null, stored.expenditureLedgerAvailable ? 1 : 0,
      stored.fieldObservations, stored.bottlenecks, stored.verificationStatus, stored.monitoredByUserId,
      stored.verifiedByUserId ?? null, JSON.stringify(stored), stored.createdAt, stored.updatedAt
    );
    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: 'MONITORING_OBSERVATION_SAVED',
      entityType: 'PLAN',
      entityId: stored.planId,
      confidentiality: stored.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
      summary: `Logged monitoring checkpoint ${stored.id} for plan ${stored.planId}.`,
    });
    bumpServerRevision(db);
  });
  return stored;
}

// ---------- Reports (Standardized, Institutional, O4) & Conflict Guard (SVC-09) ----------

export type ReportKind = 'STANDARDIZED' | 'INSTITUTIONAL' | 'O4';

export interface ReportFilterOptions {
  departmentCode?: string;
  reportingTier?: string;
  reportingPeriodId?: string;
}

function summarizeReportForRevision(kind: ReportKind, obj: StandardizedReportInstance | Report | O4Report): string {
  if (kind === 'STANDARDIZED') {
    const sr = obj as StandardizedReportInstance;
    return `${sr.reportCode} [${sr.category}] (${sr.status}) · Dept ${sr.departmentCode || sr.header?.departmentOrProcess || 'N/A'} · Entries ${(sr.contextualEntries || []).length}`;
  }
  if (kind === 'O4') {
    const o4 = obj as O4Report;
    return `${o4.o4ReportCode} [O4] (${o4.status}) · ${o4.title}`;
  }
  const inst = obj as Report;
  return `${inst.reportCode} [${inst.category}] (${inst.status}) · ${inst.title}`;
}

export function listReportsByKind<T = StandardizedReportInstance | Report | O4Report>(
  db: DatabaseSync,
  caller: UserAccount,
  kind?: ReportKind,
  filters?: ReportFilterOptions
): T[] {
  const profile = getRoleProfile(caller.roleCode);
  if (!profile.planningReporting.view_reports) {
    throw new AppError(403, 'FORBIDDEN', `Role ${profile.label} lacks report viewing permission.`);
  }
  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const rows = (
    kind
      ? db
          .prepare(
            `SELECT id, body_json, confidentiality, module_scope, location_id, organization_unit_id, created_by_user_id,
                    department_code, reporting_tier, reporting_period_id
             FROM reports WHERE report_kind = ? ORDER BY updated_at DESC`
          )
          .all(kind)
      : db
          .prepare(
            `SELECT id, body_json, confidentiality, module_scope, location_id, organization_unit_id, created_by_user_id,
                    department_code, reporting_tier, reporting_period_id
             FROM reports ORDER BY updated_at DESC`
          )
          .all()
  ) as Array<{
    id: string;
    body_json: string;
    confidentiality: ConfidentialityTier;
    module_scope: string;
    location_id: string;
    organization_unit_id: string;
    created_by_user_id: string;
    department_code?: string | null;
    reporting_tier?: string | null;
    reporting_period_id: string;
  }>;

  const filterDept = filters?.departmentCode && filters.departmentCode !== 'ALL' ? filters.departmentCode.trim().toUpperCase() : null;
  const filterTier = filters?.reportingTier && filters.reportingTier !== 'ALL' ? filters.reportingTier.trim().toUpperCase() : null;
  const filterPeriod = filters?.reportingPeriodId && filters.reportingPeriodId !== 'ALL' ? filters.reportingPeriodId.trim() : null;

  const result: T[] = [];
  for (const r of rows) {
    if (!canReadConfidential(caller, r.confidentiality)) continue;
    if (r.module_scope === 'M15' && !profile.canAccessM15Confidential) continue;
    const parsed = JSON.parse(r.body_json) as {
      departmentId?: string;
      orgUnitId?: string;
      departmentCode?: string;
      reportingTier?: string;
      reportingPeriodId?: string;
    };
    if (filterPeriod && (parsed.reportingPeriodId || r.reporting_period_id) !== filterPeriod) continue;
    if (filterTier && (parsed.reportingTier || r.reporting_tier || '').toUpperCase() !== filterTier) continue;
    if (filterDept && (parsed.departmentCode || r.department_code || '').toUpperCase() !== filterDept) continue;
    if (
      isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          organizationUnitId: r.organization_unit_id,
          departmentId: parsed.departmentId,
          orgUnitId: parsed.orgUnitId ?? parsed.departmentId,
          createdByUserId: r.created_by_user_id,
          entityId: r.id,
        },
        scopeCtx
      )
    ) {
      result.push(parsed as unknown as T);
    }
  }
  return result;
}

export function saveReportServer(
  db: DatabaseSync,
  caller: UserAccount,
  kind: ReportKind,
  payload: (StandardizedReportInstance | Report | O4Report) & {
    departmentId?: string;
    orgUnitId?: string;
    departmentCode?: string;
    canonicalActivityId?: string;
    subactivityId?: string;
    approvedPlanId?: string;
    reportingTier?: ReportingTier;
    revisionOfReportId?: string;
    periodOverrideReason?: string;
  }
): StandardizedReportInstance | Report | O4Report {
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const id = payload.id;
  const existingRow = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  const isNew = !existingRow;

  const repLocation = payload.locationId;
  const payloadModuleScope = kind === 'INSTITUTIONAL' ? (payload as Report).moduleScope : 'ALL';
  const repConf: ConfidentialityTier =
    payloadModuleScope === 'M15' ? 'CONFIDENTIAL_M15' : payload.confidentiality;
  if (
    (payloadModuleScope === 'M15' || existingRow?.module_scope === 'M15') &&
    !getRoleProfile(caller.roleCode).canAccessM15Confidential
  ) {
    throw new AppError(403, 'CONFIDENTIALITY_VIOLATION', 'M15 Safeguarding reports are restricted to CASE_OFFICER and ADMIN.');
  }
  const repStatus = payload.status;
  const existingMeta = existingRow
    ? {
        id,
        locationId: String(existingRow.location_id),
        confidentiality: existingRow.confidentiality as ConfidentialityTier,
        status: existingRow.status as ReportLifecycleStatus,
        createdByUserId: String(existingRow.created_by_user_id),
      }
    : undefined;

  if (
    existingMeta &&
    (existingMeta.status === 'APPROVED' || existingMeta.status === 'ARCHIVED')
  ) {
    throw new AppError(
      409,
      'REPORT_IMMUTABLE',
      `Approved/Archived report "${id}" is locked and immutable. Create an authorized revision draft instead.`
    );
  }

  const guard = canMutateStandardizedReport(
    caller,
    {
      id,
      locationId: repLocation,
      confidentiality: repConf,
      status: repStatus,
      createdByUserId: existingMeta?.createdByUserId || caller.id,
    },
    isNew,
    existingMeta,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Report mutation denied.');
  }

  if (payload.departmentCode && !getDepartmentReportingConfig(payload.departmentCode)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Unknown institutional department code "${payload.departmentCode}". Expected D01–D18.`
    );
  }
  if (payload.canonicalActivityId && !getCanonicalActivityById(payload.canonicalActivityId)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Unknown canonical activity ID "${payload.canonicalActivityId}".`
    );
  }
  if (payload.approvedPlanId) {
    const planExists = db.prepare('SELECT id FROM plans WHERE id = ?').get(payload.approvedPlanId) as
      | { id: string }
      | undefined;
    if (!planExists) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Linked approvedPlanId "${payload.approvedPlanId}" was not found in the authoritative plan registry.`
      );
    }
  }

  const resolvedDeptName =
    kind === 'STANDARDIZED'
      ? (payload as StandardizedReportInstance).header?.departmentOrProcess || 'Regional Reporting'
      : (payload as Report | O4Report).department || 'Regional Reporting';
  const matchedDeptCfg = getDepartmentReportingConfig(payload.departmentCode || resolvedDeptName);
  const resolvedDeptCode = payload.departmentCode || matchedDeptCfg?.code || (existingRow?.department_code as string | null) || null;
  const resolvedOrgUnitId =
    payload.orgUnitId ?? matchedDeptCfg?.orgUnitId ?? caller.orgUnitId ?? (existingRow?.org_unit_id as string | null) ?? null;
  const resolvedTier: ReportingTier =
    payload.reportingTier ||
    (kind === 'STANDARDIZED' && (payload as StandardizedReportInstance).header?.reportingMonth ? 'MONTHLY' : 'QUARTERLY');

  assertEntityScope(db, caller, {
    locationId: repLocation,
    organizationUnitId: payload.organizationUnitId || caller.organizationUnitId,
    departmentId: payload.departmentId ?? caller.departmentId ?? null,
    orgUnitId: resolvedOrgUnitId,
    createdByUserId: existingMeta?.createdByUserId || caller.id,
    entityId: id,
  });

  assertPeriodOpenForSubmission(
    db,
    caller,
    payload.reportingPeriodId,
    payload.periodOverrideReason
  );

  const category =
    kind === 'STANDARDIZED'
      ? (payload as StandardizedReportInstance).category
      : kind === 'O4'
        ? 'O4_DYNAMIC'
        : (payload as Report).category;

  const periodId = payload.reportingPeriodId;

  // Duplicate approved conflict check (even before DB partial unique index triggers)
  if (repStatus === 'APPROVED') {
    const dup = db
      .prepare(
        `SELECT id, report_code FROM reports
         WHERE report_kind = ? AND category = ? AND location_id = ? AND reporting_period_id = ? AND status = 'APPROVED' AND id != ?`
      )
      .get(kind, category, repLocation, periodId, id) as { id: string; report_code: string } | undefined;

    if (dup) {
      throw new AppError(
        409,
        'DUPLICATE_REPORT_CONFLICT',
        `An APPROVED ${kind}/${category} report (${dup.report_code}) already exists for location "${repLocation}" and period "${periodId}".`
      );
    }
  }

  // Quality gate block if trying to approve an explicitly blocked integrity audit or incomplete draft
  if (repStatus === 'APPROVED' && kind === 'STANDARDIZED') {
    const sr = payload as StandardizedReportInstance & {
      integrityAudit?: { blockedFromApproval?: boolean; summary?: string };
    };
    const blockedErrors = (sr.lastIntegrityAudit?.errorCount ?? 0) > 0;
    if (blockedErrors || sr.integrityAudit?.blockedFromApproval) {
      throw new AppError(
        422,
        'QUALITY_GATE_BLOCKED',
        `Report integrity gate blocked approval: ${sr.integrityAudit?.summary || 'Resolve critical data quality flags first.'}`
      );
    }
  }

  const now = Date.now();
  const reportCode =
    kind === 'STANDARDIZED'
      ? (payload as StandardizedReportInstance).reportCode ||
        (payload as StandardizedReportInstance).header?.referenceNumber ||
        id
      : kind === 'O4'
        ? (payload as O4Report).o4ReportCode
        : (payload as Report).reportCode;
  const title =
    kind === 'STANDARDIZED'
      ? (payload as StandardizedReportInstance).header?.reportTitle || reportCode
      : (payload as Report | O4Report).title;
  const templateId =
    kind === 'STANDARDIZED'
      ? (payload as StandardizedReportInstance).templateId
      : kind === 'O4'
        ? (payload as O4Report).o4TemplateId
        : (payload as Report).templateId;
  const templateVersion =
    kind === 'STANDARDIZED'
      ? (payload as StandardizedReportInstance).templateVersion
      : kind === 'O4'
        ? (payload as O4Report).o4TemplateVersion
        : (payload as Report).templateVersion;
  const moduleScope =
    kind === 'INSTITUTIONAL' ? (payload as Report).moduleScope : 'ALL';

  const linkedAtts = listAttachments(db, caller, { entityId: id });
  const srExtras = payload as Partial<StandardizedReportInstance>;
  const evidenceCompleteness = evaluateReportEvidenceCompleteness(
    {
      id,
      status: repStatus,
      attachments: srExtras.attachments,
      reviews: srExtras.reviews,
      contextualEntries: srExtras.contextualEntries,
    },
    linkedAtts
  );

  const nextVersionNumber = existingRow ? Number(existingRow.version_number) + 1 : 1;
  const resolvedRevisionNumber =
    typeof (payload as Partial<StandardizedReportInstance>).revisionNumber === 'number'
      ? (payload as Partial<StandardizedReportInstance>).revisionNumber!
      : nextVersionNumber;
  const stored = {
    ...payload,
    ...(resolvedDeptCode ? { departmentCode: resolvedDeptCode } : {}),
    ...(resolvedOrgUnitId ? { orgUnitId: resolvedOrgUnitId } : {}),
    reportingTier: resolvedTier,
    ...(kind === 'STANDARDIZED'
      ? { evidenceCompletenessSummary: evidenceCompleteness, revisionNumber: resolvedRevisionNumber }
      : {}),
    createdByUserId: existingMeta ? existingMeta.createdByUserId : caller.id,
    createdAt: existingRow ? Number(existingRow.created_at) : payload.createdAt || now,
    updatedAt: now,
  };

  const candidateOrgId = stored.organizationUnitId || caller.organizationUnitId || 'org-oromia-bqqu';
  const orgRowExists = db.prepare('SELECT id FROM organizations WHERE id = ?').get(candidateOrgId) as
    | { id: string }
    | undefined;
  const fallbackOrgRow = !orgRowExists
    ? (db.prepare('SELECT id FROM organizations LIMIT 1').get() as { id: string } | undefined)
    : undefined;
  const fkOrganizationUnitId = orgRowExists?.id || fallbackOrgRow?.id || caller.organizationUnitId;

  const reportParentModuleCode =
    moduleScope && moduleScope !== 'ALL'
      ? (getParentModuleCodeForModule(moduleScope as ModuleCode) ?? null)
      : null;

  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO reports (
        id, report_kind, report_code, category, title, template_id, template_version, module_scope, parent_module_code,
        reporting_period_id, reporting_period_label, location_id, department_name, confidentiality, status,
        version_number, header_json, body_json, integrity_audit_json, organization_unit_id,
        created_by_user_id, reviewed_by_user_id, approved_by_user_id, return_reason,
        department_code, org_unit_id, canonical_activity_id, subactivity_id, approved_plan_id,
        reporting_tier, revision_of_report_id, evidence_completeness_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        parent_module_code = COALESCE(excluded.parent_module_code, reports.parent_module_code),
        title = excluded.title, status = excluded.status, version_number = reports.version_number + 1,
        header_json = excluded.header_json, body_json = excluded.body_json,
        integrity_audit_json = excluded.integrity_audit_json,
        approved_by_user_id = excluded.approved_by_user_id, return_reason = excluded.return_reason,
        department_code = COALESCE(excluded.department_code, reports.department_code),
        org_unit_id = COALESCE(excluded.org_unit_id, reports.org_unit_id),
        canonical_activity_id = COALESCE(excluded.canonical_activity_id, reports.canonical_activity_id),
        subactivity_id = COALESCE(excluded.subactivity_id, reports.subactivity_id),
        approved_plan_id = COALESCE(excluded.approved_plan_id, reports.approved_plan_id),
        reporting_tier = COALESCE(excluded.reporting_tier, reports.reporting_tier),
        revision_of_report_id = COALESCE(excluded.revision_of_report_id, reports.revision_of_report_id),
        evidence_completeness_json = excluded.evidence_completeness_json,
        updated_at = excluded.updated_at`
    ).run(
      stored.id,
      kind,
      reportCode,
      category,
      title,
      templateId,
      templateVersion,
      moduleScope,
      reportParentModuleCode,
      periodId,
      kind === 'STANDARDIZED'
        ? (stored as StandardizedReportInstance).header?.reportingQuarter || periodId
        : (stored as Report | O4Report).reportingPeriodLabel || periodId,
      repLocation,
      resolvedDeptName,
      repConf,
      repStatus,
      nextVersionNumber,
      kind === 'STANDARDIZED' ? JSON.stringify((stored as StandardizedReportInstance).header || {}) : '{}',
      JSON.stringify(stored),
      kind === 'STANDARDIZED' && (stored as StandardizedReportInstance).lastIntegrityAudit
        ? JSON.stringify((stored as StandardizedReportInstance).lastIntegrityAudit)
        : null,
      fkOrganizationUnitId,
      stored.createdByUserId,
      repStatus === 'VERIFIED' || repStatus === 'UNDER_REVIEW' ? caller.id : null,
      repStatus === 'APPROVED' ? caller.id : null,
      stored.returnReason ?? null,
      resolvedDeptCode,
      resolvedOrgUnitId,
      payload.canonicalActivityId ?? null,
      payload.subactivityId ?? null,
      payload.approvedPlanId ?? null,
      resolvedTier,
      payload.revisionOfReportId ?? null,
      JSON.stringify(evidenceCompleteness),
      stored.createdAt,
      stored.updatedAt
    );

    const revNum =
      typeof (stored as Partial<StandardizedReportInstance>).revisionNumber === 'number'
        ? (stored as Partial<StandardizedReportInstance>).revisionNumber!
        : nextVersionNumber;
    db.prepare(
      `INSERT INTO report_revisions (
        id, report_id, version_number, revision_number, status_at_snapshot,
        changed_by_user_id, change_reason, payload_snapshot_json, changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `rrev-${stored.id}-v${nextVersionNumber}-${crypto.randomBytes(3).toString('hex')}`,
      stored.id,
      nextVersionNumber,
      revNum,
      repStatus,
      caller.id,
      isNew
        ? 'Initial report save'
        : payload.revisionOfReportId
          ? `Revision draft from ${payload.revisionOfReportId}`
          : 'Report update',
      JSON.stringify(stored),
      now
    );

    const prevRepStatus = existingMeta ? existingMeta.status : 'NEW';
    const repDecision = existingMeta && existingMeta.status !== repStatus
      ? classifyWorkflowActionName(existingMeta.status, repStatus)
      : isNew
        ? 'CREATE'
        : 'UPDATE';

    if (existingMeta && existingMeta.status !== repStatus) {
      recordUnifiedApproval(db, {
        entityType: kind === 'STANDARDIZED' ? 'STANDARDIZED_REPORT' : kind === 'O4' ? 'O4_REPORT' : 'REPORT',
        entityId: stored.id,
        entityRevision: nextVersionNumber,
        fromStatus: existingMeta.status,
        toStatus: repStatus,
        action: repStatus,
        decision: repDecision,
        justification: stored.returnReason || '',
        workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
        workflowVersion: ACTIVE_WORKFLOW_VERSION,
        actorUserId: caller.id,
        actorName: caller.name,
        actorRole: caller.roleCode,
        comment: stored.returnReason || `Report ${existingMeta.status} -> ${repStatus}`,
        createdByUserId: stored.createdByUserId,
      });
      emitWorkflowNotification(db, {
        actor: caller,
        entityKind: kind === 'STANDARDIZED' ? 'STANDARDIZED_REPORT' : kind === 'O4' ? 'O4_REPORT' : 'LEGACY_REPORT',
        entityId: stored.id,
        entityCode: reportCode,
        entityTitle: title,
        module: moduleScope,
        confidentiality: repConf,
        fromStatus: existingMeta.status,
        toStatus: repStatus,
        comment: stored.returnReason,
        targetRoute: 'reports',
      });
    } else if (isNew && repStatus === 'SUBMITTED') {
      emitWorkflowNotification(db, {
        actor: caller,
        entityKind: kind === 'STANDARDIZED' ? 'STANDARDIZED_REPORT' : kind === 'O4' ? 'O4_REPORT' : 'LEGACY_REPORT',
        entityId: stored.id,
        entityCode: reportCode,
        entityTitle: title,
        module: moduleScope,
        confidentiality: repConf,
        fromStatus: 'DRAFT',
        toStatus: 'SUBMITTED',
        targetRoute: 'reports',
      });
    }

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: isNew ? `REPORT_CREATED_${kind}` : existingMeta && existingMeta.status !== repStatus ? `REPORT_TRANSITION_${repStatus}` : `REPORT_UPDATED_${kind}`,
      entityType: 'REPORT',
      entityId: stored.id,
      confidentiality: repConf,
      summary: `${isNew ? 'Created' : 'Updated'} ${kind} report ${reportCode} (${repStatus}).`,
      previousState: prevRepStatus,
      newState: repStatus,
      revisionNumber: nextVersionNumber,
      decision: repDecision,
      justification: stored.returnReason,
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
    });
    bumpServerRevision(db);
  });

  return stored;
}

export function transitionReportStatusServer(
  db: DatabaseSync,
  caller: UserAccount,
  reportId: string,
  nextStatus: ReportLifecycleStatus,
  comment = '',
  workflowCtx?: WorkflowExecutionContext
): StandardizedReportInstance | Report | O4Report {
  const permActor = workflowCtx?.effectiveActor ?? caller;
  const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(reportId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', `Report "${reportId}" not found.`);
  }
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const existingObj = JSON.parse(String(row.body_json)) as StandardizedReportInstance | Report | O4Report;
  const kind = row.report_kind as ReportKind;

  const guard = canTransitionReportStatus(
    permActor,
    {
      status: row.status as ReportLifecycleStatus,
      createdByUserId: String(row.created_by_user_id),
      locationId: String(row.location_id),
      confidentiality: row.confidentiality as ConfidentialityTier,
      moduleScope: row.module_scope as ModuleCode | 'ALL',
    },
    nextStatus,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Report lifecycle transition denied.');
  }
  const existingScoped = existingObj as { departmentId?: string; orgUnitId?: string };
  assertEntityScope(db, permActor, {
    locationId: String(row.location_id),
    organizationUnitId: String(row.organization_unit_id),
    departmentId: existingScoped.departmentId,
    orgUnitId: existingScoped.orgUnitId ?? existingScoped.departmentId,
    createdByUserId: String(row.created_by_user_id),
    entityId: reportId,
  });

  if (nextStatus === 'RETURNED_FOR_CORRECTION' && !comment.trim()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Returning a report requires an explicit correction comment.');
  }

  if (nextStatus === 'APPROVED') {
    const dup = db
      .prepare(
        `SELECT id, report_code FROM reports
         WHERE report_kind = ? AND category = ? AND location_id = ? AND reporting_period_id = ? AND status = 'APPROVED' AND id != ?`
      )
      .get(
        kind,
        String(row.category),
        String(row.location_id),
        String(row.reporting_period_id),
        reportId
      ) as { id: string; report_code: string } | undefined;
    if (dup) {
      throw new AppError(
        409,
        'DUPLICATE_REPORT_CONFLICT',
        `Duplicate APPROVED report conflict with "${dup.report_code}".`
      );
    }
    const existingSr = existingObj as StandardizedReportInstance & {
      integrityAudit?: { blockedFromApproval?: boolean };
    };
    if (
      kind === 'STANDARDIZED' &&
      ((existingSr.lastIntegrityAudit?.errorCount ?? 0) > 0 || existingSr.integrityAudit?.blockedFromApproval)
    ) {
      throw new AppError(
        422,
        'QUALITY_GATE_BLOCKED',
        'Standardized report integrity audit is currently blocking approval.'
      );
    }
  }

  const now = Date.now();
  const linkedAtts = listAttachments(db, caller, { entityId: reportId });
  const srExtras = existingObj as Partial<StandardizedReportInstance>;
  const existingReviews = [...(srExtras.reviews || [])];
  if (nextStatus === 'VERIFIED' || nextStatus === 'UNDER_REVIEW') {
    const revEntry: ReportReview = {
      id: `rev-att-${now}`,
      reviewerUserId: caller.id,
      reviewerName: caller.name,
      reviewerRole: caller.roleCode,
      decision: 'VERIFIED',
      comment: comment || `Transitioned to ${nextStatus}`,
      reviewedAt: now,
    };
    existingReviews.push(revEntry);
  }
  const evidenceCompleteness = evaluateReportEvidenceCompleteness(
    {
      id: reportId,
      status: nextStatus,
      attachments: srExtras.attachments,
      reviews: existingReviews,
      contextualEntries: srExtras.contextualEntries,
    },
    linkedAtts
  );

  const nextVersionNumber = Number(row.version_number || 1) + 1;
  const updated = {
    ...existingObj,
    status: nextStatus,
    ...(kind === 'STANDARDIZED'
      ? {
          reviews: existingReviews,
          revisionNumber: nextVersionNumber,
          evidenceCompletenessSummary: evidenceCompleteness,
        }
      : {}),
    returnReason: nextStatus === 'RETURNED_FOR_CORRECTION' ? comment.trim() : existingObj.returnReason,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `UPDATE reports SET
        status = ?, version_number = ?,
        reviewed_by_user_id = COALESCE(?, reviewed_by_user_id),
        approved_by_user_id = COALESCE(?, approved_by_user_id),
        return_reason = ?, body_json = ?, evidence_completeness_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextStatus,
      nextVersionNumber,
      nextStatus === 'UNDER_REVIEW' || nextStatus === 'VERIFIED' ? caller.id : null,
      nextStatus === 'APPROVED' ? caller.id : null,
      updated.returnReason ?? null,
      JSON.stringify(updated),
      JSON.stringify(evidenceCompleteness),
      now,
      reportId
    );

    db.prepare(
      `INSERT INTO report_revisions (
        id, report_id, version_number, revision_number, status_at_snapshot,
        changed_by_user_id, change_reason, payload_snapshot_json, changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `rrev-${reportId}-v${nextVersionNumber}-${crypto.randomBytes(3).toString('hex')}`,
      reportId,
      nextVersionNumber,
      nextVersionNumber,
      nextStatus,
      caller.id,
      comment || `Lifecycle transition ${row.status} -> ${nextStatus}`,
      JSON.stringify(updated),
      now
    );

    const decision = classifyWorkflowActionName(String(row.status), nextStatus);
    recordUnifiedApproval(db, {
      entityType: kind === 'STANDARDIZED' ? 'STANDARDIZED_REPORT' : kind === 'O4' ? 'O4_REPORT' : 'REPORT',
      entityId: reportId,
      entityRevision: nextVersionNumber,
      fromStatus: String(row.status),
      toStatus: nextStatus,
      action: nextStatus,
      decision,
      justification: comment.trim(),
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      onBehalfOfUserId: workflowCtx?.onBehalfOfUserId ?? null,
      delegationId: workflowCtx?.delegationId ?? null,
      scopeType: workflowCtx?.scopeType ?? caller.scopeType ?? null,
      actorUserId: caller.id,
      actorName: caller.name,
      actorRole: caller.roleCode,
      comment: comment || `Report ${row.status} -> ${nextStatus}`,
      createdByUserId: String(row.created_by_user_id),
    });

    emitWorkflowNotification(db, {
      actor: caller,
      entityKind: kind === 'STANDARDIZED' ? 'STANDARDIZED_REPORT' : kind === 'O4' ? 'O4_REPORT' : 'LEGACY_REPORT',
      entityId: reportId,
      entityCode: String(row.report_code),
      entityTitle: String(row.title),
      module: row.module_scope as ModuleCode | 'ALL',
      confidentiality: row.confidentiality as ConfidentialityTier,
      fromStatus: String(row.status),
      toStatus: nextStatus,
      comment: comment.trim() || undefined,
      targetRoute: 'reports',
    });

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: `REPORT_TRANSITION_${nextStatus}`,
      entityType: 'REPORT',
      entityId: reportId,
      confidentiality: row.confidentiality as ConfidentialityTier,
      summary: `Report ${row.report_code} transitioned ${row.status} -> ${nextStatus}${workflowCtx?.delegationId ? ` [delegated via ${workflowCtx.delegationId} for ${workflowCtx.onBehalfOfUserName || workflowCtx.onBehalfOfUserId}]` : ''}.`,
      previousState: String(row.status),
      newState: nextStatus,
      revisionNumber: nextVersionNumber,
      decision,
      justification: comment.trim() || undefined,
      workflowDefinitionId: ACTIVE_WORKFLOW_DEFINITION_ID,
      workflowVersion: ACTIVE_WORKFLOW_VERSION,
      requestId: workflowCtx?.requestId,
      idempotencyKey: workflowCtx?.idempotencyKey,
    });
    bumpServerRevision(db);
  });

  return updated;
}

export function listReportRevisions(
  db: DatabaseSync,
  caller: UserAccount,
  reportId: string
): ReportRevisionDto[] {
  const row = db
    .prepare('SELECT id, location_id, organization_unit_id, org_unit_id, created_by_user_id, confidentiality, body_json FROM reports WHERE id = ?')
    .get(reportId) as
    | {
        id: string;
        location_id: string;
        organization_unit_id: string;
        org_unit_id?: string | null;
        created_by_user_id: string;
        confidentiality: ConfidentialityTier;
        body_json: string;
      }
    | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', `Report "${reportId}" not found.`);
  }
  if (!canReadConfidential(caller, row.confidentiality)) {
    throw new AppError(403, 'CONFIDENTIALITY_VIOLATION', 'Confidentiality clearance denied for report revisions.');
  }
  const parsed = JSON.parse(row.body_json) as { departmentId?: string; orgUnitId?: string };
  assertEntityScope(db, caller, {
    locationId: row.location_id,
    organizationUnitId: row.organization_unit_id,
    departmentId: parsed.departmentId,
    orgUnitId: parsed.orgUnitId ?? row.org_unit_id ?? parsed.departmentId,
    createdByUserId: row.created_by_user_id,
    entityId: reportId,
  });

  const revs = db
    .prepare('SELECT * FROM report_revisions WHERE report_id = ? ORDER BY version_number DESC, changed_at DESC')
    .all(reportId) as Array<Record<string, unknown>>;

  return revs.map((r) => {
    const snap = r.payload_snapshot_json ? (JSON.parse(String(r.payload_snapshot_json)) as Record<string, unknown>) : null;
    return {
      id: String(r.id),
      reportId: String(r.report_id),
      versionNumber: Number(r.version_number),
      revisionNumber: Number(r.revision_number),
      statusAtSnapshot: String(r.status_at_snapshot) as ReportLifecycleStatus,
      changedByUserId: String(r.changed_by_user_id),
      changeReason: String(r.change_reason),
      summarySnapshot: snap
        ? summarizeReportForRevision(
            ('o4ReportCode' in snap ? 'O4' : 'agLandRowEdits' in snap ? 'STANDARDIZED' : 'INSTITUTIONAL') as ReportKind,
            snap as unknown as StandardizedReportInstance | Report | O4Report
          )
        : undefined,
      changedAt: Number(r.changed_at),
      payloadSnapshot: snap,
    };
  });
}

export function createReportRevisionDraftServer(
  db: DatabaseSync,
  caller: UserAccount,
  sourceReportId: string,
  reason = ''
): { kind: ReportKind; draftReport: StandardizedReportInstance | Report | O4Report } {
  const row = db
    .prepare('SELECT * FROM reports WHERE id = ?')
    .get(sourceReportId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', `Source report "${sourceReportId}" not found.`);
  }

  const kind = row.report_kind as ReportKind;
  const parsed = JSON.parse(String(row.body_json)) as StandardizedReportInstance | Report | O4Report;
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const permGuard = canPerformReportingAction(
    caller,
    'create_report',
    row.confidentiality as ConfidentialityTier,
    String(row.location_id),
    locations,
    enforceStrictLocationScope
  );
  if (!permGuard.allowed) {
    throw new AppError(403, mapPermissionsCode(permGuard.reason), permGuard.reason || 'Revision creation denied.');
  }

  let draft: StandardizedReportInstance | Report | O4Report;
  if (kind === 'STANDARDIZED') {
    draft = createAuthorizedReportRevisionDraft(parsed as StandardizedReportInstance, caller, reason);
  } else if (kind === 'INSTITUTIONAL') {
    draft = createInstitutionalReportRevisionDraft(parsed as Report, caller, reason);
  } else {
    const o4 = parsed as O4Report;
    const now = Date.now();
    draft = {
      ...o4,
      id: `${o4.id}-rev-${now.toString().slice(-4)}`,
      o4ReportCode: `${o4.o4ReportCode}-R${now.toString().slice(-3)}`,
      revisionOfReportId: o4.id,
      status: 'DRAFT',
      returnReason: undefined,
      approvedByUserId: undefined,
      createdByUserId: caller.id,
      createdAt: now,
      updatedAt: now,
    };
  }

  const saved = saveReportServer(db, caller, kind, draft);
  appendAuditEvent(db, {
    userId: caller.id,
    userName: caller.name,
    roleCode: caller.roleCode,
    action: 'REPORT_REVISION_DRAFT_CREATED',
    entityType: 'REPORT',
    entityId: saved.id,
    confidentiality: row.confidentiality as ConfidentialityTier,
    summary: `Branched revision draft ${saved.id} from ${sourceReportId}: ${reason.trim() || 'Authorized revision'}.`,
  });
  return { kind, draftReport: saved };
}

export function getReportingConfigurationSummary(
  db: DatabaseSync,
  caller: UserAccount,
  departmentCode?: string
) {
  const filterCode = departmentCode && departmentCode !== 'ALL' ? departmentCode.trim().toUpperCase() : null;
  const stdReports = listReportsByKind<StandardizedReportInstance>(db, caller, 'STANDARDIZED', {
    departmentCode: filterCode || undefined,
  });
  const instReports = listReportsByKind<Report>(db, caller, 'INSTITUTIONAL', {
    departmentCode: filterCode || undefined,
  });
  const o4Reports = listReportsByKind<O4Report>(db, caller, 'O4', {
    departmentCode: filterCode || undefined,
  });

  const countsByTier: Record<ReportingTier, number> = {
    ANNUAL: 0,
    QUARTERLY: 0,
    MONTHLY: 0,
    WEEKLY: 0,
  };
  for (const r of stdReports) {
    const tier = r.reportingTier || 'QUARTERLY';
    countsByTier[tier] = (countsByTier[tier] || 0) + 1;
  }

  const countsByCategory: Record<string, number> = {
    A_AG_LAND: 0,
    B_CHU_EMPLOYMENT: 0,
    C_BUDGET_EXPENDITURE: 0,
    D_CONSOLIDATED: 0,
    E_OPERATIONAL_M01_M15: 0,
    INSTITUTIONAL: instReports.length,
    O4_DYNAMIC: o4Reports.length,
  };
  for (const r of stdReports) {
    countsByCategory[r.category] = (countsByCategory[r.category] || 0) + 1;
  }

  return {
    departments: filterCode
      ? DEPARTMENT_REPORTING_CONFIGS.filter((d) => d.code === filterCode)
      : DEPARTMENT_REPORTING_CONFIGS,
    departmentsCount: filterCode ? 1 : DEPARTMENT_REPORTING_CONFIGS.length,
    master294FieldContractCount: REPORTING_FIELD_CONTRACT_GAPS.verifiedMaster294ColumnsCount,
    fieldContractCount: REPORTING_FIELD_CONTRACT_REGISTRY.length,
    fieldContract: REPORTING_FIELD_CONTRACT_REGISTRY,
    fieldContractGaps: REPORTING_FIELD_CONTRACT_GAPS,
    countsByTier,
    countsByCategory,
    totalReportsScoped: stdReports.length + instReports.length + o4Reports.length,
  };
}

export interface DashboardReconciliationPreloadedData {
  allPlans?: ReturnType<typeof listPlans>;
  scopedIndicators?: IndicatorRecord[];
  standardizedReports?: StandardizedReportInstance[];
  institutionalReports?: Report[];
  o4Reports?: O4Report[];
  attachments?: ReturnType<typeof listAttachments>;
}

export function buildDashboardReconciliationServer(
  db: DatabaseSync,
  caller: UserAccount,
  filters?: { departmentCode?: string; locationId?: string; reportingPeriodId?: string; reportingTier?: string },
  preloaded?: DashboardReconciliationPreloadedData
): DashboardReportingReconciliation {
  const validTiers = new Set<ReportingTier>(['ANNUAL', 'QUARTERLY', 'MONTHLY', 'WEEKLY']);
  const normalizedTier =
    filters?.reportingTier && validTiers.has(filters.reportingTier.toUpperCase() as ReportingTier)
      ? (filters.reportingTier.toUpperCase() as ReportingTier)
      : undefined;
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const allPlans = preloaded?.allPlans ?? listPlans(db, caller);
  const annualPlans: AnnualPlan[] = [];
  const quarterlyPlans: QuarterlyPlan[] = [];
  const monthlyPlans: MonthlyPlan[] = [];
  const weeklyPlans: WeeklyPlan[] = [];
  for (const p of allPlans) {
    if (p.tier === 'ANNUAL') annualPlans.push(p.plan as AnnualPlan);
    else if (p.tier === 'QUARTERLY') quarterlyPlans.push(p.plan as QuarterlyPlan);
    else if (p.tier === 'MONTHLY') monthlyPlans.push(p.plan as MonthlyPlan);
    else if (p.tier === 'WEEKLY') weeklyPlans.push(p.plan as WeeklyPlan);
  }
  const scopedIndicators = preloaded?.scopedIndicators ?? listIndicators(db, caller);
  const mappedPerfIndicators: PerformanceIndicator[] = scopedIndicators.map((ind) => ({
    id: ind.id,
    code: ind.code,
    name: ind.name,
    description: ind.name,
    indicatorType: 'OUTPUT',
    directionOfImprovement: 'HIGHER_IS_BETTER',
    module: ind.module,
    department:
      Object.entries(DEPARTMENT_REPORTING_CONFIGS).find(([, cfg]) => cfg.allowedModules.includes(ind.module))?.[1]
        .code || 'D01',
    locationId: ind.locationId,
    reportingPeriod: ind.reportingPeriod,
    unit: ind.unit,
    baseline: ind.baseline,
    target: ind.target,
    actual: ind.actual,
    previousActual: ind.previousActual ?? null,
    formula: ind.formula,
    formulaLocked: ind.formulaLocked,
    dataSource: 'SQLite indicators',
    collectionFrequency: 'QUARTERLY',
    responsiblePersonId: ind.createdByUserId,
    verificationMethod: 'System verification',
    status: ind.status,
    targets: [],
    achievements: [],
    createdByUserId: ind.createdByUserId,
    verifiedByUserId: ind.verifiedByUserId,
    approvedByUserId: ind.approvedByUserId,
    createdAt: ind.createdAt,
    updatedAt: ind.updatedAt,
  }));

  return buildReportingDashboardReconciliation(
    {
      locations,
      organizationUnitId: caller.organizationUnitId || 'org-oromia-bqqu',
      enforceStrictLocationScope,
      reportingPeriods: listFiscalPeriods(db),
      standardizedReports:
        preloaded?.standardizedReports ?? listReportsByKind<StandardizedReportInstance>(db, caller, 'STANDARDIZED'),
      standardizedTemplates: [],
      reports: preloaded?.institutionalReports ?? listReportsByKind<Report>(db, caller, 'INSTITUTIONAL'),
      o4Reports: preloaded?.o4Reports ?? listReportsByKind<O4Report>(db, caller, 'O4'),
      annualPlans,
      quarterlyPlans,
      monthlyPlans,
      weeklyPlans,
      plannedActivities: [],
      performanceIndicators: mappedPerfIndicators,
      evidenceAttachments: preloaded?.attachments ?? listAttachments(db, caller),
    },
    caller,
    {
      departmentCode: filters?.departmentCode,
      locationId: filters?.locationId,
      reportingPeriodId: filters?.reportingPeriodId,
      reportingTier: normalizedTier,
    }
  );
}

// ---------- Dashboards Read Model (SVC-16) & Exports (SVC-17) ----------

export function buildDashboardSummary(db: DatabaseSync, caller: UserAccount): DashboardSummaryReadModel {
  const records = listOperationalRecords(db, caller);
  const plans = listPlans(db, caller);
  const tasks = listAssignments(db, caller);
  const indicators = listIndicators(db, caller);
  const standardizedReports = listReportsByKind<StandardizedReportInstance>(db, caller, 'STANDARDIZED');
  const institutionalReports = listReportsByKind<Report>(db, caller, 'INSTITUTIONAL');
  const o4Reports = listReportsByKind<O4Report>(db, caller, 'O4');
  const reports = [...standardizedReports, ...institutionalReports, ...o4Reports];
  const attachments = listAttachments(db, caller);
  const profile = getRoleProfile(caller.roleCode);
  const reconciliation = buildDashboardReconciliationServer(db, caller, undefined, {
    allPlans: plans,
    scopedIndicators: indicators,
    standardizedReports,
    institutionalReports,
    o4Reports,
    attachments,
  });

  const operationalByStatus: Record<RecordVerificationStatus, number> = {
    DRAFT: 0,
    SUBMITTED: 0,
    UNDER_REVIEW: 0,
    VERIFIED: 0,
    APPROVED: 0,
    RETURNED: 0,
    REJECTED: 0,
  };
  const operationalByModule: Record<string, number> = {};

  for (const r of records) {
    operationalByStatus[r.status] = (operationalByStatus[r.status] || 0) + 1;
    operationalByModule[r.module] = (operationalByModule[r.module] || 0) + 1;
  }

  const orgCfg = db.prepare('SELECT minimum_stock_threshold FROM organizations LIMIT 1').get() as
    | { minimum_stock_threshold?: number }
    | undefined;
  const threshold = orgCfg?.minimum_stock_threshold ?? 200;

  // M04 stock balance compute cleanly from scoped records
  const stockBySku = new Map<string, number>();
  for (const r of records) {
    if (r.module !== 'M04' || !r.itemSku || typeof r.quantity !== 'number') continue;
    const prev = stockBySku.get(r.itemSku) || 0;
    const delta = r.movementType === 'ISSUE' || r.movementType === 'TRANSFER' ? -r.quantity : r.quantity;
    stockBySku.set(r.itemSku, prev + delta);
  }
  const lowStockAlertCount = Array.from(stockBySku.values()).filter((bal) => bal < threshold).length;

  const pendingApprovalsCount =
    records.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' || r.status === 'VERIFIED').length +
    plans.filter((p) => ['DEPARTMENT_REVIEW', 'SUPERVISOR_REVIEW', 'BUDGET_REVIEW'].includes(p.plan.status)).length +
    reports.filter((r) => ['SUBMITTED', 'UNDER_REVIEW', 'VERIFIED'].includes((r as Report).status)).length;

  return {
    generatedAt: Date.now(),
    scopeUserId: caller.id,
    scopeLocationId: caller.assignedLocationId,
    scopeRole: caller.roleCode,
    operationalRecordsTotal: records.length,
    operationalByStatus,
    operationalByModule,
    plansTotal: plans.length,
    plansApproved: plans.filter((p) => p.plan.status === 'APPROVED' || p.plan.status === 'ACTIVE').length,
    tasksOpen: tasks.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS' || t.status === 'SUBMITTED').length,
    reportsTotal: reports.length,
    reportsApproved: reports.filter((r) => (r as Report).status === 'APPROVED').length,
    indicatorsTotal: indicators.length,
    attachmentsTotal: attachments.length,
    pendingApprovalsCount,
    m15ConfidentialCountIncluded: profile.canAccessM15Confidential,
    lowStockAlertCount,
    reconciliation,
  };
}

export function generateAuthorizedRecordsExport(
  db: DatabaseSync,
  caller: UserAccount
): { exportedAt: number; exportedBy: string; count: number; records: OperationalRecord[] } {
  const profile = getRoleProfile(caller.roleCode);
  if (!profile.canExportData) {
    throw new AppError(403, 'FORBIDDEN', `Role ${profile.label} lacks data export authorization.`);
  }
  const records = listOperationalRecords(db, caller);
  appendAuditEvent(db, {
    userId: caller.id,
    userName: caller.name,
    roleCode: caller.roleCode,
    action: 'EXPORT_RECORDS_JSON',
    entityType: 'RECORD',
    entityId: 'export-records',
    confidentiality: profile.canAccessM15Confidential ? 'RESTRICTED_OPERATIONAL' : 'PUBLIC_INTERNAL',
    summary: `Exported ${records.length} scoped operational records.`,
  });
  return {
    exportedAt: Date.now(),
    exportedBy: caller.id,
    count: records.length,
    records,
  };
}

export function generateAuthorizedAuditExport(
  db: DatabaseSync,
  caller: UserAccount
): { exportedAt: number; exportedBy: string; events: ReturnType<typeof listAuditEvents>; approvalsCount: number } {
  const events = listAuditEvents(db, caller, 500);
  const approvals = listUnifiedApprovals(db, caller);
  return {
    exportedAt: Date.now(),
    exportedBy: caller.id,
    events,
    approvalsCount: approvals.length,
  };
}

function resolveEntityDeptCodeServer(
  deptCode?: string | null,
  deptLabel?: string | null
): string | null {
  if (deptCode) {
    const base = resolveDepartmentBaseline(deptCode);
    if (base) return base.code;
  }
  if (deptLabel) {
    const base = resolveDepartmentBaseline(deptLabel);
    if (base) return base.code;
    const rep = getDepartmentReportingConfig(deptLabel);
    if (rep) return rep.code;
  }
  return null;
}

export interface DepartmentWorkspaceServerResponse {
  department: ApprovedDepartmentBaseline;
  allowedModules: ModuleCode[];
  hasProtectedM15Stream: boolean;
  appliedReportingPeriod: string;
  appliedLocationId: string;
  conflictNotices: string[];
  records: OperationalRecord[];
  tasks: ReturnType<typeof listAssignments>;
  plans: {
    annual: AnnualPlan[];
    quarterly: QuarterlyPlan[];
    monthly: MonthlyPlan[];
    weekly: WeeklyPlan[];
  };
  budgetAllocations: BudgetAllocation[];
  budgetSummary: {
    allocatedEtb: number | null;
    utilizedEtb: number | null;
    utilizationPct: number | null;
    expenditurePendingLines: number;
  };
  reportsCount: number;
  indicators: IndicatorRecord[];
  performanceIndicators: PerformanceIndicator[];
  documents: ReturnType<typeof listDocuments>;
  attachments: ReturnType<typeof listAttachments>;
  correctiveActions: CorrectiveAction[];
  monitoringObservations: MonitoringRecord[];
  notifications: ReturnType<typeof listNotificationsForUser>;
  taskStatusBreakdown: {
    totalActive: number;
    open: number;
    inProgress: number;
    submitted: number;
    returned: number;
    approvedPendingCloseout: number;
    completed: number;
  };
}

export function getDepartmentWorkspaceServer(
  db: DatabaseSync,
  caller: UserAccount,
  departmentCode: string,
  filters?: { reportingPeriod?: string; locationId?: string }
): DepartmentWorkspaceServerResponse {
  const access = canAccessDepartment(caller, departmentCode);
  if (!access.allowed || !access.normalizedCode) {
    throw new AppError(403, 'SCOPE_VIOLATION', access.reason || 'Department access restricted.');
  }
  const dept = APPROVED_DEPARTMENTS_18.find((d) => d.code === access.normalizedCode);
  if (!dept) {
    throw new AppError(404, 'NOT_FOUND', `Department "${departmentCode}" not found.`);
  }

  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  if (
    filters?.locationId &&
    filters.locationId !== 'ALL' &&
    !isWithinUserScope(caller, filters.locationId, locations, enforceStrictLocationScope)
  ) {
    throw new AppError(
      403,
      'SCOPE_VIOLATION',
      `Location "${filters.locationId}" lies outside your authorized jurisdiction.`
    );
  }

  const rawModules = DEPARTMENT_MODULE_RELATIONS[dept.code] || [dept.primaryModule];
  const hasProtectedM15Stream = rawModules.includes('M15');
  const allowedModules = rawModules.filter((m): m is ModuleCode => m !== 'M15');
  const modSet = new Set<ModuleCode>(allowedModules);

  const appliedLocationId =
    filters?.locationId && filters.locationId !== 'ALL'
      ? filters.locationId
      : caller.assignedLocationId || 'loc-oromia';
  const appliedReportingPeriod = filters?.reportingPeriod || 'ALL';

  const locMap = new Map(locations.map((l) => [l.id, l]));
  const selectedLocNode =
    filters?.locationId && filters.locationId !== 'ALL' ? locMap.get(filters.locationId) : undefined;
  const matchesLocationFilter = (locId?: string | null): boolean => {
    if (!filters?.locationId || filters.locationId === 'ALL') return true;
    if (!selectedLocNode || selectedLocNode.level === 'REGION') return true;
    if (!locId) return false;
    if (locId === filters.locationId) return true;
    let cursor = locMap.get(locId);
    const visited = new Set<string>();
    while (cursor) {
      if (cursor.id === filters.locationId) return true;
      if (cursor.path?.includes(filters.locationId)) return true;
      if (!cursor.parentId || visited.has(cursor.id)) break;
      visited.add(cursor.id);
      cursor = locMap.get(cursor.parentId);
    }
    return false;
  };

  const fiscalPeriods = listFiscalPeriods(db);
  const periodMetaById = new Map(
    fiscalPeriods.map((p) => [
      p.id,
      { periodCode: p.periodCode, label: p.label, gregorianYear: p.gregorianYear },
    ])
  );
  const matchesPeriodFilter = (periodCandidates: Array<string | undefined | null>): boolean => {
    if (!appliedReportingPeriod || appliedReportingPeriod === 'ALL') return true;
    const target = appliedReportingPeriod.trim().toLowerCase();
    const meta = periodMetaById.get(appliedReportingPeriod);
    const aliases = new Set<string>([target]);
    if (meta) {
      aliases.add(meta.periodCode.toLowerCase());
      aliases.add(meta.label.toLowerCase());
      aliases.add(meta.gregorianYear.toLowerCase());
    }
    for (const cand of periodCandidates) {
      if (!cand) continue;
      const lower = cand.trim().toLowerCase();
      if (aliases.has(lower)) return true;
      const candMeta = periodMetaById.get(cand);
      if (candMeta && aliases.has(candMeta.periodCode.toLowerCase())) return true;
      for (const alias of aliases) {
        if (alias.length >= 4 && (lower.includes(alias) || alias.includes(lower))) {
          return true;
        }
      }
    }
    return false;
  };

  const records = listOperationalRecords(db, caller, {
    departmentCode: dept.code,
    locationId: filters?.locationId && filters.locationId !== 'ALL' ? filters.locationId : undefined,
    reportingPeriod: appliedReportingPeriod !== 'ALL' ? appliedReportingPeriod : undefined,
  }).filter((r) => r.module !== 'M15' && r.confidentiality !== 'CONFIDENTIAL_M15' && r.confidentiality !== 'CONFIDENTIAL_HR');

  const tasks = listAssignments(db, caller, { departmentCode: dept.code }).filter(
    (t) => t.module !== 'M15' && matchesLocationFilter(t.locationId)
  );
  const allPlans = listPlans(db, caller);

  const matchEntity = (ent: {
    departmentCode?: string | null;
    department?: string | null;
    module?: ModuleCode | 'ALL' | null;
    planId?: string | null;
  }, deptPlanIds?: Set<string>) => {
    if (ent.module === 'M15') return false;
    if (ent.planId && deptPlanIds?.has(ent.planId)) return true;
    const explicit = resolveEntityDeptCodeServer(ent.departmentCode, ent.department);
    if (explicit) return explicit === dept.code;
    return Boolean(ent.module && ent.module !== 'ALL' && modSet.has(ent.module));
  };

  const annual = allPlans
    .filter((p) => p.tier === 'ANNUAL')
    .map((p) => p.plan as AnnualPlan)
    .filter(
      (p) =>
        matchEntity(p) &&
        matchesLocationFilter(p.locationId) &&
        matchesPeriodFilter([p.fiscalYearLabel, p.ethiopianFiscalYear])
    );
  const annualIds = new Set(annual.map((p) => p.id));
  const quarterly = allPlans
    .filter((p) => p.tier === 'QUARTERLY')
    .map((p) => p.plan as QuarterlyPlan)
    .filter(
      (p) =>
        matchEntity({ departmentCode: p.departmentCode, department: p.department, module: p.module, planId: p.annualPlanId }, annualIds) &&
        matchesLocationFilter(p.locationId) &&
        matchesPeriodFilter([p.quarter, `${p.fiscalYearLabel}-${p.quarter}`, p.fiscalYearLabel])
    );
  const qIds = new Set([...annualIds, ...quarterly.map((q) => q.id)]);
  const monthly = allPlans
    .filter((p) => p.tier === 'MONTHLY')
    .map((p) => p.plan as MonthlyPlan)
    .filter(
      (p) =>
        matchEntity({ departmentCode: p.departmentCode, department: p.department, module: p.module, planId: p.quarterlyPlanId }, qIds) &&
        matchesLocationFilter(p.locationId) &&
        matchesPeriodFilter([p.monthLabel, p.ethiopianMonthLabel])
    );
  const mIds = new Set([...qIds, ...monthly.map((m) => m.id)]);
  const weekly = allPlans
    .filter((p) => p.tier === 'WEEKLY')
    .map((p) => p.plan as WeeklyPlan)
    .filter(
      (p) =>
        matchEntity({ departmentCode: p.departmentCode, department: p.department, module: p.module, planId: p.monthlyPlanId }, mIds) &&
        matchesLocationFilter(p.locationId) &&
        matchesPeriodFilter([p.weekStartDate, p.weekEndDate])
    );
  const allDeptPlanIds = new Set([...mIds, ...weekly.map((w) => w.id)]);

  const budgetAllocations = listBudgetAllocations(db, caller).filter(
    (b) =>
      matchEntity({ department: b.department, planId: b.planId }, allDeptPlanIds) &&
      matchesLocationFilter(b.locationId) &&
      matchesPeriodFilter([b.fiscalYearLabel, b.ethiopianFiscalYear])
  );
  const allocatedSum = budgetAllocations.reduce((s, b) => s + (b.allocatedAmountEtb ?? 0), 0);
  const recordedLines = budgetAllocations.filter((b) => b.expenditureRecorded && typeof b.actualExpenditureEtb === 'number');
  const utilizedEtb =
    recordedLines.length > 0
      ? recordedLines.reduce((s, b) => s + (b.actualExpenditureEtb ?? 0), 0)
      : null;
  const allocatedEtb = budgetAllocations.length > 0 ? allocatedSum : null;
  const utilizationPct =
    allocatedEtb && allocatedEtb > 0 && utilizedEtb !== null
      ? Math.round((utilizedEtb / allocatedEtb) * 1000) / 10
      : null;

  const stdReports = listReportsByKind<StandardizedReportInstance>(db, caller, 'STANDARDIZED', {
    departmentCode: dept.code,
  }).filter(
    (r) =>
      matchesLocationFilter(r.locationId) &&
      matchesPeriodFilter([r.reportingPeriodId, r.header?.fiscalYearEfy, r.header?.reportingQuarter, r.header?.reportingMonth])
  );
  const instReports = listReportsByKind<Report>(db, caller, 'INSTITUTIONAL', {
    departmentCode: dept.code,
  }).filter(
    (r) =>
      r.moduleScope !== 'M15' &&
      r.confidentiality !== 'CONFIDENTIAL_M15' &&
      r.confidentiality !== 'CONFIDENTIAL_HR' &&
      matchesLocationFilter(r.locationId) &&
      matchesPeriodFilter([r.reportingPeriodId])
  );
  const o4Reports = listReportsByKind<O4Report>(db, caller, 'O4', { departmentCode: dept.code }).filter(
    (r) => matchesLocationFilter(r.locationId) && matchesPeriodFilter([r.reportingPeriodId])
  );

  const indicators = listIndicators(db, caller).filter(
    (i) =>
      i.module !== 'M15' &&
      modSet.has(i.module) &&
      matchesLocationFilter(i.locationId) &&
      matchesPeriodFilter([i.reportingPeriod])
  );
  const performanceIndicators = listPerformanceIndicators(db, caller).filter(
    (i) =>
      i.module !== 'M15' &&
      matchEntity({ department: i.department, module: i.module, planId: i.linkedPlanId }, allDeptPlanIds) &&
      matchesLocationFilter(i.locationId) &&
      matchesPeriodFilter([i.reportingPeriod])
  );

  const documents = listDocuments(db, caller).filter(
    (d) =>
      d.module !== 'M15' &&
      d.confidentiality !== 'CONFIDENTIAL_M15' &&
      d.confidentiality !== 'CONFIDENTIAL_HR' &&
      modSet.has(d.module) &&
      matchesLocationFilter(d.locationId) &&
      matchesPeriodFilter([d.reportingPeriod])
  );
  const entityIdSet = new Set([
    ...records.map((r) => r.id),
    ...tasks.map((t) => t.id),
    ...allDeptPlanIds,
    ...documents.map((d) => d.id),
  ]);
  const attachments = listAttachments(db, caller).filter(
    (a) =>
      a.confidentiality !== 'CONFIDENTIAL_M15' &&
      a.confidentiality !== 'CONFIDENTIAL_HR' &&
      entityIdSet.has(a.entityId) &&
      matchesLocationFilter(a.locationId)
  );
  const correctiveActions = listCorrectiveActions(db, caller).filter(
    (c) =>
      matchEntity({ department: c.department, planId: c.linkedEntityType === 'PLAN' ? c.linkedEntityId : undefined }, allDeptPlanIds) &&
      matchesLocationFilter(c.locationId)
  );
  const monitoringObservations = listMonitoringObservations(db, caller).filter(
    (m) =>
      m.module !== 'M15' &&
      modSet.has(m.module) &&
      matchesLocationFilter(m.locationId) &&
      matchesPeriodFilter([m.reportingPeriod, m.monitoringDate])
  );

  const modRegex = new RegExp(`\\b(${allowedModules.join('|') || 'NONE'})\\b`);
  const notifications = listNotificationsForUser(db, caller).filter((n) => {
    if (n.confidentiality === 'CONFIDENTIAL_M15' || n.confidentiality === 'CONFIDENTIAL_HR') return false;
    const text = `${n.title} ${n.message}`;
    if (/\bM15\b|safeguard/i.test(text)) return false;
    if (n.targetEntityId && entityIdSet.has(n.targetEntityId)) return true;
    return text.includes(dept.code) || text.toLowerCase().includes(dept.name.toLowerCase()) || (allowedModules.length > 0 && modRegex.test(text));
  });

  const conflictNotices: string[] = [];
  if (!rawModules.includes(dept.primaryModule)) {
    conflictNotices.push(
      `CONFLICT-MAP-01: departments.json lists primaryModule ${dept.primaryModule} while DEPARTMENT_MODULE_RELATIONS maps [${allowedModules.join(', ')}].`
    );
  }
  if (dept.code === 'D05' || dept.code === 'D06') {
    conflictNotices.push(
      `CONFLICT-MAP-02: reportingEngine maps D05 -> B_CHU_EMPLOYMENT and D06 (${dept.sourceWorksheetName}) -> A_AG_LAND.`
    );
  }
  if (dept.unitsRequiringConfirmation > 0) {
    conflictNotices.push(
      `DEC-002 Unit Policy: ${dept.unitsRequiringConfirmation} canonical activity row(s) have unresolved measurement units.`
    );
  }

  return {
    department: dept,
    allowedModules,
    hasProtectedM15Stream,
    appliedReportingPeriod,
    appliedLocationId,
    conflictNotices,
    records,
    tasks,
    plans: { annual, quarterly, monthly, weekly },
    budgetAllocations,
    budgetSummary: {
      allocatedEtb,
      utilizedEtb,
      utilizationPct,
      expenditurePendingLines: budgetAllocations.length - recordedLines.length,
    },
    reportsCount: stdReports.length + instReports.length + o4Reports.length,
    indicators,
    performanceIndicators,
    documents,
    attachments,
    correctiveActions,
    monitoringObservations,
    notifications,
    taskStatusBreakdown: {
      totalActive: tasks.length,
      open: tasks.filter((t) => t.status === 'OPEN').length,
      inProgress: tasks.filter((t) => t.status === 'IN_PROGRESS').length,
      submitted: tasks.filter((t) => t.status === 'SUBMITTED').length,
      returned: tasks.filter((t) => t.status === 'RETURNED').length,
      approvedPendingCloseout: tasks.filter((t) => t.status === 'APPROVED').length,
      completed: tasks.filter((t) => t.status === 'COMPLETED').length,
    },
  };
}

// ---------- Phase 2 Tables & Services: Performance Indicators, Budget Allocations, Corrective Actions ----------

export function ensurePhase2PlanningTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS performance_indicators (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      module TEXT NOT NULL,
      department TEXT NOT NULL,
      location_id TEXT NOT NULL,
      linked_plan_id TEXT,
      reporting_period TEXT NOT NULL,
      unit TEXT NOT NULL,
      baseline REAL,
      target REAL,
      actual REAL,
      formula TEXT NOT NULL DEFAULT '',
      formula_locked INTEGER NOT NULL DEFAULT 0 CHECK (formula_locked IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'DRAFT',
      version_number INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      organization_unit_id TEXT NOT NULL DEFAULT 'org-oromia-bqqu',
      created_by_user_id TEXT NOT NULL,
      verified_by_user_id TEXT,
      approved_by_user_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_perf_ind_loc ON performance_indicators(location_id);
    CREATE INDEX IF NOT EXISTS idx_perf_ind_plan ON performance_indicators(linked_plan_id);

    CREATE TABLE IF NOT EXISTS budget_allocations (
      id TEXT PRIMARY KEY,
      budget_code TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      plan_level TEXT NOT NULL,
      activity_id TEXT,
      fiscal_year_label TEXT NOT NULL,
      ethiopian_fiscal_year TEXT NOT NULL,
      department TEXT NOT NULL,
      location_id TEXT NOT NULL,
      budget_category TEXT NOT NULL,
      funding_source TEXT NOT NULL DEFAULT 'REGIONAL_TREASURY',
      allocated_amount_etb REAL,
      committed_amount_etb REAL,
      actual_expenditure_etb REAL,
      expenditure_recorded INTEGER NOT NULL DEFAULT 0 CHECK (expenditure_recorded IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'DRAFT',
      version_number INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      organization_unit_id TEXT NOT NULL DEFAULT 'org-oromia-bqqu',
      created_by_user_id TEXT NOT NULL,
      approved_by_user_id TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_budget_plan ON budget_allocations(plan_id);
    CREATE INDEX IF NOT EXISTS idx_budget_loc ON budget_allocations(location_id);

    CREATE TABLE IF NOT EXISTS corrective_actions (
      id TEXT PRIMARY KEY,
      action_code TEXT NOT NULL,
      title TEXT NOT NULL,
      linked_entity_type TEXT NOT NULL,
      linked_entity_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      department TEXT NOT NULL,
      responsible_officer_id TEXT NOT NULL,
      target_resolution_date TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('OPEN', 'IN_PROGRESS', 'IMPLEMENTED', 'VERIFIED', 'CLOSED')),
      version_number INTEGER NOT NULL DEFAULT 1,
      payload_json TEXT NOT NULL,
      organization_unit_id TEXT NOT NULL DEFAULT 'org-oromia-bqqu',
      created_by_user_id TEXT NOT NULL,
      verified_by_user_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_capa_loc ON corrective_actions(location_id);
    CREATE INDEX IF NOT EXISTS idx_capa_status ON corrective_actions(status);
  `);
}

export function listPerformanceIndicators(db: DatabaseSync, caller: UserAccount): PerformanceIndicator[] {
  ensurePhase2PlanningTables(db);
  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const rows = db
    .prepare('SELECT id, module, location_id, organization_unit_id, created_by_user_id, payload_json FROM performance_indicators ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    module: ModuleCode;
    location_id: string;
    organization_unit_id: string;
    created_by_user_id: string;
    payload_json: string;
  }>;
  const result: PerformanceIndicator[] = [];
  for (const r of rows) {
    if (!canAccessModule(caller, r.module)) continue;
    const parsed = JSON.parse(r.payload_json) as PerformanceIndicator & { departmentId?: string; orgUnitId?: string };
    if (
      isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          organizationUnitId: r.organization_unit_id,
          departmentId: parsed.departmentId,
          orgUnitId: parsed.orgUnitId,
          createdByUserId: r.created_by_user_id,
          entityId: r.id,
        },
        scopeCtx
      )
    ) {
      result.push(parsed);
    }
  }
  return result;
}

export function upsertPerformanceIndicator(
  db: DatabaseSync,
  caller: UserAccount,
  ind: PerformanceIndicator & { departmentId?: string; orgUnitId?: string }
): PerformanceIndicator {
  ensurePhase2PlanningTables(db);
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  if (!canAccessModule(caller, ind.module)) {
    throw new AppError(403, 'CONFIDENTIALITY_VIOLATION', `Module ${ind.module} indicator access denied.`);
  }
  const guard = canPerformPlanningAction(
    caller,
    'manage_indicators',
    ind.locationId,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Performance indicator permission denied.');
  }
  assertEntityScope(db, caller, {
    locationId: ind.locationId,
    organizationUnitId: caller.organizationUnitId,
    departmentId: ind.departmentId ?? caller.departmentId ?? null,
    orgUnitId: ind.orgUnitId ?? caller.orgUnitId ?? null,
    createdByUserId: caller.id,
    entityId: ind.id,
  });

  const existingRow = db
    .prepare('SELECT payload_json, version_number FROM performance_indicators WHERE id = ?')
    .get(ind.id) as { payload_json: string; version_number?: number } | undefined;
  const existing = existingRow ? (JSON.parse(existingRow.payload_json) as PerformanceIndicator) : undefined;

  const formulaPerm = assertIndicatorFormulaEditable(existing, ind.formula, caller.roleCode);
  if (!formulaPerm.allowed) {
    throw new AppError(403, 'FORBIDDEN', formulaPerm.reason || 'Performance indicator formula is locked post-verification.');
  }

  const allExisting = listPerformanceIndicators(db, caller);
  const val = validatePerformanceIndicator(ind, allExisting);
  if (!val.valid) {
    throw new AppError(400, 'VALIDATION_ERROR', val.errors.join(' '));
  }

  const now = Date.now();
  const nextVer = existingRow ? Number(existingRow.version_number || 1) + 1 : 1;
  const formulaVersions = buildNextFormulaVersionHistory(
    existing?.formulaVersions ?? ind.formulaVersions,
    existing?.formula,
    ind.formula,
    { id: caller.id, name: caller.name },
    existing && existing.formula !== ind.formula ? 'Formula updated' : 'Formula registered'
  );
  const locked =
    ind.formulaLocked || ind.status === 'VERIFIED' || ind.status === 'APPROVED';

  const stored: PerformanceIndicator = {
    ...ind,
    formulaLocked: locked,
    formulaVersions,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    createdAt: existing ? existing.createdAt : ind.createdAt || now,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO performance_indicators (
        id, code, name, module, department, location_id, linked_plan_id, reporting_period, unit,
        baseline, target, actual, formula, formula_locked, status, version_number,
        payload_json, organization_unit_id, created_by_user_id, verified_by_user_id, approved_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name, target = excluded.target, actual = excluded.actual,
        formula = excluded.formula, formula_locked = excluded.formula_locked,
        status = excluded.status, version_number = excluded.version_number,
        payload_json = excluded.payload_json, updated_at = excluded.updated_at`
    ).run(
      stored.id,
      stored.code,
      stored.name,
      stored.module,
      stored.department,
      stored.locationId,
      stored.linkedPlanId ?? null,
      stored.reportingPeriod,
      stored.unit,
      stored.baseline,
      stored.target,
      stored.actual,
      stored.formula,
      stored.formulaLocked ? 1 : 0,
      stored.status,
      nextVer,
      JSON.stringify(stored),
      caller.organizationUnitId,
      stored.createdByUserId,
      stored.verifiedByUserId ?? null,
      stored.approvedByUserId ?? null,
      stored.createdAt,
      stored.updatedAt
    );

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: existing ? 'UPDATE_PERF_INDICATOR' : 'CREATE_PERF_INDICATOR',
      entityType: 'INDICATOR',
      entityId: stored.id,
      confidentiality: stored.module === 'M15' ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
      summary: `${existing ? 'Updated' : 'Created'} performance indicator ${stored.code} (${stored.status}).`,
      revisionNumber: nextVer,
    });
    bumpServerRevision(db);
  });

  return stored;
}

function getM15PlanIdSet(db: DatabaseSync): Set<string> {
  const rows = db.prepare("SELECT id FROM plans WHERE module = 'M15'").all() as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

function getM15ConfidentialEntityIdSet(db: DatabaseSync): Set<string> {
  const ids = new Set<string>();
  const queries = [
    "SELECT id FROM implementation_records WHERE module = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'",
    "SELECT id FROM plans WHERE module = 'M15'",
    "SELECT id FROM documents WHERE module = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'",
    "SELECT id FROM reports WHERE module_scope = 'M15' OR confidentiality = 'CONFIDENTIAL_M15'",
    "SELECT id FROM assignments WHERE module = 'M15'",
    "SELECT id FROM indicators WHERE module = 'M15'",
  ];
  for (const sql of queries) {
    try {
      const rows = db.prepare(sql).all() as Array<{ id: string }>;
      for (const r of rows) ids.add(r.id);
    } catch {
      // Optional tables may not be present in partial fixtures
    }
  }
  return ids;
}

export function listBudgetAllocations(db: DatabaseSync, caller: UserAccount): BudgetAllocation[] {
  ensurePhase2PlanningTables(db);
  const canM15 = getRoleProfile(caller.roleCode).canAccessM15Confidential;
  const m15PlanIds = canM15 ? new Set<string>() : getM15PlanIdSet(db);
  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const rows = db
    .prepare('SELECT id, plan_id, location_id, organization_unit_id, created_by_user_id, payload_json FROM budget_allocations ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    plan_id: string | null;
    location_id: string;
    organization_unit_id: string;
    created_by_user_id: string;
    payload_json: string;
  }>;
  const result: BudgetAllocation[] = [];
  for (const r of rows) {
    const parsed = JSON.parse(r.payload_json) as BudgetAllocation & {
      departmentId?: string;
      orgUnitId?: string;
      module?: string;
      confidentiality?: ConfidentialityTier;
    };
    if (!canM15) {
      const linkedPlanId = parsed.planId || r.plan_id;
      if (
        (linkedPlanId && m15PlanIds.has(linkedPlanId)) ||
        parsed.module === 'M15' ||
        parsed.confidentiality === 'CONFIDENTIAL_M15'
      ) {
        continue;
      }
    }
    if (
      isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          organizationUnitId: r.organization_unit_id,
          departmentId: parsed.departmentId,
          orgUnitId: parsed.orgUnitId,
          createdByUserId: r.created_by_user_id,
          entityId: r.id,
        },
        scopeCtx
      )
    ) {
      result.push(parsed);
    }
  }
  return result;
}

export function upsertBudgetAllocation(
  db: DatabaseSync,
  caller: UserAccount,
  bdg: BudgetAllocation & { departmentId?: string; orgUnitId?: string; module?: string; confidentiality?: ConfidentialityTier }
): BudgetAllocation {
  ensurePhase2PlanningTables(db);
  const canM15 = getRoleProfile(caller.roleCode).canAccessM15Confidential;
  const isM15Linked =
    bdg.module === 'M15' ||
    bdg.confidentiality === 'CONFIDENTIAL_M15' ||
    (bdg.planId ? getM15PlanIdSet(db).has(bdg.planId) : false);
  if (isM15Linked && !canM15) {
    throw new AppError(403, 'CONFIDENTIALITY_VIOLATION', 'Budget allocations linked to M15 Safeguarding require M15 clearance.');
  }
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const existingRow = db
    .prepare('SELECT payload_json, version_number FROM budget_allocations WHERE id = ?')
    .get(bdg.id) as { payload_json: string; version_number?: number } | undefined;
  const existing = existingRow ? (JSON.parse(existingRow.payload_json) as BudgetAllocation) : undefined;
  const isNew = !existing;

  const guard = canPerformPlanningAction(
    caller,
    isNew ? 'create_plan' : 'edit_plan',
    bdg.locationId,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Budget allocation mutation denied.');
  }
  assertEntityScope(db, caller, {
    locationId: bdg.locationId,
    organizationUnitId: caller.organizationUnitId,
    departmentId: bdg.departmentId ?? caller.departmentId ?? null,
    orgUnitId: bdg.orgUnitId ?? caller.orgUnitId ?? null,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    entityId: bdg.id,
  });

  if (existing?.status === 'LOCKED' && caller.roleCode !== 'ADMIN') {
    throw new AppError(409, 'PLAN_IMMUTABLE', `Budget line ${existing.budgetCode} is LOCKED and cannot be modified.`);
  }

  const val = validateBudgetAllocation(bdg, listBudgetAllocations(db, caller));
  if (!val.valid) {
    throw new AppError(400, 'VALIDATION_ERROR', val.errors.join(' '));
  }

  const now = Date.now();
  const nextVer = existingRow ? Number(existingRow.version_number || 1) + 1 : 1;
  const stored: BudgetAllocation = {
    ...bdg,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO budget_allocations (
        id, budget_code, plan_id, plan_level, activity_id, fiscal_year_label, ethiopian_fiscal_year,
        department, location_id, budget_category, funding_source, allocated_amount_etb, committed_amount_etb,
        actual_expenditure_etb, expenditure_recorded, status, version_number, payload_json,
        organization_unit_id, created_by_user_id, approved_by_user_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        allocated_amount_etb = excluded.allocated_amount_etb,
        committed_amount_etb = excluded.committed_amount_etb,
        actual_expenditure_etb = excluded.actual_expenditure_etb,
        expenditure_recorded = excluded.expenditure_recorded,
        status = excluded.status, version_number = excluded.version_number,
        payload_json = excluded.payload_json, updated_at = excluded.updated_at`
    ).run(
      stored.id,
      stored.budgetCode,
      stored.planId,
      stored.planLevel,
      stored.activityId ?? null,
      stored.fiscalYearLabel,
      stored.ethiopianFiscalYear,
      stored.department,
      stored.locationId,
      stored.budgetCategory,
      stored.fundingSource,
      stored.allocatedAmountEtb,
      stored.committedAmountEtb,
      stored.actualExpenditureEtb,
      stored.expenditureRecorded ? 1 : 0,
      stored.status,
      nextVer,
      JSON.stringify(stored),
      caller.organizationUnitId,
      stored.createdByUserId,
      stored.approvedByUserId ?? null,
      stored.updatedAt
    );

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: isNew ? 'CREATE_BUDGET_ALLOCATION' : 'UPDATE_BUDGET_ALLOCATION',
      entityType: 'BUDGET',
      entityId: stored.id,
      confidentiality: 'PUBLIC_INTERNAL',
      summary: `${isNew ? 'Created' : 'Updated'} budget line ${stored.budgetCode} (${stored.allocatedAmountEtb ?? 'Blank'} ETB).`,
      revisionNumber: nextVer,
    });
    bumpServerRevision(db);
  });

  return stored;
}

export function listCorrectiveActions(db: DatabaseSync, caller: UserAccount): CorrectiveAction[] {
  ensurePhase2PlanningTables(db);
  const canM15 = getRoleProfile(caller.roleCode).canAccessM15Confidential;
  const m15EntityIds = canM15 ? new Set<string>() : getM15ConfidentialEntityIdSet(db);
  const scopeCtx = {
    ...loadLocationsForScope(db),
    orgUnitParentMap: loadOrgUnitParentMap(db),
  };
  const rows = db
    .prepare('SELECT id, linked_entity_type, linked_entity_id, location_id, organization_unit_id, created_by_user_id, responsible_officer_id, payload_json FROM corrective_actions ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    linked_entity_type: string;
    linked_entity_id: string | null;
    location_id: string;
    organization_unit_id: string;
    created_by_user_id: string;
    responsible_officer_id: string;
    payload_json: string;
  }>;
  const result: CorrectiveAction[] = [];
  for (const r of rows) {
    const parsed = JSON.parse(r.payload_json) as CorrectiveAction & {
      departmentId?: string;
      orgUnitId?: string;
      confidentiality?: ConfidentialityTier;
    };
    if (!canM15) {
      const linkedType = parsed.linkedEntityType || r.linked_entity_type;
      const linkedId = parsed.linkedEntityId || r.linked_entity_id || '';
      if (
        linkedType === 'M15_CASE' ||
        parsed.confidentiality === 'CONFIDENTIAL_M15' ||
        (linkedId && m15EntityIds.has(linkedId)) ||
        (linkedId && linkedId.toLowerCase().includes('m15'))
      ) {
        continue;
      }
    }
    if (
      isEntityWithinScope(
        db,
        caller,
        {
          locationId: r.location_id,
          organizationUnitId: r.organization_unit_id,
          departmentId: parsed.departmentId,
          orgUnitId: parsed.orgUnitId,
          assigneeUserId: r.responsible_officer_id,
          createdByUserId: r.created_by_user_id,
          entityId: r.id,
        },
        scopeCtx
      )
    ) {
      result.push(parsed);
    }
  }
  return result;
}

export function upsertCorrectiveAction(
  db: DatabaseSync,
  caller: UserAccount,
  ca: CorrectiveAction & { departmentId?: string; orgUnitId?: string; confidentiality?: ConfidentialityTier }
): CorrectiveAction {
  ensurePhase2PlanningTables(db);
  const canM15 = getRoleProfile(caller.roleCode).canAccessM15Confidential;
  const isM15Linked =
    (ca.linkedEntityType as string) === 'M15_CASE' ||
    ca.confidentiality === 'CONFIDENTIAL_M15' ||
    (ca.linkedEntityId ? getM15ConfidentialEntityIdSet(db).has(ca.linkedEntityId) : false);
  if (isM15Linked && !canM15) {
    throw new AppError(403, 'CONFIDENTIALITY_VIOLATION', 'Corrective actions linked to M15 Safeguarding cases require M15 clearance.');
  }
  const { locations, enforceStrictLocationScope } = loadLocationsForScope(db);
  const guard = canPerformPlanningAction(
    caller,
    'manage_corrective_actions',
    ca.locationId,
    locations,
    enforceStrictLocationScope
  );
  if (!guard.allowed) {
    throw new AppError(403, mapPermissionsCode(guard.reason), guard.reason || 'Corrective action mutation denied.');
  }

  const existingRow = db
    .prepare('SELECT payload_json, version_number FROM corrective_actions WHERE id = ?')
    .get(ca.id) as { payload_json: string; version_number?: number } | undefined;
  const existing = existingRow ? (JSON.parse(existingRow.payload_json) as CorrectiveAction) : undefined;
  const isNew = !existing;

  assertEntityScope(db, caller, {
    locationId: ca.locationId,
    organizationUnitId: caller.organizationUnitId,
    departmentId: ca.departmentId ?? caller.departmentId ?? null,
    orgUnitId: ca.orgUnitId ?? caller.orgUnitId ?? null,
    assigneeUserId: ca.responsibleOfficerId,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    entityId: ca.id,
  });

  if (existing && existing.status !== ca.status && !canTransitionCorrectiveActionStatus(existing.status, ca.status)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Invalid Corrective Action status transition ${existing.status} -> ${ca.status}.`
    );
  }
  if (
    existing &&
    existing.status !== ca.status &&
    (ca.status === 'VERIFIED' || ca.status === 'CLOSED') &&
    existing.createdByUserId === caller.id &&
    caller.roleCode !== 'ADMIN'
  ) {
    throw new AppError(403, 'SOD_VIOLATION', 'Segregation of Duties: creator cannot self-verify or close a corrective action.');
  }

  const val = validateCorrectiveAction(ca, listCorrectiveActions(db, caller));
  if (!val.valid) {
    throw new AppError(400, 'VALIDATION_ERROR', val.errors.join(' '));
  }

  const now = Date.now();
  const nextVer = existingRow ? Number(existingRow.version_number || 1) + 1 : 1;
  const stored: CorrectiveAction = {
    ...ca,
    createdByUserId: existing ? existing.createdByUserId : caller.id,
    verifiedByUserId: ca.status === 'VERIFIED' || ca.status === 'CLOSED' ? caller.id : existing?.verifiedByUserId ?? ca.verifiedByUserId,
    createdAt: existing ? existing.createdAt : ca.createdAt || now,
    updatedAt: now,
  };

  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO corrective_actions (
        id, action_code, title, linked_entity_type, linked_entity_id, location_id, department,
        responsible_officer_id, target_resolution_date, priority, status, version_number, payload_json,
        organization_unit_id, created_by_user_id, verified_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title, responsible_officer_id = excluded.responsible_officer_id,
        target_resolution_date = excluded.target_resolution_date, priority = excluded.priority,
        status = excluded.status, version_number = excluded.version_number,
        payload_json = excluded.payload_json, verified_by_user_id = excluded.verified_by_user_id,
        updated_at = excluded.updated_at`
    ).run(
      stored.id,
      stored.actionCode,
      stored.title,
      stored.linkedEntityType,
      stored.linkedEntityId,
      stored.locationId,
      stored.department,
      stored.responsibleOfficerId,
      stored.targetResolutionDate,
      stored.priority,
      stored.status,
      nextVer,
      JSON.stringify(stored),
      caller.organizationUnitId,
      stored.createdByUserId,
      stored.verifiedByUserId ?? null,
      stored.createdAt,
      stored.updatedAt
    );

    appendAuditEvent(db, {
      userId: caller.id,
      userName: caller.name,
      roleCode: caller.roleCode,
      action: isNew ? 'CREATE_CORRECTIVE_ACTION' : 'UPDATE_CORRECTIVE_ACTION',
      entityType: 'CORRECTIVE_ACTION',
      entityId: stored.id,
      confidentiality: isM15Linked ? 'CONFIDENTIAL_M15' : 'PUBLIC_INTERNAL',
      previousState: existing?.status,
      newState: stored.status,
      revisionNumber: nextVer,
      summary: `${isNew ? 'Opened' : 'Updated'} corrective action ${stored.actionCode} (${stored.status}).`,
    });
    bumpServerRevision(db);
  });

  return stored;
}
