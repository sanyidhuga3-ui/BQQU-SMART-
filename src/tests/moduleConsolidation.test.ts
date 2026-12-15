import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createInitialSeedState } from '../data/seedData';
import {
  PARENT_MODULES,
  PARENT_MODULE_BY_CODE,
  STANDALONE_OPERATIONAL_MODULES,
  getParentModuleCodeForModule,
  getParentModuleForModule,
  getSubModuleDefinition,
  summarizeParentModuleMetrics,
} from '../lib/moduleConsolidation';
import {
  canAccessModule,
  canAccessParentModule,
  canAccessRoute,
  getAuthorizedSubModulesForParent,
} from '../lib/permissions';
import { getPrimaryDestinationNavGroups, resolveBreadcrumbs } from '../lib/navigation';
import { computeM04StockBalances, validateOperationalRecord } from '../lib/validation';
import { buildParentModuleReportingSummary } from '../lib/reportingEngine';
import { ParentModuleWorkspace } from '../components/ParentModuleWorkspace';
import { ActivityViews } from '../components/ActivityViews';
import { HomeScreen } from '../components/HomeScreen';
import { DashboardView } from '../components/DashboardView';
import { runDatabaseMigrations, rollbackMigrationsToVersion } from '../../server/db/migrations';
import { ensureDatabaseSeeded } from '../../server/db/seed';
import { ensurePhase3BaselineSeeded } from '../../server/db/phase3SeedAndMigration';
import { upsertOperationalRecord } from '../../server/services/monitoringAndReportingService';
import type { OperationalRecord } from '../types/bqqu';

describe('BQQU Smart — Operational Module Consolidation (PM1–PM3)', () => {
  const seed = createInitialSeedState();
  const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
  const da = seed.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
  const engineer = seed.users.find((u) => u.roleCode === 'ENGINEER')!;
  const caseOfficer = seed.users.find((u) => u.roleCode === 'CASE_OFFICER')!;
  const hrManager = seed.users.find((u) => u.roleCode === 'HR_MANAGER')!;
  const storekeeper = seed.users.find((u) => u.roleCode === 'STOREKEEPER')!;

  it('1. Defines exactly 3 Parent Modules covering M01–M03, M05–M07, M08–M09 and keeps M04, M10–M13, M15 standalone', () => {
    expect(PARENT_MODULES.map((p) => p.code)).toEqual(['PM1', 'PM2', 'PM3']);
    expect(PARENT_MODULE_BY_CODE.PM1.subModules.map((s) => s.moduleCode)).toEqual(['M01', 'M02', 'M03']);
    expect(PARENT_MODULE_BY_CODE.PM2.subModules.map((s) => s.moduleCode)).toEqual(['M05', 'M06', 'M07']);
    expect(PARENT_MODULE_BY_CODE.PM3.subModules.map((s) => s.moduleCode)).toEqual(['M08', 'M09']);
    expect(STANDALONE_OPERATIONAL_MODULES).toEqual(['M04', 'M10', 'M11', 'M12', 'M13', 'M15']);

    expect(getParentModuleCodeForModule('M01')).toBe('PM1');
    expect(getParentModuleCodeForModule('M06')).toBe('PM2');
    expect(getParentModuleCodeForModule('M09')).toBe('PM3');
    expect(getParentModuleCodeForModule('M04')).toBeNull();
    expect(getParentModuleCodeForModule('M14')).toBeNull();
    expect(getParentModuleCodeForModule('M15')).toBeNull();
    expect(getSubModuleDefinition('M07')?.subCode).toBe('2.3');
    expect(getParentModuleForModule('M08')?.route).toBe('pm3');
  });

  it('2. Organizes destination navigation under PM1–PM3 without duplicate flat links and preserves parent breadcrumbs', () => {
    const destGroups = getPrimaryDestinationNavGroups(admin, 2);
    const opsDest = destGroups.find((d) => d.id === 'DEST-02')!;
    expect((opsDest.parentModuleItems || []).map((g) => g.parentCode)).toEqual(['PM1', 'PM2', 'PM3']);

    // Standalone items inside DEST-02 must NOT duplicate M01-M03, M05-M07, or M08-M09
    const standaloneCodes = (opsDest.standaloneSubItems || []).map((i) => i.moduleCode);
    expect(standaloneCodes).toEqual(['M04', 'M10', 'M11', 'M12', 'M13', 'M15']);

    expect(resolveBreadcrumbs('pm2').map((c) => c.label)).toContain('PM2 · Irrigation, Construction & WUA');
    expect(resolveBreadcrumbs('m06').map((c) => c.label)).toEqual([
      'Home',
      'Agricultural Operations',
      'PM2 · Irrigation, Construction & WUA',
      '2.2 · M06 Construction & Payments',
    ]);
  });

  it('3. Enforces role-based sub-module isolation within PM1–PM3 and strict M15 segregation', () => {
    // EXTENSION_OFFICER -> PM1 (all 3), PM3 (M08, M09), no PM2
    expect(getAuthorizedSubModulesForParent(da, 'PM1')).toEqual(['M01', 'M02', 'M03']);
    expect(canAccessParentModule(da, 'PM2')).toBe(false);
    expect(canAccessRoute(da, 'pm2')).toBe(false);
    expect(getAuthorizedSubModulesForParent(da, 'PM3')).toEqual(['M08', 'M09']);

    // ENGINEER -> PM1 (M02 only), PM2 (M05,M06,M07), PM3 (M08 only)
    expect(getAuthorizedSubModulesForParent(engineer, 'PM1')).toEqual(['M02']);
    expect(getAuthorizedSubModulesForParent(engineer, 'PM2')).toEqual(['M05', 'M06', 'M07']);
    expect(getAuthorizedSubModulesForParent(engineer, 'PM3')).toEqual(['M08']);

    // CASE_OFFICER -> PM1 (M01 only), M15 allowed
    expect(getAuthorizedSubModulesForParent(caseOfficer, 'PM1')).toEqual(['M01']);
    expect(canAccessParentModule(caseOfficer, 'PM2')).toBe(false);
    expect(canAccessModule(caseOfficer, 'M15')).toBe(true);

    // HR_MANAGER -> PM1 (M03 only), no PM2/PM3
    expect(getAuthorizedSubModulesForParent(hrManager, 'PM1')).toEqual(['M03']);
    expect(canAccessParentModule(hrManager, 'PM2')).toBe(false);
    expect(canAccessParentModule(hrManager, 'PM3')).toBe(false);

    // STOREKEEPER -> no PM1/PM2/PM3; keeps M04, M10, M11, M14
    expect(canAccessParentModule(storekeeper, 'PM1')).toBe(false);
    expect(canAccessParentModule(storekeeper, 'PM2')).toBe(false);
    expect(canAccessParentModule(storekeeper, 'PM3')).toBe(false);
    expect(canAccessModule(storekeeper, 'M04')).toBe(true);
    expect(canAccessModule(storekeeper, 'M15')).toBe(false);
  });

  it('4. Enforces domain validation rules (M01 duplicate farmer, M03 participantIds, M06 duplicate IPC, M09 dispatch limit)', () => {
    const baseRecord: OperationalRecord = {
      id: 'rec-val-base',
      module: 'M01',
      referenceCode: 'M01-2026-VAL',
      title: 'Validation Test',
      summary: 'Test',
      status: 'DRAFT',
      confidentiality: 'PUBLIC_INTERNAL',
      locationId: 'loc-wr-adaa',
      reportingPeriod: '2026-Q4',
      organizationUnitId: 'org-oromia-bqqu',
      createdByUserId: da.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // M01 duplicate farmer warning
    const m01Existing: OperationalRecord = {
      ...baseRecord,
      id: 'rec-m01-existing',
      farmerId: 'FRM-OR-9001',
      title: 'Chaltu Bekele',
      farmerPhone: '+251911009001',
      landSizeHa: 2.5,
      plotCount: 2,
    };
    const m01Dup = validateOperationalRecord(
      { ...baseRecord, id: 'rec-m01-new', farmerId: 'FRM-OR-9001', landSizeHa: 1.5, plotCount: 1 },
      [m01Existing]
    );
    expect(m01Dup.valid).toBe(true);
    expect(m01Dup.warnings.some((w) => w.toLowerCase().includes('duplicate farmer id'))).toBe(true);

    // M03 duplicate participantIds blocked & youth <= total enforced
    const m03Invalid = validateOperationalRecord(
      {
        ...baseRecord,
        module: 'M03',
        referenceCode: 'M03-VAL-1',
        trainingTopic: 'Drip Irrigation Training',
        femaleParticipants: 5,
        maleParticipants: 5,
        youthParticipants: 15,
        participantIds: ['P-01', 'P-01'],
        adoptionRatePct: 120,
      },
      []
    );
    expect(m03Invalid.valid).toBe(false);
    expect(m03Invalid.errors.some((e) => e.includes('Youth participants'))).toBe(true);
    expect(m03Invalid.errors.some((e) => e.includes('Duplicate participant IDs'))).toBe(true);
    expect(m03Invalid.errors.some((e) => e.toLowerCase().includes('adoption rate'))).toBe(true);

    // M06 duplicate IPC per projectCode blocked
    const m06Existing: OperationalRecord = {
      ...baseRecord,
      id: 'rec-m06-1',
      module: 'M06',
      referenceCode: 'M06-IPC-1',
      projectCode: 'PRJ-IRR-01',
      ipcNumber: 'IPC-03',
      certifiedAmountEtb: 120000,
    };
    const m06DupIpc = validateOperationalRecord(
      {
        ...baseRecord,
        id: 'rec-m06-2',
        module: 'M06',
        referenceCode: 'M06-IPC-2',
        projectCode: 'PRJ-IRR-01',
        ipcNumber: 'ipc-03',
        certifiedAmountEtb: 80000,
      },
      [m06Existing]
    );
    expect(m06DupIpc.valid).toBe(false);
    expect(m06DupIpc.errors.some((e) => e.toLowerCase().includes('duplicate ipc'))).toBe(true);

    // M09 dispatched > produced blocked
    const m09OverDispatch = validateOperationalRecord(
      {
        ...baseRecord,
        module: 'M09',
        referenceCode: 'M09-VAL-1',
        species: 'Acacia abyssinica',
        seedlingsProduced: 1000,
        seedlingsDispatched: 1500,
      },
      []
    );
    expect(m09OverDispatch.valid).toBe(false);
    expect(m09OverDispatch.errors.some((e) => e.toLowerCase().includes('cannot exceed seedlings produced'))).toBe(true);
  });

  it('5. Deduplicates M03 participant metrics across training sessions and builds PM1–PM3 reporting summaries', () => {
    const m03Session1: OperationalRecord = {
      id: 'rec-m03-s1',
      module: 'M03',
      referenceCode: 'M03-S1',
      title: 'Session 1',
      summary: 'Soil fertility',
      status: 'APPROVED',
      confidentiality: 'PUBLIC_INTERNAL',
      locationId: 'loc-wr-adaa',
      reportingPeriod: '2026-Q4',
      participantIds: ['FRM-1', 'FRM-2', 'FRM-3'],
      adoptionRatePct: 80,
      organizationUnitId: 'org-oromia-bqqu',
      createdByUserId: da.id,
      createdAt: 1,
      updatedAt: 1,
    };
    const m03Session2: OperationalRecord = {
      ...m03Session1,
      id: 'rec-m03-s2',
      referenceCode: 'M03-S2',
      title: 'Session 2',
      participantIds: ['FRM-2', 'FRM-3', 'FRM-4'], // overlaps FRM-2 & FRM-3
      adoptionRatePct: 60,
    };
    const pm1Metrics = summarizeParentModuleMetrics('PM1', [m03Session1, m03Session2], ['M03']);
    expect(pm1Metrics.totalAuthorizedRecords).toBe(2);
    const trainingHighlight = pm1Metrics.domainHighlights.find((h) => h.label.includes('M03'));
    // 4 unique participants across the 2 sessions (not 6!), 70% avg adoption
    expect(trainingHighlight?.detail).toContain('4 participants');
    expect(trainingHighlight?.detail).toContain('70% avg adoption');

    // Reporting summary excludes unauthorized sub-modules for HR_MANAGER (M03 only)
    const hrPm1 = buildParentModuleReportingSummary(seed, hrManager, 'PM1');
    expect(hrPm1.authorizedSubModules).toEqual(['M03']);
    const adminPm2 = buildParentModuleReportingSummary(seed, admin, 'PM2');
    expect(adminPm2.authorizedSubModules).toEqual(['M05', 'M06', 'M07']);
  });

  it('6. Preserves standalone M04 stock balance calculations cleanly', () => {
    const m04Balances = computeM04StockBalances(seed.records);
    expect(Array.isArray(m04Balances)).toBe(true);
    expect(m04Balances.length).toBeGreaterThan(0);
  });

  it('7. Runs SQLite v7 migration, backfill, rollback to v6, re-upgrade, and service parent_module_code persistence', () => {
    const db = new DatabaseSync(':memory:');
    runDatabaseMigrations(db, 6);
    ensureDatabaseSeeded(db);
    ensurePhase3BaselineSeeded(db);

    const upRes = runDatabaseMigrations(db);
    expect(upRes.appliedVersions).toEqual([7, 8, 9, 10]);
    expect(upRes.currentVersion).toBe(10);

    const parentCount = (db.prepare('SELECT COUNT(*) AS cnt FROM module_parents').get() as { cnt: number }).cnt;
    const mapCount = (db.prepare('SELECT COUNT(*) AS cnt FROM module_hierarchy_map').get() as { cnt: number }).cnt;
    expect(parentCount).toBe(3);
    expect(mapCount).toBe(15);

    const pm1ActCount = (
      db.prepare("SELECT COUNT(*) AS cnt FROM activities WHERE parent_module_code = 'PM1'").get() as { cnt: number }
    ).cnt;
    const standaloneActCount = (
      db.prepare("SELECT COUNT(*) AS cnt FROM activities WHERE bqqu_module = 'M04' AND parent_module_code IS NULL").get() as {
        cnt: number;
      }
    ).cnt;
    expect(pm1ActCount).toBeGreaterThan(0);
    expect(standaloneActCount).toBeGreaterThan(0);

    // Save an M06 operational record via service and assert parent_module_code = 'PM2'
    const saved = upsertOperationalRecord(
      db,
      engineer,
      {
        id: 'rec-m06-svc-test',
        module: 'M06',
        referenceCode: 'M06-SVC-001',
        title: 'Canal Lining Works',
        summary: 'Lot 1 completion',
        status: 'DRAFT',
        confidentiality: 'PUBLIC_INTERNAL',
        locationId: 'loc-wr-adaa',
        reportingPeriod: '2026-Q4',
        projectCode: 'PRJ-01',
        ipcNumber: 'IPC-01',
        certifiedAmountEtb: 250000,
        organizationUnitId: 'org-oromia-bqqu',
        createdByUserId: engineer.id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
    );
    expect(saved.parentModuleCode).toBe('PM2');
    const dbRow = db
      .prepare('SELECT parent_module_code FROM implementation_records WHERE id = ?')
      .get('rec-m06-svc-test') as { parent_module_code: string | null };
    expect(dbRow.parent_module_code).toBe('PM2');

    // Clean rollback to v6 and re-upgrade to v10
    const rb = rollbackMigrationsToVersion(db, 6);
    expect(rb.rolledBackVersions).toEqual([10, 9, 8, 7]);
    expect(rb.currentVersion).toBe(6);

    const reUp = runDatabaseMigrations(db);
    expect(reUp.appliedVersions).toEqual([7, 8, 9, 10]);
    expect(reUp.currentVersion).toBe(10);

    const integrity = db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
    expect(integrity.integrity_check).toBe('ok');
    db.close();
  });

  it('8. Renders consolidated HomeScreen, DashboardView, ActivityViews directory, and PM1–PM3 workspaces cleanly in SSR', () => {
    const noop = () => {};
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeScreen, {
        state: seed,
        currentUser: admin,
        onNavigate: noop,
        onUpdatePeriodFilter: noop,
      })
    );
    expect(homeHtml).toContain('Department Directory (D01–D18)');
    expect(homeHtml).toContain('My Activities · Operations Board');
    expect(homeHtml).not.toContain('My Activities &amp; Modules');
    expect(homeHtml).not.toContain('Consolidated Parent &amp; Standalone Modules');

    const dashHtml = renderToStaticMarkup(
      React.createElement(DashboardView, { state: seed, currentUser: admin, onNavigate: noop })
    );
    expect(dashHtml).toContain('PM1');
    expect(dashHtml).toContain('PM2');
    expect(dashHtml).toContain('PM3');

    const appsHtml = renderToStaticMarkup(
      React.createElement(ActivityViews, {
        mode: 'apps',
        state: seed,
        currentUser: admin,
        onNavigate: noop,
        onSaveRecord: noop,
        onDeleteRecord: noop,
        onTransitionRecord: noop,
        onCreateLinkedDocument: noop,
      })
    );
    expect(appsHtml).toContain('Farmer, Extension and Agricultural Capacity Development');
    expect(appsHtml).toContain('Standalone Operational Modules');

    for (const pmCode of ['PM1', 'PM2', 'PM3'] as const) {
      const pmHtml = renderToStaticMarkup(
        React.createElement(ParentModuleWorkspace, {
          parentCode: pmCode,
          state: seed,
          currentUser: admin,
          onNavigate: noop,
          onSaveRecord: noop,
          onDeleteRecord: noop,
          onTransitionRecord: noop,
          onCreateLinkedDocument: noop,
        })
      );
      expect(pmHtml).toContain(pmCode);
      expect(pmHtml).toContain('Overview Dashboard');
    }

    // Storekeeper denied PM1 gracefully in SSR
    const deniedHtml = renderToStaticMarkup(
      React.createElement(ParentModuleWorkspace, {
        parentCode: 'PM1',
        state: seed,
        currentUser: storekeeper,
        onNavigate: noop,
        onSaveRecord: noop,
        onDeleteRecord: noop,
        onTransitionRecord: noop,
        onCreateLinkedDocument: noop,
      })
    );
    expect(deniedHtml).toContain('Access Restricted');

    // Embedded sub-module renders cleanly inside parent
    const m05Html = renderToStaticMarkup(
      React.createElement(ParentModuleWorkspace, {
        parentCode: 'PM2',
        activeSubModuleCode: 'M05',
        state: seed,
        currentUser: engineer,
        onNavigate: noop,
        onSaveRecord: noop,
        onDeleteRecord: noop,
        onTransitionRecord: noop,
        onCreateLinkedDocument: noop,
      })
    );
    expect(m05Html).toContain('Sub-Module 2.1');
    expect(m05Html).toContain('Irrigation Scheme and Water Infrastructure Management');
  });
});
