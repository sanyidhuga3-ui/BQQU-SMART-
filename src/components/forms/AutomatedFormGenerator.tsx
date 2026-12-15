import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, History, MapPin, RotateCcw, Save, Send, Sparkles } from 'lucide-react';
import type { CentralAppState, SaveOperationResult, UserAccount } from '../../types/bqqu';
import type { FormFieldConfig, FormSchemaDefinition, FormTemplatePreset } from '../../types/tableAndForm';
import {
  buildInitialFormValues,
  evaluateFieldCondition,
  validateFormValues,
} from '../../lib/formRegistry';
import { canReadConfidential } from '../../lib/permissions';
import { APPROVED_DEPARTMENTS_18 } from '../../data/approvedBaseline/referenceRegisters';
import { CascadingLocationSelector } from '../CascadingLocationSelector';
import {
  Button,
  ConfirmDialog,
  FormField,
  FormSection,
  InlineAlert,
  StandardInput,
  StandardSelect,
  StandardTextarea,
} from '../ui';

export type AutomatedFormSubmitResult =
  | SaveOperationResult
  | { ok: boolean; error?: string }
  | void;

export interface AutomatedFormGeneratorProps {
  schema: FormSchemaDefinition;
  state: CentralAppState;
  currentUser: UserAccount;
  initialValues?: Record<string, unknown>;
  editingId?: string;
  mode?: 'create' | 'edit';
  compact?: boolean;
  onCancel?: () => void;
  onSubmit?: (
    values: Record<string, unknown>,
    submitMode: 'DRAFT' | 'SUBMIT'
  ) => Promise<AutomatedFormSubmitResult> | AutomatedFormSubmitResult;
  onSubmitValues?: (
    values: Record<string, unknown>,
    submitMode: 'DRAFT' | 'SUBMIT'
  ) => Promise<AutomatedFormSubmitResult> | AutomatedFormSubmitResult;
}

function getRelatedOptions(
  relatedEntityKey: FormFieldConfig['relatedEntityKey'],
  state: CentralAppState
): Array<{ value: string; label: string }> {
  switch (relatedEntityKey) {
    case 'LOCATIONS':
      return state.locations.slice(0, 400).map((l) => ({
        value: l.id,
        label: `${l.name} (${l.level} · ${l.code})`,
      }));
    case 'USERS':
      return state.users.map((u) => ({
        value: u.id,
        label: `${u.name} (${u.roleCode})`,
      }));
    case 'FARMERS_M01':
      return state.records
        .filter((r) => r.module === 'M01' && String(r.status) !== 'ARCHIVED')
        .map((r) => ({
          value: r.id,
          label: `${r.referenceCode} · ${r.title}`,
        }));
    case 'SCHEMES_M05':
      return state.records
        .filter((r) => r.module === 'M05' && String(r.status) !== 'ARCHIVED')
        .map((r) => ({
          value: r.id,
          label: `${r.referenceCode} · ${r.title}`,
        }));
    case 'STRATEGIC_PLANS':
      return state.strategicPlans.map((p) => ({
        value: p.id,
        label: `${p.planCode} · ${p.title}`,
      }));
    case 'ANNUAL_PLANS':
      return state.annualPlans.map((p) => ({
        value: p.id,
        label: `${p.planCode} · ${p.title}`,
      }));
    case 'QUARTERLY_PLANS':
      return state.quarterlyPlans.map((p) => ({
        value: p.id,
        label: `${p.planCode} · ${p.title}`,
      }));
    case 'MONTHLY_PLANS':
      return state.monthlyPlans.map((p) => ({
        value: p.id,
        label: `${p.planCode} · ${p.title}`,
      }));
    case 'REPORTING_PERIODS':
      return state.reportingPeriods.map((p) => ({
        value: p.periodCode,
        label: `${p.periodCode} · ${p.label}`,
      }));
    case 'DEPARTMENTS':
      return APPROVED_DEPARTMENTS_18.map((d) => ({
        value: d.code,
        label: `${d.code} · ${d.name}`,
      }));
    case 'REPORT_TEMPLATES':
      return (state.reportTemplates || []).map((t) => ({
        value: t.id,
        label: `${t.templateCode} · ${t.name}`,
      }));
    case 'O4_TEMPLATES':
      return (state.o4Templates || []).map((t) => ({
        value: t.id,
        label: `${t.templateCode} · ${t.name}`,
      }));
    case 'CORE_RECORDS':
      return state.records
        .filter((r) => String(r.status) !== 'ARCHIVED')
        .slice(0, 200)
        .map((r) => ({
          value: r.id,
          label: `${r.referenceCode} (${r.module}) · ${r.title}`,
        }));
    case 'DOCUMENTS':
      return state.documents.slice(0, 200).map((d) => ({
        value: d.id,
        label: `${d.docCode} · ${d.title}`,
      }));
    default:
      return [];
  }
}

export const AutomatedFormGenerator: React.FC<AutomatedFormGeneratorProps> = ({
  schema,
  state,
  currentUser,
  initialValues,
  editingId,
  mode,
  compact = false,
  onCancel,
  onSubmit,
  onSubmitValues,
}) => {
  const effectiveMode: 'create' | 'edit' = mode || (editingId ? 'edit' : 'create');

  const computedInitial = useMemo(
    () => buildInitialFormValues(schema, initialValues),
    [schema, initialValues]
  );

  const [values, setValues] = useState<Record<string, unknown>>(computedInitial);
  const [dirty, setDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [formWarnings, setFormWarnings] = useState<string[]>([]);
  const [submitFeedback, setSubmitFeedback] = useState<{
    tone: 'success' | 'danger' | 'info';
    text: string;
  } | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [selectSearchMap, setSelectSearchMap] = useState<Record<string, string>>({});
  const [showRevisionHistory, setShowRevisionHistory] = useState(false);
  const [recoverableDraft, setRecoverableDraft] = useState<{
    values: Record<string, unknown>;
    savedAt: number;
  } | null>(null);

  // Never persist confidential M15 or HR PII form drafts to unencrypted localStorage
  const isDraftAutosaveAllowed = schema.confidentiality === 'PUBLIC_INTERNAL';
  const draftStorageKey = `BQQU_FORM_DRAFT:${currentUser.id}:${schema.id}:${editingId || 'new'}`;

  const clearLocalDraft = () => {
    if (!isDraftAutosaveAllowed || typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore storage quota/unavailable errors cleanly
    }
    setRecoverableDraft(null);
  };

  useEffect(() => {
    setValues(computedInitial);
    setDirty(false);
    setFieldErrors({});
    setFormErrors([]);
    setFormWarnings([]);
    setSubmitFeedback(null);
    setSelectSearchMap({});
    setRecoverableDraft(null);
    if (isDraftAutosaveAllowed && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(draftStorageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            values?: Record<string, unknown>;
            savedAt?: number;
          };
          if (parsed?.values && typeof parsed.values === 'object') {
            setRecoverableDraft({
              values: parsed.values,
              savedAt: Number(parsed.savedAt || Date.now()),
            });
          }
        }
      } catch {
        // Ignore corrupted draft payload
      }
    }
  }, [computedInitial, draftStorageKey, isDraftAutosaveAllowed]);

  useEffect(() => {
    if (!dirty || !isDraftAutosaveAllowed || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ values, savedAt: Date.now() })
      );
    } catch {
      // Ignore quota exceeded
    }
  }, [dirty, values, draftStorageKey, isDraftAutosaveAllowed]);

  const roleAuthorized = useMemo(() => {
    if (!schema.requiredRoles || schema.requiredRoles.length === 0) return true;
    return schema.requiredRoles.includes(currentUser.roleCode);
  }, [schema.requiredRoles, currentUser.roleCode]);

  const canAccessSchemaTier = useMemo(
    () => canReadConfidential(currentUser, schema.confidentiality),
    [currentUser, schema.confidentiality]
  );

  const setFieldValue = (name: string, nextVal: unknown) => {
    setValues((prev) => ({ ...prev, [name]: nextVal }));
    setDirty(true);
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const copy = { ...prev };
      delete copy[name];
      return copy;
    });
  };

  const applyTemplate = (tpl: FormTemplatePreset) => {
    setValues((prev) => ({ ...prev, ...tpl.values }));
    setDirty(true);
    setSubmitFeedback({
      tone: 'info',
      text: `Template "${tpl.label}" applied. Review fields before saving.`,
    });
  };

  const handleReset = () => {
    setValues(computedInitial);
    setDirty(false);
    setFieldErrors({});
    setFormErrors([]);
    setFormWarnings([]);
    setSubmitFeedback(null);
    clearLocalDraft();
  };

  const handleRequestCancel = () => {
    if (!onCancel) return;
    if (dirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    clearLocalDraft();
    onCancel();
  };

  const handleAction = async (submitMode: 'DRAFT' | 'SUBMIT') => {
    if (submitting) return;
    if (!roleAuthorized || !canAccessSchemaTier) {
      setFormErrors([
        `Role ${currentUser.roleCode} is not authorized to submit ${schema.title}.`,
      ]);
      return;
    }

    const validation = validateFormValues(schema, values, state, submitMode, editingId);
    setFieldErrors(validation.fieldErrors);
    setFormErrors(validation.errors);
    setFormWarnings(validation.warnings);

    if (!validation.valid) {
      setSubmitFeedback({
        tone: 'danger',
        text: `Please fix ${validation.errors.length} validation error(s) before ${
          submitMode === 'DRAFT' ? 'saving draft' : 'submitting'
        }.`,
      });
      return;
    }

    const handler = onSubmitValues || onSubmit;
    if (!handler) return;

    setSubmitting(true);
    setSubmitFeedback(null);
    try {
      const normalizedValues: Record<string, unknown> = { ...values };
      for (const field of schema.fields) {
        if (
          field.type === 'number' ||
          field.type === 'decimal' ||
          field.type === 'currency' ||
          field.type === 'percentage'
        ) {
          const raw = normalizedValues[field.name];
          if (raw !== '' && raw !== null && raw !== undefined) {
            const num = Number(raw);
            if (!Number.isNaN(num)) normalizedValues[field.name] = num;
          }
        }
      }

      const result = await handler(normalizedValues, submitMode);
      if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
        setSubmitFeedback({
          tone: 'danger',
          text: result.error || 'Operation was rejected by validation or persistence service.',
        });
        return;
      }

      setDirty(false);
      clearLocalDraft();
      setSubmitFeedback({
        tone: 'success',
        text:
          submitMode === 'DRAFT'
            ? `Draft saved cleanly (${schema.title}).`
            : `Record saved & validated cleanly (${schema.title}).`,
      });
    } catch (err) {
      setSubmitFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Unexpected form submission error.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const editAuditHistory = useMemo(() => {
    if (effectiveMode !== 'edit' || !editingId || !canAccessSchemaTier) return [];
    return state.auditLog
      .filter(
        (entry) =>
          entry.entityId === editingId &&
          canReadConfidential(currentUser, entry.confidentiality)
      )
      .slice(0, 12);
  }, [effectiveMode, editingId, canAccessSchemaTier, state.auditLog, currentUser]);

  const sectionsToRender = useMemo(() => {
    if (schema.sections && schema.sections.length > 0) return schema.sections;
    return [
      {
        id: 'default',
        title: schema.title,
        description: schema.subtitle,
        columns: 2 as const,
      },
    ];
  }, [schema]);

  const captureGps = (fieldName: string) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setSubmitFeedback({
        tone: 'info',
        text: 'Device geolocation API unavailable in this environment; enter decimal coordinates manually.',
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setValues((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          gpsAccuracyM: Math.round(pos.coords.accuracy || 10),
          [fieldName]: `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
        }));
        setDirty(true);
        setSubmitFeedback({
          tone: 'success',
          text: `Captured GPS fix (±${Math.round(pos.coords.accuracy || 10)}m).`,
        });
      },
      (err) => {
        setSubmitFeedback({
          tone: 'danger',
          text: `GPS capture failed: ${err.message}`,
        });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const renderFieldControl = (field: FormFieldConfig) => {
    const val = values[field.name];
    const hasError = Boolean(fieldErrors[field.name]);
    const isDisabled =
      submitting || (effectiveMode === 'edit' && Boolean(field.disabledOnEdit));
    const isReadOnly = Boolean(field.readOnly);
    const strVal = val === null || val === undefined ? '' : String(val);

    if (field.type === 'cascading_location') {
      return (
        <CascadingLocationSelector
          locations={state.locations}
          value={strVal || 'loc-oromia'}
          compact={compact}
          onChange={(sel) => setFieldValue(field.name, sel.effectiveLocationId)}
        />
      );
    }

    if (field.type === 'related_record') {
      const opts = getRelatedOptions(field.relatedEntityKey, state);
      const q = (selectSearchMap[field.name] || '').trim().toLowerCase();
      const filteredOpts =
        opts.length > 15 && q
          ? opts.filter(
              (o) =>
                o.value === strVal ||
                o.label.toLowerCase().includes(q) ||
                o.value.toLowerCase().includes(q)
            )
          : opts;
      return (
        <div className="space-y-1.5">
          {opts.length > 15 && (
            <StandardInput
              type="search"
              aria-label={`Filter ${field.label} options`}
              value={selectSearchMap[field.name] || ''}
              placeholder={`Filter ${opts.length} ${field.label} options…`}
              onChange={(e) =>
                setSelectSearchMap((prev) => ({ ...prev, [field.name]: e.target.value }))
              }
              className="!py-1.5 !text-[11px]"
            />
          )}
          <StandardSelect
            id={`field-${field.name}`}
            value={strVal}
            hasError={hasError}
            disabled={isDisabled || isReadOnly}
            onChange={(e) => setFieldValue(field.name, e.target.value)}
          >
            <option value="">— Select {field.label} —</option>
            {filteredOpts.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </StandardSelect>
        </div>
      );
    }

    if (field.type === 'select') {
      const opts = field.options || [];
      const q = (selectSearchMap[field.name] || '').trim().toLowerCase();
      const filteredOpts =
        opts.length > 15 && q
          ? opts.filter(
              (o) =>
                o.value === strVal ||
                o.label.toLowerCase().includes(q) ||
                o.value.toLowerCase().includes(q)
            )
          : opts;
      return (
        <div className="space-y-1.5">
          {opts.length > 15 && (
            <StandardInput
              type="search"
              aria-label={`Filter ${field.label} options`}
              value={selectSearchMap[field.name] || ''}
              placeholder={`Filter ${opts.length} options…`}
              onChange={(e) =>
                setSelectSearchMap((prev) => ({ ...prev, [field.name]: e.target.value }))
              }
              className="!py-1.5 !text-[11px]"
            />
          )}
          <StandardSelect
            id={`field-${field.name}`}
            value={strVal}
            hasError={hasError}
            disabled={isDisabled || isReadOnly}
            onChange={(e) => setFieldValue(field.name, e.target.value)}
          >
            {!field.required && <option value="">— Select —</option>}
            {filteredOpts.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </StandardSelect>
        </div>
      );
    }

    if (field.type === 'radio') {
      const opts = field.options || [];
      return (
        <div className="flex flex-wrap gap-3 pt-1">
          {opts.map((opt) => (
            <label
              key={opt.value}
              className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
            >
              <input
                type="radio"
                name={`radio-${field.name}`}
                value={opt.value}
                checked={strVal === opt.value}
                disabled={isDisabled || isReadOnly || opt.disabled}
                onChange={() => setFieldValue(field.name, opt.value)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      );
    }

    if (field.type === 'checkbox') {
      return (
        <label className="inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 cursor-pointer">
          <input
            id={`field-${field.name}`}
            type="checkbox"
            checked={Boolean(val)}
            disabled={isDisabled || isReadOnly}
            onChange={(e) => setFieldValue(field.name, e.target.checked)}
          />
          <span>{field.placeholder || 'Enabled'}</span>
        </label>
      );
    }

    if (field.type === 'multiselect') {
      const selected = Array.isArray(val) ? val.map(String) : [];
      const opts = field.options || [];
      return (
        <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
          {opts.map((opt) => {
            const active = selected.includes(opt.value);
            return (
              <label
                key={opt.value}
                className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={active}
                  disabled={isDisabled || isReadOnly}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...selected, opt.value]
                      : selected.filter((x) => x !== opt.value);
                    setFieldValue(field.name, next);
                  }}
                />
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
      );
    }

    if (field.type === 'string_list') {
      const listVal = Array.isArray(val) ? val.join(', ') : strVal;
      return (
        <StandardInput
          id={`field-${field.name}`}
          type="text"
          value={listVal}
          hasError={hasError}
          disabled={isDisabled}
          readOnly={isReadOnly}
          placeholder={field.placeholder || 'Comma-separated items'}
          onChange={(e) =>
            setFieldValue(
              field.name,
              e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            )
          }
        />
      );
    }

    if (field.type === 'textarea') {
      return (
        <StandardTextarea
          id={`field-${field.name}`}
          rows={compact ? 2 : 3}
          value={strVal}
          hasError={hasError}
          disabled={isDisabled}
          readOnly={isReadOnly}
          placeholder={field.placeholder}
          onChange={(e) => setFieldValue(field.name, e.target.value)}
        />
      );
    }

    if (field.type === 'gps') {
      const lat = values.latitude ?? '';
      const lng = values.longitude ?? '';
      const acc = values.gpsAccuracyM ?? '';
      return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <StandardInput
            type="number"
            step="0.000001"
            placeholder="Latitude (e.g. 8.752)"
            value={String(lat)}
            disabled={isDisabled}
            onChange={(e) =>
              setFieldValue(
                'latitude',
                e.target.value === '' ? undefined : Number(e.target.value)
              )
            }
          />
          <StandardInput
            type="number"
            step="0.000001"
            placeholder="Longitude (e.g. 38.978)"
            value={String(lng)}
            disabled={isDisabled}
            onChange={(e) =>
              setFieldValue(
                'longitude',
                e.target.value === '' ? undefined : Number(e.target.value)
              )
            }
          />
          <StandardInput
            type="number"
            step="1"
            placeholder="Accuracy (m)"
            value={String(acc)}
            disabled={isDisabled}
            onChange={(e) =>
              setFieldValue(
                'gpsAccuracyM',
                e.target.value === '' ? undefined : Number(e.target.value)
              )
            }
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={<MapPin className="h-3.5 w-3.5 text-[#15803D]" />}
            disabled={isDisabled}
            onClick={() => captureGps(field.name)}
          >
            Capture GPS
          </Button>
        </div>
      );
    }

    const inputType =
      field.type === 'date'
        ? 'date'
        : field.type === 'datetime'
          ? 'datetime-local'
          : field.type === 'number' ||
              field.type === 'decimal' ||
              field.type === 'currency' ||
              field.type === 'percentage'
            ? 'number'
            : 'text';

    const stepVal =
      field.step !== undefined
        ? field.step
        : field.type === 'decimal' || field.type === 'currency'
          ? '0.01'
          : field.type === 'percentage'
            ? '0.1'
            : undefined;

    return (
      <div className="relative flex items-center">
        <StandardInput
          id={`field-${field.name}`}
          type={inputType}
          value={strVal}
          min={field.min}
          max={field.max}
          step={stepVal}
          minLength={field.minLength}
          maxLength={field.maxLength}
          hasError={hasError}
          disabled={isDisabled}
          readOnly={isReadOnly || field.type === 'readonly' || field.type === 'computed'}
          placeholder={field.placeholder}
          className={`${field.monospace ? 'font-mono' : ''} ${
            field.unitSuffix ? 'pr-14' : ''
          }`}
          onChange={(e) => setFieldValue(field.name, e.target.value)}
        />
        {field.unitSuffix && (
          <span className="pointer-events-none absolute right-3 text-[11px] font-semibold text-slate-500">
            {field.unitSuffix}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {!compact && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#15803D]">
              {schema.applicationArea}
              {schema.parentModule ? ` · ${schema.parentModule}` : ''}
            </div>
            <h3 className="text-sm font-bold text-[#0F2942]">{schema.title}</h3>
            <p className="text-xs text-slate-600">{schema.subtitle}</p>
          </div>
          <span className="rounded bg-slate-200/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
            Entity: {schema.tableName}
          </span>
        </div>
      )}

      {(!roleAuthorized || !canAccessSchemaTier) && (
        <InlineAlert tone="danger" title="Authorization Restriction">
          Role {currentUser.roleCode} lacks clearance for {schema.confidentiality} / {schema.title}.
        </InlineAlert>
      )}

      {!isDraftAutosaveAllowed && roleAuthorized && canAccessSchemaTier && (
        <InlineAlert tone="info" title="Confidentiality Guard Active">
          Form edits for {schema.confidentiality} remain strictly in volatile memory until saved cleanly.
        </InlineAlert>
      )}

      {recoverableDraft && (
        <InlineAlert
          tone="warning"
          title="Unsaved Local Draft Found"
          action={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => {
                  setValues((prev) => ({ ...prev, ...recoverableDraft.values }));
                  setDirty(true);
                  setRecoverableDraft(null);
                  setSubmitFeedback({
                    tone: 'info',
                    text: 'Restored unsaved local draft from previous session.',
                  });
                }}
              >
                Restore Draft
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={clearLocalDraft}>
                Discard
              </Button>
            </div>
          }
        >
          Auto-saved locally at {new Date(recoverableDraft.savedAt).toLocaleString()}.
        </InlineAlert>
      )}

      {schema.templates && schema.templates.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Preset Templates:
          </span>
          {schema.templates.map((tpl) => (
            <Button
              key={tpl.id}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => applyTemplate(tpl)}
              title={tpl.description}
            >
              {tpl.label}
            </Button>
          ))}
        </div>
      )}

      {formErrors.length > 0 && (
        <InlineAlert
          tone="danger"
          title={`Validation Blocked (${formErrors.length} error${formErrors.length > 1 ? 's' : ''})`}
        >
          {formErrors.join(' ')}
        </InlineAlert>
      )}

      {formWarnings.length > 0 && (
        <InlineAlert tone="warning" title="Advisory Warning">
          {formWarnings.join(' ')}
        </InlineAlert>
      )}

      {submitFeedback && (
        <InlineAlert
          tone={submitFeedback.tone}
          title={
            submitFeedback.tone === 'success'
              ? 'Form Action Complete'
              : submitFeedback.tone === 'danger'
                ? 'Submission Blocked'
                : 'Template Applied'
          }
        >
          {submitFeedback.text}
        </InlineAlert>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAction('SUBMIT');
        }}
        className="space-y-4"
        noValidate
      >
        {sectionsToRender.map((sec, idx) => {
          const sectionFields = schema.fields.filter((f) => {
            const matchesSection = f.section
              ? f.section === sec.id
              : idx === 0;
            if (!matchesSection) return false;
            if (!evaluateFieldCondition(f.visibleWhen, values)) return false;
            if (f.allowedRoles && !f.allowedRoles.includes(currentUser.roleCode)) return false;
            if (f.confidential && !canAccessSchemaTier) return false;
            return true;
          });

          if (sectionFields.length === 0) return null;

          const gridCols =
            sec.columns === 1
              ? 'grid-cols-1'
              : sec.columns === 3
                ? 'grid-cols-1 sm:grid-cols-3'
                : sec.columns === 4
                  ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                  : 'grid-cols-1 sm:grid-cols-2';

          return (
            <FormSection key={sec.id} title={sec.title} description={sec.description}>
              <div className={`grid ${gridCols} gap-3`}>
                {sectionFields.map((field) => {
                  const spanCls =
                    field.colSpan === 2
                      ? 'sm:col-span-2'
                      : field.colSpan === 3
                        ? 'sm:col-span-3'
                        : field.colSpan === 4
                          ? 'sm:col-span-4'
                          : '';
                  return (
                    <FormField
                      key={field.name}
                      label={field.label}
                      htmlFor={`field-${field.name}`}
                      required={field.required}
                      helperText={field.helperText}
                      error={fieldErrors[field.name]}
                      className={spanCls}
                    >
                      {renderFieldControl(field)}
                    </FormField>
                  );
                })}
              </div>
            </FormSection>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <div className="flex items-center gap-2">
            {onCancel && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRequestCancel}
                disabled={submitting}
              >
                Cancel
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={handleReset}
              disabled={submitting || !dirty}
            >
              Reset
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {schema.supportsDraft && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<Save className="h-3.5 w-3.5" />}
                loading={submitting}
                disabled={!roleAuthorized || !canAccessSchemaTier}
                onClick={() => void handleAction('DRAFT')}
              >
                {schema.draftLabel || 'Save Draft'}
              </Button>
            )}
            {schema.supportsSubmit && (
              <Button
                type="submit"
                variant="primary"
                size="sm"
                icon={
                  effectiveMode === 'edit' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )
                }
                loading={submitting}
                disabled={!roleAuthorized || !canAccessSchemaTier}
              >
                {schema.submitLabel || (effectiveMode === 'edit' ? 'Save Changes' : 'Submit Record')}
              </Button>
            )}
          </div>
        </div>
      </form>

      {editAuditHistory.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#0F2942]">
              <History className="h-3.5 w-3.5 text-[#15803D]" />
              Record Revision History ({editAuditHistory.length})
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowRevisionHistory((v) => !v)}
            >
              {showRevisionHistory ? 'Hide' : 'View Revisions'}
            </Button>
          </div>
          {showRevisionHistory && (
            <div className="divide-y divide-slate-200 border-t border-slate-200 pt-2">
              {editAuditHistory.map((aud) => (
                <div key={aud.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[#0F2942]">{aud.action}</span> ·{' '}
                    <span className="text-slate-700">{aud.summary}</span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-500 shrink-0">
                    {aud.userName} ({aud.roleCode}) · {new Date(aud.timestamp).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmDiscardOpen}
        onClose={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setDirty(false);
          clearLocalDraft();
          onCancel?.();
        }}
        title="Discard Unsaved Form Changes?"
        message="You have unsaved edits in this automated form. Leaving now will discard uncommitted entries."
        confirmLabel="Discard Changes"
        destructive
      />
    </div>
  );
};
