# BQQU SMART — API Reference & Security Operations Specification

## 1. Security Architecture & Controls

### Authentication & Persistent Brute-Force Protection

- **First-Run Setup (`POST /api/v1/auth/claim-first-run`):** Allowed once when no operator passcodes exist and `BQQU_ADMIN_PASSCODE` is unset. Hashes passcodes with per-user salted PBKDF2-SHA256 (`120,000` iterations).
- **Operator Login (`POST /api/v1/auth/login`):** Issues cryptographic 256-bit bearer tokens (`sessions` table stores SHA-256 HMAC digests keyed by `BQQU_SESSION_SECRET`, never raw tokens).
- **SQLite-Persisted Rate Limiting (`auth_rate_limits`):** Enforces sliding-window (`15m`) and lockout (`5m`) protection across three independent buckets:
  - Per-account (`login:<userId>:*`): 5 failures trigger `429 RATE_LIMITED` regardless of IP rotation.
  - Per-IP (`login:*:<ip>`): 15 failures across accounts trigger `429 RATE_LIMITED`.
  - Pair (`login:<userId>:<ip>`) and first-run claim (`claim:<ip>`, `claim:*`).
  - Lockout state is persisted in SQLite (`auth_rate_limits`), surviving server restarts and shared across processes reading the same database, with `AUTH_RATE_LIMIT_LOCKOUT` recorded in immutable `audit_events`.
- **Session Revocation (`POST /api/v1/auth/logout`, `/auth/lock`):** Immediately marks `sessions.revoked_at`, invalidating subsequent bearer calls (`401 UNAUTHORIZED`). Role changes or account deactivation revoke all active sessions for that user.

### Exact-Origin CORS & Cross-Origin Write Protection

- Implemented in `server/middleware/originPolicy.ts` and `server/app.ts`.
- **Production:** Allows only exact `scheme + host + port` matches (`isAllowedRequestOrigin`); rejects opaque `'null'` origins, host prefix/suffix spoofs, scheme downgrades, and loopback origins.
- **Development:** Additionally allows local HTTP loopback (`localhost`, `127.0.0.1`, `[::1]`) for local dev tooling.
- **HTTP Enforcement:** Sets `Vary: Origin`, omits all `Access-Control-Allow-*` headers on disallowed origins, and returns `403 FORBIDDEN` for disallowed `OPTIONS` preflights and state-changing cross-origin requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Security Headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`.

### Authorization, Segregation of Duties (SoD), Scope & Confidentiality

- **7 Runtime Roles (`EXTENSION_OFFICER`, `SUPERVISOR`, `STOREKEEPER`, `HR_MANAGER`, `CASE_OFFICER`, `MONITORING_OFFICER`, `ADMIN`):** Enforced server-side on every endpoint via `getRoleProfile(caller.roleCode)`.
- **Segregation of Duties (`SOD_VIOLATION` / `403`):** Creators/submitters cannot approve their own records, plans, or standardized reports; workflow transitions validate state machine rules (`workflowEngine.ts`).
- **M15 & HR Confidentiality (`CONFIDENTIALITY_VIOLATION` / `403`):** Strict separation between M15 protected case records/documents/attachments (`canAccessM15Confidential`), HR personnel PII (`canAccessHrPii`), and standard records across queries, approvals, escalations, exports, and table views. Plaintext M15/HR fields in offline client storage are sealed with `AES-256-GCM` keyed from Android Keystore / session unlock.
- **Geographic & Departmental Scope (`SCOPE_VIOLATION` / `403`):** When `enforce_strict_location_scope = 1`, non-institution users are constrained to their assigned geographic hierarchy subtree (`REGION -> ZONE -> WOREDA -> KEBELE`), department (`D01`–`D18`), and org unit (`assertEntityScope` / `isEntityWithinScope`).

### Attachment Upload/Download Security

- `POST /api/v1/attachments`: Enforces strict MIME allowlist (rejects HTML, SVG, JS, and active web content), `10 MB` payload bound, optional client-provided SHA-256 checksum validation (`400 CHECKSUM_MISMATCH`), path traversal confinement (`resolveConfinedPath`), filename sanitization, and M15/location scope verification.
- `GET /api/v1/attachments/:id/content`: Re-verifies confidentiality clearance, location scope, and stored SHA-256 integrity before responding with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, and sanitized `Content-Disposition`.

---

## 2. REST API `/api/v1` Endpoint Inventory

- **Health & Bootstrap:**
  - `GET /api/health` — runtime & schema version check (`schemaVersion: 10`).
  - `GET /api/v1/services/ownership` — modular monolith service matrix.
  - `GET /api/v1/auth/status`, `POST /api/v1/auth/claim-first-run`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/lock`, `GET /api/v1/auth/session`.
  - `GET /api/v1/localization/:lang` — EN/OM/AM translation bundles.
- **Users & Role Grants (Admin / Self):**
  - `GET /api/v1/users`, `POST /api/v1/users`, `PATCH /api/v1/users/:id`, `GET /api/v1/users/:id/grants`, `POST /api/v1/users/:id/grants`, `POST /api/v1/users/:id/grants/:grantId/revoke`.
- **Organization, Departments, Geography & HR:**
  - `GET /api/v1/organizations/current`, `PUT /api/v1/config`
  - `GET /api/v1/departments`, `POST /api/v1/departments`, `GET /api/v1/departments/:code/workspace`
  - `GET /api/v1/org-units`, `POST /api/v1/org-units`, `GET /api/v1/institutional-departments`, `GET /api/v1/roles/reconciliation`, `GET /api/v1/decisions`
  - `GET /api/v1/locations`, `POST /api/v1/locations`, `GET /api/v1/locations/boundaries`
  - `GET /api/v1/hr/staff` (restricted to `canAccessHrPii`)
- **Activities, Calendar & Five-Tier Planning:**
  - `GET /api/v1/canonical-activities`, `GET /api/v1/canonical-activities/duplicates`, `GET /api/v1/activities`, `PATCH /api/v1/activities/:id`, `GET /api/v1/activities/:id/revisions`
  - `GET /api/v1/calendar/convert`, `GET /api/v1/calendar/efy/:year`, `GET/POST /api/v1/fiscal-periods`
  - `GET/POST /api/v1/plans`, `POST /api/v1/plans/:id/transition`, `GET /api/v1/plans/:id/revisions`, `POST /api/v1/plans/:id/revision-draft`
  - `GET /api/v1/planning/configurations`, `GET /api/v1/planning/reconcile`, `GET/POST /api/v1/assignments`
- **Operational Records, Indicators, Monitoring & Reports:**
  - `GET/POST/DELETE /api/v1/records`, `POST /api/v1/records/:id/transition`
  - `GET/POST /api/v1/indicators`, `POST /api/v1/indicators/:id/transition`
  - `GET/POST /api/v1/monitoring`
  - `GET /api/v1/reporting/configurations`, `GET/POST /api/v1/reports`, `POST /api/v1/reports/:id/transition`, `GET /api/v1/reports/:id/revisions`, `POST /api/v1/reports/:id/revision-draft`
  - `GET/POST /api/v1/reporting/templates`, `GET/POST /api/v1/reporting/o4-templates`
- **Documents, Attachments, Workflows & Sync:**
  - `GET/POST/DELETE /api/v1/documents`, `GET/POST /api/v1/documents/distributions`
  - `GET/POST /api/v1/attachments`, `GET /api/v1/attachments/:id`, `GET /api/v1/attachments/:id/content`, `POST /api/v1/attachments/:id/verify`
  - `GET /api/v1/approvals`, `GET /api/v1/workflows/definitions`, `GET /api/v1/workflows/matrix`, `GET /api/v1/workflows/queue`, `POST /api/v1/workflows/transition`, `POST /api/v1/approvals/decision`
  - `GET/POST /api/v1/workflows/delegations`, `POST /api/v1/workflows/delegations/:id/revoke`, `GET /api/v1/workflows/escalations`, `POST /api/v1/workflows/escalate`
  - `GET /api/v1/audit`, `GET/PATCH /api/v1/notifications`, `GET /api/v1/dashboards/summary`, `GET /api/v1/dashboards/reconciliation`
  - `GET /api/v1/exports/records`, `GET /api/v1/exports/audit-log`
  - `POST /api/v1/sync/push` (requires `Idempotency-Key`), `GET /api/v1/sync/pull`
  - Dynamic table routes: `/api/v1/tables`, `/api/v1/tables/:tableName/structure`, `/api/v1/tables/:tableName/columns`, `/api/v1/tables/:tableName/rename`, `/api/v1/tables/:tableName/records`, `/api/v1/tables/migrations/:migrationId/rollback`

---

## 3. Dependency Security Review & Documented Risk Acceptance

| Package / Scope | Advisory Summary | Disposition & Compensating Controls | Review Schedule |
| :--- | :--- | :--- | :--- |
| `xlsx@0.18.5` (root direct dependency) | Two high-severity SheetJS npm advisories (`GHSA-4r6h-8v6p-xvw6` prototype pollution; `GHSA-5pgg-2g8v-p4x9` ReDoS). No patched `>=0.19.3` release is published on the public npm registry. | **Accepted with Technical Controls (Time-Limited until next quarterly dependency review or migration to `exceljs`).** Runtime defenses in `src/lib/excelAndPdfEngine.ts` enforce: PKZIP magic-byte and `.xlsx` extension validation, 15 MB binary cap, max 25 sheets / 10,000 rows / 320 columns, 12-second isolated parse timeout, prototype-pollution key filtering (`__proto__`/`constructor`/`prototype`), dangerous formula blocking, and CSV/spreadsheet formula neutralization (`toCsvString` / `sanitizeSpreadsheetTextCell`). | Quarterly review / migrate parser if institutional `.xlsx` import opens to untrusted external uploads. |
| `android-expo` (`expo@~52.0.0` / `react-native@0.76.5`) | Transitive build-time and Metro bundler advisories reported upstream by Expo SDK 52 lockfile. | **Build-Tooling Scope Containment.** No Metro dev server runs in the shipped production offline Android APK (`assets/webapp/index.html` is pre-bundled by Vite). Shipped WebView restricts origins to `https://bqqu.local` and `about:blank` with `allowFileAccess=false`, `mixedContentMode="never"`, and `network_security_config` cleartext denial. Upgrade when moving to next Expo SDK major release. | Review prior to Expo SDK 53+ upgrade and before external APK release signing. |
