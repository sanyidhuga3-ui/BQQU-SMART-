# Subsection Register (`SUBSECTION_REGISTER.md`)

| Item ID | Parent Screen | Subsection | Controls & Data Dependency | Status |
|---|---|---|---|---|
| SUB-01 | `home` | Masthead, Period Filter & Quick Actions | `state.preferences.activeReportingPeriodFilter`, `state.config` | Implemented |
| SUB-02 | `home` | KPI Strip, Module Grid & Oromia Mini Map | Real-time counts from `state.records`, `state.indicators`, `state.documents` | Implemented |
| SUB-03 | `home` | Work Queue, Pending Approvals, Alerts & Storage Health | `state.tasks`, `state.notifications`, `estimateStorageFootprintBytes` | Implemented |
| SUB-04 | `m01`–`m13`, `m15` (under PM1–PM3 & Standalone) | `register`, `create` (`AutomatedFormGenerator`), `ledger` (M04 stock balances), `UniversalTableQuickTrigger` | `filterReadableRecords`, `computeM04StockBalances`, `CameraScannerModal`, `FORM_REGISTRY`, `CORE_TABLE_SCHEMAS` | Implemented |
| SUB-05 | `m14` | `registry`, `geo`, `create` (`form-m14-indicator`), `UniversalTableQuickTrigger` | `evaluateM14IndicatorFormula`, `validateIndicatorRecord`, `AutomatedFormGenerator` | Implemented |
| SUB-06 | `agtools` | `calculator`, `calendar`, `converter`, `weather`, `UniversalTableQuickTrigger` | `state.cropCalendarPlans`, `state.weatherCache`, task generator, `AutomatedFormGenerator` | Implemented |
| SUB-07 | `documents` | `register`, `editor` (`form-document`), `preview`, `diff`, `distributions`, `UniversalTableQuickTrigger` | `IndexedDB` blobs, `QrCodePreview`, `cloneDocumentForDuplicate` | Implemented |
| SUB-08 | `planning` | `dashboard`, `strategic`, `annual`, `quarterly_monthly`, `weekly_daily` (List/Board/Calendar/Timeline), `monitoring_indicators`, `budget_corrective`, `approvals`, `AutomatedFormGenerator` modals & `UniversalTableQuickTrigger` | `reconcileQuarterlyToAnnual`, `allocateAnnualEqualSplit`, `computeImplementationProgress`, `computeIndicatorAchievement`, `canTransitionPlanStatus`, `canTransitionTask`, `FORM_REGISTRY` | Implemented |
| SUB-09 | `hr` | `overview`, `registry` (`form-hr-staff`), `UniversalTableQuickTrigger` | `ROLE_PERMISSION_MATRIX.canAccessHrPii`, `state.hrStaff` | Implemented |
| SUB-10 | `locations` | `map`, `hierarchy`, `quality`, `importer`, `form-location-unit`, `UniversalTableQuickTrigger` | `OromiaMapView`, `validateLocationHierarchy`, `parseAndPreviewGeoImport` | Implemented |
| SUB-11 | `reports` | `dashboard` (16 KPIs), `register`, `wizard` (10 steps), `periods`, `templates` (A–F), `o4_workspace`, `o4_builder`, `analytics_8`, `UniversalTableQuickTrigger` | `validateReportDraft`, `validateO4Template`, `populateAndRecalculateO4Fields`, `evaluateSafeO4Formula`, `exportExcelWorkbook`, `dispatchInstitutionalPrint` | Implemented |
| SUB-12 | `tables` (`TableManagementCentre`) | `registry_explorer`, `universal_data_explorer`, `schema_designer`, `add_column_wizard`, `rename_controls`, `create_table_wizard`, `change_history_rollback`, `csv_export` | `CORE_TABLE_SCHEMAS`, `tableManagementClientService`, `server/services/tableManagementService`, `AutomatedFormGenerator`, SQLite `v8` (`table_registry`, `column_registry`, `custom_table_records`, `table_schema_changes`) | Implemented |
