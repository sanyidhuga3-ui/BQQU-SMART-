# Automated Data-Entry Form & Field Registry (`FORM_AND_FIELD_REGISTRY.md`)

**Engine Implementation:**
- Schema Registry & Validation Engine: `src/lib/formRegistry.ts`
- Metadata-Driven Renderer: `src/components/forms/AutomatedFormGenerator.tsx`
- Types & Validation Contracts: `src/types/tableAndForm.ts`

## Architectural Features
1. **Complete Application Coverage (`FORM_REGISTRY` — 36+ Canonical Schemas + Dynamic Table Form Generation):**
   - **Operational Modules (M01–M15):** `form-m01` .. `form-m15`, including `M01–M03` (PM1), `M05–M07` (PM2), `M08–M09` (PM3), `M04` Stock Movement, `M10`–`M13`, `M14` Indicator (`form-m14-indicator` & alias `form-m14-kpi`), and strictly isolated `M15` (`CONFIDENTIAL_M15`).
   - **Planning & Monitoring:** `form-strategic-plan`, `form-annual-plan`, `form-quarterly-plan`, `form-monthly-plan`, `form-weekly-plan`, `form-monitoring-record`, `form-budget-allocation`, `form-corrective-action`, `form-task`.
   - **HR, Locations, Documents & Reporting:** `form-hr-staff` (`CONFIDENTIAL_HR`), `form-location-unit`, `form-document`, `form-reporting-period`, `form-report`, `form-o4-report`, `form-standardized-report`.
   - **Governance & Ag Tools:** `form-user-account`, `form-organization-config`, `form-workflow-delegation`, `form-crop-calendar`, `form-weather-cache`.
   - **Dynamic Table Records:** `buildFormSchemaFromTableDefinition(tableDef)` automatically builds validated Create/Edit forms for any core or user-created table in the Universal Table Management Centre.

2. **Supported Control Types (`FormFieldType`):**
   `text`, `textarea`, `number`, `decimal`, `percentage`, `currency`, `date`, `datetime`, `select`, `multiselect`, `checkbox`, `radio`, `cascading_location`, `related_record`, `attachment`, `gps`, `computed`, `string_list`, `readonly`.

3. **Three-Level Validation (`validateFormValues`):**
   - **Level 1 (Field):** Requiredness, min/max numeric range, string length bounds, regex pattern checks (e.g., Ethiopian `+251` mobile format, institutional email).
   - **Level 2 (Cross-Field & Domain):** Year ordering (`StrategicPlan`), start/end date order (`AnnualPlan`, `WeeklyPlan`, `ReportingPeriod`, `WorkflowDelegation`), self-delegation guard (`fromUserId !== toUserId`), and variance/over-expenditure warnings.
   - **Level 3 (Application State & Safety):** Delegates operational records to `validateOperationalRecord()`, enforcing M04 negative-stock prevention (`computeM04StockBalances`) and duplicate code/location warnings.

4. **UX & Safety Guarantees:**
   - Preset templates (`FormTemplatePreset`) for rapid field entry.
   - Conditional visibility (`evaluateFieldCondition` via `visibleWhen`).
   - Unsaved changes guard (`ConfirmDialog`) on cancel when dirty.
   - Submitting lock preventing duplicate clicks, Draft (`DRAFT`) vs Submit (`SUBMIT`), and confidential field hiding (`canReadConfidential`).
