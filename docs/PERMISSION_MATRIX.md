# Permission Matrix (`PERMISSION_MATRIX.md`)

Implemented in `src/lib/permissions.ts` (`ROLE_PERMISSION_MATRIX`):

| Role Code | Allowed Modules | Create / Edit | Delete | Verify | Approve / Reject | Distribute Docs | M15 Conf. | HR PII | Locations / Config / Users | Audit Trail |
|---|---|---|---|---|---|---|---|---|---|---|
| `EXTENSION_OFFICER` | M01–M03, M08–M14 | Yes / Yes | No (Draft docs only) | No | No | No | No | No | No | No |
| `SUPERVISOR` | M01–M14 | Yes / Yes | No | Yes | Yes | Yes | No | No | Manage Locations | Yes |
| `STOREKEEPER` | M04, M10, M11, M14 | Yes / Yes | No | No | No | Yes | No | No | No | No |
| `ENGINEER` | M02, M05–M08, M14 | Yes / Yes | No | Yes | No | Yes | No | No | No | No |
| `CASE_OFFICER` | M01, M13, M14, M15 | Yes / Yes | No | Yes | Yes | Yes | **Yes** | No | No | Yes |
| `HR_MANAGER` | M03, M14 | Yes / Yes | Yes | Yes | Yes | Yes | No | **Yes** | No | Yes |
| `ADMIN` | All M01–M15 | Yes / Yes | Yes | Yes | Yes | Yes | **Yes** | **Yes** | **All** | Yes |

## Planning & Reporting Granular Permissions (`PlanningReportingPermissionKey` — 20 Rights)
Implemented via `hasPlanningReportingPermission()`, `canPerformPlanningAction()`, and `canPerformReportingAction()` in `src/lib/permissions.ts`:

- **Planning (`view_planning`, `create_plan`, `edit_plan`, `submit_plan`, `review_plan`, `approve_plan`, `return_plan`, `close_archive_plan`, `update_implementation_progress`, `manage_indicators`, `manage_corrective_actions`)**:
  - `EXTENSION_OFFICER` / `STOREKEEPER`: View, Create, Edit, Submit plans, Update implementation progress, Manage corrective actions; cannot Review, Approve, Return, or Close/Archive.
  - `ENGINEER`: Adds `review_plan`, `return_plan`, `manage_indicators`.
  - `SUPERVISOR`, `CASE_OFFICER`, `HR_MANAGER`: All except `close_archive_plan` (`CASE_OFFICER` also omits `manage_indicators`).
  - `ADMIN`: All 11 Planning permissions including `close_archive_plan`.
- **Reporting & O4 (`view_reports`, `create_report`, `submit_report`, `review_report`, `approve_report`, `return_report`, `manage_report_templates`, `manage_o4_templates`, `export_print_official_reports`)**:
  - `EXTENSION_OFFICER` / `STOREKEEPER`: View, Create, Submit, Export/Print official reports; cannot Review, Approve, Return, or Manage Templates.
  - `ENGINEER`: Adds `review_report` and `return_report`.
  - `SUPERVISOR`, `CASE_OFFICER`, `HR_MANAGER`: Adds `approve_report` within geographic & confidentiality scope.
  - `ADMIN`: Exclusive authority over `manage_report_templates` and `manage_o4_templates`.

## Segregation of Duties & Security Boundary
- `canVerifyOrApproveEntity()`, `canTransitionPlanStatus()`, and `canTransitionReportStatus()` block any user from reviewing, verifying, approving, or returning records, tasks, indicators, documents, plans, reports, or O4 reports they authored (`createdByUserId === user.id`).
- `filterReadableRecords()`, `filterReadableDocuments()`, `filterReadablePerformanceIndicators()`, `filterReadableReports()`, `filterReadableO4Reports()`, and `resolveAuthorizedO4AutoValues()` strip `CONFIDENTIAL_M15` and `CONFIDENTIAL_HR` outside authorized roles across UI tables, search results, Oromia map hotspots, O4 auto-population, and exports.
- **Local-Device Security Limitation**: Browser `localStorage` + `IndexedDB` cannot defend against a physical attacker with full unlocked OS/DevTools access; in the production Expo Android build, key wrapping uses hardware-backed Android Keystore (`expo-secure-store`).

## Universal Table Management & Schema Governance
Implemented in `src/lib/tableManagementClientService.ts`, `server/services/tableManagementService.ts`, and `server/routes/apiV1.ts` (`/api/v1/tables/*`):
- **Schema DDL (`createTable`, `addColumn`, `renameTable`, `renameColumn`, `updateTableMetadata`, `rollbackSchemaChange`)**: Restricted exclusively to `ADMIN` (UI enforces `currentUser.role === 'ADMIN'`; server validates session user role and returns `403 FORBIDDEN` otherwise). Core system tables (`operational_records`, `hr_staff`, `audit_events`, `approvals`, etc.) block table renaming and disallow rolling back structural column history arbitrarily.
- **Record DML (`listRecords`, `insertRecord`, `updateRecord`, `softArchiveRecord`)**:
  - `insertRecord` / `updateRecord`: Available to operational users authorized for the target table's module/confidentiality scope; custom tables accept edits from authorized non-read-only operators.
  - **Immutable Tables**: `audit_events`, `approvals`, and `schema_migrations` reject all record mutations (`INSERT`, `UPDATE`, `ARCHIVE`) at both offline service and SQLite server layers (`403 FORBIDDEN` / `IMMUTABLE_TABLE`).
  - **Hard Deletes Blocked**: All SQL `DELETE` / destructive purge operations are permanently blocked (`DELETE_DISABLED`); archiving soft-marks eligible records (`archived_at` / `status = 'ARCHIVED'`) while recording an audit event.
  - **Confidentiality Isolation**: Queries against `hr_staff` (`CONFIDENTIAL_HR`) and `operational_records` containing `M15` (`CONFIDENTIAL_M15`) reject unauthorized roles before returning rows or CSV exports (`ADMIN`/`HR_MANAGER` for HR PII; `ADMIN`/`CASE_OFFICER` for M15).
