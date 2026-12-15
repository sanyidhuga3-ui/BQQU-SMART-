# Data Model Register (`DATA_MODEL_REGISTER.md`)

All domain entities are defined in `src/types/bqqu.ts` and `src/types/tableAndForm.ts`, persisted under `CentralAppState` (`schemaVersion: 6`, storage key `BQQU_SMART_STATE`, native bridge key `@bqqu_smart/state`) and SQLite schema `v8`:

| Item ID | Entity Interface | Primary Key | Key Relationships & Security Classification |
|---|---|---|---|
| DM-01 | `LocationUnit` | `id` (deterministic via `generateLocationId`) | `parentId`, `regionId`, `zoneId`, `woredaId`, `kebeleId`, `path[]`, `administrativeType`, `verificationStatus`, `coordinateQuality`, `sourceDataset`, `sourceVersion` |
| DM-02 | `GeoJSONFeatureCollection` | `properties.id` | Polygon / MultiPolygon boundaries bundled locally in `src/data/oromiaData.ts` |
| DM-03 | `OperationalRecord` | `id` | Covers M01–M13 & M15; enforces `confidentiality` (`CONFIDENTIAL_M15` for M15) & `coordinateSource` (`VERIFIED_GPS` vs `CENTROID_ESTIMATED`) |
| DM-04 | `TaskRecord` | `id` | `horizon` (`DAILY`/`WEEKLY`/`MONTHLY`/`QUARTERLY`), `module`, `locationId`, `assigneeUserId`, `parentPlanId`, `parentActivityId`, `completionPct`, `verificationStatus`, `status` |
| DM-05 | `HrStaffRecord` | `id` | `dutyLocationId`, `roleCode`, `confidentiality: 'CONFIDENTIAL_HR'` |
| DM-06 | `IndicatorRecord` | `id` | `formula`, `formulaLocked`, `baseline`, `target`, `actual`, `previousActual`, `evidenceRef` |
| DM-07 | `DocumentRecord` | `id` | `versions[]`, `attachments[]` (binary payload stored in IndexedDB `bqqu_smart_attachments_v1`), `confidentiality`, `qrPayload` |
| DM-08 | `DocumentDistributionRecord` | `id` | `docId`, `docConfidentiality`, `recipientNames[]`, `channel`, `dispatchedAt` |
| DM-09 | `AuditEntry` | `id` | Chronological log (`RECORD`/`DOCUMENT`/`PLAN`/`REPORT`/`TEMPLATE`/`O4_TEMPLATE`/`O4_REPORT`/`CORRECTIVE_ACTION`/`BUDGET`/`TABLE_SCHEMA`/`TABLE_RECORD`) with `confidentiality` redaction |
| DM-10 | `UserAccount`, `OrganizationConfig`, `LocalWorkspacePreferences`, `WeatherCacheEntry`, `CropCalendarPlan` | `id` / singleton | Governance, RBAC scope, agricultural offline tools |
| DM-11 | `StrategicPlan`, `AnnualPlan`, `QuarterlyPlan`, `MonthlyPlan`, `WeeklyPlan`, `PlannedActivity` | `id` | Multi-tier hierarchy (`planCode`, EFY + Gregorian labels, `allocationMethod`, 14-stage `status`, `approvals[]`, `revisions[]`) |
| DM-12 | `PerformanceIndicator`, `IndicatorTarget`, `IndicatorAchievement` | `id` | `directionOfImprovement` (`HIGHER_IS_BETTER` \| `LOWER_IS_BETTER` \| `TARGET_EXACT`), `linkedPlanId`, `status` |
| DM-13 | `MonitoringRecord` | `id` | `planId`, `plannedQty`, `actualQty`, `expenditureLedgerAvailable` (honesty flag), `verificationStatus` |
| DM-14 | `BudgetAllocation`, `ResourceAllocation` | `id` | `budgetCode`, `planId`, `allocatedAmountEtb`, `actualExpenditureEtb`, `expenditureRecorded`, `resources[]` |
| DM-15 | `CorrectiveAction` | `id` | `actionCode`, `linkedEntityType`, `linkedEntityId`, `rootCause`, `correctiveActionPlan`, `status` (`OPEN` → `CLOSED`) |
| DM-16 | `ReportingPeriod` | `id` | `periodCode`, `frequency`, `gregorianYear`, `ethiopianFiscalYear`, `allowIncompleteSubmission`, `status` |
| DM-17 | `ReportTemplate` & `Report` | `id` | Categories A–F (`TPL-E-M15` restricted), `dataSummarySnapshot`, `isIncompleteSubmission`, `submissions[]`, `reviews[]`, `approvals[]`, `attachments[]`, `auditEvents[]` |
| DM-18 | `O4Template` & `O4TemplateVersion` | `id` | 19 field types (`O4FieldType`), `officialReferenceStatus: 'AWAITING_OFFICIAL_SPECIFICATION'`, `awaitingOfficialConfirmation: true`, versioned sections |
| DM-19 | `O4Report` & `O4FieldValue` | `id` | Locks historical `o4TemplateVersion` + `frozenSectionsSnapshot`, tracks `origin`, `manualOverride`, `formulaUsed`, `sourceValuesSnapshot` |
| DM-20 | `FormSchemaDefinition` & `FormFieldConfig` | `id` | Metadata-driven form registry (`src/lib/formRegistry.ts`) covering all modules, planning, HR, locations, documents, reporting, governance, and dynamic tables |
| DM-21 | `TableDefinition` (`table_registry`) | `id` / `tableName` | Schema metadata for 21+ core tables and user-created custom tables; confidentiality & editability guardrails |
| DM-22 | `TableColumnSchema` (`column_registry`) | `id` | Typed column definitions (`TEXT`, `INTEGER`, `REAL`, `BOOLEAN`, `DATE`, `DATETIME`, `CURRENCY_ETB`, `PERCENTAGE`, `SELECT`, `JSON`), FK/PK/unique/searchable/sort flags |
| DM-23 | `TableSchemaMigrationRecord` (`table_schema_migrations`) | `id` | Transactional DDL audit log with SQL executed, before/after snapshots, `PRAGMA integrity_check` & FK count, and rollback state |
| DM-24 | `CustomTableRow` (`custom_table_records` + SQLite dynamic tables) | `id` | Dynamic row persistence with soft-archive (`ACTIVE`/`ARCHIVED`), location scope, confidentiality, and immutable audit entries |
