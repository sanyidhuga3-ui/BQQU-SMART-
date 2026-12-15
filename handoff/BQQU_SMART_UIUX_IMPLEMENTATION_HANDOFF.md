# BQQU SMART — Complete Screen-by-Screen UI/UX Implementation Hand-off

**Document status:** Approved design direction consolidated into a source-specific implementation specification  
**Prepared:** 15 December 2026  
**Application:** BQQU SMART  
**Source baseline:** User-supplied `bqqu-smart (1) (12).zip`  
**Execution scope:** UI/UX redesign Phases 1–6; Phase 0 remains a mandatory prerequisite  
**Audience:** Product owner, solution architect, technical lead, frontend/backend engineers, UX designer, QA, security reviewer and release manager.

---

## 0. How to interpret this hand-off

This hand-off combines (a) the user-approved design direction and four visual references, (b) source-grounded observations from the supplied archive, and (c) proposed implementation work required to reconcile the source with the approved target experience.

It is **not** a claim that the redesign has already been implemented. The original source archive is included unchanged. The proposed source changes in this document must be implemented only after Phase 0 is passed.

### 0.1 Status vocabulary

- **Existing / source-observed:** a component, route, service, data contract or capability is present in the supplied archive or its documentation.
- **Target / approved:** a user-approved design decision that the implementation must satisfy.
- **Required change:** an identified source-level change or addition needed to reach the target.
- **Verify:** behavior is plausible or documented but requires a fresh test or source/runtime confirmation.
- **Blocked:** cannot be accepted until prerequisite evidence, environment or product decision is supplied.

### 0.2 Governing sequence

The UI/UX redesign execution sequence used in this hand-off is:

| Phase | Name | Gate |
|---|---|---|
| 0 | Source recovery, baseline, dependency reproducibility and architecture reconciliation | Mandatory prerequisite; currently not demonstrated as passed in this hand-off |
| 1 | Institutional Home Portal and five-destination navigation | G1 |
| 2 | Department Command Center | G2 |
| 3 | Operations Board and task accountability | G3 |
| 4 | Service Map and Evidence Center | G4 |
| 5 | Complete integration, consolidation and system-wide validation | G5 |
| 6 | Comprehensive application audit, implementation verification, production stabilization and final acceptance | G6 |

The supplied approved PDF also defines a controlled Phase 0–6 implementation baseline. The phase names above make explicit the sequential work packages agreed in this redesign conversation. If an older engineering document uses the same phase number for a different engineering topic, the named phase and governing document must be used to avoid number-only ambiguity.

---

# 1. Approved product and information architecture

## 1.1 Four approved experiences

The four images in `approved_images/` are the visual anchors for the target experience. They are to be implemented as four coordinated views within one application, not four separate products.

1. **Institutional Home Portal** — service discovery, institutional identity, department directory, system-wide notices and contextual entry points. Reference: `01_Institutional_Home_Portal_Approved.png`.
2. **Department Command Center** — department-scoped operational management, workload, plans, KPIs, reporting and approvals. Reference: `03_Department_Command_Center_Approved.png`.
3. **Operations Board** — task execution, accountability, review states and linked operational evidence. Reference: `02_Operations_Board_Approved.png`.
4. **Service Map & Evidence Center** — geographic monitoring, location context, field observations and evidence verification. Reference: `04_Service_Map_Evidence_Center_Approved.png`.

### 1.1.1 Experience ownership

| Experience | Primary question answered | Authoritative data source | Primary audience |
|---|---|---|---|
| Institutional Home Portal | Where do I go and what needs my attention? | Existing user-scoped institutional state, notices, departments and navigation context | All authorized roles |
| Department Command Center | How is my department performing and what needs management? | Department-scoped plans, tasks, reports, indicators, budgets and approvals | Department operators, supervisors and leadership |
| Operations Board | What work is planned, underway, awaiting review or complete? | Canonical task/assignment records and WF-04 | Assigned staff, supervisors, reviewers |
| Service Map & Evidence Center | Where is work happening and what verified evidence supports it? | Existing location hierarchy, GIS layers, operational records and evidence services | Field staff, supervisors, GIS/evidence reviewers |

## 1.2 Five primary navigation destinations

The ordinary-user navigation must expose exactly these five destinations, in this order:

1. **Home**
2. **My Activities**
3. **Planning & Reports**
4. **Approvals**
5. **Performance**

These are product-level destinations, not module IDs. Their labels and visual order must be consistent in desktop sidebar, mobile bottom navigation, contextual navigation, breadcrumbs and screen-reader landmarks.

### 1.2.1 Destination-to-experience mapping

| Destination | Primary content | Included experience / view |
|---|---|---|
| Home | Institutional identity, department/service discovery, personal priorities, notices and quick actions | Institutional Home Portal; department cards open Department Command Center |
| My Activities | Assigned work, operational records, module workspaces and task execution | Operations Board and existing M01–M15 / PM1–PM3 capabilities |
| Planning & Reports | Plans, budgets, reporting periods, standardized/O4 reports and documents | Existing planning/reporting workspaces and department planning context |
| Approvals | Pending submissions, workflow decisions, returns, delegation/escalation where authorized | Existing approval workspace, canonical server workflow |
| Performance | Institutional analytics, M14 M&E, geographic performance and Service Map entry | Institutional analytics and Service Map & Evidence Center |

**Navigation architecture rule:** M01–M15 and PM1–PM3 remain operational domain capabilities, not ordinary-user top-level navigation destinations. Authorized contextual links, deep links and administrator tools may still reach them. Do not delete routes, module records, APIs or permission checks merely to simplify the menu.

## 1.3 Institutional structures and protected capabilities

The redesigned UI must preserve:

- Departments D01–D18 and official names/identifiers from the authoritative project registers.
- Functional areas FA-01–FA-06 and their authoritative ownership relationships.
- Operational modules M01–M15.
- Consolidated parent capabilities PM1–PM3.
- M14 as the authoritative Monitoring & Evaluation domain.
- M15 as a confidential, strictly restricted domain.
- Workflow definitions WF-01–WF-10 and their transition, approval, audit and segregation-of-duties controls.
- Existing APIs, database records, offline persistence/synchronization, evidence files and Android shell behavior.

No department-to-module or department-to-functional-area mapping may be invented. Resolve each mapping from the approved department register, functional-area definitions, module traceability register and permission matrix.

## 1.4 Module consolidation model

Source `src/lib/moduleConsolidation.ts` defines the current parent/submodule groupings:

- PM1: M01, M02, M03.
- PM2: M05, M06, M07.
- PM3: M08, M09.
- Standalone operational modules: M04, M10, M11, M12, M13, M15.

M14 remains the dedicated M&E workspace. Module identity and historical route compatibility remain intact. The UI may present parent-level groupings and contextual submodule selection, but backend and record identity must remain module-specific.

---

# 2. Source baseline and architecture-specific implementation map

## 2.1 Source stack observed in the archive

The supplied project is an existing application, not a greenfield build:

- Frontend: React 19, TypeScript and Vite.
- Backend: Node.js / Express, SQLite and versioned `/api/v1` routes.
- Client state/offline: existing application state, IndexedDB/offline libraries and synchronization engine.
- Maps: existing Leaflet-based `OromiaMapView` and related geographic components.
- Android: Expo React Native WebView shell under `android-expo/` with native Android project files.
- Tests: Vitest test files under `src/tests/`.

The archive includes extensive documentation: screen register, action register, workflow matrix, data model register, permission matrix, UI/UX implementation report, Phase 1–8 reports, Android reports and Phase A/B baseline/recovery reports. Those reports are evidence sources but are not interchangeable with fresh test execution.

## 2.2 Key source files and required responsibilities

| File | Existing responsibility / observed use | Required implementation treatment |
|---|---|---|
| `src/App.tsx` | Main route/state composition; renders Home, analytics, module, planning, approvals and other workspaces; navigation/context state | Add/resolve the Department Command Center route/view; maintain route authorization, context prefill, history/back behavior and all existing handlers |
| `src/components/shell/AppShell.tsx` | Shared application shell, context strip, contextual tabs, desktop/mobile shell and five-slot mobile nav | Make five destinations canonical; ensure no duplicate legacy module directory in ordinary navigation; retain accessible responsive shell |
| `src/components/shell/SidebarNavigation.tsx` | Desktop sidebar navigation and expansion behavior | Replace ordinary-user module-directory exposure with the five approved destination groups; retain role-scoped admin navigation and contextual module access |
| `src/components/shell/MobileNavigationDrawer.tsx` | Mobile navigation drawer | Align with five destinations and authorized secondary links; preserve focus, Escape, scroll lock and return-focus behavior |
| `src/lib/navigation.ts` | Route metadata, destination groups, contextual tabs, top-bar links, module mappings and restricted admin links | Reconcile `TOP_BAR_LINKS`, `getPrimaryDestinationNavGroups`, `getVisibleNavigationGroups`, `getContextualDestinationTabs` and route-to-destination resolution into one canonical model |
| `src/lib/informationArchitecture.ts` | Six functional areas, five destination types, UX profiles and module/area metadata | Make all destination and module mappings traceable; preserve FA-01–FA-06 and source-authoritative ownership |
| `src/lib/permissions.ts` | Role profiles and route/action access checks | Add new route permission mapping; enforce department scope and M15/HR restrictions at server and UI layers |
| `src/lib/designTokens.ts`, `src/index.css` | Existing design tokens, typography, breakpoints and responsive styles | Reuse existing navy/green/neutral palette and fonts; do not fork tokens to imitate screenshots independently |
| `src/components/HomeScreen.tsx` | Existing role-sensitive home/command centre with many existing operational sections | Refactor the composition toward the approved institutional portal while preserving valuable role-sensitive content as compact personal priorities/quick actions or moving it to the proper destination |
| `src/components/DashboardView.tsx` | Existing institutional analytics and geographic dashboard | Keep institutional analytics under Performance; avoid duplicate Home analytics and separate department analytics from institution-wide analytics |
| `src/components/PlanningManagementWorkspace.tsx` | Planning, tasks, budget, monitoring/corrective action and task list/board/calendar/timeline behaviors | Reuse task/planning records and actions; expose a dedicated Operations Board projection without duplicating the task store |
| `src/components/ApprovalsWorkspace.tsx` | Approval/submission/review workspace | Use as the Approvals destination; preserve server workflow decision contracts and review scopes |
| `src/components/OromiaMapView.tsx` | Existing map, locations, GeoJSON, filters, GPS/centroid provenance, offline basemap and map controls | Reuse for Service Map; add evidence/field-monitoring context as composed panels, not a second GIS engine |
| `src/components/ActivityViews.tsx` | Operational M01–M13/M15 activity views and apps directory | Keep module capabilities accessible through My Activities and authorized deep links; hide generic directory from ordinary primary navigation |
| `src/components/ParentModuleWorkspace.tsx` | PM1–PM3 consolidation and submodule navigation | Preserve parent/submodule mapping and module-specific record identity |
| `src/components/MeAndAgTools.tsx` | M14 indicators and agricultural utilities | Keep M14 authoritative; AgTools remains contextual within My Activities where authorized |
| `src/components/DocumentManagerView.tsx` | Controlled documents and dossiers | Keep within Planning & Reports; preserve WF-05 and access scopes |
| `src/components/ReportingManagementWorkspace.tsx` | Reporting, O4, analytics categories and report lifecycle | Keep within Planning & Reports; preserve canonical report contracts and no-fabrication rules |
| `src/components/ui/FeedbackAndContext.tsx` | Loading, live announcements, language/accessibility controls, department selector, SixAreaContextStrip, journey bar | Reuse as shared context and accessibility primitives; avoid duplicated context state |
| `src/lib/workflowEngine.ts` | Canonical client workflow rules WF-01–WF-10 | Do not reimplement state transitions in UI components; render server-authoritative allowed actions |
| `server/services/workflowGovernanceService.ts` | Authoritative workflow governance | Continue to enforce state, SoD, scope, idempotency, concurrency, reasons and audit server-side |
| `server/services/evidenceAndGovernanceService.ts` | Evidence and governance service | Reuse for Service Map evidence workflows; preserve metadata, integrity and authorization |
| `server/services/organizationAndGeoService.ts` | Organization/geographic services | Use as authoritative location/organization data provider |
| `server/services/monitoringAndReportingService.ts` | Monitoring and reporting services | Reuse for M14/Performance and reporting data; do not create duplicate KPI sources |
| `server/routes/apiV1.ts` | Versioned API routes | Extend only through existing domain contracts; no UI-only status mutation or bypass of service-level checks |
| `server/db/migrations.ts` | SQLite migrations | Any schema change requires forward migration, rollback/recovery strategy, backup and migration tests; avoid new tables where existing entities suffice |
| `src/lib/offlineStorage.ts`, `src/lib/indexedDbRepository.ts`, `src/lib/syncEngine.ts`, `server/services/offlineSyncService.ts` | Offline persistence and synchronization | Preserve queue durability, idempotency, conflict handling and confidentiality; no new parallel offline store |
| `android-expo/App.tsx`, `android-expo/android/` | Android WebView shell and native integration | Preserve WebView origin, bridge, navigation, file/GPS permissions, offline behavior and release pipeline |

## 2.3 Route and navigation reconciliation — known source risk

The source `src/lib/navigation.ts` contains multiple navigation abstractions: `TOP_BAR_LINKS`, `getPrimaryDestinationNavGroups`, `getVisibleNavigationGroups`, restricted admin items and contextual destination tabs. The current documented screen register and source navigation groups do not automatically prove that every ordinary-user navigation surface follows the approved five-destination structure.

Required correction:

1. Define one canonical `PRIMARY_DESTINATIONS` registry for Home, My Activities, Planning & Reports, Approvals and Performance.
2. Use the same registry to render desktop sidebar, mobile bottom bar, mobile drawer, active-state calculation, breadcrumbs and contextual destination tabs.
3. Keep secondary routes in the destination registry as authorized children, not primary destinations.
4. Ensure `apps`, `pm1`–`pm3`, `m01`–`m15`, `agtools`, `locations`, `m14`, `hr`, `users`, `configuration`, `audit`, `storage`, `search`, `notifications`, `profile`, `settings` and `help` retain route-level authorization and direct-link handling as appropriate.
5. Ensure admin-only and specialist-only routes remain hidden from unauthorized navigation and denied by route and API checks.
6. Add route tests that assert exactly five ordinary-user primary destinations and separately assert that restricted routes remain protected.

## 2.4 Department Command Center route decision

**Target behavior:** a user selects an authorized department card from Home and opens that department's Command Center. Department context is explicit, shareable through route/navigation context, and preserved when moving to planning, tasks, approvals, reporting and performance.

**Recommended route implementation:** add a dedicated route key such as `department` with a required `departmentCode` context parameter, unless the route model already contains an equivalent validated route. Do not introduce a second competing route if one exists in the complete `RouteKey` type. The route must:

- Validate D01–D18 against the authoritative department register.
- Check that the current user is authorized for the requested department.
- Resolve the current department name from the source register, never from a hard-coded display map.
- Persist selected department in the approved preference/context mechanism only when the user has permission.
- Carry `departmentCode`, `reportingPeriod`, `periodTier`, `locationId` and `canonicalActivityId` context into child workspaces.
- Preserve browser/app back navigation and deep-link recovery.
- Return a clear access-denied/not-found state for invalid or unauthorized department context.

## 2.5 Existing design tokens and visual system

Use the existing design system as the implementation baseline:

- Institutional navy: `#0F2942`.
- Agricultural forest green: `#15803D`.
- White and neutral canvas: `#FFFFFF`, `#F8FAFC`.
- Existing font stack includes Plus Jakarta Sans, DM Sans, JetBrains Mono and Noto Sans Ethiopic.
- Existing responsive breakpoints documented as 360 / 640 / 768 / 1024 / 1440 CSS pixels.
- Mobile touch target minimum: 44 CSS pixels.

The four references are visual guidance for hierarchy, spacing, card density, map layout and visual identity. Do not copy sample metrics, sample names, map coordinates, timestamps, counts or data values from the pictures into production.

---

# 3. Screen-by-screen UI/UX implementation specification

This section defines all principal screens and their source-specific implementation expectations. It includes the existing 19-screen register plus the new Department Command Center and the Service Map/Evidence views as named subviews. The screen IDs below are hand-off identifiers; preserve the project's existing SCR-01–SCR-19 IDs and extend the register without renumbering existing entries.

## SCR-01 — Institutional Home Portal (`home`)

**Reference:** `01_Institutional_Home_Portal_Approved.png`  
**Current source:** `src/components/HomeScreen.tsx`, rendered by `src/App.tsx`; shell in `AppShell.tsx`.

### Layout zones

1. Institutional header: approved logo/identity, global search, language selector, notifications, profile and current date/time only where reliable.
2. Welcome/context strip: user display name, role, active department/jurisdiction and current reporting period.
3. Institutional status strip: verified totals/statuses only; display unavailable as `—`, never as zero.
4. Department directory: D01–D18 cards using official names, identifiers, authorized visibility and consistent iconography.
5. Service discovery tiles: entry points into My Activities, Planning & Reports, Approvals and Performance, filtered by authorization.
6. Priority panel: user's pending tasks, approvals, deadlines and notifications, compact and role-aware.
7. Recent activity/announcements: authorized, scoped and time-labelled.
8. Quick actions: only actions allowed by role, department scope and current workflow state.

### Interactions

- Department card opens Department Command Center with `departmentCode` context.
- Service tile navigates to one of the five destinations.
- Search is permission-filtered; M15 and HR PII cannot leak through suggestions or result counts.
- Notifications open the existing triage screen and preserve read/unread state.
- Quick actions call existing handlers/services; no direct database writes from view components.

### Refactor requirements

- Do not simply delete the existing 18 HomeScreen sections. Classify each section as (a) portal content, (b) personal priority widget, (c) department dashboard content, (d) Performance analytics, or (e) secondary utility. Move/recompose only after mapping its data source and actions.
- Remove duplicated institutional analytics and large GIS content from Home where those belong in Performance; a compact map/geo shortcut is acceptable if it links to the full Service Map.
- Keep offline persistence indicator, session lock, department/period context and reminders if their behavior remains valid.

### Empty/error/loading states

- Department directory unavailable: show explicit data-load state and retry; do not fabricate cards.
- No authorized departments: show a clear no-scope message and support contact path.
- KPI source unavailable: show `—` plus source/last-updated status.
- Offline: show cached-data freshness and sync status.

## SCR-02 — Department Command Center (`department` target route)

**Reference:** `03_Department_Command_Center_Approved.png`  
**Current source building blocks:** `DashboardView.tsx`, `PlanningManagementWorkspace.tsx`, `ReportingManagementWorkspace.tsx`, `ApprovalsWorkspace.tsx`, `MeAndAgTools.tsx`, `informationArchitecture.ts`, existing department context in `App.tsx`.

### Layout zones

1. Department identity header: official department name/code, leadership/role context if authorized, scope and reporting period.
2. Department KPI cards: activity delivery, task completion, reporting compliance, budget execution and relevant domain indicators. Each KPI has formula, numerator/denominator where meaningful, source, period and freshness.
3. Annual/quarterly plan progress: plan targets vs actuals, with links to authoritative plan records.
4. Operational task queue: overdue, in-progress, submitted and returned tasks; links to Operations Board with department filter.
5. Approval/review panel: only submissions in the user's authorized scope.
6. Budget and resource panel: source-backed budget allocations and expenditures, with closed-period handling.
7. Performance indicators: department M&E data sourced from M14 and authoritative reporting services.
8. Recent activity/evidence panel: authorized events, observations and supporting evidence.
9. Quick actions: create/continue plan, open task board, prepare report, review approvals, open service map, subject to role permissions.

### KPI governance

- Each KPI must have a documented definition, formula, unit, period, inclusion/exclusion rules and authoritative service/table.
- Never use mock/sample values in production.
- Missing data is not zero; distinguish zero, unavailable, stale, not applicable and pending verification.
- Prevent double counting when module records roll into departmental indicators.
- Do not aggregate M15 confidential content into general departmental KPIs if aggregation itself can disclose protected case information.

### Context and access

- Department is always explicit in the header and query context.
- Users with access to one department cannot enumerate other departments through URL changes, filters or API parameters.
- Cross-department leadership views require explicit permissions and are clearly labelled.
- Department switching must be auditable where it changes scope or privileged operations.

## SCR-03 — My Activities destination (`apps` / task routes / module routes)

**Current source:** `ActivityViews.tsx`, `ParentModuleWorkspace.tsx`, `moduleConsolidation.ts`, `PlanningManagementWorkspace.tsx`.

### Layout zones

1. Destination header and active department/context strip.
2. My assigned work summary.
3. Operational capability categories and role-allowed module shortcuts.
4. Parent capability cards PM1–PM3 with submodule list.
5. Standalone module links M04, M10–M13, M15, plus M14 only via its authorized M&E route/context.
6. My Tasks/Operations Board entry.
7. Recent operational records and drafts.
8. Offline queue/status and create-record action where authorized.

### Rules

- Module directory is a capability discovery view within My Activities, not a sixth primary destination.
- M01–M15 module codes and historical route IDs remain stable.
- Parent module navigation never merges records or module identities.
- M15 only appears to `CASE_OFFICER` and `ADMIN`, and all server-side checks remain authoritative.

## SCR-04 — Operations Board (`tasks` target subview)

**Reference:** `02_Operations_Board_Approved.png`  
**Current source:** `PlanningManagementWorkspace.tsx` task list/board/calendar/timeline modes; `workflowEngine.ts`; `workflowGovernanceService.ts`; server workflow routes.

### Board columns and state mapping

| Display lane | Canonical WF-04 state | Meaning |
|---|---|---|
| Planned | `OPEN` | Assigned/created but not started |
| In Progress | `IN_PROGRESS` | Work has begun |
| Needs Review | `SUBMITTED` | Submitted for review; not yet approved |
| Completed | `COMPLETED` | Completion confirmed after canonical approval transition |
| Returned | `RETURNED` | Explicit rework lane/filter; not silently treated as open |

The underlying workflow includes `OPEN → IN_PROGRESS → SUBMITTED → APPROVED → COMPLETED` and a RETURNED/rework path. The display board may visually combine or project workflow states only where the canonical API semantics support it. `APPROVED` is an intermediate server-authoritative state and must not be mislabeled as fully completed until the canonical transition to `COMPLETED` occurs.

### Task card content

- Task title and stable task ID.
- Department and functional-area context.
- Owner/assignee and team only where permitted.
- Due date and reporting period.
- Priority/severity if present in canonical data.
- Workflow status and last transition timestamp.
- Progress/evidence completeness derived from real records.
- Location badge only when a verified location reference exists.
- Confidentiality indicator where appropriate without disclosing protected details.

### Board interactions

- Filter by department, assignee, location, period, status and overdue state; filter options must be authorization-scoped.
- Open task detail drawer/workspace.
- Assign/reassign only with permission and valid workflow conditions.
- Add progress notes/evidence through existing task and evidence services.
- Submit for review using canonical transition API.
- Approve/return through Approvals destination, not by a UI-only drag operation.
- Drag-and-drop may reorder cards within a visual column only if it does not mutate workflow state. If cross-column drag is offered, it must invoke the same server transition contract and display confirmation/denial; default recommendation is no cross-column drag-to-transition.

### Workflow controls

- Preserve creator/actor and submitter/actor segregation of duties.
- Return/reject reason minimum length is at least four characters as defined by existing workflow policy.
- Use idempotency keys for mutation retries.
- Respect optimistic revision/concurrency conflict response (e.g. 409).
- Log every transition and actor.
- No automatic approval or silent completion.

## SCR-05 — Planning & Reports destination (`planning`, `reports`, `documents`)

**Current source:** `PlanningManagementWorkspace.tsx`, `ReportingManagementWorkspace.tsx`, `StandardizedReportingWorkspace.tsx`, `DocumentManagerView.tsx`, planning/reporting engines.

### Planning screen

- Strategic, annual, quarterly, monthly, weekly and daily planning horizons as supported by the current data model.
- Budget allocation and expenditure view.
- Plan validation, review, approval and revision history.
- Linked tasks, milestones, corrective actions and monitoring visits.
- Period filters and department context.
- Clear draft/validated/review/approved/active/closed status.

### Reporting screen

- Standardized institutional reporting and O4 framework.
- Report period and reporting unit.
- Draft/validation/submission/review/verification/approval/archive lifecycle.
- Data quality gate and validation summary.
- Evidence attachments and controlled export.
- Excel/PDF/print output from authorized records only.
- Preserve frozen template snapshots and historical reports.

### Document control screen

- Document register and dossier view.
- Version, code, owner, classification, distribution and retention metadata.
- Draft/save/submit/review/approve/distribute/archive lifecycle.
- Attachment integrity and access scope.

### Shared requirements

- Do not duplicate the underlying planning, budget, report or document stores.
- Preserve Ethiopian fiscal/reporting period semantics and approved calendar configuration.
- Prevent export of protected M15/HR content.
- Closed periods return a clear controlled error and cannot be modified by client-side bypass.

## SCR-06 — Approvals (`approvals`)

**Current source:** `ApprovalsWorkspace.tsx`, `PlanningManagementWorkspace.tsx`, workflow engine and server governance service.

### Layout zones

1. Pending items queue with counts scoped to the current user.
2. Tabs/filters: awaiting my review, submitted by my scope, returned, delegated (if authorized), history.
3. Item preview: record summary, department, period, owner, submission timestamp and evidence.
4. Decision panel: approve, return, reject or supported workflow-specific action.
5. Required justification for return/reject.
6. Audit timeline with actor, timestamp, prior state and next state.

### Acceptance rules

- UI displays only actions allowed by the server workflow matrix.
- Approval decision uses `/api/v1/approvals/decision` or the canonical workflow transition API, not direct local state mutation.
- Enforce SoD, scope, idempotency, revision concurrency and audit.
- Return/reject requires a reason per policy.
- Do not auto-approve overdue items.

## SCR-07 — Performance destination (`dashboard`, `m14` and performance subviews)

**Current source:** `DashboardView.tsx`, `MeAndAgTools.tsx`, `ReportingVisualizationModule.tsx`, monitoring/reporting service.

### Institutional analytics view

- Institution-wide performance only where the user is authorized for that scope.
- KPI cards with definitions, period and data freshness.
- Trend charts with truthful date ranges and labels.
- Department comparisons only when user has cross-department rights.
- Reporting completion and operational progress with numerator/denominator.
- Drill-down from KPI to authorized source records.
- No duplicated department management queue; link to the relevant Department Command Center.

### M14 Monitoring & Evaluation

- M14 remains the authoritative indicator and M&E domain.
- Indicator definitions, formulas, baselines, targets, actuals, disaggregation and evidence.
- Formula validation and formula lock after verified/approved status as required by workflow policy.
- No alternate KPI engine that conflicts with M14.

## SCR-08 — Service Map & Evidence Center (`locations` map subview / Performance context)

**Reference:** `04_Service_Map_Evidence_Center_Approved.png`  
**Current source:** `OromiaMapView.tsx`, `GoogleSatelliteMapView.tsx`, `locationHierarchy.ts`, `geoValidation.ts`, `organizationAndGeoService.ts`, `evidenceAndGovernanceService.ts`.

### Primary layout

1. Geographic header: selected administrative scope, map layer, period and connectivity/freshness.
2. Left contextual panel: department overview, location hierarchy, filters and assigned tasks.
3. Main map: existing map engine and authorized GeoJSON boundaries/markers.
4. Right contextual panel: selected location/task/evidence details, recent evidence and indicators.
5. Bottom or collapsible evidence timeline: observation date, evidence type, verification state and authorized preview.

### Map controls

- Zoom, fit-to-scope, reset, fullscreen, layer toggles and export where permitted.
- Filter by administrative level, department, module, period and record status.
- Search official place names/codes from authoritative location registers.
- Marker selection opens an authorized record/evidence detail.
- Distinguish verified GPS coordinates from estimated centroid coordinates.
- Display capture method, timestamp, accuracy and coordinate provenance where available.
- Do not invent location coordinates or imply that an estimated centroid is a field-verified GPS point.

### Evidence center

- Evidence file/record type, linked operational record, uploader, captured timestamp, location provenance, integrity/hash status, verification state and review history.
- Preview only after permission check; redact protected metadata.
- Verify/reject actions use evidence governance services and audit records.
- File upload validates type, size and content; storage path is not exposed to unauthorized users.
- Exports and offline caches enforce M15/HR access controls.

### Offline and privacy

- Offline basemap/cache status and last successful synchronization are visible.
- Stale data is labelled stale; offline data is not represented as live.
- GPS and centroid provenance is preserved across sync.
- M15 confidential case locations/details must not appear in ordinary markers, popups, search, exports or offline cache.

## SCR-09 — Activities Directory and module workspaces (`apps`, `m01`–`m15`, `pm1`–`pm3`)

**Current source:** `ActivityViews.tsx`, `ParentModuleWorkspace.tsx`, `moduleConsolidation.ts`, domain data and server services.

- Preserve every module's domain-specific forms, tables, validations, records and workflow state.
- Use a consistent module header: official module ID/name, parent capability where applicable, active department/location/period and permission context.
- Keep module-specific KPIs only if they have a defined source/formula.
- Use shared form/table primitives; do not redesign each module as an isolated application.
- Provide cross-links to related tasks, documents, evidence, plans and reports.
- Preserve legacy deep links and route aliases where used by existing records/bookmarks.

## SCR-10 — HR management (`hr`)

**Current source:** `PlanningHrLocationsReports.tsx`, role/permission services.

- Show only non-sensitive summary content to roles allowed by policy.
- Restrict HR personally identifiable information to authorized HR_MANAGER/ADMIN scope as established by the permission matrix.
- Search, exports, notifications and audit logs must apply the same redaction and scope.
- Never use department dashboard aggregate widgets to reveal protected individual HR records.

## SCR-11 — Configuration Centre (`configuration`)

**Current source:** `GovernanceAndCommandCentre.tsx`, `institutionalConfigService.ts`, `institutionalConfig.ts`.

- ADMIN-only navigation and server-side authorization.
- Controlled department, user-role, calendar, reference-data, workflow and system configuration.
- Show effective configuration status and audit trail.
- Dangerous actions require confirmation and preserve rollback/backup procedures.

## SCR-12 — Notifications and triage (`notifications`)

**Current source:** `GovernanceAndCommandCentre.tsx`.

- Unread/all/dismissed views, mark-read and mark-all-read.
- Filter by allowed department/scope and notification type.
- Deep links preserve context and re-check authorization.
- Do not expose M15 or HR details in notification title, preview, push payload or badge counts to unauthorized users.

## SCR-13 — Global Search (`search`)

**Current source:** `GovernanceAndCommandCentre.tsx`, offline search libraries.

- Search authorized records, plans, tasks, reports, documents, locations and indicators.
- Apply permission filters before producing suggestions, snippets, facets and counts.
- Support offline search with clear cache freshness.
- Deep links re-authorize on open; search results are not authorization grants.

## SCR-14 — Profile and personal settings (`profile`, `settings`)

**Current source:** `GovernanceAndCommandCentre.tsx`, `MySettingsView.tsx`, i18n/accessibility controls.

- User profile and role display.
- Language and accessibility preferences.
- Default department/location/reporting period only where user may set them.
- Session lock and sign-out behavior.
- Do not provide a client-side role switch that grants real permissions.

## SCR-15 — Users and role administration (`users`)

**Current source:** `GovernanceAndCommandCentre.tsx`, identity/auth services.

- ADMIN-only user lifecycle and role grants.
- Effective dates, scope, revocation and audit.
- Enforce least privilege and role-to-scope mapping.

## SCR-16 — Audit Trail (`audit`)

**Current source:** `GovernanceAndCommandCentre.tsx`, audit service/schema.

- Immutable audit history, filter by actor/time/action/entity and permitted scope.
- Preserve redaction for M15 and HR PII.
- No editing/deleting audit events from ordinary UI.

## SCR-17 — Offline Storage and Backup/Restore (`storage`)

**Current source:** `GovernanceAndCommandCentre.tsx`, `offlineStorage.ts`, `indexedDbRepository.ts`, backup helpers.

- Storage usage, pending queue, last sync and data freshness.
- Export/restore only with role permission and integrity verification.
- Restore process requires backup verification and audit record.
- Protect local backups and offline records; no silent destructive reset.

## SCR-18 — Shared shell, context and accessibility

**Current source:** `AppShell.tsx`, `AppHeader.tsx`, `SidebarNavigation.tsx`, `MobileNavigationDrawer.tsx`, `Breadcrumbs.tsx`, `FeedbackAndContext.tsx`.

- Persistent five-destination navigation.
- Breadcrumbs and destination contextual tabs.
- Six-area context, department, canonical activity, location and reporting period.
- Skip link, semantic landmarks, keyboard operation, visible focus, live announcements and accessible status labels.
- On mobile, keep the five-destination bottom bar, drawer and context controls usable without overflow; maintain safe-area insets and 44px touch targets.

## SCR-19 — Authentication, access denied and recovery states

**Current source:** `AuthGateScreen.tsx`, `App.tsx`, auth middleware and error handling.

- Login/session-expired/locked states.
- Unauthorized and forbidden route states.
- Offline/connection-loss states.
- Recoverable API and persistence failures with retry where safe.
- No leakage of existence or contents of restricted records through error text.

---

# 4. Shared interaction, responsive and design-system requirements

## 4.1 Design system

- Reuse the existing token definitions and global CSS variables/classes.
- Use forest green for primary institutional actions and navy for structural/navigation hierarchy; preserve neutral backgrounds and adequate contrast.
- Use semantic status colors consistently for success, warning, error, offline and neutral states.
- Use shared Button, Card, Modal, Tabs, FormControls, DataTable and status components where appropriate.
- Avoid decorative charts or non-functional controls.
- All charts require labels, units, period and data source context; provide an accessible table or text alternative.

## 4.2 Responsive behavior

Test at minimum widths: 320, 360, 390, 430, 600, 640, 768, 1024, 1280, 1440 and 1536 CSS pixels, plus portrait/landscape tablets.

- Phone: five-item bottom nav; cards stack; map controls remain reachable; side panels become drawers/sheets; no horizontal page overflow.
- Tablet: adaptive two-column layouts; map plus collapsible side panels; touch-first controls.
- Desktop: persistent sidebar, wider dashboard grids, resizable/scrollable data regions and full map/detail panels.
- Avoid sticky chrome exceeding 15% of compact viewport height where feasible.
- Preserve 44px minimum touch targets on mobile.

## 4.3 Localization

- Preserve current i18n architecture and translations.
- Support English, Afaan Oromoo and Amharic where the project currently provides translations.
- Use Noto Sans Ethiopic fallback for Ethiopic script.
- Avoid fixed-width labels and clipped buttons; test longer translations and date/number formats.

## 4.4 Accessibility

- Semantic landmarks and heading hierarchy.
- Keyboard navigation and visible focus.
- Dialog focus trap/return focus and Escape behavior.
- Live announcement for important status changes.
- Form labels, help text and field-level errors.
- Color contrast and non-color status cues.
- Reduced motion support.
- Screen-reader descriptions for maps/charts and accessible alternative views.

---

# 5. Phase 1 — Institutional Home Portal and Navigation

## 5.1 Objective

Transform Home into the approved institutional service-discovery portal and establish the five-destination navigation architecture without deleting existing module capabilities or breaking routes.

## 5.2 Source files in scope

Primary: `src/App.tsx`, `src/components/HomeScreen.tsx`, `src/components/shell/AppShell.tsx`, `src/components/shell/SidebarNavigation.tsx`, `src/components/shell/MobileNavigationDrawer.tsx`, `src/lib/navigation.ts`, `src/lib/informationArchitecture.ts`, `src/lib/permissions.ts`, `src/lib/designTokens.ts`, `src/index.css`, `src/components/ui/FeedbackAndContext.tsx`, `src/i18n/translations.ts`.

Supporting: `src/tests/uiAndNavigation.test.ts`, `src/tests/phase8UxAndIntegration.test.ts`, `src/tests/phase5ResponsiveAccessibility.test.tsx`, permission/security tests.

## 5.3 Implementation work packages

1. Reconcile every navigation registry and produce a single canonical five-destination definition.
2. Implement institutional portal header, context strip, department directory, service discovery and role-aware priority widgets.
3. Reclassify existing HomeScreen sections into Home, Department Command Center, Performance, My Activities or secondary utilities.
4. Add/verify department card navigation and validated department context.
5. Preserve all current route keys and deep-link behavior.
6. Remove module directories from ordinary primary navigation, not from module capability or route authorization.
7. Align desktop, drawer and mobile bottom navigation.
8. Verify search, notification, profile, lock and offline status controls.
9. Add tests for five destinations, department access and restricted navigation.

## 5.4 Required tests

- Exactly five ordinary-user primary destinations appear in correct order.
- Admin-only entries remain role-scoped.
- All module routes still resolve for authorized users.
- Department cards use official D01–D18 names and codes.
- Unauthorized department navigation is denied by both UI and server/API.
- Context is retained through destination navigation and back navigation.
- No duplicate Home/Performance analytics panels.
- Mobile nav and drawer pass keyboard/focus/overflow checks.
- Offline state and session lock remain functional.

## 5.5 Deliverables and gate G1

- Updated navigation registry and screen map.
- Implemented Home portal.
- Responsive desktop/mobile shell.
- Department route/context contract.
- Tests and screenshots at defined breakpoints.
- Updated screen and action registers.

**G1 passes only when** the five-destination model is consistent across all shell surfaces, routes and permissions remain intact, and the Home portal contains no fabricated metrics or department mappings.

---

# 6. Phase 2 — Department Command Center

## 6.1 Objective

Create a department-scoped management workspace that is visually distinct from the institutional Home Portal and institution-wide Performance dashboard.

## 6.2 Source files in scope

`src/App.tsx`, `src/lib/navigation.ts`, `src/lib/informationArchitecture.ts`, `src/lib/permissions.ts`, `src/components/HomeScreen.tsx`, `src/components/DashboardView.tsx`, `src/components/PlanningManagementWorkspace.tsx`, `src/components/ReportingManagementWorkspace.tsx`, `src/components/ApprovalsWorkspace.tsx`, `src/components/MeAndAgTools.tsx`, relevant services and KPI calculation modules.

## 6.3 Component proposal

- `DepartmentCommandCenterPage`
- `DepartmentIdentityHeader`
- `DepartmentKpiGrid`
- `DepartmentPlanProgressPanel`
- `DepartmentBudgetPanel`
- `DepartmentWorkQueue`
- `DepartmentApprovalSummary`
- `DepartmentPerformancePanel`
- `DepartmentActivityTimeline`
- `DepartmentEvidenceSummary`
- `DepartmentQuickActions`
- `DepartmentDataFreshness`

These are proposed component boundaries. Reuse existing components when they already satisfy the contract; do not create wrappers without a clear responsibility.

## 6.4 Implementation work packages

1. Resolve dedicated route or validated equivalent.
2. Implement department identity and access validation.
3. Define KPI catalog with source, formula, unit, period, aggregation and freshness.
4. Build plan/budget/task/approval/report/performance panels from existing data services.
5. Add department-scoped navigation to Operations Board, Planning & Reports, Approvals and Performance.
6. Ensure no cross-department data exposure.
7. Preserve M14 as authoritative M&E and M15 confidentiality.
8. Add role-specific panel visibility without duplicating business rules.

## 6.5 Required tests

- D01–D18 directory and route resolution against authoritative register.
- User assigned to one department cannot fetch another department's data by changing route/filter/API argument.
- Cross-department roles see only permitted scopes.
- KPI calculations match source records and formulas.
- Missing data, zero and stale data are distinct.
- Budget and closed-period controls enforced.
- M15/HR sensitive fields not exposed through dashboard summaries.
- Department context survives child navigation.

## 6.6 Deliverables and gate G2

- Department Command Center screen and component map.
- KPI dictionary and traceability matrix.
- Route/access contract.
- Responsive tests and role screenshots.
- G2 passes when department context, metrics, permission scopes and links are all traceable and tested.

---

# 7. Phase 3 — Operations Board and Task Accountability

## 7.1 Objective

Deliver the approved Kanban-style task execution experience as a projection of authoritative task/assignment records and WF-04 governance.

## 7.2 Source files in scope

`src/components/PlanningManagementWorkspace.tsx`, `src/components/ApprovalsWorkspace.tsx`, `src/lib/workflowEngine.ts`, `src/lib/apiContracts.ts`, `src/lib/backendClient.ts`, `server/routes/apiV1.ts`, `server/services/workflowGovernanceService.ts`, `server/services/activityAndPlanningService.ts`, relevant database migrations and tests.

## 7.3 Component proposal

- `OperationsBoardPage`
- `OperationsBoardHeader`
- `TaskSummaryCards`
- `TaskKanbanBoard`
- `TaskBoardColumn`
- `TaskCard`
- `TaskDetailWorkspace`
- `TaskAssignmentPanel`
- `TaskProgressPanel`
- `TaskEvidencePanel`
- `TaskReviewPanel`
- `TaskCalendarView`
- `TaskAuditTimeline`

## 7.4 Implementation work packages

1. Trace the existing canonical task entity, API and database table; preserve stable task IDs.
2. Implement board query/projection and status-to-lane mapping.
3. Add filters and scoped counts.
4. Implement task details and assignment/progress/evidence panels using existing handlers/services.
5. Route approval decisions through the canonical workflow API.
6. Preserve offline queue and idempotent retry semantics.
7. Make Returned visible as explicit rework, not silently open.
8. Add timeline/calendar views only as projections of the same task records.
9. Keep drag/drop from mutating status outside canonical transitions.

## 7.5 Required tests

- Lane projection matches canonical state.
- Completed is only shown after the canonical completion transition.
- Returned tasks are visible and actionable only within permissions.
- SoD rules prevent creator/submitter approving their own work.
- Return reason minimum length enforced.
- Idempotent retries do not duplicate transitions.
- Stale revision returns conflict and UI refreshes safely.
- Evidence links are authorized and integrity-checked.
- Offline create/update/retry/reconnect does not duplicate or lose tasks.

## 7.6 Deliverables and gate G3

- Operations Board screen and task-detail workspace.
- Canonical lane/state mapping.
- API contract and workflow regression suite.
- Offline behavior test report.
- G3 passes only when board operations preserve server-authoritative WF-04, audit, SoD, concurrency and offline guarantees.

---

# 8. Phase 4 — Service Map and Evidence Center

## 8.1 Objective

Deliver a unified geospatial monitoring and evidence-review experience by reusing the existing GIS, location and evidence infrastructure.

## 8.2 Source files in scope

`src/components/OromiaMapView.tsx`, `src/components/GoogleSatelliteMapView.tsx`, `src/components/PlanningHrLocationsReports.tsx`, `src/lib/locationHierarchy.ts`, `src/lib/locationIds.ts`, `src/lib/geoValidation.ts`, `src/lib/oromiaGeoValidator.ts`, `server/services/organizationAndGeoService.ts`, `server/services/evidenceAndGovernanceService.ts`, `server/routes/apiV1.ts`, offline storage/sync and M15 security tests.

## 8.3 Component proposal

- `ServiceMapEvidenceCenterPage`
- `ServiceMapHeader`
- `GeographicScopeSelector`
- `MapLayerControls`
- `MapCanvas` (adapter/reuse of `OromiaMapView`)
- `MapSelectionDetails`
- `FieldMonitoringPanel`
- `EvidenceRegisterPanel`
- `EvidencePreviewDrawer`
- `EvidenceVerificationPanel`
- `GeographicActivityTimeline`
- `OfflineMapStatus`

## 8.4 Implementation work packages

1. Map existing GIS data sources, location hierarchy and coordinate provenance.
2. Compose the existing map into the new layout; do not introduce a second authoritative map store.
3. Add authorized map-to-record deep links.
4. Implement field monitoring and evidence list/detail/verification panels.
5. Preserve verified GPS vs estimated centroid distinctions.
6. Add data freshness and offline basemap status.
7. Enforce M15/HR confidentiality in markers, popups, search, export, offline cache and evidence preview.
8. Preserve GeoJSON import validation and rollback controls.

## 8.5 Required tests

- Official location hierarchy and identifiers match source registers.
- No fabricated coordinates; coordinate provenance retained.
- Verified GPS and estimated centroid visually and semantically distinct.
- Unauthorized records do not appear in markers, popups, search, counts, exports or offline cache.
- Evidence preview and verification are permission-checked and audited.
- Offline map state and stale-data labeling are correct.
- GIS filters and map selections preserve department/location/period context.

## 8.6 Deliverables and gate G4

- Service Map & Evidence Center screens.
- GIS/evidence data-flow and permission matrix.
- Coordinate provenance and offline behavior report.
- M15 negative security tests.
- G4 passes when GIS/evidence data are traceable, authorized, offline-aware and auditable.

---

# 9. Phase 5 — Complete Integration, Consolidation and System-Wide Validation

## 9.1 Objective

Integrate the four experiences into one coherent application shell and validate complete cross-experience journeys without duplicating domain services or stores.

## 9.2 Integration architecture

- One application shell and five primary destinations.
- Four coordinated experiences (Home Portal, Department Command Center, Operations Board, Service Map & Evidence Center).
- Shared context: user, role, department, functional area, canonical activity, location, reporting period and period tier.
- Shared authorization and route guard.
- Shared form/table/feedback primitives.
- Existing domain services for plans, tasks, workflow, evidence, GIS, M&E, reports, documents, notifications and audit.
- Existing offline storage and synchronization.

## 9.3 Cross-experience journeys

### Journey A — Plan to completion

Planning & Reports → approved plan activity → My Activities/Operations Board → field execution → evidence attachment → submit → Approvals → approval → completed task → Performance/M14 rollup.

### Journey B — Field observation to corrective action

Service Map → select authorized location → field observation → evidence capture → corrective action/task → assignment → progress → verification → reporting.

### Journey C — Department management

Home → select department → Department Command Center → inspect KPI/work queue → open task/report/approval → perform authorized action → return to department context.

### Journey D — Confidential M15

Authorized case officer/Admin opens M15 → confidential workflow → restricted evidence → controlled decision → redacted audit. No case details may appear in general portal, dashboard, map, search, notifications, exports or offline data for unauthorized roles.

## 9.4 Integration work packages

1. Finalize route and navigation registry.
2. Finalize shared context contract and propagation.
3. Reconcile department/functional-area/module mapping from authoritative registers.
4. Integrate shared loading/error/empty/offline states.
5. Integrate shared forms/tables and design tokens.
6. Validate all workflows and API contracts.
7. Validate offline state and Android bridge behavior.
8. Reconcile all 19 existing screens plus new named views in screen register.
9. Run regression, accessibility, security and performance tests.

## 9.5 Required system-wide tests

- Five destination visibility and route active states across desktop/mobile.
- Direct-link and back-navigation compatibility.
- Department and period context continuity.
- Plan→task→evidence→approval→performance data traceability.
- WF-01–WF-10 transition regression.
- D01–D18 / FA-01–FA-06 / M01–M15 reconciliation.
- M14 authoritative indicator behavior.
- M15 isolation and negative tests.
- Offline queue, conflict and retry behavior.
- Data integrity and export regression.
- Android WebView navigation and native bridge regression.

## 9.6 Deliverables and gate G5

- Integrated route/component architecture.
- Updated screen, action, data and permission traceability registers.
- Cross-experience E2E test report.
- Responsive/accessibility report.
- Offline/Android regression report.
- Defect register and resolution evidence.
- G5 passes when every cross-experience journey works against canonical data and permissions without duplicated business logic.

---

# 10. Phase 6 — Comprehensive Audit, Stabilization and Final Acceptance

## 10.1 Objective

Perform final evidence-based acceptance of architecture, UI, backend, database, workflow, security, GIS, offline behavior, Android, performance, accessibility and maintainability.

## 10.2 Audit domains

1. Architecture and service ownership.
2. Four approved experiences and screen register.
3. Five-destination navigation and route compatibility.
4. D01–D18 / FA-01–FA-06 / M01–M15 / PM1–PM3 preservation.
5. Backend API and error handling.
6. Database schema, migration, integrity and backup/restore.
7. WF-01–WF-10 and approval governance.
8. GIS, location provenance and evidence integrity.
9. Authentication, authorization, M15/HR confidentiality and security.
10. Offline persistence, synchronization, conflict recovery and data durability.
11. Android WebView, bridge, permissions and device behavior.
12. Performance, scalability and query/render behavior.
13. Responsive design, localization and accessibility.
14. Maintainability, documentation and test quality.
15. Release/deployment/recovery readiness.

## 10.3 Defect severity and disposition

- **Critical:** data loss, unauthorized confidential disclosure, serious integrity failure, or security compromise. Blocks release.
- **High:** major workflow, authorization, security, operational or data integrity defect. Blocks affected release scope and normally blocks production acceptance.
- **Medium:** material functional or usability issue. Must be corrected or explicitly accepted with owner, impact and deadline.
- **Low:** minor visual/cosmetic issue. Document and schedule.

Each defect requires ID, reproduction, expected/actual result, severity, root cause, affected files/services, corrective change, regression test, owner, status and retest evidence.

## 10.4 Validation commands and evidence

Run the commands defined by the actual root `package.json` and the package manager approved at Phase 0. The archive's `package.json` exposes `lint` (`tsc --noEmit`), `test` (`vitest run --file-parallelism=false`) and `build` (`vite build`). Do not assume a lockfile strategy until the root manifest and lockfile have been reconciled.

Required evidence:

- Exact environment/runtime/toolchain versions.
- Exact dependency installation command and lockfile hash.
- Exact lint/typecheck/test/build commands.
- Exit code and full summary of passed/failed/skipped tests.
- Backend integration and API contract test results.
- SQLite integrity, foreign-key, migration and backup/restore test results.
- Security scan and negative authorization test results.
- Browser/responsive/accessibility results.
- Android build, install, offline restart, camera/file/GPS and TalkBack results where device/toolchain available.
- Defect register and retest evidence.

Historical reports in the archive may describe prior results. They are not a substitute for a fresh execution against the final source tree. In particular, the archive's UI/UX report describes historical lint/build results and 187/189 tests passing, with two reported test issues and Android device validation outstanding. Re-run them on the final integrated tree.

## 10.5 Final acceptance gates

| Gate | Required evidence |
|---|---|
| G6-01 | Source baseline and read-only backup/hash manifest verified |
| G6-02 | Phase 0 dependency, test and architecture gate passed |
| G6-03 | Four approved experiences implemented and verified |
| G6-04 | Exactly five ordinary-user primary destinations and route compatibility verified |
| G6-05 | Department/functional-area/module mappings reconciled |
| G6-06 | Backend and database tests passed |
| G6-07 | Workflow and approval governance passed |
| G6-08 | GIS and evidence tests passed |
| G6-09 | M14/M15 and HR confidentiality tests passed |
| G6-10 | Security and privacy gates passed |
| G6-11 | Offline synchronization and recovery passed |
| G6-12 | Android validation passed or formally scoped as external blocker with approval |
| G6-13 | Performance, responsive and accessibility criteria passed |
| G6-14 | Full test suite and production build passed |
| G6-15 | No unresolved critical/high defects |
| G6-16 | Deployment, backup and recovery documentation complete |
| G6-17 | Final documentation and release manifest complete |
| G6-18 | Product owner and technical acceptance recorded |

## 10.6 Final decision values

- **PASS — Approved for production:** all mandatory gates passed and signed off.
- **CONDITIONAL — Accepted with conditions:** no critical blockers; remaining conditions are explicitly accepted with owners/deadlines.
- **FAIL — Not approved:** one or more mandatory criteria failed.
- **BLOCKED — Insufficient evidence:** environment, source, approval or test evidence unavailable.

---

# 11. Required traceability and hand-off artifacts

The implementation team must maintain these registers as living project artifacts:

1. Screen register: every route, screen, owner component, role, responsive mode, status and test ID.
2. Navigation registry: five destinations, secondary routes, role visibility, route guard and deep-link behavior.
3. Department/functional-area/module traceability matrix: D01–D18, FA-01–FA-06, M01–M15 and PM1–PM3, sourced from authoritative project records.
4. KPI dictionary: definition, formula, data source, aggregation, period, freshness, owner and tests.
5. Action register: every visible control, handler/API, permission, side effect and audit requirement.
6. Workflow matrix: WF-01–WF-10 states, allowed actions, actor/SoD, return reasons, idempotency, concurrency and audit.
7. Evidence register: evidence types, linked entities, metadata, integrity, verification, retention and confidentiality.
8. GIS register: location ID, official hierarchy, CRS, coordinates, provenance, accuracy, source, verification and offline cache policy.
9. Permission matrix: role, department scope, route, entity/action, field-level confidentiality and server enforcement.
10. Responsive/accessibility matrix: screen widths, keyboard, touch, contrast, localization and assistive technology.
11. Defect register: severity, root cause, correction and retest evidence.
12. Release manifest: source hash, dependency lock hash, build artifact hashes, migrations, test evidence and rollback instructions.

---

# 12. Implementation order and change-control rules

## 12.1 Required order

1. Phase 0 baseline gate.
2. Phase 1 portal/navigation.
3. Phase 2 department command center.
4. Phase 3 Operations Board.
5. Phase 4 Service Map/Evidence Center.
6. Phase 5 integration and regression.
7. Phase 6 audit and acceptance.

## 12.2 Change-control rules

- Create a source checkpoint before each phase.
- Keep changes phase-scoped and reviewable.
- Update source manifests and change logs after each accepted phase.
- Use reversible database migrations for schema changes.
- Never remove or rename route/data/API contracts without a compatibility plan.
- No destructive database reset as a shortcut.
- No fabricated KPI, department mapping, location, GPS coordinate, evidence status or provider data.
- No client-only authorization or workflow enforcement.
- No unreviewed changes to M15 or HR confidentiality.
- Do not mark acceptance tests passed until the test command has actually run and evidence is saved.

---

# 13. Current status and explicit limitations

This hand-off is specification work, not implementation work. The supplied archive contains a substantial existing application and documentation, including the 19-screen register, workflow matrix, UI/UX implementation report and Phase 1–8 engineering documents. The source itself includes existing Home and analytics dashboards, task/approval workspaces, GIS, M14/M15, offline infrastructure and Android shell.

However, the following must be treated as outstanding until freshly verified:

- The single canonical five-destination navigation registry and its consistency across all shell surfaces.
- The exact Department Command Center route and context implementation.
- The final visual separation of Home Portal, Department Command Center and institution-wide Performance analytics.
- The actual implementation of the four approved screen compositions.
- The complete Operations Board lane projection and server-authoritative transition behavior.
- The complete Service Map/Evidence Center composition and M15 negative security coverage.
- Dependency lockfile reproducibility and current clean install.
- Fresh full lint/test/build and server integration execution.
- Current database migration/parity and backup/restore verification.
- Android build/device/TalkBack validation in an Android-capable environment.

The source archive's own `docs/UI_UX_IMPLEMENTATION_REPORT.md` describes earlier lint/build success and a historical 187/189 test result, plus two outstanding test issues and Android validation not executed in that environment. The current integrated result must be established by a fresh run after implementation.

**No source files in the included original archive have been changed by this hand-off preparation.** The package contains the original source archive, references, images and implementation specifications. A later implementation delivery must include a separate modified source archive and a real test/acceptance report.

---

# Appendix A — Four approved visual references

- Institutional Home Portal: `approved_images/01_Institutional_Home_Portal_Approved.png`
- Operations Board: `approved_images/02_Operations_Board_Approved.png`
- Department Command Center: `approved_images/03_Department_Command_Center_Approved.png`
- Service Map & Evidence Center: `approved_images/04_Service_Map_Evidence_Center_Approved.png`

# Appendix B — Original source and governing references

- Original project: `source/BQQU_SMART_source_original.zip`
- Approved UI/UX improvement specification: `reference/BQQU_SMART_Approved_UI_UX_Improvement_Specification.pdf`
- Governing specification Version 1.1: `reference/BQQU_SMART_Governing_Specification_Version_1.1.docx`
- Original source documentation remains available inside the source archive under `docs/`, including `SCREEN_REGISTER.md`, `BUTTON_AND_ACTION_REGISTER.md`, `DASHBOARD_DESIGN_SPECIFICATION.md`, `WORKFLOW_MATRIX.md`, `PERMISSION_MATRIX.md`, `DATA_MODEL_REGISTER.md`, `UI_UX_IMPLEMENTATION_REPORT.md`, `phase8/` reports, and `audit/` reports.
