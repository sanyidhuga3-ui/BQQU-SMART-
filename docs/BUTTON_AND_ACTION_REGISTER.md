# Button & Action Handler Register (`BUTTON_AND_ACTION_REGISTER.md`)

| Item ID | Parent Screen | Control Label | Event Handler | Persistence & Audit | Status |
|---|---|---|---|---|---|
| BTN-01 | Top Header | `Documents`, `Home`, `Dashboard`, `Activities`, `Oromia GIS`, `Reports` | `navigate(route)` | Client state route switch | Active |
| BTN-02 | `HomeScreen` | Quick Actions (`Register Farmer`, `Log Field Visit`, `Stock Movement`, `New Document`, `Oromia GIS Map`) | `onNavigate(route, 'create' / 'map')` | Navigates to target form/map | Active |
| BTN-03 | `ActivityViews` | `Save Draft Offline`, `Submit for Verification` | `handleSubmitForm()` -> `onSaveRecord` | `BQQU_SMART_STATE` + Audit Log | Active |
| BTN-04 | `ActivityViews` | `Verify`, `Approve Official`, `Return` | `canVerifyOrApproveEntity` -> `onTransitionRecord` | `BQQU_SMART_STATE` + Audit Log | Active |
| BTN-05 | `ActivityViews` (M02) | `Capture Field GPS` | `navigator.geolocation.getCurrentPosition` | Sets `VERIFIED_GPS` coords | Active |
| BTN-06 | `ActivityViews` (M11) | `Scan / Decode QR` | `<CameraScannerModal onQrDetected />` | Decodes payload locally | Active |
| BTN-07 | `DocumentManagerView` | `Save Current`, `Save as New Version`, `Submit`, `Approve`, `Return`, `Reject`, `Duplicate`, `Archive`, `Restore`, `Delete`, `Copy Body`, `Paste Clipboard`, `Log Distribute`, `Share`, `Print`, `Export JSON`, `Import JSON`, `Attach File`, `Camera Capture`, `Detach` | Dedicated handlers in `DocumentManagerView.tsx` | `BQQU_SMART_STATE` + IndexedDB blobs + Audit Log | Active |
| BTN-08 | `LocationAdministrationView` | `Validate & Add Administrative Unit`, `Validate & Preview Import`, `Confirm & Commit Dataset Update` | `handleAddUnit`, `parseAndPreviewGeoImport`, `onCommitGeoImport` | `BQQU_SMART_STATE` + Audit Log | Active |
| BTN-09 | `OromiaMapView` | `ZoomIn`, `ZoomOut`, `Fit Oromia`, `Reset`, `Export CSV`, `Fullscreen`, Layer checkboxes | Leaflet map instance + CSV export | Pure offline | Active |
| BTN-10 | `GovernanceAndCommandCentre` | `Export Backup Package`, `Select & Verify Backup File`, `Reset Seed State` | `createStateBackupPackage`, `parseAndVerifyBackupPackage` | Verified restore + Audit Log | Active |
| BTN-11 | `PlanningManagementWorkspace` | `Save Strategic/Annual/Quarterly/Monthly/Weekly Plan`, `Equal-Split Q1–Q4`, `Transition Stage` (14 stages), `Revision History`, `Export Excel / Print` | `onSave*Plan`, `allocateAnnualEqualSplit`, `canTransitionPlanStatus`, `exportExcelWorkbook` | `BQQU_SMART_STATE` + `revisions[]` + `auditLog` | Active |
| BTN-12 | `PlanningManagementWorkspace` | `Log Monitoring Visit`, `Save Budget Line`, `Open/Advance Corrective Action`, `List/Board/Calendar/Timeline` switch | `onSaveMonitoringRecord`, `onSaveBudgetAllocation`, `onSaveCorrectiveAction` | `BQQU_SMART_STATE` + `auditLog` | Active |
| BTN-13 | `ReportingManagementWorkspace` | `Launch 10-Step Wizard`, `Save Incomplete Draft`, `Submit Report`, `Review / Verify / Approve / Return`, `Attach Evidence` | `onSaveReport`, `canTransitionReportStatus`, `saveAttachmentBlob` | `BQQU_SMART_STATE` + IDB + `auditLog` | Active |
| BTN-14 | `ReportingManagementWorkspace` | `Create/Publish O4 Template Version`, `Add Section / Field (19 Types)`, `Auto-Populate Authorized Data`, `Toggle Manual Override`, `Export Excel (.xls)`, `Print / PDF` | `onSaveO4Template`, `populateAndRecalculateO4Fields`, `onSaveO4Report`, `exportExcelWorkbook`, `dispatchInstitutionalPrint` | `BQQU_SMART_STATE` + `auditLog` | Active |
