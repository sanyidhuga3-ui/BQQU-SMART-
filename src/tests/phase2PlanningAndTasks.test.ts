import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('leaflet', () => ({ default: {} }));
import { createBackendApp, type BackendAppInstance } from '../../server/app';
import {
  listBudgetAllocations,
  listCorrectiveActions,
  listPerformanceIndicators,
  upsertBudgetAllocation,
  upsertCorrectiveAction,
  upsertIndicator,
  upsertPerformanceIndicator,
} from '../../server/services/monitoringAndReportingService';
import { MeIndicatorsView } from '../components/MeAndAgTools';
import { PlanningManagementWorkspace } from '../components/PlanningManagementWorkspace';
import { PlanningTasksView } from '../components/PlanningHrLocationsReports';
import { createInitialSeedState } from '../data/seedData';
import type {
  ApiResponse,
  AuthLoginResult,
  OfflineSyncPullResult,
  OfflineSyncPushResult,
} from '../lib/apiContracts';
import { mergeServerPullIntoCentralState } from '../lib/backendClient';
import { getFormSchema, validateFormValues } from '../lib/formRegistry';
import { canTransitionTask } from '../lib/permissions';
import {
  CORRECTIVE_ACTION_TRANSITIONS,
  canTransitionCorrectiveActionStatus,
  computeBudgetLineVariance,
  computeImplementationProgress,
  computeIndicatorAchievement,
  createRevisionDraftFromApprovedPlan,
  planEqualSplitWithGuard,
  reconcileFullPlanningHierarchy,
  syncPlanningAndTaskNotifications,
  validateAnnualPlan,
  validateBudgetAllocation,
  validateCorrectiveAction,
  validateMonthlyPlan,
  validatePerformanceIndicator,
  validateQuarterlyPlan,
  validateWeeklyPlan,
} from '../lib/planningEngine';
import {
  archiveUniversalTableRecordOffline,
  upsertUniversalTableRecordOffline,
} from '../lib/tableManagementClientService';
import { getAllTableDefinitions } from '../lib/tableRegistry';
import {
  assertIndicatorFormulaEditable,
  buildNextFormulaVersionHistory,
  evaluateM14IndicatorFormula,
  validateIndicatorRecord,
} from '../lib/validation';
import type {
  AnnualPlan,
  BudgetAllocation,
  CorrectiveAction,
  IndicatorRecord,
  MonthlyPlan,
  PerformanceIndicator,
  QuarterlyPlan,
  StrategicPlan,
  TaskRecord,
  WeeklyPlan,
} from '../types/bqqu';

async function httpJson<T>(
  baseUrl: string,
  route: string,
  options: RequestInit & { token?: string; idempotencyKey?: string } = {}
): Promise<{ status: number; body: ApiResponse<T> }> {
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
  return { status: res.status, body };
}

describe('BQQU SMART Phase 2 — Planning Hierarchy, Task Repository, Formulas, CAPA, Budget & Notifications (30 Acceptance Tests)', () => {
  let instance: BackendAppInstance;
  let baseUrl = '';
  let tempDir = '';
  let adminToken = '';
  let supervisorToken = '';
  let daToken = '';

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-phase2-planning-'));
    instance = createBackendApp({
      dbPath: ':memory:',
      uploadDir: path.join(tempDir, 'uploads'),
    });
    await new Promise<void>((resolve) => {
      const server = instance.app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        (instance as unknown as { _httpServer: typeof server })._httpServer = server;
        resolve();
      });
    });

    const claim = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/claim-first-run', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-admin-01', passcode: 'AdminP2#2026' }),
    });
    if (!claim.body.ok) {
      throw new Error('Failed to claim admin session for Phase 2 test suite.');
    }
    adminToken = claim.body.data.token;

    await httpJson(baseUrl, '/api/v1/users/usr-supervisor-01', {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ passcode: 'SupP2#2026' }),
    });
    const supLogin = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-supervisor-01', passcode: 'SupP2#2026' }),
    });
    if (!supLogin.body.ok) {
      throw new Error('Failed to log in supervisor user for Phase 2 tests.');
    }
    supervisorToken = supLogin.body.data.token;

    await httpJson(baseUrl, '/api/v1/users/usr-da-01', {
      method: 'PATCH',
      token: adminToken,
      body: JSON.stringify({ passcode: 'DaP2#2026' }),
    });
    const daLogin = await httpJson<AuthLoginResult>(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ userId: 'usr-da-01', passcode: 'DaP2#2026' }),
    });
    if (!daLogin.body.ok) {
      throw new Error('Failed to log in DA user for Phase 2 tests.');
    }
    daToken = daLogin.body.data.token;
  });

  afterAll(async () => {
    const httpServer = (instance as unknown as { _httpServer?: { close: (cb: () => void) => void } })._httpServer;
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
    instance.close();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // ==================== 1–6: HIERARCHY & CASCADE ====================

  it('1. Rejects missing or non-existent parent plan links across Strategic -> Annual -> Quarterly -> Monthly -> Weekly cascade', () => {
    const seed = createInitialSeedState();
    const strat = seed.strategicPlans[0];
    const ann = seed.annualPlans[0];
    const qtr = seed.quarterlyPlans[0];
    const mon = seed.monthlyPlans[0];
    const wk = seed.weeklyPlans[0];

    expect(
      validateAnnualPlan({ ...ann, id: 'ann-bad-parent', planCode: 'ANN-BAD-P', strategicPlanId: 'str-missing' }, [], {
        strategicPlans: [strat],
      }).errors
    ).toContain('Linked Strategic Plan "str-missing" does not exist.');

    expect(
      validateQuarterlyPlan({ ...qtr, id: 'qtr-bad-parent', planCode: 'QTR-BAD-P', annualPlanId: 'ann-missing' }, [], {
        annualPlans: [ann],
      }).errors
    ).toContain('Parent Annual Plan "ann-missing" does not exist.');

    expect(
      validateMonthlyPlan({ ...mon, id: 'mon-bad-parent', planCode: 'MON-BAD-P', quarterlyPlanId: 'qtr-missing' }, [], {
        quarterlyPlans: [qtr],
      }).errors
    ).toContain('Parent Quarterly Plan "qtr-missing" does not exist.');

    expect(
      validateWeeklyPlan({ ...wk, id: 'wk-bad-parent', planCode: 'WK-BAD-P', monthlyPlanId: 'mon-missing' }, [], {
        monthlyPlans: [mon],
      }).errors
    ).toContain('Parent Monthly Plan "mon-missing" does not exist.');
  });

  it('2. Validates date-window bounds, EFY horizon warnings, and sibling week overlap detection', () => {
    const seed = createInitialSeedState();
    const strat: StrategicPlan = { ...seed.strategicPlans[0], horizonStartYear: '2026', horizonEndYear: '2030' };
    const ann: AnnualPlan = {
      ...seed.annualPlans[0],
      id: 'ann-horizon-test',
      planCode: 'ANN-HOR-1',
      strategicPlanId: strat.id,
      fiscalYearLabel: '2032',
    };
    const annRes = validateAnnualPlan(ann, [], { strategicPlans: [strat] });
    expect(annRes.valid).toBe(true);
    expect(annRes.warnings.some((w) => w.includes('outside Strategic Plan horizon'))).toBe(true);

    const badDateAnnual = validateAnnualPlan(
      { ...ann, startDate: '2026-12-31', endDate: '2026-01-01' },
      [],
      { strategicPlans: [strat] }
    );
    expect(badDateAnnual.valid).toBe(false);
    expect(badDateAnnual.errors.some((e) => e.includes('start date cannot be later than end date'))).toBe(true);

    const parentQtr: QuarterlyPlan = {
      ...seed.quarterlyPlans[0],
      id: 'q-bounds-01',
      startDate: '2026-07-01',
      endDate: '2026-09-30',
    };
    const outsideMonth = validateMonthlyPlan(
      {
        ...seed.monthlyPlans[0],
        id: 'mon-outside-01',
        planCode: 'MON-OUT-1',
        quarterlyPlanId: parentQtr.id,
        monthLabel: '2026-11',
      },
      [],
      { quarterlyPlans: [parentQtr] }
    );
    expect(outsideMonth.warnings.some((w) => w.includes('outside parent quarter date window'))).toBe(true);

    const monRef: MonthlyPlan = { ...seed.monthlyPlans[0], id: 'mon-wk-bound', monthLabel: '2026-07' };
    const existingWk: WeeklyPlan = {
      ...seed.weeklyPlans[0],
      id: 'wk-existing-01',
      planCode: 'WK-EX-01',
      monthlyPlanId: monRef.id,
      weekStartDate: '2026-07-06',
      weekEndDate: '2026-07-12',
    };
    const overlapOutsideWk = validateWeeklyPlan(
      {
        ...existingWk,
        id: 'wk-new-02',
        planCode: 'WK-NEW-02',
        weekStartDate: '2026-08-01',
        weekEndDate: '2026-07-10',
      },
      [existingWk],
      { monthlyPlans: [monRef] }
    );
    expect(overlapOutsideWk.valid).toBe(false); // start > end
    const overlapOnly = validateWeeklyPlan(
      {
        ...existingWk,
        id: 'wk-new-03',
        planCode: 'WK-NEW-03',
        weekStartDate: '2026-07-10',
        weekEndDate: '2026-07-16',
      },
      [existingWk],
      { monthlyPlans: [monRef] }
    );
    expect(overlapOnly.warnings.some((w) => w.includes('overlaps existing weekly plan'))).toBe(true);
  });

  it('3. Flags parent-target & budget ceiling overrun warnings when child allocations exceed parent ceilings', () => {
    const seed = createInitialSeedState();
    const ann: AnnualPlan = {
      ...seed.annualPlans[0],
      id: 'ann-cap-01',
      annualTargetTotal: 100,
      totalBudgetEtb: 100000,
    };
    const q1: QuarterlyPlan = {
      ...seed.quarterlyPlans[0],
      id: 'q-cap-1',
      planCode: 'Q-CAP-1',
      annualPlanId: ann.id,
      quarter: 'Q1',
      quarterlyTarget: 70,
      allocatedBudgetEtb: 60000,
    };
    const q2: QuarterlyPlan = {
      ...q1,
      id: 'q-cap-2',
      planCode: 'Q-CAP-2',
      quarter: 'Q2',
      quarterlyTarget: 50,
      allocatedBudgetEtb: 50000,
    };
    const qRes = validateQuarterlyPlan(q2, [q1], { annualPlans: [ann] });
    expect(qRes.warnings.some((w) => w.includes('exceed annual target'))).toBe(true);
    expect(qRes.warnings.some((w) => w.includes('exceeds annual budget'))).toBe(true);

    const m1: MonthlyPlan = {
      ...seed.monthlyPlans[0],
      id: 'm-cap-1',
      planCode: 'M-CAP-1',
      quarterlyPlanId: q1.id,
      monthlyTarget: 45,
    };
    const m2: MonthlyPlan = {
      ...m1,
      id: 'm-cap-2',
      planCode: 'M-CAP-2',
      monthLabel: '2026-08',
      monthlyTarget: 40,
    };
    const mRes = validateMonthlyPlan(m2, [m1], { quarterlyPlans: [q1] });
    expect(mRes.warnings.some((w) => w.includes('exceed quarterly target'))).toBe(true);
  });

  it('4. planEqualSplitWithGuard protects immutable/manual quarters and handles blank annual totals without converting null to 0', () => {
    const seed = createInitialSeedState();
    const ann: AnnualPlan = {
      ...seed.annualPlans[0],
      id: 'ann-split-guard',
      planCode: 'ANN-SG-01',
      annualTargetTotal: 101,
      totalBudgetEtb: 10000,
    };
    const manualQ1: QuarterlyPlan = {
      ...seed.quarterlyPlans[0],
      id: 'q-sg-1',
      annualPlanId: ann.id,
      quarter: 'Q1',
      allocationMethod: 'MANUAL',
      status: 'DRAFT',
      quarterlyTarget: 40,
    };
    const approvedQ2: QuarterlyPlan = {
      ...manualQ1,
      id: 'q-sg-2',
      quarter: 'Q2',
      allocationMethod: 'EQUAL_SPLIT',
      status: 'APPROVED',
      quarterlyTarget: 25,
    };

    const guard = planEqualSplitWithGuard(ann, [manualQ1, approvedQ2]);
    expect(guard.hasExistingQuarters).toBe(true);
    expect(guard.existingCount).toBe(2);
    expect(guard.manualEditsCount).toBe(1);
    expect(guard.immutableCount).toBe(1);
    expect(guard.splitTargets).toEqual([25.25, 25.25, 25.25, 25.25]);
    expect(guard.splitBudgets).toEqual([2500, 2500, 2500, 2500]);
    expect(guard.warning).toContain('approved/locked');

    const blankGuard = planEqualSplitWithGuard({ ...ann, annualTargetTotal: null, totalBudgetEtb: null }, []);
    expect(blankGuard.hasExistingQuarters).toBe(false);
    expect(blankGuard.splitTargets).toEqual([null, null, null, null]);
    expect(blankGuard.splitBudgets).toEqual([null, null, null, null]);
  });

  it('5. createRevisionDraftFromApprovedPlan clones an immutable APPROVED plan to DRAFT while preserving original snapshot', () => {
    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
    const approvedAnn: AnnualPlan = {
      ...seed.annualPlans[0],
      id: 'ann-approved-src',
      planCode: 'ANN-SRC-01',
      status: 'APPROVED',
      versionNumber: 2,
      annualTargetTotal: 500,
      approvedByUserId: 'usr-supervisor-01',
    };

    const draft = createRevisionDraftFromApprovedPlan(approvedAnn, admin, 'Revised input quota');
    expect(draft.id).toBe('ann-approved-src-rev-v3');
    expect(draft.planCode).toBe('ANN-SRC-01-R3');
    expect(draft.status).toBe('DRAFT');
    expect(draft.versionNumber).toBe(3);
    expect(draft.revisionOfPlanId).toBe('ann-approved-src');
    expect(draft.approvedByUserId).toBeUndefined();
    expect(draft.revisions.at(-1)?.reason).toBe('Revised input quota');
    expect(approvedAnn.status).toBe('APPROVED'); // Original remains untouched
  });

  it('6. reconcileFullPlanningHierarchy rolls up all 5 planning tiers and surfaces target variance & unit conflicts', () => {
    const seed = createInitialSeedState();
    const ann: AnnualPlan = { ...seed.annualPlans[0], id: 'rec-ann', planCode: 'REC-A', annualTargetTotal: 100, targetUnit: 'ha', measurementUnitSourceStatus: 'Unit present' };
    const q1: QuarterlyPlan = { ...seed.quarterlyPlans[0], id: 'rec-q1', planCode: 'REC-Q1', annualPlanId: ann.id, quarterlyTarget: 100, targetUnit: 'ha' };
    const m1: MonthlyPlan = { ...seed.monthlyPlans[0], id: 'rec-m1', planCode: 'REC-M1', quarterlyPlanId: q1.id, monthlyTarget: 90, targetUnit: 'ha' }; // variance -10 vs q1
    const w1: WeeklyPlan = { ...seed.weeklyPlans[0], id: 'rec-w1', planCode: 'REC-W1', monthlyPlanId: m1.id, weeklyTarget: 90, targetUnit: 'kg' }; // unit conflict vs ha

    const report = reconcileFullPlanningHierarchy({
      annualPlans: [ann],
      quarterlyPlans: [q1],
      monthlyPlans: [m1],
      weeklyPlans: [w1],
    });
    expect(report.quarterlyToAnnual[0].isReconciled).toBe(true);
    expect(report.monthlyToQuarterly[0].targetVariance).toBe(-10);
    expect(report.monthlyToQuarterly[0].isReconciled).toBe(false);
    expect(report.unitConflictCount).toBe(1);
    expect(report.mismatchCount).toBeGreaterThanOrEqual(2);
  });

  // ==================== 7–13: KPI FORMULA ENGINE & BLANK-VS-ZERO ====================

  it('7. Safe recursive-descent formula parser computes achievement and baseline-improvement formulas accurately', () => {
    const pct = evaluateM14IndicatorFormula('(actual / target) * 100', {
      actual: 75,
      target: 100,
      baseline: 10,
    });
    expect(pct).toEqual({ value: 75 });

    const uplift = evaluateM14IndicatorFormula('((actual - baseline) / (target - baseline)) * 100', {
      actual: 60,
      baseline: 20,
      target: 100,
    });
    expect(uplift).toEqual({ value: 50 });

    const deltaWithPrev = evaluateM14IndicatorFormula('(actual - previousActual) * 2.5', {
      actual: 45,
      target: 60,
      baseline: 20,
      previousActual: 35,
    });
    expect(deltaWithPrev).toEqual({ value: 25 });
  });

  it('8. Rejects unsafe injection strings, unknown identifiers, empty strings, and unbalanced parentheses without eval', () => {
    const injected = evaluateM14IndicatorFormula('process.exit(1) + actual', { actual: 10, target: 20, baseline: 0 });
    expect(injected.value).toBeNull();
    expect(injected.error).toContain('unsupported tokens');

    const unknownVar = evaluateM14IndicatorFormula('(actual / windowAlert) * 100', { actual: 10, target: 20, baseline: 0 });
    expect(unknownVar.value).toBeNull();
    expect(unknownVar.error).toBeTruthy();

    const badParen = evaluateM14IndicatorFormula('((actual / target) * 100', { actual: 10, target: 20, baseline: 0 });
    expect(badParen.value).toBeNull();
    expect(badParen.error).toContain('parenthesis');

    const empty = evaluateM14IndicatorFormula('   ', { actual: 10, target: 20, baseline: 0 });
    expect(empty.value).toBeNull();
    expect(empty.error).toContain('empty');
  });

  it('9. Preserves blank (null/undefined) distinctly from numeric zero (0) in formula evaluation', () => {
    const blankActual = evaluateM14IndicatorFormula('(actual / target) * 100', {
      actual: null,
      target: 100,
      baseline: 0,
    });
    expect(blankActual.value).toBeNull();
    expect(blankActual.blankInput).toBe(true);
    expect(blankActual.error).toContain('blank');

    const zeroActual = evaluateM14IndicatorFormula('(actual / target) * 100', {
      actual: 0,
      target: 100,
      baseline: 0,
    });
    expect(zeroActual).toEqual({ value: 0 });
  });

  it('10. Handles division by zero safely without throwing NaN or Infinity', () => {
    const zeroTarget = evaluateM14IndicatorFormula('(actual / target) * 100', {
      actual: 50,
      target: 0,
      baseline: 0,
    });
    expect(zeroTarget.value).toBeNull();
    expect(zeroTarget.divisionByZero).toBe(true);

    const zeroDenominator = evaluateM14IndicatorFormula('((actual - baseline) / (target - baseline)) * 100', {
      actual: 20,
      target: 20,
      baseline: 20,
    });
    expect(zeroDenominator.value).toBeNull();
    expect(zeroDenominator.divisionByZero).toBe(true);
  });

  it('11. buildNextFormulaVersionHistory tracks formula revisions chronologically without duplicating identical expressions', () => {
    const actor = { id: 'usr-admin-01', name: 'Admin' };
    const v1 = buildNextFormulaVersionHistory(undefined, undefined, '(actual / target) * 100', actor, 'Initial setup');
    expect(v1).toHaveLength(1);
    expect(v1[0].versionNumber).toBe(1);

    const unchanged = buildNextFormulaVersionHistory(v1, '(actual / target) * 100', '(actual / target) * 100', actor);
    expect(unchanged).toHaveLength(1);

    const v2 = buildNextFormulaVersionHistory(
      v1,
      '(actual / target) * 100',
      '((actual - baseline) / (target - baseline)) * 100',
      actor,
      'Normalized for baseline'
    );
    expect(v2).toHaveLength(2);
    expect(v2[1].versionNumber).toBe(2);
    expect(v2[1].changeNote).toBe('Normalized for baseline');
  });

  it('12. assertIndicatorFormulaEditable enforces post-verification formulaLocked rule while allowing ADMIN override', () => {
    const verifiedInd = { formula: '(actual / target) * 100', formulaLocked: true, status: 'VERIFIED' };
    expect(assertIndicatorFormulaEditable(verifiedInd, '(actual / target) * 100', 'SUPERVISOR').allowed).toBe(true);
    const supEdit = assertIndicatorFormulaEditable(verifiedInd, '(actual - baseline) / target', 'SUPERVISOR');
    expect(supEdit.allowed).toBe(false);
    expect(supEdit.reason).toContain('locked after verification');

    const adminOverride = assertIndicatorFormulaEditable(verifiedInd, '(actual - baseline) / target', 'ADMIN');
    expect(adminOverride.allowed).toBe(true);
  });

  it('13. validateIndicatorRecord & validatePerformanceIndicator distinguish syntax errors from blank/div-zero warnings and check duplicates', () => {
    const seed = createInitialSeedState();
    const ind: IndicatorRecord = {
      ...seed.indicators[0],
      actual: null,
      target: 100,
      formula: '(actual / target) * 100',
    };
    const blankRes = validateIndicatorRecord(ind);
    expect(blankRes.valid).toBe(true);
    expect(blankRes.warnings.some((w) => w.includes('blank'))).toBe(true);

    const badSyntaxRes = validateIndicatorRecord({ ...ind, formula: 'actual + foo()' });
    expect(badSyntaxRes.valid).toBe(false);

    const perfBase: PerformanceIndicator = {
      id: 'perf-1',
      code: 'KPI-01',
      name: 'Irrigated Command Area Expansion',
      description: 'Hectares newly developed or rehabilitated under command area schemes.',
      indicatorType: 'OUTPUT',
      directionOfImprovement: 'HIGHER_IS_BETTER',
      module: 'M05',
      department: 'DEPT-02',
      locationId: 'loc-oromia',
      reportingPeriod: '2026-Q4',
      unit: 'ha',
      baseline: 100,
      target: 200,
      actual: 150,
      formula: '(actual / target) * 100',
      formulaLocked: false,
      formulaVersions: [],
      dataSource: 'M05 Field Irrigation Ledger',
      collectionFrequency: 'QUARTERLY',
      responsiblePersonId: 'usr-admin-01',
      verificationMethod: 'GPS Scheme Survey',
      status: 'DRAFT',
      targets: [],
      achievements: [],
      createdByUserId: 'usr-admin-01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    expect(validatePerformanceIndicator(perfBase, []).valid).toBe(true);
    const dupRes = validatePerformanceIndicator({ ...perfBase, id: 'perf-2' }, [perfBase]);
    expect(dupRes.valid).toBe(false);
    expect(dupRes.errors.some((e) => e.includes('Duplicate performance indicator code'))).toBe(true);
  });

  // ==================== 14–20: MONITORING, BUDGET & CAPA ====================

  it('14. Separates physical vs financial progress: unrecorded expenditure keeps financialProgressPct as null (never 0%)', () => {
    const unrecorded = computeImplementationProgress({
      plannedQty: 100,
      actualQty: 85,
      plannedBudgetEtb: 500000,
      actualExpenditureEtb: 0,
      expenditureLedgerAvailable: false,
      startDate: '2026-01-01',
      dueDate: '2026-12-31',
      referenceDate: '2026-06-30',
    });
    expect(unrecorded.physicalProgressPct).toBe(85);
    expect(unrecorded.financialProgressPct).toBeNull();
    expect(unrecorded.ragStatus).toBe('ON_TRACK');

    const recorded = computeImplementationProgress({
      plannedQty: 100,
      actualQty: 40,
      plannedBudgetEtb: 500000,
      actualExpenditureEtb: 250000,
      expenditureLedgerAvailable: true,
      startDate: '2026-01-01',
      dueDate: '2026-05-01',
      referenceDate: '2026-06-01',
    });
    expect(recorded.physicalProgressPct).toBe(40);
    expect(recorded.financialProgressPct).toBe(50);
    expect(recorded.delayDays).toBe(31);
    expect(recorded.ragStatus).toBe('CRITICAL');
  });

  it('15. computeIndicatorAchievement supports HIGHER_IS_BETTER, LOWER_IS_BETTER, TARGET_EXACT, and blank actuals', () => {
    expect(
      computeIndicatorAchievement({ baseline: 0, target: 100, actual: null, direction: 'HIGHER_IS_BETTER' })
    ).toEqual({ achievementPct: null, variance: null, statusFlag: 'DATA_UNAVAILABLE' });

    const lowerBetter = computeIndicatorAchievement({
      baseline: 40,
      target: 10,
      actual: 25,
      direction: 'LOWER_IS_BETTER',
    });
    expect(lowerBetter.achievementPct).toBe(50);
    expect(lowerBetter.statusFlag).toBe('BELOW_TARGET');

    const exact = computeIndicatorAchievement({
      baseline: 0,
      target: 100,
      actual: 97,
      direction: 'TARGET_EXACT',
    });
    expect(exact.achievementPct).toBe(100);
    expect(exact.statusFlag).toBe('ACHIEVED');
  });

  it('16. computeBudgetLineVariance computes committed remaining balance, utilization %, and OVER_ALLOCATED / LEDGER_UNAVAILABLE flags', () => {
    const baseBudget: BudgetAllocation = {
      id: 'bdg-test-1',
      budgetCode: 'BDG-T1',
      planId: 'ann-01',
      planLevel: 'ANNUAL',
      fiscalYearLabel: '2026',
      ethiopianFiscalYear: 'EFY 2019',
      department: 'DEPT-01',
      locationId: 'loc-oromia',
      budgetCategory: 'CAPITAL',
      fundingSource: 'REGIONAL_TREASURY',
      allocatedAmountEtb: 100000,
      committedAmountEtb: 30000,
      actualExpenditureEtb: null,
      expenditureRecorded: false,
      resources: [],
      status: 'APPROVED',
      notes: '',
      createdByUserId: 'usr-admin-01',
      updatedAt: Date.now(),
    };

    const noLedger = computeBudgetLineVariance(baseBudget);
    expect(noLedger.statusFlag).toBe('LEDGER_UNAVAILABLE');
    expect(noLedger.utilizationPct).toBeNull();
    expect(noLedger.remainingBalanceEtb).toBe(70000);

    const nearLimit = computeBudgetLineVariance({
      ...baseBudget,
      actualExpenditureEtb: 88000,
      expenditureRecorded: true,
    });
    expect(nearLimit.statusFlag).toBe('NEAR_LIMIT');
    expect(nearLimit.utilizationPct).toBe(88);
    expect(nearLimit.remainingBalanceEtb).toBe(12000);

    const overAllocated = computeBudgetLineVariance({
      ...baseBudget,
      actualExpenditureEtb: 112000,
      expenditureRecorded: true,
    });
    expect(overAllocated.statusFlag).toBe('OVER_ALLOCATED');
    expect(overAllocated.remainingBalanceEtb).toBe(-12000);
  });

  it('17. validateBudgetAllocation blocks negative values & duplicate codes and warns on commitment/expenditure overruns', () => {
    const existing: BudgetAllocation = {
      id: 'bdg-v1',
      budgetCode: 'BDG-2026-01',
      planId: 'ann-01',
      planLevel: 'ANNUAL',
      fiscalYearLabel: '2026',
      ethiopianFiscalYear: 'EFY 2019',
      department: 'DEPT-01',
      locationId: 'loc-oromia',
      budgetCategory: 'CAPITAL',
      fundingSource: 'REGIONAL_TREASURY',
      allocatedAmountEtb: 50000,
      committedAmountEtb: 20000,
      actualExpenditureEtb: 10000,
      expenditureRecorded: true,
      resources: [],
      status: 'DRAFT',
      notes: '',
      createdByUserId: 'usr-admin-01',
      updatedAt: Date.now(),
    };

    const overrun = validateBudgetAllocation(
      {
        ...existing,
        id: 'bdg-v2',
        budgetCode: 'BDG-2026-02',
        committedAmountEtb: 60000,
        actualExpenditureEtb: 55000,
      },
      [existing]
    );
    expect(overrun.valid).toBe(true);
    expect(overrun.warnings.some((w) => w.includes('Committed amount exceeds allocated'))).toBe(true);
    expect(overrun.warnings.some((w) => w.includes('Actual expenditure exceeds allocated'))).toBe(true);

    const negDup = validateBudgetAllocation(
      { ...existing, id: 'bdg-v3', allocatedAmountEtb: -100 },
      [existing]
    );
    expect(negDup.valid).toBe(false);
    expect(negDup.errors).toContain('Duplicate budget code "BDG-2026-01".');
    expect(negDup.errors).toContain('Allocated budget cannot be negative.');
  });

  it('18. Enforces Corrective Action status transition matrix including IMPLEMENTED/VERIFIED rework returns', () => {
    expect(CORRECTIVE_ACTION_TRANSITIONS.OPEN).toEqual(['IN_PROGRESS']);
    expect(canTransitionCorrectiveActionStatus('OPEN', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionCorrectiveActionStatus('OPEN', 'CLOSED')).toBe(false);
    expect(canTransitionCorrectiveActionStatus('IN_PROGRESS', 'IMPLEMENTED')).toBe(true);
    expect(canTransitionCorrectiveActionStatus('IMPLEMENTED', 'VERIFIED')).toBe(true);
    expect(canTransitionCorrectiveActionStatus('IMPLEMENTED', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionCorrectiveActionStatus('VERIFIED', 'CLOSED')).toBe(true);
    expect(canTransitionCorrectiveActionStatus('VERIFIED', 'IN_PROGRESS')).toBe(true);
    expect(canTransitionCorrectiveActionStatus('CLOSED', 'OPEN')).toBe(false);
  });

  it('19. validateCorrectiveAction requires verification notes or evidence attachment when verifying or closing', () => {
    const baseCa: CorrectiveAction = {
      id: 'ca-val-1',
      actionCode: 'CA-VAL-01',
      title: 'Gate seal replacement on main intake',
      linkedEntityType: 'PLAN',
      linkedEntityId: 'ann-01',
      locationId: 'loc-oromia',
      department: 'DEPT-02',
      issueDescription: 'Water seepage at gate 2',
      rootCause: 'Worn rubber gasket',
      correctiveActionPlan: 'Replace gasket and pressure test',
      responsibleOfficerId: 'usr-da-01',
      targetResolutionDate: '2026-12-20',
      priority: 'HIGH',
      status: 'VERIFIED',
      evidenceAttachmentIds: [],
      createdByUserId: 'usr-da-01',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const missingProof = validateCorrectiveAction(baseCa, []);
    expect(missingProof.valid).toBe(false);
    expect(missingProof.errors[0]).toContain('requires verification notes or attached evidence');

    expect(
      validateCorrectiveAction({ ...baseCa, verificationNotes: 'Site inspection passed with 0 leakage' }, []).valid
    ).toBe(true);
    expect(
      validateCorrectiveAction({ ...baseCa, status: 'CLOSED', evidenceAttachmentIds: ['att-seal-01'] }, []).valid
    ).toBe(true);
  });

  it('20. Backend upsertCorrectiveAction enforces Segregation of Duties (SOD_VIOLATION) against creator self-verification', () => {
    const seed = createInitialSeedState();
    const da = seed.users.find((u) => u.id === 'usr-da-01')!;
    const supervisor = seed.users.find((u) => u.id === 'usr-supervisor-01')!;

    const caBase: CorrectiveAction = {
      id: 'ca-sod-01',
      actionCode: 'CA-SOD-01',
      title: 'Calibrate flow meter at canal headwork',
      linkedEntityType: 'PLAN',
      linkedEntityId: 'ann-01',
      locationId: da.assignedLocationId,
      department: 'DEPT-02',
      issueDescription: 'Drift in ultrasonic sensor',
      rootCause: 'Sediment accumulation',
      correctiveActionPlan: 'Flush stilling well and recalibrate zero point',
      responsibleOfficerId: da.id,
      targetResolutionDate: '2026-12-25',
      priority: 'HIGH',
      status: 'OPEN',
      evidenceAttachmentIds: [],
      createdByUserId: da.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    upsertCorrectiveAction(instance.db, da, caBase);
    upsertCorrectiveAction(instance.db, da, { ...caBase, status: 'IN_PROGRESS' });
    upsertCorrectiveAction(instance.db, da, { ...caBase, status: 'IMPLEMENTED' });

    // Creator attempts self-verification -> MUST throw SOD_VIOLATION
    expect(() =>
      upsertCorrectiveAction(instance.db, da, {
        ...caBase,
        status: 'VERIFIED',
        verificationNotes: 'Self check',
      })
    ).toThrow(/Segregation of Duties/i);

    // Supervisor verifies with notes -> SUCCEEDS and sets verifiedByUserId
    const verified = upsertCorrectiveAction(instance.db, supervisor, {
      ...caBase,
      status: 'VERIFIED',
      verificationNotes: 'Verified flow calibration logs',
    });
    expect(verified.status).toBe('VERIFIED');
    expect(verified.verifiedByUserId).toBe(supervisor.id);
  });

  // ==================== 21–26: CENTRAL STORE, WORK QUEUE & NOTIFICATIONS ====================

  it('21. Central Task Repository stays authoritative across Planning Workspace, Tasks Queue, and Crop Calendar links', () => {
    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
    const noop = () => {};

    const linkedTask: TaskRecord = {
      id: 'task-cal-proj-1',
      title: 'Teff Planting — Meher Window (Belg/Meher Calendar)',
      description: 'Linked from Crop Calendar',
      horizon: 'WEEKLY',
      module: 'M01',
      locationId: 'loc-oromia',
      assigneeUserId: 'usr-da-01',
      dueDate: '2026-07-15',
      priority: 'HIGH',
      status: 'OPEN',
      completionPct: 0,
      linkedRecordId: 'cal-teff-01',
      organizationUnitId: seed.config.organizationUnitId,
      createdByUserId: admin.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const nextState = {
      ...seed,
      tasks: [linkedTask, ...seed.tasks],
      cropCalendar: [
        {
          id: 'cal-teff-01',
          cropName: 'Teff (Kuncho)',
          season: 'MEHER' as const,
          region: 'Oromia',
          sowingWindow: 'Hamle 01 – Nehase 10',
          harvestWindow: 'Hidar 05 – Tahsas 15',
          recommendedTasks: ['Line sowing', 'NPS top-dressing'],
          linkedTaskId: linkedTask.id,
          linkedWeeklyPlanId: seed.weeklyPlans[0]?.id,
          linkedMonthlyPlanId: seed.monthlyPlans[0]?.id,
          locationId: 'loc-oromia',
        },
      ],
    };

    const queueHtml = renderToStaticMarkup(
      React.createElement(PlanningTasksView, {
        state: nextState,
        currentUser: admin,
        onSaveTask: async () => ({ ok: true }),
        onTransitionRecord: async () => ({ ok: true }),
        onTransitionIndicator: async () => ({ ok: true }),
      })
    );
    expect(queueHtml).toContain('Teff Planting');

    const planHtml = renderToStaticMarkup(
      React.createElement(PlanningManagementWorkspace, {
        state: nextState,
        currentUser: admin,
        initialSubTab: 'weekly_daily',
        onSaveStrategicPlan: noop,
        onSaveAnnualPlan: noop,
        onSaveQuarterlyPlan: noop,
        onBatchSaveQuarterlyPlans: noop,
        onSaveMonthlyPlan: noop,
        onSaveWeeklyPlan: noop,
        onSaveTask: noop,
        onSavePerformanceIndicator: noop,
        onSaveMonitoringRecord: noop,
        onSaveBudgetAllocation: noop,
        onSaveCorrectiveAction: noop,
        onTransitionRecord: noop,
        onTransitionIndicator: noop,
      })
    );
    expect(planHtml).toContain('Overdue');
    expect(planHtml).toContain('Returned');
  });

  it('22. canTransitionTask & Universal Table Manager protect COMPLETED/APPROVED tasks from invalid transitions or deletion/archiving', () => {
    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
    const sup = seed.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const completedTask: TaskRecord = {
      ...seed.tasks[0],
      id: 'task-done-lock',
      status: 'COMPLETED',
      createdByUserId: 'usr-da-01',
    };

    expect(canTransitionTask(admin, { ...completedTask, status: 'IN_PROGRESS' }, 'COMPLETED').allowed).toBe(false);
    expect(canTransitionTask(sup, { ...completedTask, status: 'SUBMITTED' }, 'APPROVED').allowed).toBe(true);

    const tblAssignments = getAllTableDefinitions(seed).find((t) => t.tableName === 'assignments')!;
    const stateWithCompleted = { ...seed, tasks: [completedTask, ...seed.tasks] };
    const archiveBlocked = archiveUniversalTableRecordOffline(
      stateWithCompleted,
      admin,
      tblAssignments,
      completedTask.id,
      'Cleanup attempt'
    );
    expect(archiveBlocked.ok).toBe(false);
    expect(archiveBlocked.error).toContain('cannot be deleted or archived');
  });

  it('23. Work Queue supports RETURNED -> IN_PROGRESS resubmission & M14 MeIndicatorsView renders blank/div0 states cleanly', () => {
    const seed = createInitialSeedState();
    const da = seed.users.find((u) => u.id === 'usr-da-01')!;
    const returnedTask: TaskRecord = {
      ...seed.tasks[0],
      id: 'task-returned-01',
      title: 'Soil Sampling Kebele 04',
      status: 'RETURNED',
      returnReason: 'Attach lab moisture value',
      createdByUserId: da.id,
      assigneeUserId: da.id,
    };

    expect(canTransitionTask(da, returnedTask, 'IN_PROGRESS').allowed).toBe(true);

    const blankIndicator: IndicatorRecord = {
      ...seed.indicators[0],
      id: 'ind-blank-ssr',
      code: 'KPI-BLANK-01',
      locationId: da.assignedLocationId,
      actual: null,
      target: 100,
      formulaLocked: true,
      status: 'VERIFIED',
    };

    const meHtml = renderToStaticMarkup(
      React.createElement(MeIndicatorsView, {
        state: { ...seed, indicators: [blankIndicator] },
        currentUser: da,
        onSaveIndicator: () => {},
        onTransitionIndicator: () => {},
      })
    );
    expect(meHtml).toContain('KPI-BLANK-01');
    expect(meHtml).toContain('Blank');
    expect(meHtml).toContain('Locked');
  });

  it('24. syncPlanningAndTaskNotifications generates overdue, due-soon, returned, CAPA & reporting-period deadline alerts', () => {
    const seed = createInitialSeedState();
    const da = seed.users.find((u) => u.id === 'usr-da-01')!;
    const testState = {
      ...seed,
      notifications: [],
      preferences: { ...seed.preferences, remindersEnabled: true, reminderLeadDays: 5, dismissedAlertIds: [] },
      tasks: [
        {
          ...seed.tasks[0],
          id: 't-overdue',
          title: 'Overdue Seed Distribution Audit',
          assigneeUserId: da.id,
          createdByUserId: da.id,
          status: 'OPEN' as const,
          dueDate: '2026-07-01',
          module: 'M01' as const,
        },
        {
          ...seed.tasks[0],
          id: 't-duesoon',
          title: 'Upcoming Canal Desilting Check',
          assigneeUserId: da.id,
          createdByUserId: da.id,
          status: 'IN_PROGRESS' as const,
          dueDate: '2026-07-13',
          module: 'M05' as const,
        },
        {
          ...seed.tasks[0],
          id: 't-returned',
          title: 'Returned Watershed Survey',
          assigneeUserId: da.id,
          createdByUserId: da.id,
          status: 'RETURNED' as const,
          returnReason: 'Missing GPS polygon',
          dueDate: '2026-07-30',
          module: 'M08' as const,
        },
      ],
      correctiveActions: [
        {
          id: 'ca-due-1',
          actionCode: 'CA-DUE-01',
          title: 'Repair Nurseries Drip Valve',
          linkedEntityType: 'PLAN' as const,
          linkedEntityId: 'ann-01',
          locationId: da.assignedLocationId,
          department: 'DEPT-03',
          issueDescription: 'Pressure drop',
          rootCause: 'Valve crack',
          correctiveActionPlan: 'Replace assembly',
          responsibleOfficerId: da.id,
          targetResolutionDate: '2026-07-12',
          priority: 'HIGH' as const,
          status: 'IN_PROGRESS' as const,
          evidenceAttachmentIds: [],
          createdByUserId: 'usr-supervisor-01',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      annualPlans: [
        {
          ...seed.annualPlans[0],
          id: 'ann-ret-notif',
          planCode: 'ANN-RET-99',
          status: 'RETURNED_FOR_REVISION' as const,
          returnReason: 'Rebalance Q4',
          createdByUserId: da.id,
        },
      ],
      reportingPeriods: [
        {
          ...seed.reportingPeriods[0],
          id: 'per-due-01',
          periodCode: '2026-Q4',
          label: '2026 Q4 Period',
          status: 'OPEN' as const,
          submissionDeadline: '2026-07-14',
        },
      ],
    };

    const alerts = syncPlanningAndTaskNotifications(testState, da, '2026-07-10');
    const ids = new Set(alerts.map((a) => a.id));
    expect(ids.has('notif-task-overdue-t-overdue')).toBe(true);
    expect(ids.has('notif-task-duesoon-t-duesoon')).toBe(true);
    expect(ids.has('notif-task-returned-t-returned')).toBe(true);
    expect(ids.has('notif-capa-duesoon-ca-due-1')).toBe(true);
    expect(ids.has('notif-plan-returned-ann-ret-notif')).toBe(true);
    expect(ids.has('notif-period-deadline-per-due-01')).toBe(true);
  });

  it('25. syncPlanningAndTaskNotifications deduplicates IDs, preserves readAt/dismissed state, and honors remindersEnabled=false', () => {
    const seed = createInitialSeedState();
    const da = seed.users.find((u) => u.id === 'usr-da-01')!;
    const existingReadAlert = {
      id: 'notif-task-overdue-t-dup',
      title: 'Old Title',
      message: 'Old Message',
      severity: 'WARNING' as const,
      category: 'DEADLINE' as const,
      eventType: 'ALERT' as const,
      targetRoute: 'planning' as const,
      targetEntityId: 't-dup',
      readAt: 1700000123456,
      createdAt: 1700000000000,
    };
    const state = {
      ...seed,
      notifications: [existingReadAlert],
      preferences: {
        ...seed.preferences,
        remindersEnabled: true,
        reminderLeadDays: 3,
        dismissedAlertIds: ['notif-task-assigned-t-dismissed'],
      },
      tasks: [
        {
          ...seed.tasks[0],
          id: 't-dup',
          title: 'Updated Overdue Task',
          assigneeUserId: da.id,
          createdByUserId: da.id,
          status: 'IN_PROGRESS' as const,
          dueDate: '2026-07-01',
          module: 'M01' as const,
        },
        {
          ...seed.tasks[0],
          id: 't-dismissed',
          title: 'Dismissed Task',
          assigneeUserId: da.id,
          createdByUserId: da.id,
          status: 'OPEN' as const,
          dueDate: '2026-08-30',
          module: 'M01' as const,
        },
      ],
      correctiveActions: [],
      reportingPeriods: [],
    };

    const synced = syncPlanningAndTaskNotifications(state, da, '2026-07-10');
    const matches = synced.filter((a) => a.id === 'notif-task-overdue-t-dup');
    expect(matches).toHaveLength(1);
    expect(matches[0].readAt).toBe(1700000123456);
    expect(matches[0].title).toContain('Updated Overdue Task');
    expect(synced.some((a) => a.id === 'notif-task-assigned-t-dismissed')).toBe(false);

    const disabled = syncPlanningAndTaskNotifications(
      { ...state, preferences: { ...state.preferences, remindersEnabled: false } },
      da,
      '2026-07-10'
    );
    expect(disabled).toEqual(state.notifications);
  });

  it('26. Notification generator enforces M15 confidentiality boundary by blocking M15 alerts for non-safeguard roles', () => {
    const seed = createInitialSeedState();
    const da = seed.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;

    const stateWithM15Task = {
      ...seed,
      notifications: [],
      correctiveActions: [],
      reportingPeriods: [],
      tasks: [
        {
          ...seed.tasks[0],
          id: 't-m15-secret',
          title: 'Confidential Grievance Follow-up #901',
          module: 'M15' as const,
          status: 'OPEN' as const,
          dueDate: '2026-07-01',
          assigneeUserId: da.id,
        },
      ],
    };

    const daAlerts = syncPlanningAndTaskNotifications(stateWithM15Task, da, '2026-07-10');
    expect(daAlerts.some((a) => a.targetEntityId === 't-m15-secret')).toBe(false);

    const adminAlerts = syncPlanningAndTaskNotifications(stateWithM15Task, admin, '2026-07-10');
    expect(adminAlerts.some((a) => a.targetEntityId === 't-m15-secret')).toBe(true);
  });

  // ==================== 27–30: FORMS, TABLES, SQLITE & SYNC ====================

  it('27. formRegistry schemas enforce Phase 2 date-window errors and >200% physical target achievement warnings', () => {
    const seed = createInitialSeedState();
    const monthlySchema = getFormSchema('form-monthly-plan')!;
    const monthlyInvalid = validateFormValues(
      monthlySchema,
      {
        quarterlyPlanId: seed.quarterlyPlans[0].id,
        monthLabel: '2026-11',
        title: 'November Planting Target',
        targetUnit: 'ha',
        responsibleUnit: 'Zone Team',
        startDate: '2026-11-30',
        endDate: '2026-11-01',
        locationId: 'loc-oromia',
      },
      seed,
      'SUBMIT'
    );
    expect(monthlyInvalid.valid).toBe(false);
    expect(monthlyInvalid.fieldErrors.endDate).toContain('End Date cannot precede Start Date');

    const weeklySchema = getFormSchema('form-weekly-plan')!;
    const weeklyInvalid = validateFormValues(
      weeklySchema,
      {
        monthlyPlanId: seed.monthlyPlans[0].id,
        title: 'Week 1 Field Checks',
        weekStartDate: '2026-11-20',
        weekEndDate: '2026-11-10',
        targetUnit: 'ha',
        responsibleOfficerId: 'usr-da-01',
        locationId: 'loc-oromia',
      },
      seed,
      'SUBMIT'
    );
    expect(weeklyInvalid.valid).toBe(false);
    expect(weeklyInvalid.fieldErrors.weekEndDate).toContain('End Date cannot precede Start Date');

    const activitySchema = getFormSchema('form-planned-activity')!;
    const activityWarn = validateFormValues(
      activitySchema,
      {
        title: 'Terrace Rehabilitation Activity',
        module: 'M08',
        plannedTarget: 100,
        actualAchieved: 250,
        unit: 'ha',
        locationId: 'loc-oromia',
      },
      seed,
      'SUBMIT'
    );
    expect(activityWarn.valid).toBe(true);
    expect(activityWarn.warnings.some((w) => w.includes('200%'))).toBe(true);
  });

  it('28. tableManagementClientService enforces blank-vs-zero & formulaLocked on indicators and persists budget/CAPA/activity records', () => {
    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
    const sup = seed.users.find((u) => u.roleCode === 'SUPERVISOR')!;
    const defs = getAllTableDefinitions(seed);

    const tblInd = defs.find((t) => t.tableName === 'indicators')!;
    const lockedSeedInd: IndicatorRecord = {
      ...seed.indicators[0],
      id: 'ind-tbl-lock-1',
      formula: '(actual / target) * 100',
      formulaLocked: true,
      status: 'VERIFIED',
    };
    const stateInd = { ...seed, indicators: [lockedSeedInd] };

    // Supervisor blocked from editing locked formula
    const supBlocked = upsertUniversalTableRecordOffline(
      stateInd,
      sup,
      tblInd,
      { ...lockedSeedInd, formula: 'actual * 2' },
      false
    );
    expect(supBlocked.ok).toBe(false);
    expect(supBlocked.error).toContain('locked after verification');

    // Blank actual preserved as null (not coerced to 0)
    const blankSave = upsertUniversalTableRecordOffline(
      stateInd,
      admin,
      tblInd,
      { ...lockedSeedInd, actual: '', target: 200 },
      false
    );
    expect(blankSave.ok).toBe(true);
    expect(blankSave.nextState?.indicators[0].actual).toBeNull();

    // Budget allocations & CAPA & Planned Activities round-trip
    const tblBudget = defs.find((t) => t.tableName === 'budget_allocations')!;
    const bdgOutcome = upsertUniversalTableRecordOffline(
      seed,
      admin,
      tblBudget,
      {
        budgetCode: 'BDG-TBL-900',
        planId: seed.annualPlans[0].id,
        department: 'DEPT-01',
        budgetCategory: 'CAPITAL',
        allocatedAmountEtb: 250000,
        committedAmountEtb: 100000,
        expenditureRecorded: false,
        locationId: 'loc-oromia',
      },
      true
    );
    expect(bdgOutcome.ok).toBe(true);
    expect(bdgOutcome.nextState?.budgetAllocations.some((b) => b.budgetCode === 'BDG-TBL-900')).toBe(true);

    const tblCapa = defs.find((t) => t.tableName === 'corrective_actions')!;
    const caOutcome = upsertUniversalTableRecordOffline(
      seed,
      admin,
      tblCapa,
      {
        actionCode: 'CA-TBL-900',
        title: 'Inspect Seed Store Ventilation',
        linkedEntityType: 'PLAN',
        linkedEntityId: seed.annualPlans[0].id,
        responsibleOfficerId: 'usr-da-01',
        targetResolutionDate: '2026-12-28',
        rootCause: 'Humidity buildup',
        correctiveActionPlan: 'Install louvered vents',
        locationId: 'loc-oromia',
      },
      true
    );
    expect(caOutcome.ok).toBe(true);
    expect(caOutcome.nextState?.correctiveActions.some((c) => c.actionCode === 'CA-TBL-900')).toBe(true);

    const tblAct = defs.find((t) => t.tableName === 'planned_activities')!;
    const actOutcome = upsertUniversalTableRecordOffline(
      seed,
      admin,
      tblAct,
      {
        activityCode: 'ACT-TBL-900',
        planId: seed.annualPlans[0].id,
        title: 'Check Dam Masonry Lining',
        module: 'M08',
        plannedTarget: 50,
        actualAchieved: 25,
        unit: 'm3',
        locationId: 'loc-oromia',
      },
      true
    );
    expect(actOutcome.ok).toBe(true);
    const savedAct = actOutcome.nextState?.plannedActivities.find((a) => a.activityCode === 'ACT-TBL-900');
    expect(savedAct?.progressPct).toBe(50);
  });

  it('29. SQLite Phase 2 services persist performance indicators, budget allocations (LOCKED 409), and M14 formula locks', () => {
    const seed = createInitialSeedState();
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;
    const sup = seed.users.find((u) => u.roleCode === 'SUPERVISOR')!;

    // M14 indicator formula lock + history in SQLite
    const m14Ind: IndicatorRecord = {
      ...seed.indicators[0],
      id: 'ind-sqlite-lock-1',
      code: 'M14-SQL-01',
      formula: '(actual / target) * 100',
      formulaLocked: true,
      status: 'VERIFIED',
    };
    upsertIndicator(instance.db, sup, m14Ind);
    expect(() =>
      upsertIndicator(instance.db, sup, { ...m14Ind, formula: 'actual * 10' })
    ).toThrow(/locked after verification/i);

    const overridden = upsertIndicator(instance.db, admin, { ...m14Ind, formula: '((actual - baseline) / (target - baseline)) * 100' });
    expect(overridden.formulaVersions?.length).toBeGreaterThanOrEqual(2);

    // PerformanceIndicator table persistence & lock
    const perf: PerformanceIndicator = {
      id: 'perf-sqlite-1',
      code: 'KPI-SQL-01',
      name: 'WUA Fee Collection Efficiency',
      description: 'Percentage of scheduled irrigation service fees collected by WUAs.',
      indicatorType: 'FINANCIAL',
      directionOfImprovement: 'HIGHER_IS_BETTER',
      module: 'M07',
      department: 'DEPT-02',
      locationId: 'loc-oromia',
      reportingPeriod: '2026-Q4',
      unit: '%',
      baseline: 55,
      target: 90,
      actual: 81,
      formula: '(actual / target) * 100',
      formulaLocked: true,
      formulaVersions: [],
      dataSource: 'M07 WUA Ledger',
      collectionFrequency: 'QUARTERLY',
      responsiblePersonId: sup.id,
      verificationMethod: 'Bank & Receipt Audit',
      status: 'VERIFIED',
      targets: [],
      achievements: [],
      createdByUserId: sup.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    upsertPerformanceIndicator(instance.db, sup, perf);
    expect(listPerformanceIndicators(instance.db, admin).some((p) => p.id === 'perf-sqlite-1')).toBe(true);
    expect(() =>
      upsertPerformanceIndicator(instance.db, sup, { ...perf, formula: 'actual * 1' })
    ).toThrow(/locked/i);

    // Budget allocation LOCKED immutability (409 PLAN_IMMUTABLE)
    const bdg: BudgetAllocation = {
      id: 'bdg-sqlite-lock-1',
      budgetCode: 'BDG-SQL-LOCK',
      planId: seed.annualPlans[0].id,
      planLevel: 'ANNUAL',
      fiscalYearLabel: '2026',
      ethiopianFiscalYear: 'EFY 2019',
      department: 'DEPT-01',
      locationId: 'loc-oromia',
      budgetCategory: 'INFRASTRUCTURE',
      fundingSource: 'REGIONAL_TREASURY',
      allocatedAmountEtb: 450000,
      committedAmountEtb: 200000,
      actualExpenditureEtb: null,
      expenditureRecorded: false,
      resources: [],
      status: 'LOCKED',
      notes: 'Locked treasury ceiling',
      createdByUserId: admin.id,
      updatedAt: Date.now(),
    };
    upsertBudgetAllocation(instance.db, admin, bdg);
    expect(listBudgetAllocations(instance.db, sup).some((b) => b.id === 'bdg-sqlite-lock-1')).toBe(true);
    expect(() =>
      upsertBudgetAllocation(instance.db, sup, { ...bdg, allocatedAmountEtb: 999999 })
    ).toThrow(/LOCKED and cannot be modified/i);
  });

  it('30. Offline sync /api/v1/sync/push & /pull round-trips PERF_INDICATOR, BUDGET & CORRECTIVE_ACTION into CentralAppState', async () => {
    const seed = createInitialSeedState();
    const now = Date.now();
    const syncPerf: PerformanceIndicator = {
      id: 'perf-sync-01',
      code: 'KPI-SYNC-01',
      name: 'Extension Visits Per DA',
      description: 'Average field advisory visits completed per Development Agent.',
      indicatorType: 'ACTIVITY',
      directionOfImprovement: 'HIGHER_IS_BETTER',
      module: 'M02',
      department: 'DEPT-01',
      locationId: 'loc-oromia',
      reportingPeriod: '2026-Q4',
      unit: 'visits',
      baseline: 20,
      target: 60,
      actual: 48,
      formula: '(actual / target) * 100',
      formulaLocked: false,
      formulaVersions: [],
      dataSource: 'M02 Extension Visit Log',
      collectionFrequency: 'MONTHLY',
      responsiblePersonId: 'usr-admin-01',
      verificationMethod: 'Field Sign-off',
      status: 'DRAFT',
      targets: [],
      achievements: [],
      createdByUserId: 'usr-admin-01',
      createdAt: now,
      updatedAt: now,
    };
    const syncBudget: BudgetAllocation = {
      id: 'bdg-sync-01',
      budgetCode: 'BDG-SYNC-01',
      planId: seed.annualPlans[0].id,
      planLevel: 'ANNUAL',
      fiscalYearLabel: '2026',
      ethiopianFiscalYear: 'EFY 2019',
      department: 'DEPT-01',
      locationId: 'loc-oromia',
      budgetCategory: 'OPERATIONS',
      fundingSource: 'REGIONAL_TREASURY',
      allocatedAmountEtb: 120000,
      committedAmountEtb: 40000,
      actualExpenditureEtb: 35000,
      expenditureRecorded: true,
      resources: [],
      status: 'DRAFT',
      notes: 'Offline queued budget line',
      createdByUserId: 'usr-admin-01',
      updatedAt: now,
    };
    const syncCa: CorrectiveAction = {
      id: 'ca-sync-01',
      actionCode: 'CA-SYNC-01',
      title: 'Retrain Woreda Data Clerks',
      linkedEntityType: 'PLAN',
      linkedEntityId: seed.annualPlans[0].id,
      locationId: 'loc-oromia',
      department: 'DEPT-01',
      issueDescription: 'Delayed monthly tallies',
      rootCause: 'New offline form onboarding gap',
      correctiveActionPlan: 'Conduct half-day offline refresher',
      responsibleOfficerId: 'usr-da-01',
      targetResolutionDate: '2026-12-29',
      priority: 'MEDIUM',
      status: 'OPEN',
      evidenceAttachmentIds: [],
      createdByUserId: 'usr-supervisor-01',
      createdAt: now,
      updatedAt: now,
    };

    const pushRes = await httpJson<OfflineSyncPushResult>(baseUrl, '/api/v1/sync/push', {
      method: 'POST',
      token: adminToken,
      idempotencyKey: 'idem-p2-sync-roundtrip-1',
      body: JSON.stringify({
        deviceId: 'android-tab-p2',
        baseServerRevision: 1,
        mutations: [
          {
            clientMutationId: 'mut-p2-perf-1',
            entityType: 'PERF_INDICATOR',
            entityId: syncPerf.id,
            operation: 'UPSERT',
            clientTimestamp: now,
            payload: syncPerf,
          },
          {
            clientMutationId: 'mut-p2-bdg-1',
            entityType: 'BUDGET',
            entityId: syncBudget.id,
            operation: 'UPSERT',
            clientTimestamp: now,
            payload: syncBudget,
          },
          {
            clientMutationId: 'mut-p2-ca-1',
            entityType: 'CORRECTIVE_ACTION',
            entityId: syncCa.id,
            operation: 'UPSERT',
            clientTimestamp: now,
            payload: syncCa,
          },
        ],
      }),
    });

    expect(pushRes.status).toBe(200);
    expect(pushRes.body.ok).toBe(true);
    if (pushRes.body.ok) {
      expect(pushRes.body.data.appliedIds).toEqual(['mut-p2-perf-1', 'mut-p2-bdg-1', 'mut-p2-ca-1']);
      expect(pushRes.body.data.conflicts).toHaveLength(0);
    }

    const pullRes = await httpJson<OfflineSyncPullResult>(baseUrl, '/api/v1/sync/pull', {
      token: adminToken,
    });
    expect(pullRes.status).toBe(200);
    expect(pullRes.body.ok).toBe(true);
    if (pullRes.body.ok) {
      const pulled = pullRes.body.data;
      expect(pulled.performanceIndicators?.some((p) => p.id === syncPerf.id)).toBe(true);
      expect(pulled.budgetAllocations?.some((b) => b.id === syncBudget.id)).toBe(true);
      expect(pulled.correctiveActions?.some((c) => c.id === syncCa.id)).toBe(true);

      const merged = mergeServerPullIntoCentralState(seed, pulled);
      expect(merged.performanceIndicators.some((p) => p.id === syncPerf.id)).toBe(true);
      expect(merged.budgetAllocations.some((b) => b.id === syncBudget.id)).toBe(true);
      expect(merged.correctiveActions.some((c) => c.id === syncCa.id)).toBe(true);
    }

    expect(listCorrectiveActions(instance.db, seed.users.find((u) => u.id === 'usr-da-01')!).length).toBeGreaterThan(0);
    expect(daToken).toBeTruthy();
    expect(supervisorToken).toBeTruthy();
  });
});
