# BQQU SMART — Authoritative Department Traceability Matrix & Conflict Reconciliation

> **Governing Baseline**: Spec v1.1 + UI/UX Hand-Off (`handoff/BQQU_SMART_UIUX_IMPLEMENTATION_HANDOFF.md`) + `src/data/approvedBaseline/` + SQLite Schema v10 (`data/bqqu_smart.sqlite`, 58 tables).  
> **Machine-Readable Counterpart**: `docs/department_traceability_matrix.json`.

---

## 1. Verified Baseline Totals (Zero-Invention Preservation)

| Metric | Verified Value | Authoritative Source |
|---|---:|---|
| Official Institutional Departments | **18** (`D01`–`D18`) | `src/data/approvedBaseline/departments.json`, `institutional_departments` |
| Legacy Runtime Departments | **12** (`dept-*`) | `departments` table in SQLite |
| Source Register Activity Rows | **3,555** | `AUTHORITATIVE_BASELINE_TOTALS.sourceRegisterRows` |
| Canonical Deduplicated Activities | **3,256** | `src/data/approvedBaseline/activities.json`, `canonical_activities` |
| Confirmed Duplicate Groups | **264** (`299` redundant consolidated) | `duplicateLog.json`, `activity_duplicate_groups` |
| Unresolved Measurement Units | **641** (`Unit needs department confirmation`) | `DEC-002` / `activities.json` |
| Historical Non-Numeric Markers | **151** | `activities.json` |
| Six Functional Areas | **6** (`FA-01`–`FA-06`) | `src/lib/informationArchitecture.ts` |
| Operational Modules | **15** (`M01`–`M15`, with `M01–M03`→`PM1`, `M05–M07`→`PM2`, `M08–M09`→`PM3`) | `src/lib/moduleConsolidation.ts`, `module_parents`, `module_hierarchy_map` |
| Shared Services | **18** (`SVC-01`–`SVC-18`) | `src/lib/apiContracts.ts` |
| Canonical Workflows | **10** (`WF-01`–`WF-10`, under `BQQU-ACTIVE-WF-SPEC-1.2`) | `src/lib/workflowEngine.ts`, `workflow_definitions` |
| SQLite Database Tables | **58** (schema v10) | `server/db/migrations.ts`, `data/bqqu_smart.sqlite` |
| Active Runtime Roles vs. Proposed BPR Roles | **7** runtime (`EXTENSION_OFFICER`..`ADMIN`) / **8** proposed (`EXPERT`..`READ_ONLY_MGMT`) | `DEC-005`, `DEC-011`, `institutional_role_reconciliation` |
| Open Institutional Governance Decisions | **11** (`DEC-001`–`DEC-011`) | `institutional_decisions` |

---

## 2. Master End-to-End Traceability Chain (`D01–D18 → FA → M → PM → SVC → WF → DB`)

| Dept | Official Name (Source Worksheet) | Org Unit & Legacy FK | Primary Module | Open Workspace Modules (`M15` isolated) | Parent Modules (`PM1–PM3`) | Functional Areas | Canonical Activities (`Unresolved Units`) | Primary Report Category | Governing Workflows |
|---|---|---|---|---|---|---|---:|---|---|
| **D01** | Agricultural Extension (`Garee Eksteeshinii`) | `org-dept-d01` / `dept-ext-gis` | `M02` | `M01, M02, M03, M14` | `PM1` | `FA-01, FA-02, FA-03, FA-04, FA-06` | `274` (`46`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-06, WF-07, WF-08, WF-09` |
| **D02** | Food Technology and Nutrition System (`Garee Tech_Nyaata_sirna_Nyataa`) | `org-dept-d02` / `dept-crop-prod` | `M03` | `M03, M10, M13` | `PM1` | `FA-01, FA-04` | `85` (`19`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D03** | Crop Development and Plant Protection (`Garee Misoo_Midhaan fi E_Biqil`) | `org-dept-d03` / `dept-crop-prod` | `M10` | `M02, M04, M10, M11` | `PM1` | `FA-01, FA-03, FA-04, FA-05` | `572` (`99`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-06, WF-07, WF-08, WF-09` |
| **D04** | Agricultural Mechanization and Input Use (`Garee Makanayze_itt_F_G_Qonnaa`) | `org-dept-d04` / `dept-input-supply` | `M04` | `M04, M10, M11` | `—` | `FA-01, FA-04, FA-05` | `98` (`25`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D05** | Agribusiness (`Garee Agrii Bizinesii`) | `org-dept-d05` / `dept-crop-prod` | `M11` | `M10, M11, M14` | `—` | `FA-01, FA-02, FA-03, FA-04, FA-06` | `33` (`5`) | `B_CHU_EMPLOYMENT` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D06** | Rural Job Creation (`Garee Carraa Hojii Uummu`) | `org-dept-d06` / `dept-food-sec` | `M11` *(Conflict)* | `M03, M10, M12, M14` *(Conflict: M11 omitted)* | `PM1` | `FA-01, FA-02, FA-03, FA-04, FA-06` | `109` (`37`) | `A_AG_LAND` *(Conflict)* | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D07** | Watershed and Forest Development (`Garee Misooma Sululaa`) | `org-dept-d07` / `dept-forest-nursery` | `M08` | `M08, M09, M14` | `PM3` | `FA-01, FA-02, FA-03, FA-04, FA-06` | `469` (`101`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D08** | Soil Fertility Improvement (`Garee Fooya'insa Gabina Biyyee`) | `org-dept-d08` / `dept-forest-nursery` | `M08` | `M02, M04, M08` | `PM1, PM3` | `FA-01, FA-03, FA-04, FA-05` | `55` (`17`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-06, WF-07, WF-08, WF-09` |
| **D09** | Food Security (`Garee Wabii Nyaataa`) | `org-dept-d09` / `dept-food-sec` | `M13` | `M13, M14` *(M15 isolated)* | `—` | `FA-01, FA-02, FA-03, FA-04, FA-05, FA-06` | `53` (`17`) | `A_AG_LAND` | `WF-01, WF-02, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D10** | Coffee, Tea and Spice Development (`Garee Bunaa Fi Shaayii`) | `org-dept-d10` / `dept-crop-prod` | `M10` | `M02, M10, M11` | `PM1` | `FA-01, FA-03, FA-04` | `364` (`61`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-06, WF-07, WF-08, WF-09` |
| **D11** | Livestock Breeding Improvement (`Garee Fooya'isa Sanyii Beey`) | `org-dept-d11` / `dept-livestock` | `M12` | `M02, M03, M12` | `PM1` | `FA-01, FA-03, FA-04` | `211` (`22`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-06, WF-07, WF-08, WF-09` |
| **D12** | Livestock Feed Distribution & Credit (`Gar_Raab_calla gudd_Beey_mi_Liq`) | `org-dept-d12` / `dept-livestock` | `M12` | `M04, M12` | `—` | `FA-01, FA-04, FA-05` | `52` (`21`) | `E_OPERATIONAL_M01_M15` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D13** | Rangeland Conservation & Feed (`Garee Kunuu_Laf_dhe_Nyaat_beeyl`) | `org-dept-d13` / `dept-livestock` | `M12` | `M08, M12` | `PM3` | `FA-01, FA-03, FA-04` | `23` (`8`) | `A_AG_LAND` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D14** | Irrigation Development & Scheme Quality (`Garee Jalissii`) | `org-dept-d14` / `dept-irr-ws-eng` | `M05` | `M05, M06, M07` | `PM2` | `FA-01, FA-02, FA-03, FA-04, FA-05` | `103` (`21`) | `E_OPERATIONAL_M01_M15` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D15** | Animal Health Services (`Garee Ee_Fayy_Beeylada`) | `org-dept-d15` / `dept-livestock` | `M12` | `M12, M14` | `—` | `FA-01, FA-02, FA-03, FA-04, FA-06` | `147` (`15`) | `C_BUDGET_EXPENDITURE` | `WF-01, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D16** | Irrigation Scheme Management & Participation (`Garee Bul_Iski_Hirm_Uumma`) | `org-dept-d16` / `dept-wua-gov` | `M07` | `M05, M07` *(M15 isolated)* | `PM2` | `FA-01, FA-03, FA-04, FA-05` | `39` (`11`) | `E_OPERATIONAL_M01_M15` | `WF-01, WF-02, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D17** | Environmental Protection (`Garee Eegumsa Naanno`) | `org-dept-d17` / `dept-forest-nursery` | `M09` | `M08, M09` *(M15 isolated)* | `PM3` | `FA-01, FA-03, FA-04, FA-05` | `239` (`52`) | `D_CONSOLIDATED` | `WF-01, WF-02, WF-03, WF-04, WF-05, WF-07, WF-08, WF-09` |
| **D18** | Land Administration & Cadastre (`Garee Lafaa`) | `org-dept-d18` / `dept-ext-gis` | `M01` | `M01, M02, M14` *(M15 isolated)* | `PM1` | `FA-01, FA-02, FA-03, FA-04, FA-05, FA-06` | `330` (`64`) | `D_CONSOLIDATED` | `WF-01, WF-02, WF-03, WF-04, WF-05, WF-06, WF-07, WF-08, WF-09` |

All 18 departments consume shared backend services `SVC-03` through `SVC-18` (with `SVC-01` & `SVC-02` handling authentication & session verification at API entry) and persist to the canonical SQLite tables (`institutional_departments`, `org_units`, `departments`, `canonical_activities`, `activities`, `plans`, `plan_revisions`, `budget_allocations`, `assignments`, `implementation_records`, `monitoring_observations`, `corrective_actions`, `indicators`, `performance_indicators`, `reports`, `report_revisions`, `documents`, `evidence_attachments`, `approvals`, `audit_events`, `notifications`).

---

## 3. Surfaced Source & Baseline Conflicts (Preserved Without Silent Resolution)

| Conflict ID | Affected Entities | Verified Conflict in Source Baseline | Runtime Mitigation / Governance Rule |
|---|---|---|---|
| **CONFLICT-MAP-01** | `D06` (`departments.json` vs. `referenceRegisters.ts`) | `departments.json` defines `D06.primaryModule = 'M11'`, whereas `DEPARTMENT_MODULE_RELATIONS['D06']` lists `['M03', 'M10', 'M12', 'M14']` (omitting `M11`). | Preserved verbatim without silently altering authoritative registers. `DepartmentCommandCenterPage` surfaces an explicit conflict disclosure badge on `D06` and restricts ordinary open metrics to `allowedModules` while retaining deep-link access where authorized. |
| **CONFLICT-MAP-02** | `D06` vs `D05` (`reportingEngine.ts`) | `DEPT_PRIMARY_REPORT_CATEGORY['D06']` is `'A_AG_LAND'` while `'D05'` (`Agribusiness`) holds `'B_CHU_EMPLOYMENT'`, even though `D06`'s Afaan Oromo worksheet (`Garee Carraa Hojii Uummu`) is Rural Job Creation (CHU). | Documented for Bureau sign-off (`DEC-001`..`DEC-011`). Department workspace allows accessing standardized reporting across authorized categories without hiding the mapping discrepancy. |
| **CONFLICT-DEPT-FK** | `departments` (12) vs `institutional_departments` (18) | Multiple canonical departments share `mappedLegacyDepartmentId` (e.g., `D01` & `D18` → `dept-ext-gis`; `D02/D03/D05/D10` → `dept-crop-prod`; `D07/D08/D17` → `dept-forest-nursery`; `D11/D12/D13/D15` → `dept-livestock`). | Legacy `departments.id` FK is retained for relational backwards compatibility, while canonical `department_code` (`D01`–`D18`) and `org_unit_id` (`org-dept-d01`..`org-dept-d18`) act as the authoritative departmental discriminators. |
| **CONFLICT-MOD-06-07** | `M06`, `M07` (`unkaaSeed.json` & `standardizedWorkbookSeed.ts`) | `unkaaSeed.json` tags `0` rows as `M06` (works sit in `budgetSeed.json` + `ag-0221`) and `0` rows as `M07` (`map-m07` references `ag-0019..ag-0033`, which belongs to `M05`). Runtime calculations route `M07` to provisional cooperative rollup `ag-1408`. | Flagged in `MODULE_TO_AREA_REGISTER` (`statusDiscrepancyResolution`). Both `M06` and `M07` remain `ACTIVE_OPERATIONAL` inside `PM2` and `D14`/`D16` department workspaces. |
| **CONFLICT-ROLES** | 7 runtime vs 8 proposed BPR roles | Runtime `RoleCode` enforces 7 roles (`EXTENSION_OFFICER`, `SUPERVISOR`, `STOREKEEPER`, `ENGINEER`, `CASE_OFFICER`, `HR_MANAGER`, `ADMIN`), whereas BPR draft policy references 8 proposed roles (`EXPERT`..`READ_ONLY_MGMT`). | Tracked under `DEC-005` & `DEC-011` via `PROPOSED_ROLE_RECOMMENDED_MAPPINGS` and `institutional_role_reconciliation`. Draft workflow policy `v0.4` stays strictly `DRAFT_NOT_ACTIVATED`. |
| **CONFLICT-UNITS-01** | `activities.json` (`DEC-002`) | **641** canonical activities remain `'Unit needs department confirmation'` and **151** contain historical non-numeric markers (`"`, `>>`, ranges). | Never auto-converted or fabricated. Plan math emits `unitConflictWarning` and keeps incompatible rollups unmerged; Department Data Quality strip surfaces departmental counts. |
| **ISOLATION-M15** | `D09, D16, D17, D18` | `DEPARTMENT_MODULE_RELATIONS` maps `M15` under `D09, D16, D17, D18`. | Open departmental KPIs, charts, approvals, audit logs, and recent activity strictly **exclude** `M15`, `CONFIDENTIAL_M15`, and `CONFIDENTIAL_HR`. `hasProtectedM15Stream` links solely `CASE_OFFICER` / `ADMIN` to the isolated M15 vault. |
