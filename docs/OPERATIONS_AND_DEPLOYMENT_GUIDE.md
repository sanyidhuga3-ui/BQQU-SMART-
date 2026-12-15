# BQQU SMART — Operations, Testing, and Deployment Guide

## 1. Environment & Dependency Management

### Prerequisites

- **Node.js:** `>= 22.14` LTS (uses native `node:sqlite` and `node:crypto`).
- **Package Manager:** `bun` (`>= 1.2`) with the committed root `bun.lock` for deterministic root installs (`bun install --frozen-lockfile`), plus `npm` (`>= 10`) with `android-expo/package-lock.json` for Android Expo dependency resolution.
- **Android Build Workstation (for APK/AAB release artifacts):** JDK 17 (`JAVA_HOME`), Android SDK Platform 35 (`ANDROID_HOME`), Android Build-Tools, Gradle wrapper, and Android Platform-Tools (`adb`, `apksigner`, `keytool`).

### Installing Dependencies

```bash
# Deterministic root install from committed bun.lock
bun install --frozen-lockfile

# Verify lockfile resolution without modifying files
bun install --frozen-lockfile --dry-run
```

For Android container builds on a workstation with registry access:

```bash
cd android-expo
npm ci
npm run typecheck
```

## 2. Environment Configuration (`.env`)

Copy `.env.example` to `.env` for local runs, or inject via your production secrets manager (Cloud Run / systemd / Kubernetes Secrets). **Never commit `.env`, signing keystores, or SQLite backups to source control.**

| Variable | Required In | Purpose |
| :--- | :--- | :--- |
| `BQQU_SESSION_SECRET` | `NODE_ENV=production` | Signing secret for server session tokens (`>= 32` UTF-8 bytes; must match across restarts/replicas). If unset in production, `server.ts` invokes `ensureRuntimeSessionSecret()` to initialize a local 48-byte instance secret in `data/.bqqu_session_secret` (`0600`); an explicitly short secret fails closed. Always supply `BQQU_SESSION_SECRET` via secret manager in multi-instance deployments. |
| `BQQU_ADMIN_PASSCODE` | Optional | Non-interactive administrator bootstrap passcode (`>= 6` chars). When omitted, initial setup uses the one-time `/api/v1/auth/claim-first-run` flow. |
| `BQQU_DB_PATH` | Optional | Path to SQLite database (default: `data/bqqu_smart.sqlite`). |
| `BQQU_UPLOAD_DIR` | Optional | Confined directory for evidence attachments (default: `data/attachments`). |
| `PORT` | Optional | HTTP listening port (default: `3000`). |
| `APP_URL` | Optional | Deployed origin URL for external callbacks if enabled. |
| `GEMINI_API_KEY` | Optional | Server-side Gemini API key if AI features are enabled. |

## 3. Automated Testing & Static Verification Commands

```bash
# 1. TypeScript static verification
npm run lint

# 2. Full Vitest automated suite (RBAC, SoD, M15/HR confidentiality, CORS, persistent rate limits, sync, DB parity, backup/restore, accessibility)
npm test

# 3. Production Vite frontend bundle
npm run build
```

Run `npm test` sequentially (configured via `--file-parallelism=false` in `package.json`) so file-backed SQLite and in-memory HTTP suites execute deterministically.

## 4. Production Deployment Procedure

1. Configure TLS termination at the reverse proxy/load balancer (`trust proxy` is enabled for 1 hop in `server/app.ts`).
2. Provision `BQQU_SESSION_SECRET` (`>= 32` random bytes) in the runtime secret store.
3. Run a pre-upgrade SQLite backup (`npx tsx scripts/backup_and_restore_sqlite.ts --mode=backup`).
4. Build and launch:
   ```bash
   bun install --frozen-lockfile
   npm run lint
   npm run build
   NODE_ENV=production npm start
   ```
5. Verify health endpoint: `GET /api/health` returns `status: "HEALTHY"` and `schemaVersion: 10`.

## 5. Android Offline Asset Sync & Release Signing

Whenever web client code or SQLite seed data is updated:

```bash
npm run build
node android-expo/scripts/bundle-webapp.mjs
```

On a workstation provisioned with JDK 17 and Android SDK 35:

```bash
cd android-expo
npm ci
npm run typecheck
npx expo prebuild --platform android --clean
```

Supply release signing credentials via protected Gradle properties (`android/gradle.properties` outside source control or CI secret flags):
- `BQQU_RELEASE_STORE_FILE`
- `BQQU_RELEASE_KEY_ALIAS`
- `BQQU_RELEASE_STORE_PASSWORD`
- `BQQU_RELEASE_KEY_PASSWORD`

Compile and verify signature:

```bash
cd android
./gradlew assembleRelease
apksigner verify --verbose app/build/outputs/apk/release/app-release.apk
```

See [`ANDROID_BUILD_AND_VERIFICATION_GUIDE.md`](ANDROID_BUILD_AND_VERIFICATION_GUIDE.md) for the full airplane-mode physical device verification checklist.
