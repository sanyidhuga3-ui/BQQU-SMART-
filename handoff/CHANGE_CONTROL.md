# Change Control and Implementation Handover

1. Treat `source/BQQU_SMART_source_original.zip` as immutable reference input.
2. Before implementation, verify the SHA-256 in `source/ORIGINAL_SOURCE_ARCHIVE_SHA256.txt`.
3. Extract into a clean working directory and create a new baseline manifest.
4. Complete Phase 0: dependency/lockfile reconciliation, clean install, lint/typecheck, tests, build, database migration/integrity, Android environment and architecture decisions.
5. Implement one phase at a time. Do not mix unrelated backend refactoring into a UI phase.
6. For each phase, deliver: changed-file list, rationale, migration impact, tests added/changed, exact test output, screenshots and acceptance decision.
7. Keep all authorization and workflow enforcement server-side. UI visibility is not a security boundary.
8. Do not remove legacy routes, module IDs, records, API contracts or offline data stores without an approved migration and rollback plan.
9. For M15 and HR, run negative tests against direct API access, search, notifications, GIS, exports and offline caches.
10. Produce a separate modified source ZIP only after implementation and final regression. Never overwrite the original baseline archive.
