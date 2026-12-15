# Security Verification Report

**Test Execution:** Verified within `npm test` (`validation/web/test.txt` — 30/30 test files, 272/272 tests passed)  
**Primary Test Suites:** `src/tests/productionHardeningAndResilience.test.ts`, `src/tests/productionSecurityConfig.test.ts`, `src/tests/originPolicy.test.ts`, `src/tests/phase7ApiServer.test.ts`, `src/tests/comprehensiveAuditFixes.test.ts`

## Verified Controls & Negative Test Matrix

| Control Area | Verification Method & File | Outcome |
|---|---|---|
| **Persistent Brute-Force Lockout** | Multi-dimension SQLite `auth_rate_limits` (`login:${userId}:*`, `login:*:${ip}`, `claim:${ip}`, `claim:*`). `productionHardeningAndResilience.test.ts` Test 1 triggers 5 failures from 5 distinct `X-Forwarded-For` IPs, confirms `429 RATE_LIMITED` from a 6th IP, restarts Express + SQLite server, and verifies lockout persists (`429`). | **PASS (Automated HTTP)** |
| **Exact-Origin CORS & CSRF Origin Guard** | `server/app.ts` rejects disallowed `OPTIONS` preflights and cross-origin `POST`/`PUT`/`PATCH`/`DELETE` with `403`, `Vary: Origin`, and zero `Access-Control-Allow-Origin`. Production mode rejects `http://localhost:5173`. Verified in Test 2 & `originPolicy.test.ts`. | **PASS (Automated HTTP)** |
| **RBAC, Confidentiality (M15 / HR), & Scope Isolation** | Unauthenticated `/api/v1/records` (`401`), DA requesting `/api/v1/hr/staff` (`403`) vs HR (`200`), DA creating M15 confidential record (`403`), DA writing outside assigned woreda `loc-wr-bedeno` (`403`), logout immediate token revocation (`401`). Verified in Test 3. | **PASS (Automated HTTP)** |
| **Segregation of Duties (SoD)** | Creator/supervisor attempting self-approval on `/api/v1/workflows/transition` rejected with `403 SOD_VIOLATION`. Verified in Test 3 & `phase7ApiServer.test.ts`. | **PASS (Automated HTTP)** |
| **Attachment Security & Path Confinement** | `resolveConfinedPath` throws on `../../etc/passwd`; `.html` upload rejected (`400`); `>10 MB` payload rejected (`400`); M15 confidential upload denied to unauthorized DA (`403`); authorized download sets `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`. Verified in Test 4. | **PASS (Automated HTTP)** |
| **Production Session Secret Fail-Safe** | Verified 48-byte persisted secret initialization and non-default passcode requirements (`productionSecurityConfig.test.ts`). | **PASS (Automated)** |
| **Android WebView & Manifest Least Privilege** | Origin whitelist restricted to `https://bqqu.local` & `about:blank`, `allowFileAccessFromFileURLs={false}`, `setSupportMultipleWindows={false}`, `allowBackup="false"`, `usesCleartextTraffic="false"`, explicit permission allowlist (`CAMERA`, `INTERNET`, `VIBRATE`), fail-closed `GradleException` signing check. | **PASS (Static / Script Verified; Device Tests Blocked)** |
