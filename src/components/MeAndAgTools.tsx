import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Calendar, CheckCircle2, CloudSun, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import type { NavigationPrefillContext } from '../lib/navigation';
import type {
  CentralAppState,
  CropCalendarPlan,
  IndicatorRecord,
  ModuleCode,
  RecordVerificationStatus,
  RouteKey,
  SaveOperationResult,
  UserAccount,
  WeatherCacheEntry,
} from '../types/bqqu';
import {
  canVerifyOrApproveEntity,
  filterReadableIndicators,
  getRoleProfile,
} from '../lib/permissions';
import {
  MODULE_METADATA,
  evaluateM14IndicatorFormula,
  validateIndicatorRecord,
} from '../lib/validation';
import { getFormSchema } from '../lib/formRegistry';
import { AutomatedFormGenerator } from './forms/AutomatedFormGenerator';
import { UniversalTableQuickTrigger } from './tables/UniversalTableToolbarAndEditor';
import { CascadingLocationSelector } from './CascadingLocationSelector';
import {
  Button,
  Card,
  DataTableContainer,
  EmptyState,
  FormField,
  InlineAlert,
  MetricCard,
  PageHeader,
  StandardInput,
  StandardSelect,
  StandardTabs,
  StatusBadge,
} from './ui';

interface MeViewProps {
  state: CentralAppState;
  currentUser: UserAccount;
  prefillContext?: NavigationPrefillContext;
  onNavigate?: (route: RouteKey, subTab?: string, context?: NavigationPrefillContext) => void;
  onSaveIndicator: (ind: IndicatorRecord, isNew: boolean) => Promise<SaveOperationResult> | void;
  onTransitionIndicator: (id: string, nextStatus: RecordVerificationStatus, reason?: string) => Promise<SaveOperationResult> | void;
}

const FORMULA_LIBRARY = [
  { label: 'Target Achievement (%)', formula: '(actual / target) * 100' },
  { label: 'Baseline Improvement (%)', formula: '((actual - baseline) / (target - baseline)) * 100' },
  { label: 'Period-over-Period Growth (%)', formula: '((actual - previousActual) / previousActual) * 100' },
  { label: 'Absolute Variance', formula: 'actual - target' },
];

function toNullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const MeIndicatorsView: React.FC<MeViewProps> = ({
  state,
  currentUser,
  prefillContext,
  onNavigate,
  onSaveIndicator,
  onTransitionIndicator,
}) => {
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const [subTab, setSubTab] = useState<'registry' | 'create' | 'geo'>('registry');
  const [useAutoKpiForm, setUseAutoKpiForm] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [reasonDraft, setReasonDraft] = useState('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(
    prefillContext?.recordId || null
  );

  useEffect(() => {
    if (prefillContext?.recordId) {
      setSubTab('registry');
      setExpandedHistoryId(prefillContext.recordId);
    }
  }, [prefillContext?.recordId]);

  const [draft, setDraft] = useState<IndicatorRecord>({
    id: `ind-${Date.now()}`,
    code: 'KPI-M01-NEW',
    name: '',
    module: prefillContext?.moduleCode || 'M01',
    locationId: prefillContext?.locationId || 'loc-zn-east-shewa',
    reportingPeriod: prefillContext?.reportingPeriod || state.config.activeReportingPeriod || '2026-Q4',
    unit: '%',
    baseline: 0,
    target: 100,
    actual: null,
    previousActual: null,
    formula: '(actual / target) * 100',
    formulaLocked: false,
    formulaVersions: [],
    evidenceRef: '',
    status: 'DRAFT',
    organizationUnitId: state.config.organizationUnitId,
    createdByUserId: currentUser.id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  const locMap = useMemo(() => new Map(state.locations.map((l) => [l.id, l])), [state.locations]);

  const readableIndicators = useMemo(
    () =>
      filterReadableIndicators(
        currentUser,
        state.indicators,
        state.locations,
        state.config.enforceStrictLocationScope
      ),
    [currentUser, state.indicators, state.locations, state.config.enforceStrictLocationScope]
  );

  const liveEval = useMemo(
    () =>
      evaluateM14IndicatorFormula(draft.formula, {
        actual: draft.actual,
        target: draft.target,
        baseline: draft.baseline,
        previousActual: draft.previousActual,
      }),
    [draft]
  );

  const isFormulaLockedForActor = Boolean(draft.formulaLocked) && currentUser.roleCode !== 'ADMIN';

  const handleSave = async (status: RecordVerificationStatus) => {
    const candidate: IndicatorRecord = {
      ...draft,
      status,
      updatedAt: Date.now(),
    };
    const res = validateIndicatorRecord(candidate);
    setErrors(res.errors);
    setWarnings(res.warnings || []);
    if (!res.valid) return;
    const saveRes = await onSaveIndicator(candidate, !state.indicators.some((i) => i.id === candidate.id));
    if (saveRes && saveRes.ok === false) {
      setErrors([saveRes.error || 'Offline persistence failed. Indicator draft preserved.']);
      return;
    }
    setSubTab('registry');
  };

  const meTabs = [
    { id: 'registry' as const, label: 'Registry', count: readableIndicators.length },
    { id: 'geo' as const, label: 'Geographic Aggregation' },
    ...(roleProfile.canCreateOperational
      ? [{ id: 'create' as const, label: 'Define KPI', icon: <Plus className="h-3.5 w-3.5" /> }]
      : []),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="M14 · MONITORING & EVALUATION"
        title="Indicator Registry, Formula Engine & Verification"
        subtitle="Define KPIs, evaluate formulas offline, and enforce verification Segregation of Duties."
        actions={
          onNavigate ? (
            <UniversalTableQuickTrigger
              tableName="indicators"
              label="Manage Indicators Table"
              compact
              onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
            />
          ) : undefined
        }
        meta={
          <StandardTabs
            tabs={meTabs}
            activeTab={subTab}
            onChange={(nextTab) => {
              if (nextTab === 'create' && subTab !== 'create') {
                setErrors([]);
                setDraft({
                  id: `ind-${Date.now()}`,
                  code: `KPI-${String(Date.now()).slice(-4)}`,
                  name: '',
                  module: 'M01',
                  locationId: currentUser.assignedLocationId || 'loc-zn-east-shewa',
                  reportingPeriod: state.config.activeReportingPeriod || '2026-Q4',
                  unit: '%',
                  baseline: 0,
                  target: 100,
                  actual: 0,
                  previousActual: 0,
                  formula: '(actual / target) * 100',
                  formulaLocked: false,
                  evidenceRef: '',
                  status: 'DRAFT',
                  organizationUnitId: state.config.organizationUnitId,
                  createdByUserId: currentUser.id,
                  createdAt: Date.now(),
                  updatedAt: Date.now(),
                });
              }
              setSubTab(nextTab);
            }}
            ariaLabel="M14 M&E workspace tabs"
          />
        }
      />

      {errors.length > 0 && (
        <InlineAlert tone="danger" title="Indicator Validation Error">
          <ul className="list-disc pl-4 space-y-0.5">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </InlineAlert>
      )}

      {warnings.length > 0 && (
        <InlineAlert tone="warning" title="Indicator Computation Advisory">
          <ul className="list-disc pl-4 space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </InlineAlert>
      )}

      {subTab === 'create' && (
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0F2942]">Create / Update M&amp;E Indicator</h2>
            {getFormSchema('form-m14-indicator') && (
              <Button
                type="button"
                variant={useAutoKpiForm ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setUseAutoKpiForm((v) => !v)}
              >
                {useAutoKpiForm ? 'Classic KPI Layout' : 'Automated Schema Form'}
              </Button>
            )}
          </div>
          {useAutoKpiForm && getFormSchema('form-m14-indicator') ? (
            <AutomatedFormGenerator
              schema={getFormSchema('form-m14-indicator')!}
              state={state}
              currentUser={currentUser}
              initialValues={draft as unknown as Record<string, unknown>}
              editingId={state.indicators.some((i) => i.id === draft.id) ? draft.id : undefined}
              mode={state.indicators.some((i) => i.id === draft.id) ? 'edit' : 'create'}
              onCancel={() => setUseAutoKpiForm(false)}
              onSubmit={async (values, submitMode) => {
                const merged: IndicatorRecord = {
                  ...draft,
                  ...(values as Partial<IndicatorRecord>),
                  baseline: 'baseline' in values ? toNullableNum(values.baseline) : draft.baseline,
                  target: 'target' in values ? toNullableNum(values.target) : draft.target,
                  actual: 'actual' in values ? toNullableNum(values.actual) : draft.actual,
                  previousActual:
                    'previousActual' in values
                      ? toNullableNum(values.previousActual)
                      : draft.previousActual,
                  formula: String(values.formula || values.formulaExpression || draft.formula),
                  status: submitMode === 'DRAFT' ? 'DRAFT' : 'SUBMITTED',
                  updatedAt: Date.now(),
                };
                const saveRes = await onSaveIndicator(
                  merged,
                  !state.indicators.some((i) => i.id === merged.id)
                );
                if (saveRes && saveRes.ok === false) {
                  throw new Error(saveRes.error || 'Offline persistence failed.');
                }
                setUseAutoKpiForm(false);
                setSubTab('registry');
              }}
            />
          ) : (
            <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Indicator Code" htmlFor="ind-code" required>
              <StandardInput
                id="ind-code"
                type="text"
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                className="font-mono text-xs"
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="Indicator Name" htmlFor="ind-name" required>
                <StandardInput
                  id="ind-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </FormField>
            </div>
          </div>

          <CascadingLocationSelector
            locations={state.locations}
            value={draft.locationId}
            onChange={(sel) => setDraft({ ...draft, locationId: sel.effectiveLocationId })}
            allowAllAtAnyLevel
            compact
          />

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <FormField label="Module" htmlFor="ind-module">
              <StandardSelect
                id="ind-module"
                value={draft.module}
                onChange={(e) => setDraft({ ...draft, module: e.target.value as ModuleCode })}
              >
                {Object.keys(MODULE_METADATA).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <FormField label="Baseline (blank = unavailable)" htmlFor="ind-base">
              <StandardInput
                id="ind-base"
                type="number"
                value={draft.baseline ?? ''}
                placeholder="Blank"
                onChange={(e) => setDraft({ ...draft, baseline: toNullableNum(e.target.value) })}
                className="font-mono text-xs tabular-nums"
              />
            </FormField>
            <FormField label="Target" htmlFor="ind-target">
              <StandardInput
                id="ind-target"
                type="number"
                value={draft.target ?? ''}
                placeholder="Blank"
                onChange={(e) => setDraft({ ...draft, target: toNullableNum(e.target.value) })}
                className="font-mono text-xs tabular-nums"
              />
            </FormField>
            <FormField label="Actual (blank = unmeasured)" htmlFor="ind-actual">
              <StandardInput
                id="ind-actual"
                type="number"
                value={draft.actual ?? ''}
                placeholder="Blank"
                onChange={(e) => setDraft({ ...draft, actual: toNullableNum(e.target.value) })}
                className="font-mono text-xs tabular-nums"
              />
            </FormField>
            <FormField label="Previous Period" htmlFor="ind-prev">
              <StandardInput
                id="ind-prev"
                type="number"
                value={draft.previousActual ?? ''}
                placeholder="Blank"
                onChange={(e) => setDraft({ ...draft, previousActual: toNullableNum(e.target.value) })}
                className="font-mono text-xs tabular-nums"
              />
            </FormField>
          </div>

          {draft.formulaLocked && (
            <InlineAlert tone="info" title="Verified Formula Lock">
              {isFormulaLockedForActor
                ? 'This KPI formula is locked following verification. Only Institutional ADMIN can amend locked formulas.'
                : 'Formula locked after verification. As ADMIN, any formula edit will append an immutable version history entry.'}
            </InlineAlert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Formula Library Template" htmlFor="ind-tpl">
              <StandardSelect
                id="ind-tpl"
                value={draft.formula}
                disabled={isFormulaLockedForActor}
                onChange={(e) => setDraft({ ...draft, formula: e.target.value })}
              >
                {FORMULA_LIBRARY.map((f) => (
                  <option key={f.label} value={f.formula}>
                    {f.label}: {f.formula}
                  </option>
                ))}
              </StandardSelect>
            </FormField>
            <div>
              <FormField label="Custom Formula (Safe Offline Evaluator)" htmlFor="ind-formula">
                <StandardInput
                  id="ind-formula"
                  type="text"
                  value={draft.formula}
                  disabled={isFormulaLockedForActor}
                  onChange={(e) => setDraft({ ...draft, formula: e.target.value })}
                  className="font-mono text-xs"
                />
              </FormField>
              <div className="mt-1 text-xs text-slate-600">
                Preview:{' '}
                <strong
                  className={`font-mono tabular-nums ${
                    liveEval.value !== null ? 'text-[#15803D]' : 'text-amber-700'
                  }`}
                >
                  {liveEval.value !== null
                    ? `${liveEval.value} ${draft.unit}`
                    : liveEval.blankInput
                      ? 'Blank input — unmeasured (preserved as null)'
                      : liveEval.divisionByZero
                        ? 'Division by zero (safe null)'
                        : liveEval.error}
                </strong>
              </div>
            </div>
          </div>

          {draft.formulaVersions && draft.formulaVersions.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="font-semibold text-[#0F2942] mb-1.5">
                Formula Revision History ({draft.formulaVersions.length})
              </div>
              <div className="space-y-1">
                {draft.formulaVersions.map((fv) => (
                  <div key={fv.versionNumber} className="flex flex-wrap justify-between gap-2 text-slate-600">
                    <span>
                      <strong className="font-mono text-[#0F2942]">v{fv.versionNumber}</strong>{' '}
                      <code className="font-mono bg-white px-1 py-0.5 rounded border border-slate-200">{fv.formula}</code>
                    </span>
                    <span className="text-[11px]">
                      {fv.updatedByName || fv.updatedByUserId} · {fv.changeNote}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <FormField label="Evidence Reference" htmlFor="ind-evidence">
            <StandardInput
              id="ind-evidence"
              type="text"
              value={draft.evidenceRef || ''}
              onChange={(e) => setDraft({ ...draft, evidenceRef: e.target.value })}
              placeholder="e.g. M01-ADAA-2026-001 or BQQU-ME-2026-014"
              className="text-xs"
            />
          </FormField>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleSave('DRAFT')}
            >
              Save Draft
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => handleSave('SUBMITTED')}
            >
              Submit for Verification
            </Button>
          </div>
            </>
          )}
        </Card>
      )}

      {subTab === 'registry' && (
        <DataTableContainer
          title="M&E Indicator Registry"
          subtitle={`${readableIndicators.length} indicator(s)`}
          footer={
            roleProfile.canReject ? (
              <StandardInput
                type="text"
                value={reasonDraft}
                onChange={(e) => setReasonDraft(e.target.value)}
                placeholder="Optional return reason when returning submitted KPI..."
                className="max-w-md text-xs"
              />
            ) : undefined
          }
        >
          {readableIndicators.length === 0 ? (
            <EmptyState title="No Indicators Defined" description="Define an M&E KPI to track institutional progress." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Code</th>
                    <th className="px-4 py-2.5 font-semibold">Indicator & Location</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Baseline</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Target</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actual</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Variance</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Computed</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {readableIndicators.map((ind) => {
                    const evalRes = evaluateM14IndicatorFormula(ind.formula, {
                      actual: ind.actual,
                      target: ind.target,
                      baseline: ind.baseline,
                      previousActual: ind.previousActual,
                    });
                    const variance =
                      ind.actual !== null && ind.target !== null
                        ? Number((ind.actual - ind.target).toFixed(2))
                        : null;
                    const hasHistory = Boolean(ind.formulaVersions && ind.formulaVersions.length > 0);
                    return (
                      <React.Fragment key={ind.id}>
                      <tr
                        className={
                          prefillContext?.recordId === ind.id
                            ? 'bg-emerald-50/70'
                            : 'hover:bg-slate-50'
                        }
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-[#0F2942]">{ind.code}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{ind.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {ind.module} · {locMap.get(ind.locationId)?.name || ind.locationId} · Evidence: {ind.evidenceRef || 'None'}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">{ind.formula}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{ind.baseline ?? '—'}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{ind.target ?? '—'}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{ind.actual ?? '—'}</td>
                        <td className={`px-4 py-3 text-right font-mono tabular-nums ${variance === null ? 'text-slate-400' : variance >= 0 ? 'text-[#15803D]' : 'text-amber-700'}`}>
                          {variance === null ? '—' : variance >= 0 ? `+${variance}` : variance}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#15803D]">
                          {evalRes.value !== null ? `${evalRes.value}${ind.unit === '%' ? '%' : ` ${ind.unit}`}` : evalRes.blankInput ? 'Blank' : 'Err'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <StatusBadge status={ind.status} size="sm" />
                            {ind.formulaLocked && <span className="font-mono text-[10px] text-slate-500">Locked</span>}
                          </div>
                          {ind.status === 'RETURNED' && ind.returnReason && (
                            <div className="mt-1 text-[11px] text-amber-700">{ind.returnReason}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                          {hasHistory && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setExpandedHistoryId((prev) => (prev === ind.id ? null : ind.id))
                              }
                            >
                              History ({ind.formulaVersions!.length})
                            </Button>
                          )}
                          {roleProfile.canEditOperational &&
                            (ind.status === 'DRAFT' || ind.status === 'RETURNED' || currentUser.roleCode === 'ADMIN') && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setErrors([]);
                                  setDraft({ ...ind });
                                  setSubTab('create');
                                }}
                              >
                                Edit
                              </Button>
                            )}
                          {roleProfile.canVerify && ind.status === 'SUBMITTED' && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                const chk = canVerifyOrApproveEntity(currentUser, ind, 'VERIFY');
                                if (!chk.allowed) {
                                  setErrors([chk.reason || 'SoD violation']);
                                  return;
                                }
                                onTransitionIndicator(ind.id, 'VERIFIED');
                              }}
                            >
                              Verify
                            </Button>
                          )}
                          {roleProfile.canApprove && (ind.status === 'VERIFIED' || ind.status === 'SUBMITTED') && (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                const chk = canVerifyOrApproveEntity(currentUser, ind, 'APPROVE');
                                if (!chk.allowed) {
                                  setErrors([chk.reason || 'SoD violation']);
                                  return;
                                }
                                onTransitionIndicator(ind.id, 'APPROVED');
                              }}
                            >
                              Approve
                            </Button>
                          )}
                          {roleProfile.canReject && ind.status === 'SUBMITTED' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                const chk = canVerifyOrApproveEntity(currentUser, ind, 'REJECT');
                                if (!chk.allowed) {
                                  setErrors([chk.reason || 'SoD violation']);
                                  return;
                                }
                                onTransitionIndicator(ind.id, 'RETURNED', reasonDraft || 'Evidence verification required.');
                              }}
                            >
                              Return
                            </Button>
                          )}
                        </td>
                      </tr>
                      {expandedHistoryId === ind.id && ind.formulaVersions && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={9} className="px-4 py-2.5 text-[11px] text-slate-600">
                            <div className="font-semibold text-[#0F2942] mb-1">Formula Version Audit Log</div>
                            <div className="space-y-1">
                              {ind.formulaVersions.map((fv) => (
                                <div key={fv.versionNumber} className="flex flex-wrap justify-between gap-2">
                                  <span>
                                    <strong className="font-mono">v{fv.versionNumber}</strong>:{' '}
                                    <code className="font-mono bg-white px-1 rounded border border-slate-200">{fv.formula}</code>
                                  </span>
                                  <span>
                                    {fv.updatedByName || fv.updatedByUserId} · {fv.changeNote} ·{' '}
                                    {new Date(fv.updatedAt).toLocaleDateString()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </DataTableContainer>
      )}

      {subTab === 'geo' && (
        <Card padding="lg">
          <h2 className="mb-3 text-sm font-bold text-[#0F2942]">M&E Geographic Aggregation by Administrative Unit</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {readableIndicators.map((ind) => {
              const res = evaluateM14IndicatorFormula(ind.formula, {
                actual: ind.actual,
                target: ind.target,
                baseline: ind.baseline,
                previousActual: ind.previousActual,
              });
              return (
                <div key={ind.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-semibold text-slate-900">{locMap.get(ind.locationId)?.name || ind.locationId}</div>
                    <div className="text-slate-500">{ind.code} · {ind.name}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="font-bold text-[#15803D]">{res.value ?? '—'}%</div>
                    <div className="text-[11px] text-slate-500">
                      Prev: {ind.previousActual ?? ind.baseline ?? '—'} → Actual: {ind.actual ?? '—'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
};

// ---------------- AGRICULTURAL UTILITIES (Part H6) ----------------

interface AgToolsViewProps {
  state: CentralAppState;
  currentUser?: UserAccount;
  defaultLocationId?: string;
  onNavigate?: (route: RouteKey, subTab?: string) => void;
  onAddCalendarPlan: (plan: CropCalendarPlan) => void;
  onSaveWeatherEntry: (entry: WeatherCacheEntry) => void;
  onCreateCalcTask: (title: string, description: string, locationId: string) => void;
}

export const AgToolsView: React.FC<AgToolsViewProps> = ({
  state,
  currentUser,
  defaultLocationId,
  onNavigate,
  onAddCalendarPlan,
  onSaveWeatherEntry,
  onCreateCalcTask,
}) => {
  const [tab, setTab] = useState<'calculator' | 'calendar' | 'converter' | 'weather'>(
    state.preferences.defaultAgTool || 'calculator'
  );
  const [useAutoCalendarForm, setUseAutoCalendarForm] = useState(false);
  const [useAutoWeatherForm, setUseAutoWeatherForm] = useState(false);
  const activeActor = currentUser || state.users[0];

  // Calculator state
  const [calcLocationId, setCalcLocationId] = useState(
    defaultLocationId && defaultLocationId !== 'loc-oromia' ? defaultLocationId : 'loc-wr-adaa'
  );
  const [areaHa, setAreaHa] = useState(2.5);
  const [seedRateKgHa, setSeedRateKgHa] = useState(15);
  const [expectedYieldTha, setExpectedYieldTha] = useState(2.4);
  const [rowSpacingCm, setRowSpacingCm] = useState(20);
  const [plantSpacingCm, setPlantSpacingCm] = useState(10);

  const totalSeedKg = Number((areaHa * seedRateKgHa).toFixed(2));
  const totalYieldTons = Number((areaHa * expectedYieldTha).toFixed(2));
  const plantPopulation = Math.round((areaHa * 10000) / ((rowSpacingCm / 100) * (plantSpacingCm / 100)));

  // Converter state
  const [convVal, setConvVal] = useState(1);
  const [convType, setConvType] = useState<'HA_TO_TIMAD' | 'QUINTAL_TO_KG' | 'M3_TO_LITER' | 'C_TO_F'>('HA_TO_TIMAD');
  const convResult = useMemo(() => {
    if (convType === 'HA_TO_TIMAD') return `${(convVal * 4).toFixed(2)} Timad (approx. 0.25 ha/timad)`;
    if (convType === 'QUINTAL_TO_KG') return `${(convVal * 100).toFixed(2)} kg`;
    if (convType === 'M3_TO_LITER') return `${(convVal * 1000).toFixed(0)} Liters`;
    return `${((convVal * 9) / 5 + 32).toFixed(1)} °F`;
  }, [convVal, convType]);

  // Calendar form
  const [calCrop, setCalCrop] = useState('Chickpea (Kabuli)');
  const [calSeason, setCalSeason] = useState<'BELG' | 'MEHER'>('MEHER');
  const [calZone, setCalZone] = useState('loc-zn-east-shewa');
  const [calSowing, setCalSowing] = useState('August 20 – Sep 10');
  const [calHarvest, setCalHarvest] = useState('Dec 10 – Jan 05');

  // Weather log form
  const [wZone, setWZone] = useState('loc-zn-east-shewa');
  const [wTemp, setWTemp] = useState(24);
  const [wRain, setWRain] = useState(12);
  const [wAdvisory, setWAdvisory] = useState('Proceed with scheduled grain harvesting & dry storage checks.');

  const agTabs = [
    { id: 'calculator' as const, label: 'Calculators', icon: <Calculator className="h-3.5 w-3.5" /> },
    { id: 'calendar' as const, label: 'Crop Calendar', icon: <Calendar className="h-3.5 w-3.5" /> },
    { id: 'converter' as const, label: 'Unit Converter', icon: <RefreshCw className="h-3.5 w-3.5" /> },
    { id: 'weather' as const, label: 'Offline Weather', icon: <CloudSun className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="FIELD UTILITIES"
        title="Offline Agricultural Utilities Suite"
        subtitle="Field calculators, Ethiopian Belg/Meher crop calendar, local unit converter & offline weather cache."
        meta={
          <StandardTabs
            tabs={agTabs}
            activeTab={tab}
            onChange={setTab}
            ariaLabel="Agricultural utility tabs"
          />
        }
      />

      {tab === 'calculator' && (
        <Card padding="lg" className="space-y-5">
          <h2 className="text-base font-bold text-[#0F2942]">Seed Rate, Plant Population & Yield Estimator</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
            <FormField label="Plot Area (ha)" htmlFor="ag-area">
              <StandardInput id="ag-area" type="number" step="0.1" value={areaHa} onChange={(e) => setAreaHa(Number(e.target.value))} className="font-mono text-xs tabular-nums" />
            </FormField>
            <FormField label="Seed Rate (kg/ha)" htmlFor="ag-seed-rate">
              <StandardInput id="ag-seed-rate" type="number" value={seedRateKgHa} onChange={(e) => setSeedRateKgHa(Number(e.target.value))} className="font-mono text-xs tabular-nums" />
            </FormField>
            <FormField label="Expected Yield (t/ha)" htmlFor="ag-yield">
              <StandardInput id="ag-yield" type="number" step="0.1" value={expectedYieldTha} onChange={(e) => setExpectedYieldTha(Number(e.target.value))} className="font-mono text-xs tabular-nums" />
            </FormField>
            <FormField label="Row Spacing (cm)" htmlFor="ag-row-sp">
              <StandardInput id="ag-row-sp" type="number" value={rowSpacingCm} onChange={(e) => setRowSpacingCm(Number(e.target.value))} className="font-mono text-xs tabular-nums" />
            </FormField>
            <FormField label="Plant Spacing (cm)" htmlFor="ag-plant-sp">
              <StandardInput id="ag-plant-sp" type="number" value={plantSpacingCm} onChange={(e) => setPlantSpacingCm(Number(e.target.value))} className="font-mono text-xs tabular-nums" />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricCard
              label="Required Seed Quantity"
              value={`${totalSeedKg} kg`}
              tone="navy"
            />
            <MetricCard
              label="Estimated Plant Population"
              value={`${plantPopulation.toLocaleString()} plants`}
              tone="green"
            />
            <MetricCard
              label="Projected Harvest Output"
              value={`${totalYieldTons} t`}
              detail={`${(totalYieldTons * 10).toFixed(1)} quintals`}
            />
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-3">
            <CascadingLocationSelector
              locations={state.locations}
              value={calcLocationId}
              onChange={(sel) => setCalcLocationId(sel.effectiveLocationId)}
              compact
              label="Target Location for Planning Task"
            />
            <Button
              type="button"
              variant="secondary"
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() =>
                onCreateCalcTask(
                  `Prepare ${totalSeedKg} kg seed allocation for ${areaHa} ha`,
                  `Calculated requirement: ${totalSeedKg} kg seed, ${plantPopulation.toLocaleString()} target plants, ${totalYieldTons} t expected yield.`,
                  calcLocationId
                )
              }
            >
              Create Planning Task from Calculation
            </Button>
          </div>
        </Card>
      )}

      {tab === 'calendar' && (
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0F2942]">Ethiopian Seasonal Crop Calendar (Belg &amp; Meher)</h2>
            <div className="flex flex-wrap items-center gap-2">
              {onNavigate && (
                <UniversalTableQuickTrigger
                  tableName="crop_calendar_plans"
                  label="Calendar Table"
                  compact
                  onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
                />
              )}
              {getFormSchema('form-crop-calendar') && activeActor && (
                <Button
                  type="button"
                  variant={useAutoCalendarForm ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setUseAutoCalendarForm((v) => !v)}
                >
                  {useAutoCalendarForm ? 'Quick Strip' : 'Automated Form'}
                </Button>
              )}
            </div>
          </div>
          {useAutoCalendarForm && getFormSchema('form-crop-calendar') && activeActor ? (
            <AutomatedFormGenerator
              schema={getFormSchema('form-crop-calendar')!}
              state={state}
              currentUser={activeActor}
              onCancel={() => setUseAutoCalendarForm(false)}
              onSubmit={async (values) => {
                onAddCalendarPlan({
                  id: `cal-${Date.now()}`,
                  crop: String(values.crop || 'Teff'),
                  zoneId: String(values.zoneId || 'loc-zn-east-shewa'),
                  season: (values.season as 'BELG' | 'MEHER') || 'MEHER',
                  sowingWindow: String(values.sowingWindow || ''),
                  weedingWindow: String(values.weedingWindow || '4–6 weeks post emergence'),
                  harvestWindow: String(values.harvestWindow || ''),
                  notes: String(values.notes || 'Saved via Automated Schema Form.'),
                  createdAt: Date.now(),
                });
                setUseAutoCalendarForm(false);
              }}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <StandardInput type="text" value={calCrop} onChange={(e) => setCalCrop(e.target.value)} placeholder="Crop" className="text-xs" />
            <StandardSelect aria-label="Crop season" value={calSeason} onChange={(e) => setCalSeason(e.target.value as 'BELG' | 'MEHER')}>
              <option value="MEHER">MEHER</option>
              <option value="BELG">BELG</option>
            </StandardSelect>
            <StandardSelect aria-label="Zone" value={calZone} onChange={(e) => setCalZone(e.target.value)}>
              {state.locations.filter((l) => l.level === 'ZONE').map((z) => (
                <option key={z.id} value={z.id}>{z.name}</option>
              ))}
            </StandardSelect>
            <StandardInput type="text" value={calSowing} onChange={(e) => setCalSowing(e.target.value)} placeholder="Sowing window" className="text-xs" />
            <Button
              type="button"
              variant="primary"
              onClick={() =>
                onAddCalendarPlan({
                  id: `cal-${Date.now()}`,
                  crop: calCrop,
                  zoneId: calZone,
                  season: calSeason,
                  sowingWindow: calSowing,
                  weedingWindow: '4–6 weeks post emergence',
                  harvestWindow: calHarvest,
                  notes: 'Saved locally offline.',
                  createdAt: Date.now(),
                })
              }
            >
              Add Calendar Window
            </Button>
          </div>
          )}
          <div className="divide-y divide-slate-100 text-xs">
            {state.cropCalendarPlans.map((c) => {
              const linkedTask = c.linkedTaskId
                ? state.tasks.find((t) => t.id === c.linkedTaskId)
                : undefined;
              return (
                <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#0F2942]">{c.crop}</strong> · {c.season} ·{' '}
                    {state.locations.find((l) => l.id === c.zoneId)?.name || c.zoneId}
                    <div className="text-slate-500 mt-0.5">{c.notes}</div>
                    {linkedTask && (
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#15803D]">
                        <span>Central Task: {linkedTask.title}</span>
                        <StatusBadge status={linkedTask.status} size="sm" />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="font-mono text-slate-700">
                      Sow: {c.sowingWindow} · Harvest: {c.harvestWindow}
                    </div>
                    {onNavigate && linkedTask && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onNavigate('tasks')}
                      >
                        Open Central Task
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F2942]">
                  Central Workplan &amp; Seasonal Task Projection (Single Authoritative Store)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Projected directly from central Planning workplans and Work Queue tasks — no duplicate crop task repository is stored.
                </p>
              </div>
              {onNavigate && (
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => onNavigate('planning', 'weekly_daily')}>
                    Weekly &amp; Monthly Plans
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => onNavigate('tasks')}>
                    Work Queue
                  </Button>
                </div>
              )}
            </div>
            {(() => {
              const projectedTasks = state.tasks.filter(
                (t) =>
                  t.activityCategory === 'Crop Calendar' ||
                  t.module === 'M02' ||
                  t.module === 'M03' ||
                  t.module === 'M10'
              );
              const projectedWeekly = state.weeklyPlans.filter(
                (w) => w.module === 'M02' || w.module === 'M03' || w.module === 'M10'
              );
              return (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                  {projectedTasks.slice(0, 6).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F2942] truncate">{t.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {t.module} · Due <span className="font-mono">{t.dueDate}</span> · {t.horizon}
                        </div>
                      </div>
                      <StatusBadge status={t.status} size="sm" />
                    </div>
                  ))}
                  {projectedWeekly.slice(0, 4).map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F2942] truncate">{w.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {w.planCode} · {w.weekStartDate} → {w.weekEndDate}
                        </div>
                      </div>
                      <StatusBadge status={w.status} size="sm" />
                    </div>
                  ))}
                  {projectedTasks.length === 0 && projectedWeekly.length === 0 && (
                    <div className="text-[11px] text-slate-500 sm:col-span-2">
                      Add a Crop Calendar window above to automatically create and project its central Work Queue task.
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </Card>
      )}

      {tab === 'converter' && (
        <Card padding="lg" className="space-y-4">
          <h2 className="text-base font-bold text-[#0F2942]">Ethiopian Agricultural Unit Converter</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StandardInput
              aria-label="Conversion input value"
              type="number"
              value={convVal}
              onChange={(e) => setConvVal(Number(e.target.value))}
              className="font-mono text-sm tabular-nums"
            />
            <StandardSelect
              aria-label="Conversion type"
              value={convType}
              onChange={(e) => setConvType(e.target.value as typeof convType)}
            >
              <option value="HA_TO_TIMAD">Hectares → Ethiopian Timad (Qadaa)</option>
              <option value="QUINTAL_TO_KG">Quintals → Kilograms (kg)</option>
              <option value="M3_TO_LITER">Cubic Meters (m³) → Liters</option>
              <option value="C_TO_F">Celsius (°C) → Fahrenheit (°F)</option>
            </StandardSelect>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-2 font-mono text-sm font-bold tabular-nums text-[#15803D] flex items-center">
              = {convResult}
            </div>
          </div>
        </Card>
      )}

      {tab === 'weather' && (
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0F2942]">Offline Cached Agro-Weather Advisories</h2>
            <div className="flex flex-wrap items-center gap-2">
              {onNavigate && (
                <UniversalTableQuickTrigger
                  tableName="weather_cache"
                  label="Weather Table"
                  compact
                  onOpenTableCentre={(tbl) => onNavigate('tables', tbl)}
                />
              )}
              {getFormSchema('form-weather-cache') && activeActor && (
                <Button
                  type="button"
                  variant={useAutoWeatherForm ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setUseAutoWeatherForm((v) => !v)}
                >
                  {useAutoWeatherForm ? 'Quick Input' : 'Automated Form'}
                </Button>
              )}
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <ShieldCheck className="h-4 w-4 text-[#15803D]" aria-hidden="true" /> Local Offline Archive (No external API call)
              </span>
            </div>
          </div>
          {useAutoWeatherForm && getFormSchema('form-weather-cache') && activeActor ? (
            <AutomatedFormGenerator
              schema={getFormSchema('form-weather-cache')!}
              state={state}
              currentUser={activeActor}
              onCancel={() => setUseAutoWeatherForm(false)}
              onSubmit={async (values) => {
                const zId = String(values.locationId || 'loc-zn-east-shewa');
                onSaveWeatherEntry({
                  locationId: zId,
                  locationName: state.locations.find((l) => l.id === zId)?.name || zId,
                  season: (values.season as WeatherCacheEntry['season']) || 'MEHER',
                  temperatureC: Number(values.temperatureC || 22),
                  rainfallMm7d: Number(values.rainfallMm7d || 0),
                  humidityPct: Number(values.humidityPct || 55),
                  advisory: String(values.advisory || ''),
                  source: 'LOCAL_MANUAL_LOG',
                  updatedAt: Date.now(),
                });
                setUseAutoWeatherForm(false);
              }}
            />
          ) : (
            <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <StandardSelect aria-label="Weather observation zone" value={wZone} onChange={(e) => setWZone(e.target.value)}>
              {state.locations.filter((l) => l.level === 'ZONE').map((z) => (
                <option key={z.id} value={z.id}>{z.name}</option>
              ))}
            </StandardSelect>
            <StandardInput aria-label="Temperature Celsius" type="number" value={wTemp} onChange={(e) => setWTemp(Number(e.target.value))} placeholder="Temp °C" className="font-mono text-xs tabular-nums" />
            <StandardInput aria-label="7-day rainfall mm" type="number" value={wRain} onChange={(e) => setWRain(Number(e.target.value))} placeholder="7d Rain (mm)" className="font-mono text-xs tabular-nums" />
            <Button
              type="button"
              variant="primary"
              onClick={() =>
                onSaveWeatherEntry({
                  locationId: wZone,
                  locationName: state.locations.find((l) => l.id === wZone)?.name || wZone,
                  season: 'MEHER',
                  temperatureC: wTemp,
                  rainfallMm7d: wRain,
                  humidityPct: 55,
                  advisory: wAdvisory,
                  source: 'LOCAL_MANUAL_LOG',
                  updatedAt: Date.now(),
                })
              }
            >
              Log Field Observation
            </Button>
          </div>
          <StandardInput
            type="text"
            value={wAdvisory}
            onChange={(e) => setWAdvisory(e.target.value)}
            placeholder="Agro-meteorological field advisory..."
            className="text-xs"
          />
            </>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {state.weatherCache.map((w) => (
              <Card key={w.locationId} padding="sm" subtle>
                <div className="font-bold text-[#0F2942] text-xs">{w.locationName}</div>
                <div className="mt-1 font-mono text-xs tabular-nums text-slate-700">
                  {w.temperatureC}°C · {w.rainfallMm7d} mm (7d) · {w.humidityPct}% RH
                </div>
                <p className="mt-2 text-xs text-slate-600">{w.advisory}</p>
                <div className="mt-2 text-[10px] text-slate-500">
                  {w.source} · {new Date(w.updatedAt).toLocaleDateString()}
                </div>
              </Card>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
