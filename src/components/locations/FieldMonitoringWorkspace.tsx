import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Compass,
  MapPin,
  Plus,
} from 'lucide-react';
import { canPerformPlanningAction, isReadOnlyAccount } from '../../lib/permissions';
import { generateSecureId } from '../../lib/idGenerator';
import { MODULE_METADATA } from '../../lib/validation';
import type {
  CentralAppState,
  ModuleCode,
  MonitoringRecord,
  OperationalRecord,
  PlannedActivity,
  RouteKey,
  SaveOperationResult,
  TaskRecord,
  UserAccount,
} from '../../types/bqqu';
import type { NavigationPrefillContext } from '../../lib/navigation';
import {
  Button,
  Card,
  DataTableContainer,
  EmptyState,
  FormField,
  InlineAlert,
  MetricCard,
  SectionHeader,
  StandardInput,
  StandardSelect,
  StandardTextarea,
  StatusBadge,
} from '../ui';

export interface FieldMonitoringWorkspaceProps {
  state: CentralAppState;
  currentUser: UserAccount;
  selectedLocationId: string;
  descendantIds: Set<string>;
  allowedDeptModules: Set<ModuleCode> | null;
  periodFilter: string;
  activityFilter: string;
  safeRecords: OperationalRecord[];
  safeTasks: TaskRecord[];
  onSaveMonitoringRecord?: (
    rec: MonitoringRecord,
    isNew: boolean
  ) => Promise<SaveOperationResult> | SaveOperationResult;
  onFocusLocationOnMap?: (locationId: string) => void;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
}

export const FieldMonitoringWorkspace: React.FC<FieldMonitoringWorkspaceProps> = ({
  state,
  currentUser,
  selectedLocationId,
  descendantIds,
  allowedDeptModules,
  periodFilter,
  activityFilter,
  safeRecords,
  safeTasks,
  onSaveMonitoringRecord,
  onFocusLocationOnMap,
  onNavigate,
}) => {
  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const readOnly = isReadOnlyAccount(currentUser);
  const canLogMonitoring =
    !readOnly &&
    Boolean(onSaveMonitoringRecord) &&
    canPerformPlanningAction(
      currentUser,
      'update_implementation_progress',
      selectedLocationId || 'loc-oromia',
      state.locations,
      state.config.enforceStrictLocationScope
    ).allowed;

  // Authoritative M01–M14 non-confidential planned activities in scope
  const safeActivities = useMemo<PlannedActivity[]>(() => {
    return (state.plannedActivities || []).filter((act) => {
      if (act.module === 'M15') return false;
      if (!descendantIds.has(act.locationId)) return false;
      if (allowedDeptModules && !allowedDeptModules.has(act.module)) return false;
      return true;
    });
  }, [state.plannedActivities, descendantIds, allowedDeptModules]);

  // Authoritative M01–M14 monitoring records in scope
  const safeMonitoring = useMemo(() => {
    return (state.monitoringRecords || [])
      .filter((m) => {
        if (m.module === 'M15') return false;
        if (!descendantIds.has(m.locationId)) return false;
        if (allowedDeptModules && !allowedDeptModules.has(m.module)) return false;
        if (periodFilter !== 'ALL' && m.reportingPeriod !== periodFilter) return false;
        if (activityFilter !== 'ALL' && m.activityId && m.activityId !== activityFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [state.monitoringRecords, descendantIds, allowedDeptModules, periodFilter, activityFilter]);

  const gpsTaggedCount = useMemo(
    () =>
      safeRecords.filter(
        (r) =>
          typeof r.latitude === 'number' &&
          typeof r.longitude === 'number' &&
          r.coordinateSource === 'VERIFIED_GPS'
      ).length,
    [safeRecords]
  );

  const avgAchievementPct = useMemo(() => {
    const valid = safeMonitoring.filter(
      (m) => typeof m.plannedQty === 'number' && m.plannedQty > 0 && typeof m.actualQty === 'number'
    );
    if (valid.length === 0) return null;
    const sum = valid.reduce(
      (acc, m) => acc + Math.min(100, Math.round(((m.actualQty || 0) / (m.plannedQty || 1)) * 100)),
      0
    );
    return Math.round(sum / valid.length);
  }, [safeMonitoring]);

  const [showLogForm, setShowLogForm] = useState(false);
  const [selectedActivityId, setSelectedActivityId] = useState<string>('');
  const [obsLocationId, setObsLocationId] = useState<string>(selectedLocationId || 'loc-oromia');
  const [obsPeriod, setObsPeriod] = useState<string>(
    state.config.activeReportingPeriod || '2026-Q4'
  );
  const [obsModule, setObsModule] = useState<ModuleCode>('M01');
  const [plannedQty, setPlannedQty] = useState<string>('100');
  const [actualQty, setActualQty] = useState<string>('');
  const [unitLabel, setUnitLabel] = useState<string>('Hectares / Units');
  const [fieldObservations, setFieldObservations] = useState<string>('');
  const [bottlenecks, setBottlenecks] = useState<string>('');
  const [submitBusy, setSubmitBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'danger'; text: string } | null>(
    null
  );

  const selectedActivity = safeActivities.find((a) => a.id === selectedActivityId);

  const handleCreateObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveMonitoringRecord) return;
    if (fieldObservations.trim().length < 5) {
      setFeedback({
        tone: 'danger',
        text: 'Please provide at least 5 characters describing the field monitoring observation.',
      });
      return;
    }

    const now = Date.now();
    const todayIso = new Date(now).toISOString().slice(0, 10);
    const chosenAct = selectedActivity || safeActivities[0];
    const resolvedModule: ModuleCode =
      chosenAct?.module && chosenAct.module !== 'M15' ? chosenAct.module : obsModule;
    const targetLocId = obsLocationId || chosenAct?.locationId || selectedLocationId || 'loc-oromia';

    const newRec: MonitoringRecord = {
      id: generateSecureId('mon'),
      planId: chosenAct?.planId || state.annualPlans[0]?.id || 'plan-annual-default',
      planLevel: chosenAct?.planLevel || 'QUARTERLY',
      activityId: chosenAct?.id || (activityFilter !== 'ALL' ? activityFilter : undefined),
      locationId: targetLocId,
      module: resolvedModule,
      monitoringDate: todayIso,
      reportingPeriod: obsPeriod,
      plannedQty: plannedQty.trim() !== '' ? Number(plannedQty) : chosenAct?.plannedTarget ?? null,
      actualQty: actualQty.trim() !== '' ? Number(actualQty) : null,
      unit: chosenAct?.unit || unitLabel.trim() || 'Units',
      plannedBudgetEtb: chosenAct?.estimatedBudgetEtb ?? null,
      actualExpenditureEtb: null,
      expenditureLedgerAvailable: false,
      startDate: todayIso,
      dueDate: chosenAct?.endDate || todayIso,
      fieldObservations: fieldObservations.trim(),
      bottlenecks: bottlenecks.trim() || 'None reported',
      evidenceAttachmentIds: [],
      verificationStatus: 'PENDING_REVIEW',
      monitoredByUserId: currentUser.id,
      createdAt: now,
      updatedAt: now,
    };

    setSubmitBusy(true);
    setFeedback(null);
    const res = await onSaveMonitoringRecord(newRec, true);
    setSubmitBusy(false);

    if (!res.ok) {
      setFeedback({ tone: 'danger', text: res.error || 'Failed to save monitoring record.' });
      return;
    }

    setFieldObservations('');
    setBottlenecks('');
    setActualQty('');
    setShowLogForm(false);
    setFeedback({
      tone: 'success',
      text: `Field monitoring observation saved (${newRec.reportingPeriod} · ${locMap.get(targetLocId)?.name || targetLocId}) and queued for sync.`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Field Monitoring Logs"
          value={safeMonitoring.length}
          detail="M01–M14 observations in scope"
          tone="navy"
        />
        <MetricCard
          label="Mean Target Achievement"
          value={avgAchievementPct !== null ? `${avgAchievementPct}%` : '—'}
          detail="Computed from planned vs actual qty"
          tone={avgAchievementPct !== null && avgAchievementPct >= 75 ? 'green' : 'warning'}
        />
        <MetricCard
          label="GPS-Verified Spatial Records"
          value={gpsTaggedCount}
          detail={`${safeRecords.length - gpsTaggedCount} centroid-estimated`}
          tone="green"
        />
        <MetricCard
          label="Location Field Tasks"
          value={safeTasks.length}
          detail={`${safeTasks.filter((t) => t.status === 'SUBMITTED' || t.status === 'RETURNED').length} awaiting review/rework`}
          tone="navy"
        />
      </div>

      {feedback && <InlineAlert tone={feedback.tone}>{feedback.text}</InlineAlert>}

      <Card className="space-y-4">
        <SectionHeader
          title="Location-Based Field Monitoring Workspace"
          subtitle={`Scope: ${locMap.get(selectedLocationId)?.name || 'Oromia Regional State'} · M15 confidential records are strictly excluded`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canLogMonitoring && (
                <Button
                  variant={showLogForm ? 'outline' : 'secondary'}
                  size="sm"
                  icon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => setShowLogForm((v) => !v)}
                >
                  {showLogForm ? 'Close Observation Form' : 'Log Field Observation'}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onNavigate?.('tasks', 'my_tasks', {
                    locationId: selectedLocationId,
                    reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                  })
                }
              >
                Open Field Tasks
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onNavigate?.('planning', 'monitoring_indicators', {
                    locationId: selectedLocationId,
                    reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                  })
                }
              >
                Full M&amp;E Indicators
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  onNavigate?.('dashboard', undefined, {
                    locationId: selectedLocationId,
                    reportingPeriod: periodFilter !== 'ALL' ? periodFilter : undefined,
                  })
                }
              >
                Performance Analytics
              </Button>
            </div>
          }
        />

        {showLogForm && canLogMonitoring && (
          <form
            onSubmit={handleCreateObservation}
            className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
          >
            <div className="text-xs font-bold text-[#0F2942]">
              New Spatial Field Monitoring Observation
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <FormField label="Linked Planned Activity" htmlFor="fm-activity">
                <StandardSelect
                  id="fm-activity"
                  value={selectedActivityId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedActivityId(id);
                    const act = safeActivities.find((a) => a.id === id);
                    if (act) {
                      setObsModule(act.module);
                      setObsLocationId(act.locationId);
                      setPlannedQty(act.plannedTarget !== null ? String(act.plannedTarget) : '');
                      setUnitLabel(act.unit);
                    }
                  }}
                >
                  <option value="">General Location Observation</option>
                  {safeActivities.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.activityCode} · {a.title}
                    </option>
                  ))}
                </StandardSelect>
              </FormField>

              <FormField label="Administrative Unit" htmlFor="fm-location">
                <StandardSelect
                  id="fm-location"
                  value={obsLocationId}
                  onChange={(e) => setObsLocationId(e.target.value)}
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

              <FormField label="Workstream (M01–M14)" htmlFor="fm-module">
                <StandardSelect
                  id="fm-module"
                  value={obsModule}
                  onChange={(e) => setObsModule(e.target.value as ModuleCode)}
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

              <FormField label="Reporting Period" htmlFor="fm-period">
                <StandardSelect
                  id="fm-period"
                  value={obsPeriod}
                  onChange={(e) => setObsPeriod(e.target.value)}
                >
                  {(state.reportingPeriods.length > 0
                    ? state.reportingPeriods.map((p) => p.periodCode)
                    : ['2026-Q4', '2026-Q3', '2026-Q2', '2026-Q1']
                  ).map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </StandardSelect>
              </FormField>

              <FormField label="Planned Target Qty" htmlFor="fm-planned">
                <StandardInput
                  id="fm-planned"
                  type="number"
                  step="any"
                  value={plannedQty}
                  onChange={(e) => setPlannedQty(e.target.value)}
                  className="font-mono"
                />
              </FormField>

              <FormField label="Observed Actual Qty" htmlFor="fm-actual">
                <StandardInput
                  id="fm-actual"
                  type="number"
                  step="any"
                  value={actualQty}
                  onChange={(e) => setActualQty(e.target.value)}
                  placeholder="Observed output"
                  className="font-mono"
                />
              </FormField>

              <FormField label="Measurement Unit" htmlFor="fm-unit">
                <StandardInput
                  id="fm-unit"
                  type="text"
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                />
              </FormField>

              <div className="flex items-end">
                <div className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                  <span className="font-semibold text-[#0F2942]">Location Provenance: </span>
                  {locMap.get(obsLocationId)?.coordinateQuality || 'CENTROID_ESTIMATED'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Field Observation Summary" htmlFor="fm-notes" required>
                <StandardTextarea
                  id="fm-notes"
                  rows={2}
                  value={fieldObservations}
                  onChange={(e) => setFieldObservations(e.target.value)}
                  placeholder="Describe verified field progress, beneficiary coverage, or site inspection notes..."
                />
              </FormField>
              <FormField label="Bottlenecks / Corrective Follow-up" htmlFor="fm-bottlenecks">
                <StandardTextarea
                  id="fm-bottlenecks"
                  rows={2}
                  value={bottlenecks}
                  onChange={(e) => setBottlenecks(e.target.value)}
                  placeholder="Optional logistics, input, or weather constraints..."
                />
              </FormField>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" type="button" onClick={() => setShowLogForm(false)}>
                Cancel
              </Button>
              <Button variant="secondary" type="submit" disabled={submitBusy}>
                {submitBusy ? 'Saving…' : 'Save Field Monitoring Log'}
              </Button>
            </div>
          </form>
        )}
      </Card>

      <DataTableContainer
        title={`Field Monitoring Observations (${safeMonitoring.length})`}
        subtitle="Authoritative monitoring records linked to administrative jurisdictions, planned activities, and verification status"
      >
        {safeMonitoring.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No Monitoring Logs in Current Filter Scope"
              description="Adjust department, period, or location filters, or log a new field observation above."
            />
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Observation &amp; Workstream</th>
                <th className="px-3 py-2.5 font-semibold">Jurisdiction &amp; Coords</th>
                <th className="px-3 py-2.5 font-semibold">Period &amp; Progress</th>
                <th className="px-3 py-2.5 font-semibold">Observer</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {safeMonitoring.map((m) => {
                const unit = locMap.get(m.locationId);
                const coordQ = unit?.coordinateQuality || 'CENTROID_ESTIMATED';
                const pct =
                  typeof m.plannedQty === 'number' &&
                  m.plannedQty > 0 &&
                  typeof m.actualQty === 'number'
                    ? Math.round((m.actualQty / m.plannedQty) * 100)
                    : null;
                return (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 max-w-sm">
                      <div className="font-semibold text-[#0F2942] flex items-center gap-1.5">
                        <ClipboardList className="h-3.5 w-3.5 shrink-0 text-[#15803D]" aria-hidden="true" />
                        <span>{m.fieldObservations}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        {m.module} · {m.planLevel} · Due {m.dueDate}
                      </div>
                      {m.bottlenecks && m.bottlenecks !== 'None reported' && (
                        <div className="text-[11px] text-amber-800 mt-0.5">
                          Constraint: {m.bottlenecks}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-800">{unit?.name || m.locationId}</div>
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          coordQ === 'VERIFIED_GPS'
                            ? 'bg-emerald-50 text-[#15803D]'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {coordQ}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums">
                      <div className="font-semibold text-[#0F2942]">{m.reportingPeriod}</div>
                      <div className="text-[11px] text-slate-600">
                        {m.actualQty ?? '—'} / {m.plannedQty ?? '—'} {m.unit}
                        {pct !== null ? ` (${pct}%)` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      {userMap.get(m.monitoredByUserId)?.name || m.monitoredByUserId}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={m.verificationStatus} size="sm" />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {onFocusLocationOnMap && (
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Compass className="h-3.5 w-3.5" />}
                          onClick={() => onFocusLocationOnMap(m.locationId)}
                        >
                          Map
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </DataTableContainer>

      <DataTableContainer
        title={`Geo-Tagged Spatial Field Activities (${safeRecords.length})`}
        subtitle="Non-confidential M01–M14 field activity points showing verified GPS vs estimated centroid provenance"
      >
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Activity Title &amp; Code</th>
              <th className="px-3 py-2.5 font-semibold">Location &amp; Coordinates</th>
              <th className="px-3 py-2.5 font-semibold">Coordinate Source</th>
              <th className="px-3 py-2.5 font-semibold">Period</th>
              <th className="px-4 py-2.5 text-right font-semibold">Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {safeRecords.slice(0, 15).map((r) => {
              const unit = locMap.get(r.locationId);
              const isGps =
                typeof r.latitude === 'number' &&
                typeof r.longitude === 'number' &&
                r.coordinateSource === 'VERIFIED_GPS';
              return (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-[#0F2942]">{r.title}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {r.referenceCode} · {r.module}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-800">{unit?.name || r.locationId}</div>
                    <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {typeof r.latitude === 'number' && typeof r.longitude === 'number'
                        ? `${r.latitude.toFixed(4)}, ${r.longitude.toFixed(4)}`
                        : unit?.latitude !== undefined && unit?.longitude !== undefined
                          ? `${unit.latitude.toFixed(4)}, ${unit.longitude.toFixed(4)} (Unit)`
                          : 'No coordinates'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        isGps
                          ? 'bg-emerald-50 text-[#15803D]'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {isGps ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                      )}
                      {isGps ? 'VERIFIED_GPS' : 'CENTROID_ESTIMATED'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-600">{r.reportingPeriod}</td>
                  <td className="px-4 py-2.5 text-right">
                    <StatusBadge status={r.status} size="sm" />
                  </td>
                </tr>
              );
            })}
            {safeRecords.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No field spatial records in the selected filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </DataTableContainer>
    </div>
  );
};
