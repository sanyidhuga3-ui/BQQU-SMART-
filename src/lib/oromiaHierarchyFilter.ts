import type {
  LocationAdminClassification,
  LocationUnit,
  OperationalRecord,
} from '../types/bqqu';

export interface HierarchyFilterState {
  regionId: string;
  zoneId: string;
  woredaId: string;
  kebeleId: string;
  adminType: 'ALL' | LocationAdminClassification;
  verificationStatus: 'ALL' | 'VERIFIED' | 'UNVERIFIED' | 'CONTESTED';
  ruralUrban: 'ALL' | 'RURAL' | 'URBAN' | 'MIXED';
  isolateFiltered: boolean;
}

export const DEFAULT_OROMIA_REGION_ID = 'loc-oromia';

export function createInitialHierarchyFilter(
  initialLocationId?: string,
  locations: LocationUnit[] = []
): HierarchyFilterState {
  const locMap = new Map(locations.map((l) => [l.id, l]));
  const resolved = resolveHierarchySelectionFromLocationId(
    initialLocationId || DEFAULT_OROMIA_REGION_ID,
    locMap
  );
  return {
    regionId: resolved.regionId,
    zoneId: resolved.zoneId,
    woredaId: resolved.woredaId,
    kebeleId: resolved.kebeleId,
    adminType: 'ALL',
    verificationStatus: 'ALL',
    ruralUrban: 'ALL',
    isolateFiltered: true,
  };
}

export function resolveHierarchySelectionFromLocationId(
  locationId: string | undefined,
  locMap: Map<string, LocationUnit>
): { regionId: string; zoneId: string; woredaId: string; kebeleId: string } {
  const fallback = {
    regionId: DEFAULT_OROMIA_REGION_ID,
    zoneId: 'ALL',
    woredaId: 'ALL',
    kebeleId: 'ALL',
  };
  if (!locationId) return fallback;
  const unit = locMap.get(locationId);
  if (!unit) return fallback;

  // Walk parent chain safely to avoid cycles
  const chain: LocationUnit[] = [];
  let cur: LocationUnit | undefined = unit;
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? locMap.get(cur.parentId) : undefined;
  }

  const regionUnit = chain.find((u) => u.level === 'REGION');
  const zoneUnit = chain.find((u) => u.level === 'ZONE');
  const woredaUnit = chain.find((u) => u.level === 'WOREDA');
  const kebeleUnit = chain.find((u) => u.level === 'KEBELE');

  return {
    regionId: regionUnit?.id || unit.regionId || DEFAULT_OROMIA_REGION_ID,
    zoneId: zoneUnit?.id || unit.zoneId || 'ALL',
    woredaId: woredaUnit?.id || unit.woredaId || 'ALL',
    kebeleId: kebeleUnit?.id || 'ALL',
  };
}

export function matchesAttributeFilters(
  unit: LocationUnit,
  filter: Pick<HierarchyFilterState, 'adminType' | 'verificationStatus' | 'ruralUrban'>
): boolean {
  if (filter.adminType !== 'ALL' && unit.administrativeType !== filter.adminType) {
    return false;
  }
  if (
    filter.verificationStatus !== 'ALL' &&
    (unit.verificationStatus || 'VERIFIED') !== filter.verificationStatus
  ) {
    return false;
  }
  if (filter.ruralUrban !== 'ALL') {
    const inferredRuralUrban =
      unit.ruralUrban ||
      (unit.administrativeType === 'TOWN_ADMINISTRATION' ||
      unit.administrativeType === 'URBAN_KEBELE'
        ? 'URBAN'
        : unit.administrativeType === 'RURAL_WOREDA' ||
            unit.administrativeType === 'RURAL_KEBELE'
          ? 'RURAL'
          : 'MIXED');
    if (inferredRuralUrban !== filter.ruralUrban) {
      return false;
    }
  }
  return true;
}

export function collectDescendantLocationIds(
  rootId: string,
  locations: LocationUnit[]
): Set<string> {
  if (!rootId || rootId === DEFAULT_OROMIA_REGION_ID) {
    return new Set(locations.map((l) => l.id));
  }
  const set = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const loc of locations) {
      if (loc.parentId && set.has(loc.parentId) && !set.has(loc.id)) {
        set.add(loc.id);
        changed = true;
      }
    }
  }
  return set;
}

export interface HierarchyFilterResult {
  activeAnchorId: string;
  hasGeographicFilter: boolean;
  hasAttributeFilter: boolean;
  isFiltered: boolean;
  regionOptions: LocationUnit[];
  zoneOptions: LocationUnit[];
  woredaOptions: LocationUnit[];
  kebeleOptions: LocationUnit[];
  adminTypeOptions: LocationAdminClassification[];
  descendantIds: Set<string>;
  matchingUnits: LocationUnit[];
  matchingUnitIds: Set<string>;
  matchingZoneIds: Set<string>;
  ancestorIds: Set<string>;
  suggestedCamera: { lat: number; lng: number; zoom: number };
}

export function evaluateOromiaHierarchyFilter(
  locations: LocationUnit[],
  filter: HierarchyFilterState
): HierarchyFilterResult {
  const locMap = new Map(locations.map((l) => [l.id, l]));

  const activeAnchorId =
    filter.kebeleId !== 'ALL' && locMap.has(filter.kebeleId)
      ? filter.kebeleId
      : filter.woredaId !== 'ALL' && locMap.has(filter.woredaId)
        ? filter.woredaId
        : filter.zoneId !== 'ALL' && locMap.has(filter.zoneId)
          ? filter.zoneId
          : locMap.has(filter.regionId)
            ? filter.regionId
            : DEFAULT_OROMIA_REGION_ID;

  const hasGeographicFilter =
    filter.zoneId !== 'ALL' || filter.woredaId !== 'ALL' || filter.kebeleId !== 'ALL';
  const hasAttributeFilter =
    filter.adminType !== 'ALL' ||
    filter.verificationStatus !== 'ALL' ||
    filter.ruralUrban !== 'ALL';
  const isFiltered = hasGeographicFilter || hasAttributeFilter;

  const regionOptions = locations
    .filter((l) => l.level === 'REGION')
    .sort((a, b) => a.name.localeCompare(b.name));

  const descendantIds = collectDescendantLocationIds(activeAnchorId, locations);

  const branchUnits = locations.filter((l) => descendantIds.has(l.id));
  const matchingUnits = hasAttributeFilter
    ? branchUnits.filter((l) => matchesAttributeFilters(l, filter))
    : branchUnits;
  const matchingUnitIds = new Set(matchingUnits.map((l) => l.id));

  // Track which Zones contain any matching units (or are themselves matched)
  const matchingZoneIds = new Set<string>();
  for (const unit of matchingUnits) {
    if (unit.level === 'ZONE') {
      matchingZoneIds.add(unit.id);
    } else if (unit.zoneId) {
      matchingZoneIds.add(unit.zoneId);
    } else {
      const resolved = resolveHierarchySelectionFromLocationId(unit.id, locMap);
      if (resolved.zoneId !== 'ALL') matchingZoneIds.add(resolved.zoneId);
    }
  }

  // Ancestor chain for active anchor
  const ancestorIds = new Set<string>();
  let cur = locMap.get(activeAnchorId);
  while (cur && !ancestorIds.has(cur.id)) {
    ancestorIds.add(cur.id);
    cur = cur.parentId ? locMap.get(cur.parentId) : undefined;
  }

  // Cascading dropdown options:
  // Zones under Region (all Zones matching attribute filters or containing matching descendants, plus active selection)
  const allZones = locations
    .filter((l) => l.level === 'ZONE')
    .sort((a, b) => a.name.localeCompare(b.name));
  const zoneIdsWithAttrMatches = new Set<string>();
  if (hasAttributeFilter) {
    for (const u of locations) {
      if (matchesAttributeFilters(u, filter)) {
        if (u.level === 'ZONE') zoneIdsWithAttrMatches.add(u.id);
        else if (u.zoneId) zoneIdsWithAttrMatches.add(u.zoneId);
        else {
          const r = resolveHierarchySelectionFromLocationId(u.id, locMap);
          if (r.zoneId !== 'ALL') zoneIdsWithAttrMatches.add(r.zoneId);
        }
      }
    }
  }
  const zoneOptions = allZones.filter(
    (z) => !hasAttributeFilter || zoneIdsWithAttrMatches.has(z.id) || z.id === filter.zoneId
  );

  // Woredas under selected Zone (or all Woredas in Region when Zone === 'ALL')
  const woredaScopeDesc =
    filter.zoneId !== 'ALL' ? collectDescendantLocationIds(filter.zoneId, locations) : null;
  const woredaIdsWithAttrMatches = new Set<string>();
  if (hasAttributeFilter) {
    for (const u of locations) {
      if (matchesAttributeFilters(u, filter)) {
        if (u.level === 'WOREDA') woredaIdsWithAttrMatches.add(u.id);
        else if (u.level === 'KEBELE') {
          const r = resolveHierarchySelectionFromLocationId(u.id, locMap);
          if (r.woredaId !== 'ALL') woredaIdsWithAttrMatches.add(r.woredaId);
        }
      }
    }
  }
  const woredaOptions = locations
    .filter((l) => {
      if (l.level !== 'WOREDA') return false;
      if (woredaScopeDesc && !woredaScopeDesc.has(l.id)) return false;
      if (hasAttributeFilter && !woredaIdsWithAttrMatches.has(l.id) && l.id !== filter.woredaId) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // Kebeles under selected Woreda (or under selected Zone when Woreda === 'ALL')
  const kebeleScopeDesc =
    filter.woredaId !== 'ALL'
      ? collectDescendantLocationIds(filter.woredaId, locations)
      : filter.zoneId !== 'ALL'
        ? collectDescendantLocationIds(filter.zoneId, locations)
        : null;
  const kebeleOptions = locations
    .filter((l) => {
      if (l.level !== 'KEBELE') return false;
      if (kebeleScopeDesc && !kebeleScopeDesc.has(l.id)) return false;
      if (hasAttributeFilter && !matchesAttributeFilters(l, filter) && l.id !== filter.kebeleId) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const adminTypeSet = new Set<LocationAdminClassification>();
  for (const u of branchUnits) {
    if (u.administrativeType && u.administrativeType !== 'REGION') {
      adminTypeSet.add(u.administrativeType);
    }
  }
  const adminTypeOptions = Array.from(adminTypeSet).sort();

  const suggestedCamera = computeDynamicCameraForSelection(
    activeAnchorId,
    matchingUnits,
    locMap,
    isFiltered,
    hasAttributeFilter
  );

  return {
    activeAnchorId,
    hasGeographicFilter,
    hasAttributeFilter,
    isFiltered,
    regionOptions,
    zoneOptions,
    woredaOptions,
    kebeleOptions,
    adminTypeOptions,
    descendantIds,
    matchingUnits,
    matchingUnitIds,
    matchingZoneIds,
    ancestorIds,
    suggestedCamera,
  };
}

function computeDynamicCameraForSelection(
  activeAnchorId: string,
  matchingUnits: LocationUnit[],
  locMap: Map<string, LocationUnit>,
  isFiltered: boolean,
  hasAttributeFilter: boolean
): { lat: number; lng: number; zoom: number } {
  const defaultRegionCamera = { lat: 7.6, lng: 38.8, zoom: 6 };
  if (!isFiltered) return defaultRegionCamera;

  const anchorUnit = locMap.get(activeAnchorId);
  if (
    !hasAttributeFilter &&
    anchorUnit &&
    typeof anchorUnit.latitude === 'number' &&
    typeof anchorUnit.longitude === 'number'
  ) {
    const zoom =
      anchorUnit.level === 'REGION'
        ? 6
        : anchorUnit.level === 'ZONE'
          ? 8
          : anchorUnit.level === 'WOREDA'
            ? 10
            : 12;
    return { lat: anchorUnit.latitude, lng: anchorUnit.longitude, zoom };
  }

  const geocoded = matchingUnits.filter(
    (u) => typeof u.latitude === 'number' && typeof u.longitude === 'number' && u.level !== 'REGION'
  );
  if (geocoded.length === 0) {
    if (
      anchorUnit &&
      typeof anchorUnit.latitude === 'number' &&
      typeof anchorUnit.longitude === 'number'
    ) {
      return { lat: anchorUnit.latitude, lng: anchorUnit.longitude, zoom: 8 };
    }
    return defaultRegionCamera;
  }

  if (geocoded.length === 1) {
    const u = geocoded[0];
    const zoom = u.level === 'ZONE' ? 8 : u.level === 'WOREDA' ? 10 : 12;
    return { lat: u.latitude!, lng: u.longitude!, zoom };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const u of geocoded) {
    minLat = Math.min(minLat, u.latitude!);
    maxLat = Math.max(maxLat, u.latitude!);
    minLng = Math.min(minLng, u.longitude!);
    maxLng = Math.max(maxLng, u.longitude!);
  }

  const span = Math.max(maxLat - minLat, maxLng - minLng);
  let zoom = 6;
  if (span <= 0.06) zoom = 12;
  else if (span <= 0.18) zoom = 11;
  else if (span <= 0.45) zoom = 10;
  else if (span <= 1.0) zoom = 9;
  else if (span <= 2.4) zoom = 8;
  else if (span <= 4.8) zoom = 7;

  return {
    lat: (minLat + maxLat) / 2,
    lng: (minLng + maxLng) / 2,
    zoom,
  };
}

export function doesRecordMatchHierarchyResult(
  record: Pick<OperationalRecord, 'locationId' | 'woredaId' | 'zoneId'>,
  result: HierarchyFilterResult
): boolean {
  if (!result.descendantIds.has(record.locationId)) {
    return false;
  }
  if (!result.hasAttributeFilter) {
    return true;
  }
  if (result.matchingUnitIds.has(record.locationId)) {
    return true;
  }
  if (record.woredaId && result.matchingUnitIds.has(record.woredaId)) {
    return true;
  }
  if (record.zoneId && result.matchingUnitIds.has(record.zoneId)) {
    return true;
  }
  return false;
}

export function selectVisibleAdminUnitsForMap(params: {
  locations: LocationUnit[];
  showAdminPoints: boolean;
  selectedUnit?: LocationUnit;
  zoomLevel: number;
  hierarchyResult: HierarchyFilterResult;
  isolateFiltered: boolean;
}): LocationUnit[] {
  const { locations, showAdminPoints, selectedUnit, zoomLevel, hierarchyResult, isolateFiltered } =
    params;
  if (!showAdminPoints) return [];

  const {
    isFiltered,
    hasAttributeFilter,
    hasGeographicFilter,
    matchingUnitIds,
    descendantIds,
    ancestorIds,
  } = hierarchyResult;

  // When attribute filters are active (e.g. Unverified units, Town Administrations, Urban Kebeles),
  // directly display every matching geocoded unit inside the active hierarchical branch.
  if (hasAttributeFilter) {
    return locations.filter((l) => {
      if (typeof l.latitude !== 'number' || typeof l.longitude !== 'number') return false;
      if (matchingUnitIds.has(l.id)) return true;
      if (!isolateFiltered && l.level === 'ZONE') return true;
      return Boolean(selectedUnit && l.id === selectedUnit.id && l.level !== 'REGION');
    });
  }

  // When geographically filtered (Zone / Woreda / Kebele) and isolated, highlight only the active branch
  if (hasGeographicFilter && isolateFiltered) {
    return locations.filter((l) => {
      if (typeof l.latitude !== 'number' || typeof l.longitude !== 'number') return false;
      if (l.level === 'REGION') return false;
      if (ancestorIds.has(l.id)) return true;
      if (!descendantIds.has(l.id)) return false;

      if (selectedUnit?.level === 'ZONE') {
        if (l.level === 'WOREDA' && l.parentId === selectedUnit.id) return true;
        if (l.level === 'KEBELE') return zoomLevel >= 10;
        return l.id === selectedUnit.id;
      }
      if (selectedUnit?.level === 'WOREDA') {
        if (l.level === 'KEBELE' && l.parentId === selectedUnit.id) return true;
        return l.id === selectedUnit.id;
      }
      if (selectedUnit?.level === 'KEBELE') {
        return l.id === selectedUnit.id || l.parentId === selectedUnit.parentId;
      }
      return true;
    });
  }

  // Default progressive regional display across Oromia
  return locations.filter((l) => {
    if (typeof l.latitude !== 'number' || typeof l.longitude !== 'number') return false;
    if (isFiltered && isolateFiltered && !descendantIds.has(l.id) && !ancestorIds.has(l.id)) {
      return false;
    }
    if (l.level === 'ZONE') return true;
    if (l.level === 'WOREDA') {
      if (selectedUnit?.level === 'ZONE' && l.parentId === selectedUnit.id) return true;
      if (
        (selectedUnit?.level === 'WOREDA' || selectedUnit?.level === 'KEBELE') &&
        l.id === (selectedUnit.woredaId || selectedUnit.id)
      ) {
        return true;
      }
      return zoomLevel >= 8 && descendantIds.has(l.id);
    }
    if (l.level === 'KEBELE') {
      if (selectedUnit?.level === 'WOREDA' && l.parentId === selectedUnit.id) return true;
      if (selectedUnit?.level === 'KEBELE' && l.parentId === selectedUnit.parentId) return true;
      return zoomLevel >= 10 && descendantIds.has(l.id);
    }
    return false;
  });
}

export function formatAdminClassificationLabel(code: LocationAdminClassification): string {
  switch (code) {
    case 'REGION':
      return 'Regional State';
    case 'REGULAR_ZONE':
      return 'Regular Zone';
    case 'SPECIAL_ZONE':
      return 'Special Zone / City';
    case 'TOWN_ADMINISTRATION':
      return 'Town Administration';
    case 'SPECIAL_WOREDA':
      return 'Special Woreda';
    case 'RURAL_WOREDA':
      return 'Rural Woreda';
    case 'RURAL_KEBELE':
      return 'Rural Kebele';
    case 'URBAN_KEBELE':
      return 'Urban Kebele';
    default:
      return code;
  }
}

