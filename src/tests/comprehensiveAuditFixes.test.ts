import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));
import { createBackendApp, type BackendAppInstance } from '../../server/app';
import type { ApiResponse, AuthLoginResult, DashboardSummaryReadModel } from '../lib/apiContracts';
import {
  encryptConfidentialText,
  getVaultKeyStatus,
  isDocumentSealed,
  rotateVaultMasterKey,
  SEALED_M15_CONTENT_PLACEHOLDER,
  SEALED_M15_PLACEHOLDER,
} from '../lib/cryptoVault';
import * as XLSX from 'xlsx';
import { createInitialSeedState } from '../data/seedData';
import {
  MAX_XLSX_IMPORT_BYTES,
  parseExcelWorkbookIsolatedAsync,
  parseExcelWorkbookToTemplates,
  sanitizeSpreadsheetTextCell,
  validateExcelUploadBuffer,
} from '../lib/excelAndPdfEngine';
import { buildCanonicalPlanningExcelWorkbook } from '../lib/planningEngine';
import { generateExcelSpreadsheetMl } from '../lib/planningReportingEngine';
import { generateSecureId } from '../lib/idGenerator';
import { listDocumentDistributions, listUnifiedApprovals } from '../../server/services/evidenceAndGovernanceService';
import { buildDashboardSummary } from '../../server/services/monitoringAndReportingService';
import {
  createDynamicTableServer,
  queryTableRecordsServer,
  renameTableServer,
  rollbackTableMigrationServer,
  saveCustomTableRecordServer,
} from '../../server/services/tableManagementService';
import type { DocumentRecord } from '../types/bqqu';

async function httpJson<T>(
  baseUrl: string,
  route: string,
  options: RequestInit & { token?: string; idempotencyKey?: string } = {}
): Promise<{ status: number; headers: Headers; body: ApiResponse<T> }> {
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
  const body = (await res.json()) as ApiResponse<T>;
  return { status: res.status, headers: res.headers, body };
}

describe('Comprehensive End-to-End Audit Fixes Verification', () => {
  let instance: BackendAppInstance;
  let baseUrl = '';
  let tempUploadDir = '';
  let adminToken = '';
  let daToken = '';

  beforeAll(async () => {
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-audit-uploads-'));
    instance = createBackendApp({
      dbPath: ':memory:',
      uploadDir: tempUploadDir,
    });
    await new Promise<void>((resolve) => {
      const server = instance.app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        (instance as unknown as { _httpServer: typeof server })._httpServer = server;
        resolve();
      });
    });

    const adminClaim = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/claim-first-run', {
      method: 'POST',
      body: JSON.stringify({
        userId: 'usr-admin-01',
        passcode: 'Admin#2026!Ok',
        deviceLabel: 'audit-test',
      }),
    });
    expect(adminClaim.status).toBe(201);
    if (!adminClaim.body.ok) throw new Error('Admin claim failed');
    adminToken = adminClaim.body.data.token;

    const setDaPass = await httpJson(baseUrl, '/api/v1/users/usr-da-01', {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ passcode: 'ExtPass#2026!' }),
    });
    expect(setDaPass.status).toBe(200);

    const daLogin = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        userId: 'usr-da-01',
        passcode: 'ExtPass#2026!',
        deviceLabel: 'audit-test-da',
      }),
    });
    expect(daLogin.status).toBe(200);
    if (!daLogin.body.ok) throw new Error('DA login failed');
    daToken = daLogin.body.data.token;
  });

  afterAll(async () => {
    const httpServer = (instance as unknown as { _httpServer?: { close: (cb: () => void) => void } })._httpServer;
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    instance.close();
    if (tempUploadDir && fs.existsSync(tempUploadDir)) {
      fs.rmSync(tempUploadDir, { recursive: true, force: true });
    }
  });

  it('1. Enforces brute-force login rate limiting (5 failures -> 429 RATE_LIMITED) and clears on success', async () => {
    for (let i = 0; i < 5; i += 1) {
      const failRes = await httpJson(baseUrl, '/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ userId: 'usr-da-01', passcode: 'WrongPass999!' }),
      });
      expect(failRes.status).toBe(401);
    }

    const lockedRes = await httpJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-da-01', passcode: 'ExtPass#2026!' }),
    });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.ok).toBe(false);
    if (!lockedRes.body.ok) {
      expect(lockedRes.body.error.code).toBe('RATE_LIMITED');
    }

    // Expire lockout timestamp and verify clean authentication succeeds and clears failure record
    instance.db
      .prepare('UPDATE auth_rate_limits SET locked_until = ? WHERE bucket_key LIKE ?')
      .run(Date.now() - 1000, 'login:usr-da-01:%');

    const okRes = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-da-01', passcode: 'ExtPass#2026!' }),
    });
    expect(okRes.status).toBe(200);
    if (!okRes.body.ok) throw new Error('DA re-login failed');
    daToken = okRes.body.data.token;

    const clearedRow = instance.db
      .prepare('SELECT bucket_key FROM auth_rate_limits WHERE bucket_key LIKE ?')
      .get('login:usr-da-01:%');
    expect(clearedRow).toBeUndefined();
  });

  it('2. Blocks unauthorized notification mutations BEFORE modifying SQLite state', async () => {
    const ntfId = 'ntf-audit-hr-only';
    instance.db
      .prepare(
        `INSERT INTO notifications (
          id, title, message, severity, category, target_route, target_entity_id,
          required_roles_json, dismissed, snoozed_until, created_at, confidentiality
        ) VALUES (?, 'HR Protected Alert', 'Restricted message', 'WARNING', 'SYSTEM', 'hr', 'hr-001',
          ?, 0, NULL, ?, 'CONFIDENTIAL_HR')`
      )
      .run(ntfId, JSON.stringify(['HR_MANAGER', 'ADMIN']), Date.now());

    const forbiddenPatch = await httpJson(baseUrl, `/api/v1/notifications/${ntfId}`, {
      method: 'PATCH',
      token: daToken,
      body: JSON.stringify({ dismissed: true }),
    });
    expect(forbiddenPatch.status).toBe(403);

    const dbRow = instance.db
      .prepare('SELECT dismissed FROM notifications WHERE id = ?')
      .get(ntfId) as { dismissed: number };
    expect(dbRow.dismissed).toBe(0);
  });

  it('3. Enforces MIME allowlist on attachment upload, safe download headers, and sanitized HTTP 409 errors', async () => {
    const htmlDataUrl = `data:text/html;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    const htmlUpload = await httpJson(baseUrl, '/api/v1/attachments', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({
        entityType: 'DOCUMENT',
        entityId: 'doc-audit-1',
        module: 'M01',
        locationId: 'loc-oromia',
        fileName: 'evil.html',
        mimeType: 'text/html',
        contentDataUrl: htmlDataUrl,
      }),
    });
    expect(htmlUpload.status).toBe(400);

    const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`;
    const svgUpload = await httpJson(baseUrl, '/api/v1/attachments', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({
        entityType: 'DOCUMENT',
        entityId: 'doc-audit-1',
        module: 'M01',
        locationId: 'loc-oromia',
        fileName: 'vector.svg',
        mimeType: 'image/svg+xml',
        contentDataUrl: svgDataUrl,
      }),
    });
    expect(svgUpload.status).toBe(400);

    const pdfContent = 'data:application/pdf;base64,JVBERi0xLjQKJeLjz9M=';
    const checksum = crypto.createHash('sha256').update(pdfContent).digest('hex');
    const validUpload = await httpJson<{ id: string }>(baseUrl, '/api/v1/attachments', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({
        entityType: 'DOCUMENT',
        entityId: 'doc-audit-1',
        module: 'M01',
        locationId: 'loc-oromia',
        fileName: '../../report\r\n"2026".pdf',
        mimeType: 'application/pdf',
        contentDataUrl: pdfContent,
        expectedChecksum: checksum,
      }),
    });
    expect(validUpload.status).toBe(201);
    if (!validUpload.body.ok) throw new Error('PDF upload failed');

    const downloadRes = await httpJson(baseUrl, `/api/v1/attachments/${validUpload.body.data.id}/content`, {
      token: adminToken,
    });
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(downloadRes.headers.get('content-disposition')).toContain('attachment; filename="');

    // Trigger SQLite UNIQUE constraint via duplicate user email and confirm schema details are sanitized
    const dupUserRes = await httpJson(baseUrl, '/api/v1/users', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({
        id: 'usr-dup-email-test',
        name: 'Duplicate Email User',
        email: 'abebe.tadesse@bqqu.oromia.gov.et',
        roleCode: 'EXTENSION_OFFICER',
        assignedLocationId: 'loc-wr-adaa',
        passcode: 'DupPass#2026!',
      }),
    });
    expect(dupUserRes.status).toBe(409);
    expect(dupUserRes.body.ok).toBe(false);
    if (!dupUserRes.body.ok) {
      expect(dupUserRes.body.error.message).not.toMatch(/UNIQUE constraint failed:\s*users\./i);
    }
  });

  it('4. Hardens table queries (passcode redaction, user self-isolation, column validation, rename rollback)', () => {
    const adminUser = {
      id: 'usr-admin-01',
      name: 'Lensa Girma',
      email: 'lensa.girma@bqqu.oromia.gov.et',
      roleCode: 'ADMIN' as const,
      organizationUnitId: 'org-oromia-bqqu',
      assignedLocationId: 'loc-oromia',
      active: true,
      lastActiveAt: Date.now(),
    };
    const daUser = {
      id: 'usr-da-01',
      name: 'Abebe Tadesse',
      email: 'abebe.tadesse@bqqu.oromia.gov.et',
      roleCode: 'EXTENSION_OFFICER' as const,
      organizationUnitId: 'org-oromia-bqqu',
      assignedLocationId: 'loc-wr-adaa',
      active: true,
      lastActiveAt: Date.now(),
    };

    const adminUsersQuery = queryTableRecordsServer(instance.db, adminUser, 'users', {});
    expect(adminUsersQuery.rows.length).toBeGreaterThan(1);
    for (const row of adminUsersQuery.rows) {
      expect(row).not.toHaveProperty('passcode_hash');
      expect(row).not.toHaveProperty('passcode_salt');
    }

    const daUsersQuery = queryTableRecordsServer(instance.db, daUser, 'users', {});
    expect(daUsersQuery.rows).toHaveLength(1);
    expect(daUsersQuery.rows[0].id).toBe('usr-da-01');
    expect(daUsersQuery.rows[0]).not.toHaveProperty('passcode_hash');

    // Create custom table and test column validation + rename rollback
    const created = createDynamicTableServer(instance.db, adminUser, {
      tableName: 'field_plot_inspections',
      displayName: 'Field Plot Inspections',
      description: 'Audit verification dynamic table',
      moduleCode: 'M02',
      applicationArea: 'Field Operations',
      confidentiality: 'PUBLIC_INTERNAL',
      columns: [
        {
          columnName: 'plot_code',
          displayName: 'Plot Code',
          dataType: 'TEXT',
          nullable: false,
          isUnique: true,
        },
        {
          columnName: 'score',
          displayName: 'Inspection Score',
          dataType: 'INTEGER',
          nullable: false,
          min: 0,
          max: 100,
        },
        {
          columnName: 'grade',
          displayName: 'Grade',
          dataType: 'SELECT',
          nullable: false,
          options: ['GRADE_A', 'GRADE_B'],
        },
        {
          columnName: 'location_id',
          displayName: 'Location ID',
          dataType: 'TEXT',
          nullable: false,
        },
      ],
    });
    expect(created.table.tableName).toBe('field_plot_inspections');

    expect(() =>
      saveCustomTableRecordServer(
        instance.db,
        daUser,
        'field_plot_inspections',
        { plot_code: 'PLT-01', score: 150, grade: 'GRADE_A', location_id: 'loc-wr-adaa' },
        true
      )
    ).toThrow(/<= 100/);

    expect(() =>
      saveCustomTableRecordServer(
        instance.db,
        daUser,
        'field_plot_inspections',
        { plot_code: 'PLT-01', score: 80, grade: 'INVALID', location_id: 'loc-wr-adaa' },
        true
      )
    ).toThrow(/GRADE_A, GRADE_B/);

    expect(() =>
      saveCustomTableRecordServer(
        instance.db,
        daUser,
        'field_plot_inspections',
        { plot_code: 'PLT-01', score: 80, grade: 'GRADE_A', location_id: 'loc-oromia' },
        true
      )
    ).toThrow(/scope violation/i);

    const savedRow = saveCustomTableRecordServer(
      instance.db,
      daUser,
      'field_plot_inspections',
      { plot_code: 'PLT-01', score: 85, grade: 'GRADE_A', location_id: 'loc-wr-adaa' },
      true
    );
    expect(savedRow.plot_code).toBe('PLT-01');

    expect(() =>
      saveCustomTableRecordServer(
        instance.db,
        daUser,
        'field_plot_inspections',
        { plot_code: 'PLT-01', score: 90, grade: 'GRADE_B', location_id: 'loc-wr-adaa' },
        true
      )
    ).toThrow(/Duplicate value/i);

    const renamed = renameTableServer(
      instance.db,
      adminUser,
      'field_plot_inspections',
      'field_plot_inspections_v2',
      'Field Plot Inspections V2'
    );
    const rolledBack = rollbackTableMigrationServer(instance.db, adminUser, renamed.migration.id);
    expect(rolledBack.rollbackRecord.tableName).toBe('field_plot_inspections');
    const regRow = instance.db
      .prepare("SELECT table_name, display_name FROM table_registry WHERE table_name = 'field_plot_inspections'")
      .get() as { table_name: string; display_name: string } | undefined;
    expect(regRow?.display_name).toBe('Field Plot Inspections');
  });

  it('5. Escapes Excel spreadsheet formula injection and uses CSPRNG IDs cleanly', () => {
    const xml = generateExcelSpreadsheetMl(
      'Audit Export',
      [['Operator', '@admin']],
      [
        {
          name: 'Summary',
          headers: ['Name', 'FormulaNote'],
          rows: [['=HYPERLINK("http://evil.example")', '+1+1']],
        },
      ]
    );
    expect(xml).toContain("&apos;@admin");
    expect(xml).toContain("&apos;=HYPERLINK");
    expect(xml).toContain("&apos;+1+1");

    const id1 = generateSecureId('audit');
    const id2 = generateSecureId('audit');
    expect(id1).toMatch(/^audit-\d+-[a-z0-9-]+$/i);
    expect(id1).not.toBe(id2);
  });

  it('6. Re-encrypts M15 document payloads on vault master key rotation and preserves sealed docs cleanly', async () => {
    const seed = createInitialSeedState();
    const initialStatus = getVaultKeyStatus();
    const plainPayload = JSON.stringify({
      title: 'Confidential Grievance Doc',
      summary: 'Sensitive investigation summary',
      content: 'Detailed case evidence',
      versions: [],
      recipients: [],
    });
    const cipherPayload = await encryptConfidentialText(plainPayload);

    const activeDoc: DocumentRecord = {
      id: 'doc-m15-rotate-1',
      docCode: 'DOC-M15-001',
      title: 'Confidential Grievance Doc',
      summary: 'Sensitive investigation summary',
      templateType: 'GRIEVANCE_CASE',
      module: 'M15',
      locationId: 'loc-oromia',
      reportingPeriod: '2026-Q1',
      confidentiality: 'CONFIDENTIAL_M15',
      status: 'DRAFT',
      content: 'Detailed case evidence',
      attachments: [],
      recipients: [],
      versions: [],
      currentVersion: 1,
      encryptedPayload: cipherPayload,
      organizationUnitId: 'org-oromia-bqqu',
      createdByUserId: 'usr-admin-01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const sealedDoc: DocumentRecord = {
      ...activeDoc,
      id: 'doc-m15-sealed-2',
      docCode: 'DOC-M15-002',
      title: SEALED_M15_PLACEHOLDER,
      summary: '',
      content: SEALED_M15_CONTENT_PLACEHOLDER,
      encryptedPayload: 'INVALID_SEALED_ENVELOPE_UNREADABLE',
    };
    expect(isDocumentSealed(sealedDoc)).toBe(true);

    const rotated = await rotateVaultMasterKey({
      ...seed,
      documents: [activeDoc, sealedDoc],
    });

    expect(rotated.newEpoch).toBeGreaterThan(initialStatus.epoch);
    const updatedActive = rotated.nextDocuments.find((d) => d.id === 'doc-m15-rotate-1')!;
    expect(updatedActive.encryptedPayload).toBeTruthy();
    expect(updatedActive.encryptedPayload).not.toBe(cipherPayload);

    const preservedSealed = rotated.nextDocuments.find((d) => d.id === 'doc-m15-sealed-2')!;
    expect(preservedSealed.encryptedPayload).toBe('INVALID_SEALED_ENVELOPE_UNREADABLE');
  });

  it('7. Returns consistent batched distributions, approvals, and dashboard reconciliation summaries', () => {
    const adminUser = {
      id: 'usr-admin-01',
      name: 'Lensa Girma',
      email: 'lensa.girma@bqqu.oromia.gov.et',
      roleCode: 'ADMIN' as const,
      organizationUnitId: 'org-oromia-bqqu',
      assignedLocationId: 'loc-oromia',
      active: true,
      lastActiveAt: Date.now(),
    };

    const summary: DashboardSummaryReadModel = buildDashboardSummary(instance.db, adminUser);
    expect(summary.plansTotal).toBeGreaterThanOrEqual(0);
    expect(summary.reconciliation).toBeDefined();
    expect(summary.reconciliation?.departmentalPerformance.length).toBeGreaterThan(0);

    const dists = listDocumentDistributions(instance.db, adminUser);
    expect(Array.isArray(dists)).toBe(true);

    const approvals = listUnifiedApprovals(instance.db, adminUser);
    expect(Array.isArray(approvals)).toBe(true);
  });

  it('8. Enforces XLSX import compensating controls, export formula neutralization, and Android release-hardening invariants', async () => {
    expect(() => validateExcelUploadBuffer(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'macro.xlsm')).toThrow(
      /only \.xlsx or \.xls/i
    );
    expect(() => validateExcelUploadBuffer(new Uint8Array([]), 'empty.xlsx')).toThrow(/empty/i);
    expect(() =>
      validateExcelUploadBuffer(new TextEncoder().encode('<html/>'), 'spoofed.xlsx')
    ).toThrow(/header does not match valid \.xlsx/i);
    expect(() =>
      validateExcelUploadBuffer(new Uint8Array(MAX_XLSX_IMPORT_BYTES + 1), 'too_big.xlsx')
    ).toThrow(/15 MB/i);

    // Hazardous formulas on import are flagged as unsupportedFormulas
    const hazWb = XLSX.utils.book_new();
    const hazSheet = XLSX.utils.aoa_to_sheet([
      ['TL', 'Activity', 'Safartuu', 'Group', 'Annual Plan', 'Mon Plan', 'Mon Act'],
      ['', '', '', '', '', '', ''],
      ['', '', '', '', '', '', ''],
      ['', '', '', '', '', '', ''],
      ['1.1', 'Legit Activity', 'Ha', 'Crop', { t: 'n', v: 10, f: 'WEBSERVICE("https://evil.test")' }, 5, 5],
    ]);
    XLSX.utils.book_append_sheet(hazWb, hazSheet, 'Unkaa');
    const hazBuf = new Uint8Array(XLSX.write(hazWb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
    const parsedHaz = await parseExcelWorkbookIsolatedAsync(hazBuf, 'bounded.xlsx');
    expect(parsedHaz.unsupportedFormulas.some((u) => u.formula.includes('WEBSERVICE'))).toBe(true);

    // Formula neutralization in Planning Excel export
    expect(sanitizeSpreadsheetTextCell('=CMD("calc")')).toBe("'=CMD(\"calc\")");
    const seed = createInitialSeedState();
    const injectedSeed = {
      ...seed,
      strategicPlans: [
        {
          ...seed.strategicPlans[0],
          notes: '=1+1',
        },
      ],
    };
    const { workbook } = buildCanonicalPlanningExcelWorkbook({ state: injectedSeed });
    const regRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets['Planning_Registry']);
    expect(regRows[0]?.Notes_And_Justification).toBe("'=1+1");

    // Android config plugin & WebView origin hardening
    const pluginSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'android-expo/plugins/withLeastPrivilegeAndroid.js'),
      'utf8'
    );
    expect(pluginSrc).toContain("android:usesCleartextTraffic'] = 'false'");
    expect(pluginSrc).toContain("android:allowBackup'] = 'false'");
    expect(pluginSrc).toContain('BQQU_RELEASE_STORE_FILE');
    expect(pluginSrc).toContain('network_security_config.xml');

    const expoAppSrc = fs.readFileSync(path.resolve(process.cwd(), 'android-expo/App.tsx'), 'utf8');
    expect(expoAppSrc).toContain("normalized === 'https://bqqu.local' || normalized.startsWith('https://bqqu.local/')");
    expect(expoAppSrc).toContain('allowFileAccessFromFileURLs={false}');
    expect(expoAppSrc).toContain('setSupportMultipleWindows={false}');
  });

  it('9. Keeps GIS map stacking isolated, imports Leaflet CSS, and docks the GIS legend without floating overlays', () => {
    const mapSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OromiaMapView.tsx'), 'utf8');
    expect(mapSrc).toContain("import 'leaflet/dist/leaflet.css'");
    expect(mapSrc).toContain('relative isolate');
    expect(mapSrc).not.toContain('z-[500]');
    expect(mapSrc).not.toContain('z-[1000]');
    expect(mapSrc).not.toContain('absolute bottom-3 left-3');
    expect(mapSrc).toContain('Legend (100% Offline)');

    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(cssSrc).toContain('.leaflet-container img');
    expect(cssSrc).toContain('max-width: none;');
  });

  it('10. Integrates real-time Google Satellite & Hybrid imagery via @vis.gl/react-google-maps with Case A quota handling and 100% offline fallback', async () => {
    const satSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/GoogleSatelliteMapView.tsx'),
      'utf8'
    );
    expect(satSrc).toContain("from '@vis.gl/react-google-maps'");
    expect(satSrc).toContain('mapId="DEMO_MAP_ID"');
    expect(satSrc).toContain("internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}");
    expect(satSrc).toContain('libraries={[\'marker\']}');
    expect(satSrc).toContain('language="en"');
    expect(satSrc).toContain('region="ET"');
    expect(satSrc).toContain('<AdvancedMarker');
    expect(satSrc).toContain('<InfoWindow');
    expect(satSrc).toContain('google.maps.Data');
    expect(satSrc).toContain('APILoadingStatus.FAILED');
    expect(satSrc).toContain('APILoadingStatus.AUTH_FAILURE');
    expect(satSrc).not.toMatch(/new\s+google\.maps\.Marker\b/);

    const mainSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
    expect(mainSrc).toContain('gm_authFailure');
    expect(mainSrc).toContain('OverQuotaMapError');
    expect(mainSrc).toContain('QuotaExceededError');
    expect(mainSrc).toContain("new CustomEvent('gmp-quota-exceeded')");

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain("'gmp-quota-exceeded'");
    expect(appSrc).toContain('https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors');
    expect(appSrc).not.toContain('navigator.onLine');
    expect(appSrc).toContain('isOnline={false}');

    const mapSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OromiaMapView.tsx'),
      'utf8'
    );
    expect(mapSrc).toContain("type BasemapMode = 'satellite' | 'hybrid' | 'offline'");
    expect(mapSrc).toContain('navigator.geolocation.watchPosition');
    expect(mapSrc).toContain('Satellite');
    expect(mapSrc).toContain('Hybrid');
    expect(mapSrc).toContain('Offline Vector');

    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { OromiaMapView } = await import('../components/OromiaMapView');
    const { GoogleSatelliteMapView } = await import('../components/GoogleSatelliteMapView');
    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;

    const mapHtml = renderToStaticMarkup(
      React.createElement(OromiaMapView, {
        locations: seed.locations,
        geoJsonBoundaries: seed.geoJsonBoundaries,
        records: seed.records,
        currentUser: admin,
      })
    );
    expect(mapHtml).toContain('Satellite');
    expect(mapHtml).toContain('Hybrid');
    expect(mapHtml).toContain('Offline Vector');
    expect(mapHtml).toContain('My GPS');

    const satFallbackHtml = renderToStaticMarkup(
      React.createElement(GoogleSatelliteMapView, {
        apiKey: '',
        mapType: 'satellite',
        center: { lat: 7.6, lng: 38.8 },
        zoom: 6,
        onCameraChange: () => {},
        locations: seed.locations,
        geoJsonBoundaries: seed.geoJsonBoundaries,
        descendantIds: new Set(['loc-oromia']),
        authorizedRecordsCountByUnit: {},
        hotspots: [],
        showBoundaries: true,
        showAdminPoints: true,
        clusterMarkers: true,
        liveGpsFix: null,
        onFallbackToOffline: () => {},
      })
    );
    expect(satFallbackHtml).toContain('Use Offline Vector GIS');
  });

  it('11. Dynamically filters Oromia Regional State hierarchy (Region -> Zone -> Woreda -> Kebele + classification/verification) and syncs map results', async () => {
    const {
      createInitialHierarchyFilter,
      doesRecordMatchHierarchyResult,
      evaluateOromiaHierarchyFilter,
      resolveHierarchySelectionFromLocationId,
      selectVisibleAdminUnitsForMap,
    } = await import('../lib/oromiaHierarchyFilter');
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { OromiaMapView } = await import('../components/OromiaMapView');

    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
    const locMap = new Map(seed.locations.map((l) => [l.id, l]));

    // 1. Bidirectional parent resolution from Kebele -> Woreda -> Zone -> Region
    const sampleKebele = seed.locations.find((l) => l.level === 'KEBELE')!;
    const resolvedFromKebele = resolveHierarchySelectionFromLocationId(sampleKebele.id, locMap);
    expect(resolvedFromKebele.regionId).toBe('loc-oromia');
    expect(resolvedFromKebele.zoneId).not.toBe('ALL');
    expect(resolvedFromKebele.woredaId).not.toBe('ALL');
    expect(resolvedFromKebele.kebeleId).toBe(sampleKebele.id);

    // 2. Geographic Zone filter isolates zone options/woredas/kebeles, polygons, and map markers
    const ehFilter = createInitialHierarchyFilter('loc-zn-east-hararghe', seed.locations);
    const ehRes = evaluateOromiaHierarchyFilter(seed.locations, ehFilter);
    expect(ehRes.isFiltered).toBe(true);
    expect(ehRes.hasGeographicFilter).toBe(true);
    expect(ehRes.woredaOptions.every((w) => w.zoneId === 'loc-zn-east-hararghe' || w.parentId === 'loc-zn-east-hararghe')).toBe(true);
    expect(ehRes.matchingZoneIds.has('loc-zn-east-hararghe')).toBe(true);
    expect(ehRes.matchingZoneIds.size).toBe(1);

    const ehVisibleMarkers = selectVisibleAdminUnitsForMap({
      locations: seed.locations,
      showAdminPoints: true,
      selectedUnit: locMap.get('loc-zn-east-hararghe'),
      zoomLevel: 8,
      hierarchyResult: ehRes,
      isolateFiltered: true,
    });
    expect(ehVisibleMarkers.length).toBeGreaterThan(1);
    expect(
      ehVisibleMarkers.every((u) => u.id === 'loc-zn-east-hararghe' || u.zoneId === 'loc-zn-east-hararghe' || u.parentId === 'loc-zn-east-hararghe')
    ).toBe(true);

    // 3. Attribute filter (e.g. UNVERIFIED pending OPDB units) isolates matching units, zones, records & camera
    const unverifiedFilter = {
      ...createInitialHierarchyFilter('loc-oromia', seed.locations),
      verificationStatus: 'UNVERIFIED' as const,
    };
    const unverifiedRes = evaluateOromiaHierarchyFilter(seed.locations, unverifiedFilter);
    expect(unverifiedRes.hasAttributeFilter).toBe(true);
    expect(unverifiedRes.matchingUnits.length).toBeGreaterThan(0);
    expect(unverifiedRes.matchingUnits.every((u) => u.verificationStatus === 'UNVERIFIED')).toBe(true);

    const unverifiedMarkers = selectVisibleAdminUnitsForMap({
      locations: seed.locations,
      showAdminPoints: true,
      selectedUnit: locMap.get('loc-oromia'),
      zoomLevel: 6,
      hierarchyResult: unverifiedRes,
      isolateFiltered: true,
    });
    expect(unverifiedMarkers.every((u) => u.verificationStatus === 'UNVERIFIED')).toBe(true);

    // Records outside matching units are excluded when attribute filter is active
    const unmatchedRecord = { locationId: 'loc-wr-adaa', woredaId: 'loc-wr-adaa', zoneId: 'loc-zn-east-shewa' };
    expect(doesRecordMatchHierarchyResult(unmatchedRecord, unverifiedRes)).toBe(false);

    // 4. SSR renders full cascading Oromia Regional State hierarchical filters cleanly
    const mapHtml = renderToStaticMarkup(
      React.createElement(OromiaMapView, {
        locations: seed.locations,
        geoJsonBoundaries: seed.geoJsonBoundaries,
        records: seed.records,
        currentUser: admin,
        selectedLocationId: 'loc-zn-east-hararghe',
      })
    );
    expect(mapHtml).toContain('Filter by Oromia Region');
    expect(mapHtml).toContain('Filter by Oromia Zone');
    expect(mapHtml).toContain('Filter by Oromia Woreda');
    expect(mapHtml).toContain('Filter by Oromia Kebele');
    expect(mapHtml).toContain('Filter by Administrative Classification');
    expect(mapHtml).toContain('Filter by Verification Status');
    expect(mapHtml).toContain('Filter by Rural or Urban Scope');
    expect(mapHtml).toContain('Isolate on Map');
  });
});
