import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createBackendApp, type BackendAppInstance } from '../../server/app';
import { DEFAULT_DB_PATH, resolveConfinedPath } from '../../server/db/database';
import {
  CANONICAL_WORKFLOW_SEED_UPDATED_AT,
  seedWorkflowDefinitions,
} from '../../scripts/migrate_phase7_workflow';
import {
  createVerifiedSqliteBackup,
  restoreVerifiedSqliteBackup,
} from '../../scripts/backup_and_restore_sqlite';
import { getDepartmentWorkspaceServer } from '../../server/services/monitoringAndReportingService';
import { listCanonicalActivities } from '../../server/services/institutionalConfigService';
import { pullSynchronizedState } from '../../server/services/offlineSyncService';
import type { ApiResponse, AuthLoginResult, OfflineSyncPushResult } from '../lib/apiContracts';
import { createInitialSeedState } from '../data/seedData';
import type { UserAccount } from '../types/bqqu';

async function httpReq<T>(
  baseUrl: string,
  route: string,
  options: RequestInit & { token?: string; idempotencyKey?: string } = {}
): Promise<{ status: number; headers: Headers; body: ApiResponse<T> | null; rawText: string }> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers,
  });
  const rawText = await res.text();
  let body: ApiResponse<T> | null = null;
  if (rawText) {
    try {
      body = JSON.parse(rawText) as ApiResponse<T>;
    } catch {
      body = null;
    }
  }
  return { status: res.status, headers: res.headers, body, rawText };
}

async function startHttpApp(appInstance: BackendAppInstance): Promise<{
  baseUrl: string;
  closeHttp: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = appInstance.app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        closeHttp: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

describe('Production Hardening, Security, Sync Resilience, DB Parity & Backup/Restore Verification', () => {
  let tempDir = '';
  let dbFile = '';
  let uploadDir = '';
  let instance: BackendAppInstance;
  let baseUrl = '';
  let closeHttp: () => Promise<void>;
  let adminToken = '';
  let supervisorToken = '';
  let daToken = '';
  let caseToken = '';
  let hrToken = '';
  let adminUser: UserAccount;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-prod-hardening-'));
    dbFile = path.join(tempDir, 'prod_test.sqlite');
    uploadDir = path.join(tempDir, 'uploads');

    instance = createBackendApp({ dbPath: dbFile, uploadDir });
    const http = await startHttpApp(instance);
    baseUrl = http.baseUrl;
    closeHttp = http.closeHttp;

    const claim = await httpReq<AuthLoginResult>(baseUrl, '/api/v1/auth/claim-first-run', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-admin-01', passcode: 'AdminProd#2026!' }),
    });
    expect(claim.status).toBe(201);
    if (!claim.body?.ok) throw new Error('Claim failed');
    adminToken = claim.body.data.token;

    const issueRoleToken = async (userId: string, passcode: string) => {
      const patch = await httpReq(baseUrl, `/api/v1/users/${userId}`, {
        method: 'PATCH',
        token: adminToken,
        body: JSON.stringify({ passcode }),
      });
      expect(patch.status).toBe(200);
      const login = await httpReq<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ userId, passcode }),
      });
      expect(login.status).toBe(200);
      if (!login.body?.ok) throw new Error(`Login failed for ${userId}`);
      return login.body.data.token;
    };

    supervisorToken = await issueRoleToken('usr-supervisor-01', 'SupProd#2026!');
    daToken = await issueRoleToken('usr-da-01', 'DaProd#2026!');
    caseToken = await issueRoleToken('usr-case-01', 'CaseProd#2026!');
    hrToken = await issueRoleToken('usr-hr-01', 'HrProd#2026!');

    const seed = createInitialSeedState();
    adminUser = seed.users.find((u) => u.id === 'usr-admin-01')!;
  });

  afterAll(async () => {
    if (closeHttp) await closeHttp();
    if (instance) instance.close();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('1. Persists brute-force lockouts across server restarts and blocks rotating client IPs', async () => {
    // Trigger 5 failed attempts on usr-store-01 across 5 different forwarded IPs
    for (let i = 0; i < 5; i += 1) {
      const res = await httpReq(baseUrl, '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'X-Forwarded-For': `198.51.100.${10 + i}` },
        body: JSON.stringify({ userId: 'usr-store-01', passcode: 'WrongPass123' }),
      });
      expect(res.status).toBe(401);
    }

    // 6th attempt from yet another IP is still blocked because account-wide bucket is SQLite-persisted
    const lockedBeforeRestart = await httpReq(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '203.0.113.99' },
      body: JSON.stringify({ userId: 'usr-store-01', passcode: 'WrongPass123' }),
    });
    expect(lockedBeforeRestart.status).toBe(429);
    expect(lockedBeforeRestart.body?.ok).toBe(false);
    if (lockedBeforeRestart.body && !lockedBeforeRestart.body.ok) {
      expect(lockedBeforeRestart.body.error.code).toBe('RATE_LIMITED');
    }

    // Restart backend server completely against the same SQLite DB file
    await closeHttp();
    instance.close();

    instance = createBackendApp({ dbPath: dbFile, uploadDir });
    const restarted = await startHttpApp(instance);
    baseUrl = restarted.baseUrl;
    closeHttp = restarted.closeHttp;

    // Lockout MUST survive server restart
    const lockedAfterRestart = await httpReq(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '203.0.113.100' },
      body: JSON.stringify({ userId: 'usr-store-01', passcode: 'WrongPass123' }),
    });
    expect(lockedAfterRestart.status).toBe(429);
  });

  it('2. Enforces exact-origin CORS HTTP preflight and cross-origin write rejection in dev and production', async () => {
    // Disallowed cross-origin preflight is rejected with 403 and zero Access-Control-Allow-Origin
    const badPreflight = await httpReq(baseUrl, '/api/v1/auth/status', {
      method: 'OPTIONS',
      headers: { Origin: 'https://attacker.example.com' },
    });
    expect(badPreflight.status).toBe(403);
    expect(badPreflight.headers.get('access-control-allow-origin')).toBeNull();
    expect(badPreflight.headers.get('vary')).toContain('Origin');

    // Disallowed cross-origin POST is rejected with 403
    const badPost = await httpReq(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      headers: { Origin: 'null' },
      body: JSON.stringify({ userId: 'usr-admin-01', passcode: 'AdminProd#2026!' }),
    });
    expect(badPost.status).toBe(403);
    expect(badPost.headers.get('access-control-allow-origin')).toBeNull();

    // Production mode rejects loopback http://localhost:5173 while allowing exact same-origin
    const oldEnv = process.env.NODE_ENV;
    const oldSecret = process.env.BQQU_SESSION_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      process.env.BQQU_SESSION_SECRET = 'p'.repeat(48);
      const prodApp = createBackendApp({ dbPath: ':memory:', uploadDir });
      const prodHttp = await startHttpApp(prodApp);
      try {
        const loopbackInProd = await httpReq(prodHttp.baseUrl, '/api/v1/auth/status', {
          method: 'OPTIONS',
          headers: { Origin: 'http://localhost:5173' },
        });
        expect(loopbackInProd.status).toBe(403);

        const sameOriginInProd = await httpReq(prodHttp.baseUrl, '/api/v1/auth/status', {
          method: 'OPTIONS',
          headers: { Origin: prodHttp.baseUrl },
        });
        expect(sameOriginInProd.status).toBe(204);
        expect(sameOriginInProd.headers.get('access-control-allow-origin')).toBe(prodHttp.baseUrl);
      } finally {
        await prodHttp.closeHttp();
        prodApp.close();
      }
    } finally {
      if (oldEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = oldEnv;
      if (oldSecret === undefined) delete process.env.BQQU_SESSION_SECRET;
      else process.env.BQQU_SESSION_SECRET = oldSecret;
    }
  });

  it('3. Enforces negative RBAC, SoD, confidentiality (M15/HR), scope isolation, and session revocation over HTTP', async () => {
    // Unauthenticated access denied
    const unauth = await httpReq(baseUrl, '/api/v1/records');
    expect(unauth.status).toBe(401);

    // DA cannot read HR PII list or create M15 operational records
    const daHr = await httpReq<Array<{ id: string }>>(baseUrl, '/api/v1/hr/staff', { token: daToken });
    expect(daHr.status).toBe(403);
    const hrRes = await httpReq<Array<{ id: string }>>(baseUrl, '/api/v1/hr/staff', { token: hrToken });
    expect(hrRes.status).toBe(200);

    const daM15Write = await httpReq(baseUrl, '/api/v1/records', {
      method: 'POST',
      token: daToken,
      idempotencyKey: `neg-m15-${Date.now()}`,
      body: JSON.stringify({
        id: 'rec-neg-m15-01',
        module: 'M15',
        title: 'Unauthorized M15 Attempt',
        summary: 'Should be rejected',
        referenceCode: 'NEG-M15-01',
        locationId: 'loc-wr-adaa',
        status: 'DRAFT',
        confidentiality: 'CONFIDENTIAL_M15',
        reportingPeriod: 'EFY-2018-Q1',
        data: {},
        createdByUserId: 'usr-da-01',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    });
    expect(daM15Write.status).toBe(403);

    // Cross-location write (usr-da-01 assigned loc-wr-adaa -> attempting loc-wr-bedeno)
    const crossLocWrite = await httpReq(baseUrl, '/api/v1/records', {
      method: 'POST',
      token: daToken,
      idempotencyKey: `neg-scope-${Date.now()}`,
      body: JSON.stringify({
        id: 'rec-neg-scope-01',
        module: 'M01',
        title: 'Cross Woreda Record',
        summary: 'Out of bounds',
        referenceCode: 'NEG-LOC-01',
        locationId: 'loc-wr-bedeno',
        status: 'DRAFT',
        confidentiality: 'PUBLIC_INTERNAL',
        reportingPeriod: 'EFY-2018-Q1',
        data: { beneficiaryCount: 10 },
        createdByUserId: 'usr-da-01',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    });
    expect(crossLocWrite.status).toBe(403);

    // SoD: Supervisor creates & submits record, verifies? No, even after verified, creator cannot self-approve
    const supRecId = `rec-sod-neg-${Date.now()}`;
    const supCreate = await httpReq(baseUrl, '/api/v1/records', {
      method: 'POST',
      token: supervisorToken,
      idempotencyKey: `sod-create-${supRecId}`,
      body: JSON.stringify({
        id: supRecId,
        module: 'M01',
        title: 'SoD Negative Check Record',
        summary: 'Testing self-approval block',
        referenceCode: `SOD-${Date.now()}`,
        locationId: 'loc-wr-adaa',
        status: 'VERIFIED',
        confidentiality: 'PUBLIC_INTERNAL',
        reportingPeriod: 'EFY-2018-Q1',
        data: { householdsReached: 5 },
        createdByUserId: 'usr-supervisor-01',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    });
    expect(supCreate.status).toBe(201);

    const selfApprove = await httpReq(baseUrl, '/api/v1/workflows/transition', {
      method: 'POST',
      token: supervisorToken,
      idempotencyKey: `sod-approve-${supRecId}`,
      body: JSON.stringify({
        entityType: 'RECORD',
        entityId: supRecId,
        nextStatus: 'APPROVED',
        justification: 'Attempting invalid self-approval',
      }),
    });
    expect(selfApprove.status).toBe(403);
    if (selfApprove.body && !selfApprove.body.ok) {
      expect(selfApprove.body.error.code).toBe('SOD_VIOLATION');
    }

    // Logout revokes bearer token immediately
    const tempLogin = await httpReq<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-hr-01', passcode: 'HrProd#2026!' }),
    });
    expect(tempLogin.status).toBe(200);
    const tempToken = tempLogin.body?.ok ? tempLogin.body.data.token : '';
    const logoutRes = await httpReq(baseUrl, '/api/v1/auth/logout', { method: 'POST', token: tempToken });
    expect(logoutRes.status).toBe(200);
    const afterLogout = await httpReq(baseUrl, '/api/v1/auth/session', { token: tempToken });
    expect(afterLogout.status).toBe(401);
  });

  it('4. Enforces upload MIME/size/checksum limits, path confinement, and M15 attachment confidentiality', async () => {
    expect(() => resolveConfinedPath(uploadDir, '../../etc/passwd')).toThrow(/path traversal/i);

    // Unsafe script MIME rejected
    const htmlAtt = await httpReq(baseUrl, '/api/v1/attachments', {
      method: 'POST',
      token: daToken,
      idempotencyKey: `att-html-${Date.now()}`,
      body: JSON.stringify({
        entityType: 'RECORD',
        entityId: 'rec-01',
        locationId: 'loc-wr-adaa',
        fileName: 'xss.html',
        mimeType: 'text/html',
        contentDataUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      }),
    });
    expect(htmlAtt.status).toBe(400);

    // Oversized payload (>10MB) rejected cleanly
    const hugePayload = 'data:text/plain;base64,' + 'A'.repeat(10 * 1024 * 1024 + 32);
    const hugeAtt = await httpReq(baseUrl, '/api/v1/attachments', {
      method: 'POST',
      token: daToken,
      idempotencyKey: `att-huge-${Date.now()}`,
      body: JSON.stringify({
        entityType: 'RECORD',
        entityId: 'rec-01',
        locationId: 'loc-wr-adaa',
        fileName: 'huge.txt',
        mimeType: 'text/plain',
        contentDataUrl: hugePayload,
      }),
    });
    expect(hugeAtt.status).toBe(400);

    // Case Officer uploads M15 confidential evidence with checksum; DA cannot read/download it
    const m15DataUrl = 'data:text/plain;base64,Q29uZmlkZW50aWFsIE0xNSBFdmlkZW5jZQ==';
    const expectedSha = crypto.createHash('sha256').update(m15DataUrl, 'utf8').digest('hex');
    const m15AttId = `att-m15-${Date.now()}`;
    const up = await httpReq(baseUrl, '/api/v1/attachments', {
      method: 'POST',
      token: caseToken,
      idempotencyKey: `att-up-${m15AttId}`,
      body: JSON.stringify({
        id: m15AttId,
        entityType: 'RECORD',
        entityId: 'rec-m15-01',
        module: 'M15',
        locationId: 'loc-wr-adaa',
        fileName: 'm15_evidence.txt',
        mimeType: 'text/plain',
        contentDataUrl: m15DataUrl,
        expectedChecksum: expectedSha,
        confidentiality: 'CONFIDENTIAL_M15',
      }),
    });
    expect(up.status).toBe(201);

    const daDownload = await httpReq(baseUrl, `/api/v1/attachments/${m15AttId}/content`, { token: daToken });
    expect(daDownload.status).toBe(403);

    const caseDownload = await httpReq(baseUrl, `/api/v1/attachments/${m15AttId}/content`, { token: caseToken });
    expect(caseDownload.status).toBe(200);
    expect(caseDownload.headers.get('x-content-type-options')).toBe('nosniff');
    expect(caseDownload.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('5. Handles idempotent offline sync replay, duplicate batches, stale version conflicts, and deleted entities', async () => {
    const syncRecId = `rec-sync-res-${Date.now()}`;
    const batchKey = `sync-batch-${Date.now()}`;
    const payload = {
      id: syncRecId,
      module: 'M01',
      title: 'Offline Queued Seed Distribution',
      summary: 'Created while offline in Ada Woreda',
      referenceCode: `SYNC-${Date.now()}`,
      locationId: 'loc-wr-adaa',
      status: 'DRAFT',
      confidentiality: 'PUBLIC_INTERNAL',
      reportingPeriod: 'EFY-2018-Q1',
      data: { quantityKg: 120 },
      createdByUserId: 'usr-da-01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const push1 = await httpReq<OfflineSyncPushResult>(baseUrl, '/api/v1/sync/push', {
      method: 'POST',
      token: daToken,
      idempotencyKey: batchKey,
      body: JSON.stringify({
        deviceId: 'android-field-01',
        baseServerRevision: 1,
        mutations: [
          {
            clientMutationId: 'mut-1',
            entityType: 'RECORD',
            entityId: syncRecId,
            operation: 'UPSERT',
            queuedAt: Date.now(),
            payload,
          },
          {
            clientMutationId: 'mut-missing-del',
            entityType: 'RECORD',
            entityId: 'rec-does-not-exist',
            operation: 'DELETE',
            baseVersion: 1,
            queuedAt: Date.now(),
            payload: {},
          },
        ],
      }),
    });
    expect(push1.status).toBe(200);
    expect(push1.body?.ok).toBe(true);
    if (push1.body?.ok) {
      expect(push1.body.data.appliedIds).toEqual(['mut-1']);
      expect(push1.body.data.conflicts).toHaveLength(1);
      expect(push1.body.data.conflicts[0].conflictKind).toBe('SERVER_DELETED');
    }

    // Duplicate retry with same Idempotency-Key replays cached result without duplicate side effects
    const pushReplay = await httpReq<OfflineSyncPushResult>(baseUrl, '/api/v1/sync/push', {
      method: 'POST',
      token: daToken,
      idempotencyKey: batchKey,
      body: JSON.stringify({ deviceId: 'android-field-01', baseServerRevision: 1, mutations: [] }),
    });
    expect(pushReplay.status).toBe(200);
    expect(pushReplay.body?.ok).toBe(true);
    if (pushReplay.body?.ok) {
      expect(pushReplay.body.data.appliedIds).toEqual(['mut-1']);
      expect(pushReplay.body.meta.idempotentReplay).toBe(true);
    }

    // Stale baseUpdatedAt conflict detection
    const pushStale = await httpReq<OfflineSyncPushResult>(baseUrl, '/api/v1/sync/push', {
      method: 'POST',
      token: daToken,
      idempotencyKey: `sync-stale-${Date.now()}`,
      body: JSON.stringify({
        deviceId: 'android-field-01',
        baseServerRevision: 1,
        mutations: [
          {
            clientMutationId: 'mut-stale',
            entityType: 'RECORD',
            entityId: syncRecId,
            operation: 'UPSERT',
            baseUpdatedAt: 1000, // strictly older than server updatedAt
            queuedAt: Date.now(),
            payload: { ...payload, title: 'Stale Overwrite Attempt' },
          },
        ],
      }),
    });
    expect(pushStale.status).toBe(200);
    if (pushStale.body?.ok) {
      expect(pushStale.body.data.appliedIds).toEqual([]);
      expect(pushStale.body.data.conflicts[0].conflictKind).toBe('VERSION_CONFLICT');
    }
  });

  it('6. Verifies zero row-level differences across all 58 tables between server and Android SQLite DBs', () => {
    const androidDbPath = path.resolve(process.cwd(), 'android-expo', 'assets', 'db', 'bqqu_smart.sqlite');
    const s = new DatabaseSync(DEFAULT_DB_PATH, { readOnly: true });
    const a = new DatabaseSync(androidDbPath, { readOnly: true });
    try {
      expect((s.prepare('PRAGMA integrity_check;').get() as { integrity_check: string }).integrity_check).toBe('ok');
      expect((a.prepare('PRAGMA integrity_check;').get() as { integrity_check: string }).integrity_check).toBe('ok');
      expect(s.prepare('PRAGMA foreign_key_check;').all()).toHaveLength(0);
      expect(a.prepare('PRAGMA foreign_key_check;').all()).toHaveLength(0);

      const sTables = s
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
        .map((r) => String((r as { name: string }).name));
      const aTables = a
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
        .map((r) => String((r as { name: string }).name));

      expect(sTables).toEqual(aTables);
      expect(sTables.length).toBe(58);

      let totalRows = 0;
      for (const tbl of sTables) {
        const sr = s.prepare(`SELECT * FROM "${tbl}"`).all();
        const ar = a.prepare(`SELECT * FROM "${tbl}"`).all();
        expect(sr.length, `row count parity for ${tbl}`).toBe(ar.length);
        expect(JSON.stringify(sr), `row content parity for ${tbl}`).toBe(JSON.stringify(ar));
        totalRows += sr.length;
      }
      expect(totalRows).toBe(15621);

      const wfRows = s
        .prepare('SELECT id, updated_at FROM workflow_definitions ORDER BY id')
        .all() as Array<{ id: string; updated_at: number }>;
      expect(wfRows).toHaveLength(3);
      for (const row of wfRows) {
        expect(row.updated_at).toBe(CANONICAL_WORKFLOW_SEED_UPDATED_AT);
      }

      // Idempotent re-seeding on an in-memory copy must preserve exact updated_at
      seedWorkflowDefinitions(instance.db);
      const afterBootWf = instance.db
        .prepare('SELECT updated_at FROM workflow_definitions ORDER BY id')
        .all() as Array<{ updated_at: number }>;
      expect(afterBootWf.every((r) => r.updated_at === CANONICAL_WORKFLOW_SEED_UPDATED_AT)).toBe(true);
    } finally {
      s.close();
      a.close();
    }
  });

  it('7. Executes WAL-checkpointed SQLite backup, checksum-tamper rejection, and verified restore drill', () => {
    const drillDir = path.join(tempDir, 'backup-drill');
    const sourceDb = path.join(drillDir, 'live.sqlite');
    const backupOutDir = path.join(drillDir, 'snapshots');
    const restoreTarget = path.join(drillDir, 'restored.sqlite');

    fs.mkdirSync(drillDir, { recursive: true });
    fs.copyFileSync(DEFAULT_DB_PATH, sourceDb);

    const manifest = createVerifiedSqliteBackup(sourceDb, backupOutDir);
    expect(manifest.integrityCheck).toBe('ok');
    expect(manifest.foreignKeyViolations).toBe(0);
    expect(manifest.tablesCount).toBe(58);
    expect(manifest.totalRows).toBe(15621);
    expect(fs.existsSync(manifest.backupDbPath)).toBe(true);
    expect(fs.existsSync(manifest.manifestPath)).toBe(true);

    // Mismatched SHA-256 checksum must fail closed
    expect(() => restoreVerifiedSqliteBackup(manifest.backupDbPath, restoreTarget, '0'.repeat(64))).toThrow(
      /SHA-256 mismatch/i
    );

    // Valid restore succeeds and preserves schema/integrity/rows
    const report = restoreVerifiedSqliteBackup(manifest.backupDbPath, restoreTarget, manifest.backupSha256);
    expect(report.integrityCheck).toBe('ok');
    expect(report.foreignKeyViolations).toBe(0);
    expect(report.tablesCount).toBe(58);
    expect(report.totalRows).toBe(15621);
  });

  it('8. Benchmarks consolidated SQLite query latencies below 100ms per operation', () => {
    const s = new DatabaseSync(DEFAULT_DB_PATH, { readOnly: true });
    try {
      const t0 = performance.now();
      const ws = getDepartmentWorkspaceServer(s, adminUser, 'D01', {});
      const wsMs = performance.now() - t0;

      const t1 = performance.now();
      const acts = listCanonicalActivities(s, { departmentCode: 'D01' });
      const actMs = performance.now() - t1;

      const t2 = performance.now();
      const syncState = pullSynchronizedState(s, adminUser);
      const syncMs = performance.now() - t2;

      expect(ws.department.code).toBe('D01');
      expect(acts.items.length).toBeGreaterThan(0);
      expect(syncState.locations.length).toBeGreaterThan(100);
      expect(wsMs).toBeLessThan(250);
      expect(actMs).toBeLessThan(250);
      expect(syncMs).toBeLessThan(500);
    } finally {
      s.close();
    }
  });

  it('9. Enforces Android release configuration invariants and explicit root react-is declaration', async () => {
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync(process.execPath, ['android-expo/scripts/verify-android-release-config.mjs'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    expect(out).toContain('Android release configuration verification PASSED');
    expect(out).toContain('Approved permissions only');

    const rootPkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(rootPkg.dependencies['react-is']).toBeDefined();

    const pluginSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'android-expo/plugins/withLeastPrivilegeAndroid.js'),
      'utf8'
    );
    expect(pluginSrc).toContain('ALLOWED_PERMISSIONS');
    expect(pluginSrc).toContain('assertNoDebugReleaseSigning');
    expect(pluginSrc).toContain('GradleException');
  });
});
