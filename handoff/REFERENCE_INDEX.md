# Source and Reference Index

The following are the key source files and reports inspected to prepare the hand-off. The full originals remain inside `source/BQQU_SMART_source_original.zip`.

## Application source
- `src/App.tsx`
- `src/components/HomeScreen.tsx`
- `src/components/DashboardView.tsx`
- `src/components/PlanningManagementWorkspace.tsx`
- `src/components/ApprovalsWorkspace.tsx`
- `src/components/OromiaMapView.tsx`
- `src/components/ActivityViews.tsx`
- `src/components/ParentModuleWorkspace.tsx`
- `src/components/shell/AppShell.tsx`
- `src/components/shell/SidebarNavigation.tsx`
- `src/lib/navigation.ts`
- `src/lib/informationArchitecture.ts`
- `src/lib/moduleConsolidation.ts`
- `src/lib/permissions.ts`
- `src/lib/workflowEngine.ts`
- `src/lib/designTokens.ts`
- `server/routes/apiV1.ts`
- `server/services/workflowGovernanceService.ts`
- `server/services/evidenceAndGovernanceService.ts`
- `server/services/organizationAndGeoService.ts`

## Governing documentation
- `docs/SCREEN_REGISTER.md`
- `docs/BUTTON_AND_ACTION_REGISTER.md`
- `docs/DASHBOARD_DESIGN_SPECIFICATION.md`
- `docs/WORKFLOW_MATRIX.md`
- `docs/PERMISSION_MATRIX.md`
- `docs/DATA_MODEL_REGISTER.md`
- `docs/UI_UX_IMPLEMENTATION_REPORT.md`
- `docs/phase8/01_NAVIGATION_AND_SIX_AREA_INTEGRATION.md`
- `docs/phase8/02_ROLE_DASHBOARDS_AND_SHARED_SYSTEM.md`
- `docs/phase8/06_PHASE8_ACCEPTANCE_REPORT.md`
- `docs/audit/REASSESSMENT_2026-12-14.md`
- `docs/phaseA/PHASE_A_SOURCE_BASELINE_REPORT.md`
- `docs/phaseA/DEPENDENCY_REPRODUCIBILITY_REPORT.md`

## Test files
The source archive contains 22 tests under `src/tests/`, including navigation, module consolidation, workflow governance, offline sync, responsive/accessibility, security, reporting and integration suites. Their presence does not mean they passed during this hand-off preparation; see the Phase 6 requirements for fresh execution.
