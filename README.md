# BQQU SMART

Offline-first institutional agricultural planning, operational monitoring, governance, and standardized reporting application for the Oromia Bureau of Agriculture and Land (BQQU).

## Architecture Components

- **Web Client:** React 19 + TypeScript + Vite (`src/`) with encrypted offline IndexedDB/localStorage vault (`AES-256-GCM`) and PBKDF2-SHA256 operator passcodes.
- **Modular Monolith API & SQLite Backend:** Express + Node.js `node:sqlite` (`server/`, entry point `server.ts`), schema migrations `v1`–`v10` across 58 tables, WAL journaling, append-only immutable `audit_events` and `approvals` triggers, and idempotent offline sync endpoints.
- **Android Offline Container:** Expo React Native WebView host (`android-expo/`) bundling standalone offline HTML (`android-expo/assets/webapp/index.html`), clean zero-WAL SQLite asset (`android-expo/assets/db/bqqu_smart.sqlite`), `expo-secure-store` Keystore key wrapping, and least-privilege Android manifest/signing configuration (`android-expo/plugins/withLeastPrivilegeAndroid.js`).
- **Localization:** English (`en`), Afaan Oromoo (`om`), and Amharic (`am`).

## Runtime Prerequisites

- **Web & Server:** Node.js `>= 22.14` (built-in `node:sqlite`), Bun (`>= 1.2` with committed `bun.lock`) or npm (`>= 10`).
- **Native Android Release Builds:** JDK 17 (`JAVA_HOME`), Android SDK Platform 35 (`ANDROID_HOME`), Android Build Tools, `adb`, and release keystore properties (`BQQU_RELEASE_*`).

## Installation, Verification & Local Execution

```bash
# Reproducible dependency install from committed bun.lock
bun install --frozen-lockfile

cp .env.example .env
npm run lint
npm test
npm run build
```

Start development or production server (port `3000`):

```bash
# Development
npm run dev

# Production (requires >= 32-byte BQQU_SESSION_SECRET in environment/secrets manager)
NODE_ENV=production BQQU_SESSION_SECRET="<min-32-byte-secret>" npm start
```

## Offline Database, Backup & Bundle Commands

```bash
# Verified WAL-checkpointed backup snapshot + SHA-256 manifest
npx tsx scripts/backup_and_restore_sqlite.ts --mode=backup

# Verified restore drill
npx tsx scripts/backup_and_restore_sqlite.ts --mode=restore --backup=<backup.sqlite> --target=<target.sqlite> --sha256=<sha256>

# Rebuild standalone offline WebView HTML for Android
npm run build && node android-expo/scripts/bundle-webapp.mjs
```

## Security & Operational Documentation

- [`docs/OPERATIONS_AND_DEPLOYMENT_GUIDE.md`](docs/OPERATIONS_AND_DEPLOYMENT_GUIDE.md) — installation, environment variables, deployment, testing, and Android signing build steps.
- [`docs/API_AND_SECURITY_SPECIFICATION.md`](docs/API_AND_SECURITY_SPECIFICATION.md) — `/api/v1` endpoints, persistent SQLite brute-force protection, exact-origin CORS/CSRF policy, RBAC/SoD/M15/HR confidentiality, upload/download security, and dependency risk acceptance.
- [`docs/DATABASE_SCHEMA_MIGRATIONS_AND_RECOVERY.md`](docs/DATABASE_SCHEMA_MIGRATIONS_AND_RECOVERY.md) — 58-table schema, migration history (`v1`–`v10`), canonical `workflow_definitions` parity, WAL checkpointing, and backup/restore runbook.
- [`docs/ANDROID_BUILD_AND_VERIFICATION_GUIDE.md`](docs/ANDROID_BUILD_AND_VERIFICATION_GUIDE.md) — signed APK/AAB generation and physical-device airplane-mode test checklist.
