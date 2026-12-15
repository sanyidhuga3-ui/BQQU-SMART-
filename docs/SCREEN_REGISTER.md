# Screen Register (`SCREEN_REGISTER.md`)

| Item ID | Route Key | Screen Name | Primary Component | Role Access | Existing / Required Status | Verification |
|---|---|---|---|---|---|---|
| SCR-01 | `home` | Institutional Home Portal (Department Directory & Service Discovery) | `HomeScreen.tsx` | All 7 roles | Implemented (Phase 1 Redesign) | Tested (`uiAndNavigation.test.ts`, `phase5RedesignIntegration.test.ts`, `vite build`) |
| SCR-02 | `dashboard` | Institutional Analytics Dashboard | `DashboardView.tsx` | All 7 roles | Implemented | Verified (`vite build`) |
| SCR-02B | `department` | Department Command Center (`D01`–`D18`) | `DepartmentCommandCenterPage.tsx` + `departmentAnalytics.ts` | Department-scoped (`D01`–`D18`, M15/HR isolated) | Implemented (Phase 2) | Tested (`phase2DepartmentCommandCenter.test.ts`) |
| SCR-03 | `apps` | Activities Directory (M01–M15) | `ActivityViews.tsx` | Role-scoped | Implemented | Verified (`vite build`) |
| SCR-04 | `m01`–`m13` | Operational Module Workspaces (M01–M13) | `ActivityViews.tsx` | Role-scoped | Implemented | Verified (`vite build`) |
| SCR-05 | `m14` | Monitoring & Evaluation (M14) | `MeAndAgTools.tsx` | All except restricted | Implemented | Tested (`bqqu.test.ts`) |
| SCR-06 | `m15` | Confidential Grievance Vault (M15) | `ActivityViews.tsx` | `CASE_OFFICER`, `ADMIN` | Implemented | Tested (`bqqu.test.ts`) |
| SCR-07 | `planning`, `tasks` | Planning Management & Approvals Workspace | `PlanningManagementWorkspace.tsx` | All 7 roles (20 granular PR permissions) | Implemented (Strategic/Annual/Quarterly/Monthly/Weekly/Daily/Budget/CA/14-Stage Lifecycle) | Tested (`bqqu.test.ts` + `vite build`) |
| SCR-07B | `tasks`, `planning` (`weekly_daily`) | Operations Board & Task Detail Drawer (6 WF-04 Lanes) | `OperationsBoardPage.tsx` + `TaskDetailDrawer.tsx` | All 7 roles (SoD + >=4 char return reason + M15 isolated) | Implemented (Phase 3) | Tested (`phase3OperationsBoard.test.ts`) |
| SCR-07C | `locations` (`map`, `evidence`) | Service Map & Evidence Center | `ServiceMapEvidenceCenter.tsx` + `OromiaMapView.tsx` | All read (M15/HR excluded); `SUPERVISOR`/`ADMIN` manage | Implemented (Phase 4) | Tested (`phase4ServiceMapEvidence.test.ts`) |
| SCR-08 | `hr` | Human Resource Management | `PlanningHrLocationsReports.tsx` | Overview all; PII `HR_MANAGER`/`ADMIN` | Implemented | Verified (`vite build`) |
| SCR-09 | `locations` (`hierarchy`, `quality`, `importer`) | Location Administration & Oromia GIS | `PlanningHrLocationsReports.tsx` + `ServiceMapEvidenceCenter.tsx` + `OromiaMapView.tsx` | All read; `SUPERVISOR`/`ADMIN` manage | Implemented (`F-08` `registry`->`hierarchy` fixed) | Tested (`bqqu.test.ts`, `phase4ServiceMapEvidence.test.ts`) |
| SCR-10 | `reports` | Reporting Management, O4 Framework & 8 Analytics Categories | `ReportingManagementWorkspace.tsx` + `PlanningHrLocationsReports.tsx` | All 7 roles (M15/HR redacted) | Implemented (16-metric Dashboard, Register, 10-Step Wizard, Periods, Templates A–F, Configurable O4 & Builder, 8 Analytics) | Tested (`bqqu.test.ts` + `vite build`) |
| SCR-11 | `agtools` | Offline Agricultural Utilities | `MeAndAgTools.tsx` | All 7 roles | Implemented | Verified (`vite build`) |
| SCR-12 | `documents` | Document Control & Dossiers | `DocumentManagerView.tsx` | All 7 roles (tier-scoped) | Implemented | Tested (`bqqu.test.ts`) |
| SCR-13 | `configuration` | Configuration Centre | `GovernanceAndCommandCentre.tsx` | `ADMIN` | Implemented | Verified (`vite build`) |
| SCR-14 | `notifications` | Institutional Alerts & Triage | `GovernanceAndCommandCentre.tsx` | All 7 roles | Implemented | Verified (`vite build`) |
| SCR-15 | `search` | Global Offline Search | `GovernanceAndCommandCentre.tsx` | All 7 roles (redacted) | Implemented | Verified (`vite build`) |
| SCR-16 | `profile` | Operator Profile & Role Switcher | `GovernanceAndCommandCentre.tsx` | All 7 roles | Implemented | Verified (`vite build`) |
| SCR-17 | `users` | User & Role Administration | `GovernanceAndCommandCentre.tsx` | `ADMIN` | Implemented | Verified (`vite build`) |
| SCR-18 | `audit` | Institutional Audit Trail | `GovernanceAndCommandCentre.tsx` | `SUPERVISOR`, `CASE_OFFICER`, `HR_MANAGER`, `ADMIN` | Implemented | Verified (`vite build`) |
| SCR-19 | `storage` | Offline Storage & Backup/Restore | `GovernanceAndCommandCentre.tsx` | All 7 roles | Implemented | Tested (`bqqu.test.ts`) |
