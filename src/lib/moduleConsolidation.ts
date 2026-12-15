import type {
  ModuleCode,
  OperationalRecord,
  ParentModuleCode,
  ParentModuleRouteKey,
  RouteKey,
} from '../types/bqqu';

export interface SubModuleDefinition {
  subCode: '1.1' | '1.2' | '1.3' | '2.1' | '2.2' | '2.3' | '3.1' | '3.2';
  moduleCode: ModuleCode;
  parentCode: ParentModuleCode;
  route: RouteKey;
  title: string;
  shortName: string;
  description: string;
  legacyId: ModuleCode;
}

export interface ParentModuleDefinition {
  code: ParentModuleCode;
  route: ParentModuleRouteKey;
  numberLabel: string;
  name: string;
  shortName: string;
  category: string;
  description: string;
  subModules: SubModuleDefinition[];
}

export const PARENT_MODULES: ParentModuleDefinition[] = [
  {
    code: 'PM1',
    route: 'pm1',
    numberLabel: 'Parent Module 1',
    name: 'Farmer, Extension and Agricultural Capacity Development',
    shortName: 'Farmers & Extension',
    category: 'Field, Extension & Capacity',
    description:
      'Consolidates smallholder registration & land cadastre (M01), agricultural extension & GIS field visits (M02), and FTC training & technology adoption (M03) as independently accessible sub-modules.',
    subModules: [
      {
        subCode: '1.1',
        moduleCode: 'M01',
        parentCode: 'PM1',
        route: 'm01',
        title: 'Farmer Registration and Agricultural Land Cadastre Management',
        shortName: 'Farmer Registry & Cadastre',
        description:
          'Farmer identification, household demographics, registration status, agricultural plot registration, crop & land totals, and duplicate farmer prevention.',
        legacyId: 'M01',
      },
      {
        subCode: '1.2',
        moduleCode: 'M02',
        parentCode: 'PM1',
        route: 'm02',
        title: 'Agricultural Extension and GIS Field Visit Management',
        shortName: 'Extension & GIS Visits',
        description:
          'Field visit register, extension officer & farmer linkage, scouting severity, advisory recommendations, GPS/centroid location tracking, and follow-up actions.',
        legacyId: 'M02',
      },
      {
        subCode: '1.3',
        moduleCode: 'M03',
        parentCode: 'PM1',
        route: 'm03',
        title: 'Agricultural Training and Technology Adoption Management',
        shortName: 'Training & Adoption',
        description:
          'Training programme register, disaggregated participant attendance without double counting, demonstration tracking, technology adoption rates, and M01/M02 follow-up.',
        legacyId: 'M03',
      },
    ],
  },
  {
    code: 'PM2',
    route: 'pm2',
    numberLabel: 'Parent Module 2',
    name: 'Irrigation Infrastructure, Investment and Water Users Governance',
    shortName: 'Irrigation, Construction & WUA',
    category: 'Irrigation & Water Governance',
    description:
      'Consolidates irrigation scheme & water infrastructure (M05), agricultural construction, contracts & IPC payments (M06), and Water Users Association & O&M governance (M07).',
    subModules: [
      {
        subCode: '2.1',
        moduleCode: 'M05',
        parentCode: 'PM2',
        route: 'm05',
        title: 'Irrigation Scheme and Water Infrastructure Management',
        shortName: 'Irrigation Schemes & Gates',
        description:
          'Irrigation schemes, command area (ha), canal length (km), gate IDs, flow rate (L/s), calibration, operating schedules, and maintenance planning.',
        legacyId: 'M05',
      },
      {
        subCode: '2.2',
        moduleCode: 'M06',
        parentCode: 'PM2',
        route: 'm06',
        title: 'Agricultural Construction, Contract and Payment Management',
        shortName: 'Construction & IPC Payments',
        description:
          'Project register, contractor references, milestones, completion percentages, IPCs with duplicate-IPC guard, and budget vs. certified vs. actual expenditure.',
        legacyId: 'M06',
      },
      {
        subCode: '2.3',
        moduleCode: 'M07',
        parentCode: 'PM2',
        route: 'm07',
        title: 'Water Users Association and Irrigation O&M Governance',
        shortName: 'WUA & Irrigation O&M',
        description:
          'WUA register linked to M05 irrigation schemes, member tracking, fee collection by period, compliance reviews, and O&M maintenance history.',
        legacyId: 'M07',
      },
    ],
  },
  {
    code: 'PM3',
    route: 'pm3',
    numberLabel: 'Parent Module 3',
    name: 'Watershed, Natural Resource Conservation and Forestry Management',
    shortName: 'Watershed & Forestry',
    category: 'Natural Resources & Forestry',
    description:
      'Consolidates watershed development, soil & water conservation and terracing (M08) and forestry, nursery & seedling management (M09).',
    subModules: [
      {
        subCode: '3.1',
        moduleCode: 'M08',
        parentCode: 'PM3',
        route: 'm08',
        title: 'Watershed Development, Soil and Water Conservation and Terracing Management',
        shortName: 'Watershed & Conservation',
        description:
          'Watershed site register, conservation practices, planned vs. treated area, community groups, repeated monitoring observations, and rehabilitation status.',
        legacyId: 'M08',
      },
      {
        subCode: '3.2',
        moduleCode: 'M09',
        parentCode: 'PM3',
        route: 'm09',
        title: 'Forestry, Nursery and Seedling Management',
        shortName: 'Forestry & Nurseries',
        description:
          'Nursery register, seedling production by species & period, dispatch destinations, plantation survival monitoring, and replacement tracking.',
        legacyId: 'M09',
      },
    ],
  },
];

export const PARENT_MODULE_BY_CODE: Record<ParentModuleCode, ParentModuleDefinition> = {
  PM1: PARENT_MODULES[0],
  PM2: PARENT_MODULES[1],
  PM3: PARENT_MODULES[2],
};

export const PARENT_ROUTE_TO_CODE: Record<ParentModuleRouteKey, ParentModuleCode> = {
  pm1: 'PM1',
  pm2: 'PM2',
  pm3: 'PM3',
};

export const STANDALONE_OPERATIONAL_MODULES: ModuleCode[] = [
  'M04',
  'M10',
  'M11',
  'M12',
  'M13',
  'M15',
];

const MODULE_TO_PARENT_MAP = new Map<ModuleCode, ParentModuleDefinition>();
const MODULE_TO_SUBMODULE_MAP = new Map<ModuleCode, SubModuleDefinition>();

for (const parent of PARENT_MODULES) {
  for (const sub of parent.subModules) {
    MODULE_TO_PARENT_MAP.set(sub.moduleCode, parent);
    MODULE_TO_SUBMODULE_MAP.set(sub.moduleCode, sub);
  }
}

export function getParentModuleForModule(code: ModuleCode): ParentModuleDefinition | null {
  return MODULE_TO_PARENT_MAP.get(code) || null;
}

export function getParentModuleCodeForModule(code: ModuleCode): ParentModuleCode | null {
  return MODULE_TO_PARENT_MAP.get(code)?.code || null;
}

export function getSubModuleDefinition(code: ModuleCode): SubModuleDefinition | null {
  return MODULE_TO_SUBMODULE_MAP.get(code) || null;
}

export function getParentModuleByRoute(route: RouteKey): ParentModuleDefinition | null {
  if (route === 'pm1' || route === 'pm2' || route === 'pm3') {
    return PARENT_MODULE_BY_CODE[PARENT_ROUTE_TO_CODE[route]];
  }
  return null;
}

export function isParentModuleRoute(route: RouteKey): route is ParentModuleRouteKey {
  return route === 'pm1' || route === 'pm2' || route === 'pm3';
}

export interface ParentModuleSummaryKpis {
  parentCode: ParentModuleCode;
  totalAuthorizedRecords: number;
  verifiedOrApprovedRecords: number;
  pendingReviewRecords: number;
  returnedOrDraftRecords: number;
  bySubModule: Record<string, { count: number; verified: number; pending: number }>;
  domainHighlights: Array<{ label: string; value: string; detail: string }>;
}

/**
 * Computes combined parent-level metrics strictly across distinct authorized sub-module records
 * with zero double-counting across sub-modules or participant/entity boundaries.
 */
export function summarizeParentModuleMetrics(
  parentCode: ParentModuleCode,
  readableRecords: OperationalRecord[],
  authorizedSubModules: ModuleCode[]
): ParentModuleSummaryKpis {
  const allowedSet = new Set<ModuleCode>(authorizedSubModules);
  const parent = PARENT_MODULE_BY_CODE[parentCode];
  const parentModulesSet = new Set<ModuleCode>(
    parent.subModules.map((s) => s.moduleCode).filter((m) => allowedSet.has(m))
  );

  // Deduplicate strictly by unique record id
  const seenIds = new Set<string>();
  const scoped: OperationalRecord[] = [];
  for (const r of readableRecords) {
    if (!parentModulesSet.has(r.module) || seenIds.has(r.id)) continue;
    seenIds.add(r.id);
    scoped.push(r);
  }

  const bySubModule: Record<string, { count: number; verified: number; pending: number }> = {};
  for (const sub of parent.subModules) {
    if (!allowedSet.has(sub.moduleCode)) continue;
    const subRecs = scoped.filter((r) => r.module === sub.moduleCode);
    bySubModule[sub.moduleCode] = {
      count: subRecs.length,
      verified: subRecs.filter((r) => r.status === 'VERIFIED' || r.status === 'APPROVED').length,
      pending: subRecs.filter((r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW').length,
    };
  }

  const domainHighlights: Array<{ label: string; value: string; detail: string }> = [];

  if (parentCode === 'PM1') {
    if (allowedSet.has('M01')) {
      const m01 = scoped.filter((r) => r.module === 'M01');
      const uniqueFarmers = new Set(m01.map((r) => (r.farmerId || r.id).trim().toLowerCase())).size;
      const totalHa = m01.reduce((sum, r) => sum + (r.landSizeHa ?? r.quantity ?? 0), 0);
      const totalPlots = m01.reduce((sum, r) => sum + (r.plotCount ?? 1), 0);
      domainHighlights.push({
        label: 'M01 · Registered Farmers & Land',
        value: `${uniqueFarmers} Farmers`,
        detail: `${totalPlots} plots · ${Number(totalHa.toFixed(2))} ha`,
      });
    }
    if (allowedSet.has('M02')) {
      const m02 = scoped.filter((r) => r.module === 'M02');
      const highAlert = m02.filter(
        (r) => r.scoutingSeverity === 'HIGH' || r.scoutingSeverity === 'CRITICAL'
      ).length;
      domainHighlights.push({
        label: 'M02 · Field Extension Visits',
        value: `${m02.length} Visits`,
        detail: `${highAlert} high/critical scouting alerts`,
      });
    }
    if (allowedSet.has('M03')) {
      const m03 = scoped.filter((r) => r.module === 'M03');
      // Distinct participant deduplication when participantIds exist; otherwise distinct programme sum
      const uniqueParticipantIds = new Set<string>();
      let unkeyedParticipantSum = 0;
      for (const r of m03) {
        if (r.participantIds && r.participantIds.length > 0) {
          for (const pid of r.participantIds) uniqueParticipantIds.add(pid.trim().toLowerCase());
        } else {
          unkeyedParticipantSum += (r.femaleParticipants ?? 0) + (r.maleParticipants ?? 0) || (r.quantity ?? 0);
        }
      }
      const totalParticipants = uniqueParticipantIds.size + unkeyedParticipantSum;
      const avgAdoption =
        m03.length > 0
          ? Math.round(m03.reduce((s, r) => s + (r.adoptionRatePct ?? 0), 0) / m03.length)
          : 0;
      domainHighlights.push({
        label: 'M03 · Training & Adoption',
        value: `${m03.length} Sessions`,
        detail: `${totalParticipants} participants · ${avgAdoption}% avg adoption`,
      });
    }
  } else if (parentCode === 'PM2') {
    if (allowedSet.has('M05')) {
      const m05 = scoped.filter((r) => r.module === 'M05');
      const commandHa = m05.reduce((s, r) => s + (r.commandAreaHa ?? r.quantity ?? 0), 0);
      domainHighlights.push({
        label: 'M05 · Irrigation Schemes',
        value: `${m05.length} Schemes`,
        detail: `${Number(commandHa.toFixed(1))} ha command area`,
      });
    }
    if (allowedSet.has('M06')) {
      const m06 = scoped.filter((r) => r.module === 'M06');
      const certifiedEtb = m06.reduce(
        (s, r) => s + (r.certifiedAmountEtb ?? r.financialAmountEtb ?? 0),
        0
      );
      domainHighlights.push({
        label: 'M06 · Construction & IPCs',
        value: `${m06.length} IPCs/Works`,
        detail: `${certifiedEtb.toLocaleString()} ETB certified`,
      });
    }
    if (allowedSet.has('M07')) {
      const m07 = scoped.filter((r) => r.module === 'M07');
      const members = m07.reduce((s, r) => s + (r.wuaMembersCount ?? r.quantity ?? 0), 0);
      domainHighlights.push({
        label: 'M07 · Water Users Assocs',
        value: `${m07.length} WUAs`,
        detail: `${members.toLocaleString()} total members`,
      });
    }
  } else if (parentCode === 'PM3') {
    if (allowedSet.has('M08')) {
      const m08 = scoped.filter((r) => r.module === 'M08');
      const treatedHa = m08.reduce((s, r) => s + (r.treatedAreaHa ?? r.quantity ?? 0), 0);
      domainHighlights.push({
        label: 'M08 · Watershed & Terracing',
        value: `${m08.length} Sites`,
        detail: `${Number(treatedHa.toFixed(1))} ha/km treated`,
      });
    }
    if (allowedSet.has('M09')) {
      const m09 = scoped.filter((r) => r.module === 'M09');
      const produced = m09.reduce((s, r) => s + (r.seedlingsProduced ?? r.quantity ?? 0), 0);
      const dispatched = m09.reduce((s, r) => s + (r.seedlingsDispatched ?? 0), 0);
      domainHighlights.push({
        label: 'M09 · Nurseries & Seedlings',
        value: `${produced.toLocaleString()} Seedlings`,
        detail: `${dispatched.toLocaleString()} dispatched across ${m09.length} lots`,
      });
    }
  }

  return {
    parentCode,
    totalAuthorizedRecords: scoped.length,
    verifiedOrApprovedRecords: scoped.filter(
      (r) => r.status === 'VERIFIED' || r.status === 'APPROVED'
    ).length,
    pendingReviewRecords: scoped.filter(
      (r) => r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW'
    ).length,
    returnedOrDraftRecords: scoped.filter(
      (r) => r.status === 'DRAFT' || r.status === 'RETURNED'
    ).length,
    bySubModule,
    domainHighlights,
  };
}
