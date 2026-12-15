# Workflow Matrix (`WORKFLOW_MATRIX.md`) — Canonical Spec v1.2 & Phase 7 Enforcement

**Active Authoritative Definition:** `BQQU-ACTIVE-WF-SPEC-1.2` (`v1.2.0`)  
**Canonical Shared Engine:** `src/lib/workflowEngine.ts`  
**Authoritative Server Service (`SVC-11`):** `server/services/workflowGovernanceService.ts`  
**Database Schema Migration:** `v6` (`006_phase7_workflow_and_governance`)

---

## 1. Canonical Workflow Inventory (`WF-01` – `WF-10`)

| Item ID | Workflow | States & Explicit Transitions | Guard, SoD & Justification Rules | Persistence & Audit Ledger |
|---|---|---|---|---|
| WF-01 | Operational Records (`M01`–`M13`) | `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` / `VERIFIED` → `APPROVED` (or `RETURNED` / `REJECTED` → `DRAFT` / `SUBMITTED`) | Explicit matrix (`VALID_RECORD_TRANSITIONS`), SoD (`creator !== actor && submitter !== actor`), M04 negative-stock block, >=4 char reason on `RETURNED`/`REJECTED` | SQLite `implementation_records` (`version_number`), `approvals`, `audit_events` |
| WF-02 | M15 Confidential Safeguards | `INTAKE` → `ASSIGNED` → `INVESTIGATION` → `RESOLVED` → `CLOSED` (+ `SUBMITTED` → `APPROVED` review gate) | Restricted strictly to `CASE_OFFICER` / `ADMIN`; AES-GCM-256 payload vault; non-delegable confidentiality clearance | SQLite `implementation_records`, confidentiality-isolated `notifications`, redacted `audit_events` |
| WF-03 | M14 M&E Indicators | `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` / `VERIFIED` → `APPROVED` (or `RETURNED` / `REJECTED`) | Safe arithmetic formula validation; `formula_locked = 1` on `VERIFIED`/`APPROVED`; SoD + mandatory reason on return/reject | SQLite `indicators` (`version_number`), `approvals`, `audit_events` |
| WF-04 | Operational Tasks & Assignments | `OPEN` → `IN_PROGRESS` → `SUBMITTED` → `APPROVED` → `COMPLETED` (or `RETURNED` → `IN_PROGRESS`/`SUBMITTED`/`OPEN`) | `VALID_TASK_TRANSITIONS` + SoD (`creator !== actor && submitter !== actor`) + >=4 char reason on `RETURNED` | SQLite `assignments` (`version_number`), `approvals`, `audit_events` |
| WF-05 | Controlled Documents | `DRAFT` ↔ `SAVED` → `SUBMITTED` → `UNDER_REVIEW` → `APPROVED` → `DISTRIBUTED` → `ARCHIVED` (or `RETURNED`/`REJECTED`) | `docCode` 2–48 chars; `content` required; SoD approval; local & server dispatch tracking | SQLite `documents`, `document_versions`, IndexedDB blobs, `approvals`, `audit_events` |
| WF-06 | Controlled Geographic Import | `STAGED` → `VALIDATED` → `COMMITTED` → `ROLLED_BACK` | `validateLocationHierarchy` must pass with 0 `ERROR`s; pre-import snapshot preserved | SQLite `locations`, `location_boundaries`, `audit_events` |
| WF-07 | Five-Tier Multi-Horizon Planning | `DRAFT` → `VALIDATED` → `DEPARTMENT_REVIEW` → `SUPERVISOR_REVIEW` → `BUDGET_REVIEW` → `APPROVED` → `ACTIVE` → `IN_IMPLEMENTATION` → `MONITORING` → `EVALUATED` → `CLOSED` → `ARCHIVED` (+ `RETURNED_FOR_REVISION`) | `VALID_PLAN_TRANSITIONS`; SoD + scope containment across Strategic/Annual/Quarterly/Monthly/Weekly tiers; >=4 char reason on `RETURNED_FOR_REVISION` | SQLite `plans` (`version_number`), `plan_revisions`, `approvals`, `audit_events` |
| WF-08 | Corrective Action Follow-Up | `OPEN` → `IN_PROGRESS` → `IMPLEMENTED` → `VERIFIED` → `CLOSED` | `validateCorrectiveAction` checks root cause, plan & target date | `BQQU_SMART_STATE` + `audit_events` |
| WF-09 | Standardized, Institutional & O4 Reporting | `DRAFT` / `INCOMPLETE_DRAFT` → `VALIDATED` → `SUBMITTED` → `UNDER_REVIEW` → `VERIFIED` → `APPROVED` → `ARCHIVED` (+ `RETURNED_FOR_CORRECTION`) | `VALID_REPORT_TRANSITIONS`; closed period check (`409 PERIOD_CLOSED`); M15 isolation; quality gate (`errorCount === 0`); SoD + mandatory reason on return | SQLite `reports` (`version_number`), `approvals`, `audit_events` |
| WF-10 | O4 Dynamic Template Versioning | `DRAFT` → `PUBLISHED` → `RETIRED` | `ADMIN` `manage_o4_templates`; historical `O4Report.frozenSectionsSnapshot` preserved verbatim | `BQQU_SMART_STATE` + `audit_events` |

---

## 2. Policy Activation Lock & Governance Registers

| Policy ID | Version | Runtime Status | Auto-Approve | Blocking Institutional Decisions |
|---|---|---|---|---|
| `BQQU-ACTIVE-WF-SPEC-1.2` | `1.2.0` | `ACTIVE_AUTHORIZED` (`is_active = 1`) | Prohibited (`0`) | None (Active Spec v1.2 baseline) |
| `BQQU-5-TIER-DEFAULT-2026-12` | `0.4` | `DRAFT_NOT_ACTIVATED` (`is_active = 0`) | Prohibited (`0`) | `DEC-001`–`DEC-011` (`403 POLICY_ACTIVATION_BLOCKED` + DB CHECK lock) |
| `BQQU-POST-CLOSURE-REOPEN-2026` | `0.1` | `DRAFT_REQUIRES_INSTITUTIONAL_APPROVAL` (`is_active = 0`) | Prohibited (`0`) | `DEC-005`, `DEC-009`, `DEC-010`, `DEC-011` (DB CHECK lock) |

---

## 3. Canonical API Surface (`/api/v1/workflows/*` & `/api/v1/approvals/decision`)

- `GET /api/v1/workflows/definitions` — Lists active and non-activated draft workflow definitions + authorization register.
- `GET /api/v1/workflows/matrix` — Returns `WF-01`–`WF-10` explicit transition maps and `WORKFLOW_SOD_MATRIX`.
- `GET /api/v1/workflows/queue` — Role-, scope-, and confidentiality-filtered unified queue with SLA overdue indicators (`autoApproveAllowed: false`).
- `POST /api/v1/workflows/transition` & `POST /api/v1/approvals/decision` — Unified idempotent transition endpoints enforcing state validity, closed periods, SoD, optimistic revision concurrency (`409 CONFLICT`), bounded delegations, and immutable audit/approval logging.
- `GET /api/v1/workflows/delegations`, `POST /api/v1/workflows/delegations`, `POST /api/v1/workflows/delegations/:id/revoke` — Admin-only time-bounded, scope-constrained delegation registry.
- `GET /api/v1/workflows/escalations`, `POST /api/v1/workflows/escalate` — Manual SLA escalation logging without silent auto-approval.
