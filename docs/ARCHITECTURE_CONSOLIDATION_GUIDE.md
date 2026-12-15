# BQQU SMART — Department-Centred Architecture & Consolidation Guide

## 1. Consolidated Five-Destination Information Architecture

User-facing navigation strictly enforces **exactly five ordinary-user primary destinations** across desktop header (`AppHeader`), desktop sidebar (`SidebarNavigation`), mobile 5-slot bottom bar (`AppShell`), and mobile drawer (`MobileNavigationDrawer`):

| Destination ID | Label (`en` / `om`) | Entry Route | Owned Capabilities & Contextual Views |
|---|---|---|---|
| **DEST-01** | **Home** / `Mana` | `home` | Institutional Home Portal, Contextual `D01–D18` Department Command Centers (`department`), Alerts (`notifications`), Search (`search`), Profile (`profile`) |
| **DEST-02** | **My Activities** / `Hojiiwwan Koo` | `tasks` | Operations Board & Work Queue (`tasks`), Agricultural Utilities (`agtools`), and background/embedded operational execution (`apps`, `pm1–pm3`, `m01–m15` via contextual deep-links or inside Department Command Centers) |
| **DEST-03** | **Planning & Reports** / `Karoora fi Gabaasa` | `reports` | Standardized & O4 Reporting (`reports`), 5-Tier Planning & Budgeting (`planning`), Document Control (`documents`) |
| **DEST-04** | **Approvals** / `Mirkaneessa` | `approvals` | Unified Approvals, Verifications & Returns Queue (`approvals`) with strict Segregation of Duties (`creator != verifier/approver`) |
| **DEST-05** | **Performance** / `Raawwii` | `dashboard` | Regional Analytics Dashboard (`dashboard`), Authoritative M14 M&E Indicators (`m14`), Service Map & Evidence Center (`locations`) |

### Ordinary-User Cleanup Rules
1. Standalone `M01–M15` module directories (`apps`) and `PM1–PM3` parent module launchers are **removed from ordinary-user primary navigation and Home Portal Service Discovery tiles**.
2. Ordinary users enter daily operational forms, logs, plans, budgets, tasks, M14 monitoring, and documents **through their authorized Department Command Center (`D01–D18`)** or via the **Operations Board (`tasks`)** under **My Activities**.
3. Background routes (`apps`, `pm1–pm3`, `m01–m15`) remain **100% preserved, registered, authorized, and operational** for deep links, cross-workflow links, API services, and embedded departmental workspaces (`ModuleWorkspace`).
4. Restricted Administration (`hr`, `locations` registry/import, `users`, `configuration`, `audit`) remains strictly isolated from ordinary field roles in `getRestrictedAdminNavItems`.

---

## 2. Four Preserved Application Experiences

1. **Institutional Home Portal (`src/components/HomeScreen.tsx`)**:
   - Institutional banner & seal, jurisdiction/period/department context selectors, Offline SQLite save status, Role-oriented priority panel, End-to-End 8-step institutional flow (`Approved Activity → Plan → Assignment → Dept Execution → Evidence → Reporting → Review → Performance`), **18-Department Directory (`D01–D18`)**, Focused Service Discovery (without standalone M01–M15 directory clutter), and Recent Activities/Notices.
2. **Department Command Center (`src/components/department/DepartmentCommandCenterPage.tsx`)**:
   - Unified operational home for each authorized department `D01–D18`:
     - **Overview**: 7 authoritative KPIs (`KPI-DEPT-01`..`KPI-DEPT-07`), Plan Attainment & Multi-Module charts, Pending Approvals / Returned Submissions, Evidence & Document status, Departmental Notifications, and Data Quality & Offline Sync diagnostics.
     - **Operations & Forms (`operations`)**: Embedded in-department `ModuleWorkspace` execution for the department's open authorized modules (`M01–M14`), enabling field intake, edit, submit/verify/approve transitions, linked dossiers, and follow-up tasks directly inside department context.
     - **Plans & Budgets (`plans`)**: 5-tier cascade summary (`Annual`, `Quarterly`, `Monthly`, `Weekly`), Planned Activities register, and Budget Allocation / Expenditure honesty breakdown.
     - **Tasks & Execution (`tasks`)**: Department-scoped `WF-04` Operations Queue distinguishing `APPROVED` (ready to close) from `COMPLETED` and `RETURNED`, with inline status progression and deep-link to Operations Board / Approvals.
     - **Monitoring, Evidence & Sync (`monitoring`)**: Authoritative M14 indicator formula table, field monitoring logs, corrective actions, checksummed evidence attachments, and department data-quality/unresolved-unit diagnostics.
3. **Operations Board (`src/components/operations/OperationsBoardPage.tsx` & `TaskDetailDrawer.tsx`)**:
   - Field work queue & Kanban board (`OPEN → IN_PROGRESS → SUBMITTED → APPROVED → COMPLETED` + `RETURNED`), full record/evidence linkage, and workflow SoD guardrails.
4. **Service Map & Evidence Center (`src/components/locations/ServiceMapEvidenceCenter.tsx`)**:
   - 4-level Oromia GIS map (`REGION → ZONE → WOREDA → KEBELE`), coordinate provenance flags (`VERIFIED` GPS vs `CENTROID_ESTIMATED`), SHA-256 attachment center, and strict M15/HR exclusion.

---

## 3. Security, Privacy & Data-Integrity Architecture

- **M15 & HR Isolation**:
  - `CONFIDENTIAL_M15` and `CONFIDENTIAL_HR` records, documents, notifications, audit entries, indicators, search results, GIS pins, and exports are stripped unless the actor holds `canAccessM15Confidential` (`CASE_OFFICER`/`ADMIN`) or `canAccessHrPii` (`HR_MANAGER`/`ADMIN`).
  - Even for `D09`, `D16`, `D17`, and `D18` (which include `M15` in institutional catalogs), open departmental metrics never aggregate `M15` data; instead, `hasProtectedM15Stream` renders an isolated vault link exclusively for cleared roles.
- **Department & 5-Dimensional Organizational Scope**:
  - `canAccessDepartment` and `isWithinOrganizationalScope` enforce `INSTITUTION`, `DEPARTMENT`, `ORG_UNIT`, `GEOGRAPHIC`, and `ASSIGNMENT` boundaries on both client views (`HomeScreen`, `DepartmentCommandCenterPage`) and Express API endpoints (`/api/v1/departments/:code/workspace`, `/api/v1/records`, `/api/v1/assignments`, `/api/v1/reports`, `/api/v1/plans`, `/api/v1/workflows/*`).
- **Workflow Preservation (`WF-01`–`WF-10`)**:
  - Canonical `BQQU-ACTIVE-WF-SPEC-1.2` state machines remain unchanged.
  - Segregation of Duties (`creator !== verifier/approver`), period lock checks, immutable `APPROVED`/`ARCHIVED`/`COMPLETED` locks, and zero silent auto-approval on overdue SLA are preserved.
- **Offline-First & Android Expo WebView Bridge**:
  - `src/App.tsx` maintains zero imports of `backendClient` and zero references to `navigator.onLine`, persisting via local storage / IndexedDB / encrypted AES-GCM vault / SQLite atomic snapshots and posting `BQQU_NAV_STATE` messages for hardware back-button support in `android-expo/App.tsx`.

---

## 4. Database Migrations, Backup, Rollback & Deployment Runbook

- **Current Schema Version**: SQLite Schema **v10** (`58` tables in `data/bqqu_smart.sqlite`, verified via `PRAGMA integrity_check = ok` and `PRAGMA foreign_key_check = []`).
- **Backward Compatibility**: All `D01–D18` departmental codes, `module_parents` (`PM1–PM3`), `module_hierarchy_map` (`M01–M15`), `institutional_departments`, and `department_code` columns/indexes added in migrations `v3`–`v10` remain intact without destructive schema rewrites.
- **Backup & Restore**:
  - Baseline pre-work snapshots remain untouched under `backups/original_db/` and SHA-256 baseline in `ORIGINAL_SOURCE_ARCHIVE_SHA256.txt`.
  - Forward/rollback migrations in `server/db/migrations.ts` (`runDatabaseMigrations`, `rollbackMigrationsToVersion`) support transactional up/down SQL verification on SQLite.
- **Deployment Prerequisites**:
  1. `npm install` (Node 22+ with `node:sqlite`).
  2. Verify baseline DB integrity (`PRAGMA integrity_check`, `PRAGMA foreign_key_check`).
  3. Set production `BQQU_SESSION_SECRET` / `BQQU_ADMIN_PASSCODE` environment variables if using hosted Express mode; otherwise first-run claim flow secures admin passcode.
  4. `npm run build` followed by `npm start` (`node server.ts` on port `3000`).
