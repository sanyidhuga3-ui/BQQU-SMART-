# Master remediation execution prompt — BQQU SMART remaining corrections and release closure

## Role

Act as the senior software architect, full-stack engineer, database specialist, application-security engineer, DevSecOps engineer, QA automation engineer, Android release engineer, and technical-documentation owner for BQQU SMART.

You are responsible for completing the remaining corrections identified by the fresh BQQU SMART validation. Work from the supplied source archive and the latest validation evidence. Do not treat historical reports as proof that a current requirement has passed.

## Authoritative inputs

Use these inputs as the starting point:

- BQQU SMART source archive supplied by the user.
- `BQQU_SMART_Fresh_Validation_Report.md`.
- `BQQU_SMART_Final_Review_Report.md`.
- The extracted source tree, including the root application and `android-expo`.
- The root database at `data/bqqu_smart.sqlite`.
- The Android seed database at `android-expo/assets/db/bqqu_smart.sqlite`.
- The current root package manifest and lockfile strategy.
- The Android package manifest and committed Android lockfile.
- Current architecture, migration, security, offline-sync, Android, backup, and release documentation.

If a supplied path differs from the actual workspace path, identify the actual path before making changes. Preserve the original archive and databases as immutable backups. Record SHA-256 hashes before and after every database or release-package operation.

## Completion rule

Do not declare BQQU SMART production-ready because source files were edited, tests passed locally, or an archive was generated.

Declare production acceptance only when every mandatory acceptance criterion in this prompt has fresh evidence from the final source revision. If a requirement depends on credentials, a secret manager, a signing key, a deployment platform, a registry, an Android SDK, an emulator, or physical hardware, provision that environment or record the blocker with command output and do not mark the requirement passed.

Never fabricate test results, signing results, deployment results, risk approvals, database records, geographic data, credentials, or external-service responses. Do not disable a security control to make a test pass. Do not silently convert a failed, skipped, or unavailable test into a pass.

## Working rules

1. Create a remediation branch or an equivalent isolated working copy.
2. Preserve the original source archive and create a dated backup before editing.
3. Keep application behavior, approved workflows, institutional data, five primary navigation destinations, four approved interface experiences, offline-first behavior, encryption, authorization boundaries, and migration history intact.
4. Prefer the smallest safe change that closes a verified defect.
5. Add or update regression tests for every source-code correction.
6. Do not upgrade native dependencies speculatively. Check the Expo and React Native compatibility matrix before changing versions.
7. Do not change the three workflow timestamps without an approved canonicalization decision.
8. Do not delete regulatory evidence, source code, migrations, operational documents, or current technical specifications.
9. Do not remove historical audit documentation until each file has been classified as obsolete, superseded, required evidence, or operational documentation.
10. Keep a live change register and a blocker register throughout the work.

## Phase 0 — establish a reproducible baseline

### 0.1 Inspect and inventory

Record:

- Source revision and archive hash.
- Node.js, npm, Java, Gradle, Expo, EAS, Android SDK, `adb`, `apksigner`, and OS versions.
- Root and Android package manifests.
- Root and Android lockfiles.
- Environment variables required by the application and release process.
- Existing tests, test scripts, migration scripts, build scripts, signing configuration, and custom Expo config plugins.
- Current database schema versions, table counts, row counts, file hashes, WAL/SHM state, and backup files.

Run and save output from:

```bash
node --version
npm --version
java -version
adb version
apksigner --version
npx expo --version
npx eas --version
npm ls --all
cd android-expo && npm ls --all
```

If a command is unavailable, record it as unavailable. Do not replace it with an unverified claim.

### 0.2 Create evidence directories

Create a fresh evidence directory containing:

```text
validation/
  baseline/
  dependency-audit/
  web/
  security/
  database/
  offline-sync/
  android/
  backup-restore/
  performance-accessibility/
  release/
```

Every command in later phases must save its command line, timestamp, exit code, environment summary, and output in the appropriate directory.

### 0.3 Establish clean installation

For the root project:

```bash
rm -rf node_modules
npm ci
```

For `android-expo`:

```bash
cd android-expo
rm -rf node_modules
npm ci
```

Use the package manager corresponding to the authoritative lockfile. If the root project uses a generated npm lockfile as the release standard, commit the lockfile and document why that strategy is authoritative. If Bun is authoritative instead, make the Bun installation reproducible and document why npm is not the release path.

The final package must not depend on an uncommitted local lockfile or an undocumented package-manager workaround.

## Phase 1 — close root dependency and build reproducibility

### 1.1 Verify the known web correction

Confirm that the root manifest directly declares the runtime dependency required by `recharts` and that the lockfile resolves it. The earlier clean install failed because `react-is` was missing. Keep the correction only if it is required by the final dependency graph.

Run:

```bash
npm ci
npm run lint
npm test
npm run build
```

The required result is:

- TypeScript passes with zero errors.
- Every test file passes.
- Every test passes.
- The production build completes.
- Build warnings are classified. Large chunks and ineffective dynamic imports must be addressed or documented with a measured performance decision.

### 1.2 Audit root dependencies

Run:

```bash
npm audit --omit=dev
npm audit --omit=dev --json > validation/dependency-audit/root-after.json
npm explain xlsx
npm ls xlsx
```

Resolve `xlsx@0.18.5` by one of these evidence-based routes:

- Replace it with a maintained compatible parser/exporter and update import/export tests.
- Upgrade to a safe supported version if the project’s required Excel features remain intact.
- If no safe replacement is available, add a formal, time-limited risk acceptance approved by the responsible security authority. The approval must state the advisory IDs, exposure path, compensating controls, owner, expiration date, reassessment date, and replacement plan.

Do not mark the root audit passed while the advisory remains undocumented or unapproved.

### 1.3 Re-run the complete web suite

Run fresh checks after every dependency or application correction:

```bash
npm run lint
npm test
npm run build
```

Preserve complete output. Record test-file count, test count, skipped tests, warnings, failures, and duration.

## Phase 2 — remediate the Android dependency graph

### 2.1 Record the current audit

Run:

```bash
cd android-expo
npm audit --omit=dev
npm audit --omit=dev --json > ../validation/dependency-audit/android-before.json
npm explain tar
npm explain @xmldom/xmldom
npm explain postcss
npm explain image-size
npm explain @expo/cli
npm explain cacache
npm explain react-native
npm explain expo
```

The baseline audit currently contains 39 vulnerable package nodes: 1 critical, 5 high, and 33 moderate.

### 2.2 Classify runtime versus build-only exposure

For every finding, determine whether the package is:

- Shipped in the APK/AAB runtime.
- Used by the WebView bundle at runtime.
- Used only by Expo CLI, Metro, EAS, Jest, migration tooling, or local build scripts.
- Present only because of an optional or peer dependency.

Use dependency-tree evidence, not assumptions. Moving a package to `devDependencies` is allowed only when the final APK/AAB and release process prove that it is not included or executed in production.

### 2.3 Resolve the critical `tar` findings

The audit identifies critical and high archive extraction issues in `tar`, including path traversal, hardlink/symlink escape, arbitrary overwrite, parser differential, and denial-of-service conditions.

Resolve by:

1. Updating the dependency chain to a supported `tar` version that contains the relevant fixes.
2. Preferably obtaining the update through a supported Expo SDK/toolchain upgrade.
3. Testing every archive extraction and EAS/Expo packaging operation after the upgrade.
4. Adding malicious-archive regression tests that verify:
   - No extraction outside the target directory.
   - No symlink or hardlink escape.
   - No arbitrary file overwrite.
   - Reasonable decompression and file-count limits.
   - Safe handling of malformed headers, PAX records, long names, NUL bytes, and negative sizes.
   - Bounded CPU and memory behavior.

If the vulnerable package is build-only, isolate the build environment from untrusted archives and document that isolation. Do not silently accept the critical advisory.

### 2.4 Resolve XML and parser findings

The audit identifies high-severity `@xmldom/xmldom` issues involving XML injection, unsafe serialization, malformed-input denial of service, quadratic parsing, and ReDoS.

Upgrade the dependency through the supported Expo upgrade or replace the parser if it is directly used. Add tests for hostile XML containing:

- Unsafe CDATA and comments.
- Processing instructions.
- Document types and entities.
- Invalid end tags.
- Deeply nested nodes.
- Very long attributes and repeated names.
- Malformed input designed to trigger excessive CPU or memory use.

Confirm that XML input is not accepted from untrusted users without size, depth, and execution-time limits.

### 2.5 Resolve image, CSS, glob, and temporary-file findings

Address:

- `image-size` image-parser denial of service.
- `postcss` source-map file disclosure and CSS serialization issues.
- `glob` ignore-pattern and cancellation-bypass issues.
- `minimatch` pattern-amplification issues.
- `rimraf`, `del`, `temp`, and `tempy` cleanup/path issues.

Add tests for hostile images, source maps, glob patterns, path names, symlinked temporary directories, and cancellation timeouts where the affected packages are used by application or build code.

### 2.6 Plan the Expo/React Native migration

The current Android project uses Expo SDK 52-era packages and React Native `0.76.5`. The audit suggests major-version fixes involving newer Expo and React Native lines. Do not apply those versions without compatibility review.

Create a migration plan that names:

- Target Expo SDK.
- Target React Native version.
- Matching versions for every `expo-*` module.
- React version.
- Node.js and Java requirements.
- Required native project changes.
- Expected breaking changes.
- Rollback procedure.
- Required regression tests.

Use the supported Expo migration tooling:

```bash
npx expo-doctor
npx expo install --fix
```

Run this only on the migration branch. Review every manifest change manually.

### 2.7 Rebuild and audit after the migration

After selecting and applying the supported migration:

```bash
rm -rf node_modules
npm ci
npx expo-doctor
npm run typecheck
npm run bundle:webapp
npm audit --omit=dev
npm audit --omit=dev --json > ../validation/dependency-audit/android-after.json
```

The Android audit must have zero critical and high findings unless an explicit, time-limited approval is attached. Moderate findings require remediation or documented acceptance according to the organization’s security policy.

## Phase 3 — complete authentication and server security

### 3.1 Persistent brute-force protection

Implement server-side protection for:

- `/api/v1/auth/login`.
- `/api/v1/auth/claim-first-run`.

The protection must survive process restarts and work across multiple replicas. Use a durable shared store or a documented deployment-level control. SQLite-only in-process memory is not sufficient for a multi-replica deployment.

Required behavior:

- Separate account and IP or network buckets.
- Five consecutive failures trigger a bounded lockout or `429 RATE_LIMITED` response.
- Responses do not reveal whether an account exists.
- Successful authentication resets the appropriate failure counter.
- Counters expire automatically.
- Retry information is bounded and accurate.
- Login and claim endpoints are covered by audit events without recording passcodes or secrets.
- Rate-limit state is tested across restart and replica boundaries.
- Legitimate offline-first workflows remain available without weakening server protection.

Add tests for wrong-passcode bursts, distributed requests, restart persistence, successful reset, account enumeration resistance, and clock-boundary behavior.

### 3.2 Session secrets

Require a stable production `BQQU_SESSION_SECRET` from the deployment secret manager.

Verify:

- At least 32 bytes of cryptographically strong entropy.
- Same secret across replicas and restarts.
- Startup fails closed when an explicit secret is short or invalid.
- Generated development/test secrets cannot be used as production substitutes.
- The secret is never logged, bundled, committed, or exposed through health endpoints.

Test rotation, session invalidation, restart continuity, and replica continuity.

### 3.3 Origin, CORS, and transport security

Verify exact-origin CORS behavior in both unit tests and real HTTP preflight tests.

Test:

- Approved origin.
- Unapproved origin.
- `null` origin.
- Origin with a misleading suffix.
- Origin using a different scheme or port.
- Requests without an Origin header.
- Preflight allowed and denied methods and headers.
- `Vary: Origin` behavior.
- TLS termination and trusted proxy behavior.
- Secure headers and cleartext rejection in production.

Do not use wildcard origin behavior with credentials.

### 3.4 Authorization and isolation

Run fresh negative tests for:

- Every role against every protected route.
- Department scope boundaries.
- Organizational-unit boundaries.
- Geographic scope boundaries.
- Assignment scope boundaries.
- Institutional-only data.
- HR confidential data.
- M15 confidential data.
- Attachment access.
- Audit-log access.
- User administration.
- Configuration and backup restoration.
- Delegation and role-grant boundaries.
- Segregation of duties.
- Approved-record immutability.
- Offline replay after permission revocation.

Each denied operation must return the correct status and must not mutate data, create an audit event that falsely implies success, or leak confidential fields.

### 3.5 Upload and download security

Verify:

- Canonical path confinement.
- No traversal using encoded separators, Unicode separators, dot segments, or symlinks.
- MIME allowlist and content sniffing.
- Maximum size and decompression limits.
- Filename normalization.
- Authorization on upload, listing, download, and deletion.
- Cross-user and cross-department isolation.
- Checksum validation.
- Safe `Content-Disposition` and content type headers.
- No executable or active-content delivery.
- Cleanup after failed uploads.

Add regression tests for every case.

## Phase 4 — reconcile and validate databases

### 4.1 Preserve originals

Before any change:

- Hash both SQLite files.
- Copy both files to a protected backup directory.
- Include WAL and SHM files if present.
- Record SQLite version and journal mode.

### 4.2 Structural checks

Run on both databases:

```sql
PRAGMA integrity_check;
PRAGMA foreign_key_check;
PRAGMA quick_check;
```

Compare:

- Schema version.
- Migration history.
- Table names and definitions.
- Indexes and triggers.
- Row counts.
- Primary-key sets.
- Foreign-key relationships.
- Required seed records.

### 4.3 Workflow timestamp decision

The current databases differ only in three `workflow_definitions.updated_at` values. Do not overwrite those values until the owner of the approved workflow policy chooses one of these rules:

- Server database is canonical.
- Android seed database is canonical.
- Timestamps are generated at consolidation time and excluded from semantic parity.
- A documented migration maps the records to a new canonical timestamp.

The decision must state why timestamps do not alter policy definitions, activation flags, version identifiers, or audit meaning.

After approval:

1. Apply the smallest deterministic migration or canonicalization step.
2. Preserve a before/after row-level report.
3. Re-run exact semantic comparison.
4. Re-run migration and rollback tests.
5. Rebuild the Android seed only through the controlled consolidation process.
6. Re-hash both outputs.

Do not fabricate missing geographic codes, coordinates, rosters, or institutional records.

## Phase 5 — offline synchronization and recovery

Test on the web implementation and Android container where applicable:

- Offline creation and update.
- Ordered mutation replay.
- Duplicate mutation replay.
- Reordered mutations.
- Dependency-chain failure.
- Network interruption mid-replay.
- Server revision conflict.
- Permission revocation while offline.
- Expired credentials.
- Attachment upload interruption.
- Checksum mismatch.
- Local queue corruption.
- Crash during write.
- Force-stop during replay.
- Device restart.
- Storage pressure and pruning.
- Restore from last-known-good state.
- Idempotent retry after timeout.
- Audit trail correctness after reconciliation.

The tests must prove that unauthorized or stale offline mutations do not overwrite newer server data or bypass workflow and confidentiality controls.

## Phase 6 — backup, restoration, and operational resilience

Implement and document:

- Automated backup schedule.
- Encryption at rest and in transit.
- Backup retention.
- Key ownership and rotation.
- WAL checkpoint behavior.
- Restore to an empty database.
- Restore over an existing database.
- Point-in-time or revision-aware recovery where supported.
- Verification of restored row counts, hashes, schema, indexes, triggers, and audit records.
- Disk-full behavior.
- Read-only filesystem behavior.
- Interrupted backup behavior.
- Corrupt-backup rejection.
- Recovery after process crash.
- Monitoring and alert thresholds.
- Recovery time and recovery point objectives.

Run the drills in an isolated environment. Never run destructive restore tests against production data.

## Phase 7 — Android release completion

### 7.1 Prepare the release environment

Provision and record:

- Supported JDK version.
- Android SDK platform and build tools.
- Platform tools and `adb`.
- Gradle and Expo/EAS versions.
- Organization signing keystore.
- Keystore alias and protected passwords through a secret manager.
- Supported emulator/API matrix.
- At least one physical test device if required by the release policy.

Never commit keystores, passwords, tokens, or signing credentials.

### 7.2 Verify clean native generation

Run:

```bash
npx expo prebuild --clean
```

Verify generated native configuration:

- Correct application ID.
- Correct version name and version code.
- Release signing uses the release keystore, never the debug keystore.
- Backup is disabled where required.
- Cleartext traffic is disabled.
- Network security configuration is present.
- Only approved permissions are present.
- Offline database and WebView assets are packaged.
- Custom Expo plugins are applied consistently.

### 7.3 Build and verify artifacts

Generate both artifacts when required:

```bash
./gradlew assembleRelease
./gradlew bundleRelease
```

Or use the approved EAS build pipeline.

Verify:

```bash
apksigner verify --verbose path/to/app-release.apk
```

Record SHA-256 hashes, signing certificate fingerprint, version metadata, min/target SDK, permissions, and artifact sizes.

### 7.4 Execute device tests

Test cold launch, first-run claim, authentication, lock/unlock, session persistence, offline launch, airplane mode, workflow creation, synchronization, attachment flows, printing/sharing where supported, camera permissions where supported, backup/restore, upgrade, rollback, rotation, low storage, process death, and device restart.

Capture device model, Android version, API level, artifact hash, test ID, result, timestamp, and defect ID for every test.

Review logcat for:

- Passcodes.
- Session tokens.
- Encryption keys.
- HR or M15 data.
- Attachment contents.
- Personally identifiable information.

## Phase 8 — performance, accessibility, and maintainability

Measure:

- Cold start and warm start.
- Initial database open.
- First meaningful screen render.
- Offline queue replay latency.
- Large-table query latency.
- Attachment upload/download time.
- Memory use during reporting and Excel export.
- WebView memory use.
- Battery impact during replay.
- Behavior under poor connectivity.

Fix or document the large Vite chunks and ineffective dynamic import warning. Use measured thresholds approved for the release.

Run automated and manual accessibility checks for:

- Keyboard navigation.
- Focus order.
- Focus visibility.
- Labels and accessible names.
- Color contrast.
- Text scaling.
- High contrast mode.
- Screen-reader announcements.
- Touch target size.
- Localization in English, Afaan Oromoo, and Amharic.
- Responsive layouts at supported widths.
- Android font scaling and orientation.

## Phase 9 — documentation and historical-file cleanup

Create one current source of truth for:

- Architecture.
- Installation.
- Deployment.
- Environment variables.
- Secret management.
- Database schema and migration history.
- API contracts.
- Security controls.
- Offline synchronization.
- Backup and restoration.
- Android release and signing.
- Test commands.
- Known limitations and accepted risks.

Classify every historical report and verification artifact as one of:

- Current operational documentation.
- Required regulatory or audit evidence.
- Migration or schema history.
- Superseded historical report.
- Temporary output.
- Obsolete defect report.

Remove only files classified as obsolete or temporary from the production source package. Preserve the original archive and evidence repository separately. Record every removed path and the reason for removal.

## Phase 10 — final acceptance verification

Run all checks from a clean checkout or clean extracted release package:

```bash
npm ci
npm run lint
npm test
npm run build
npm audit --omit=dev

cd android-expo
npm ci
npx expo-doctor
npm run typecheck
npm run bundle:webapp
npm audit --omit=dev
```

Then execute:

- Database integrity and semantic parity checks.
- Migration apply, verify, rollback, and re-apply checks.
- Authentication and authorization negative tests.
- Brute-force persistence and multi-replica tests.
- Upload/download security tests.
- Offline duplicate/reordered/crash-recovery tests.
- Backup/restore drills.
- Android signed artifact and signature checks.
- Device and airplane-mode tests.
- Performance and accessibility checks.

## Required final deliverables

Produce all applicable items:

1. Updated BQQU SMART source code.
2. Authoritative root and Android lockfiles.
3. Clean production source ZIP with an inventory and SHA-256 hash.
4. Deployment and environment configuration documentation.
5. Database migration, parity, backup, and restoration documentation.
6. Signed APK and AAB, if the signing environment is available.
7. Fresh web, security, database, offline, Android, performance, accessibility, and release reports.
8. Complete change register with file paths, defect IDs, implementation summary, and regression evidence.
9. Dependency audit report showing resolved advisories or approved risk acceptances.
10. Final blocker and limitation register.
11. Removal manifest for obsolete historical documents.
12. Release manifest containing source revision, artifact hashes, dependency-lock hashes, database hashes, signing fingerprint, and test-run identifiers.

## Final release decision format

Use exactly one of these decisions:

### APPROVED FOR PRODUCTION ACCEPTANCE

Use only when every mandatory gate passes and all risks have approved owners, dates, controls, and expiration terms.

Include:

- Source revision.
- Artifact hashes.
- Database hashes.
- Signing fingerprint.
- Test totals and pass counts.
- Audit status.
- Risk approvals.
- Deployment prerequisites.

### BLOCKED — NOT APPROVED

Use when any mandatory gate is failed, skipped, unavailable, or awaiting formal approval.

For every blocker include:

- Requirement.
- Exact status.
- Evidence path.
- Impact.
- Required owner or environment.
- Closure action.
- Whether source changes are needed.
- Whether a formal risk acceptance is permitted.

End without claiming production readiness when a blocker remains.
