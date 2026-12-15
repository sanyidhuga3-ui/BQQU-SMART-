import { describe, expect, it } from 'vitest';
import {
  OROMIA_COMPLETENESS_GAPS,
  OROMIA_DATASET_VINTAGE,
  OROMIA_GEOJSON_BOUNDARIES,
  OROMIA_HIERARCHY_TREE,
  OROMIA_LOCATIONS,
  oromiaData,
} from '../data/oromiaData';
import { createInitialSeedState } from '../data/seedData';
import {
  getAllZones,
  getChildrenByLocationId,
  getKebelesByWoreda,
  getLocationById,
  getLocationPath,
  getLocationsByLevel,
  getWoredasByZone,
  searchLocations,
  validateLocationHierarchy,
} from '../lib/locationHierarchy';
import { generateLocationId, validateUniqueLocationIds } from '../lib/locationIds';
import { migrateAppState } from '../lib/offlineStorage';
import {
  getLocationHierarchyOptions,
  resolveSelectionFromId,
} from '../components/CascadingLocationSelector';

describe('Oromia Complete Administrative Hierarchy — Structural, Functional & Compatibility Tests', () => {
  it('validates structural integrity of nested tree and flat array with zero errors or duplicate IDs', () => {
    expect(oromiaData.id).toBe('loc-oromia');
    expect(OROMIA_HIERARCHY_TREE.children.length).toBe(24);
    expect(OROMIA_LOCATIONS.length).toBe(7258);

    const idAudit = validateUniqueLocationIds(OROMIA_LOCATIONS);
    expect(idAudit.unique).toBe(true);
    expect(idAudit.duplicateIds).toHaveLength(0);

    const report = validateLocationHierarchy();
    expect(report.isValid).toBe(true);
    expect(report.countsByLevel.REGION).toBe(1);
    expect(report.countsByLevel.ZONE).toBe(24);
    expect(report.countsByLevel.WOREDA).toBe(375);
    expect(report.countsByLevel.KEBELE).toBe(6858);
    expect(report.verifiedUnits).toBe(7203);
    expect(report.unverifiedUnits).toBe(55);
    expect(OROMIA_COMPLETENESS_GAPS.kebeleCompleteWoredas).toHaveLength(283);
    expect(report.coordinatesOutsideOromia).toBe(0);
    expect(report.invalidGeoJsonCount).toBe(0);

    // Every zone in the nested tree must have at least 1 woreda/sub-city/town child
    for (const zone of oromiaData.children) {
      expect(zone.parentId).toBe('loc-oromia');
      expect(zone.depth).toBe(1);
      expect(zone.children.length).toBeGreaterThanOrEqual(1);
      for (const woreda of zone.children) {
        expect(woreda.parentId).toBe(zone.id);
        expect(woreda.depth).toBe(2);
      }
    }
  });

  it('provides O(1) indexed query helpers across all 4 levels without mutating source arrays', () => {
    const zones = getAllZones();
    expect(zones.length).toBe(24);

    // Special zones + regular zones all expose their woreda/sub-city rosters
    const shaggarSubs = getWoredasByZone('loc-zn-shaggar-special');
    expect(shaggarSubs.length).toBe(12);

    const adamaSubs = getWoredasByZone('loc-zn-adama-special');
    expect(adamaSubs.length).toBe(6);

    const eastHararghe = getWoredasByZone('loc-zn-east-hararghe');
    expect(eastHararghe.length).toBe(30);

    const arsiWoredas = getWoredasByZone('loc-zn-arsi');
    expect(arsiWoredas.length).toBe(27);

    const borenaWoredas = getWoredasByZone('loc-zn-borena');
    expect(borenaWoredas.length).toBe(12);
    expect(borenaWoredas.some((w) => w.code === 'BR-DUBLUK' && w.officialCode === 'ET041291' && w.verificationStatus === 'VERIFIED')).toBe(true);
    expect(borenaWoredas.some((w) => w.code === 'BR-ELWAYE' && w.officialCode === 'ET041295' && w.verificationStatus === 'VERIFIED')).toBe(true);
    expect(borenaWoredas.some((w) => w.code === 'BR-YABELLO-TOWN' && w.officialCode === 'ET041296' && w.verificationStatus === 'VERIFIED')).toBe(true);
    expect(borenaWoredas.some((w) => w.code === 'BR-MOYALE-TOWN' && w.isProvisional)).toBe(true);

    // East Borena Zone + all 9 Woredas verified via COD-AB v04 & CSA
    const eastBorena = getLocationById('loc-zn-east-borena');
    expect(eastBorena?.verificationStatus).toBe('VERIFIED');
    expect(eastBorena?.officialCode).toBe('ET0423');
    const eastBorenaWoredas = getWoredasByZone('loc-zn-east-borena');
    expect(eastBorenaWoredas).toHaveLength(9);
    expect(eastBorenaWoredas.every((w) => w.verificationStatus === 'VERIFIED')).toBe(true);
    expect(eastBorenaWoredas.some((w) => w.code === 'EB-WEST-WALABU' && w.officialCode === 'ET042204')).toBe(true);

    // Newly verified woredas, towns & alias lookups across zones
    expect(searchLocations('Shanan Kolu', { parentId: 'loc-zn-arsi', level: 'WOREDA' })[0]?.officialCode).toBe('ET040893');
    expect(searchLocations('Shenen Kolu', { parentId: 'loc-zn-arsi', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Bekoji Town', { parentId: 'loc-zn-arsi', level: 'WOREDA' })[0]?.officialCode).toBe('ET040894');
    expect(searchLocations('Dukem Town', { parentId: 'loc-zn-east-shewa', level: 'WOREDA' })[0]?.officialCode).toBe('ET042008');
    expect(searchLocations('Dodola Town', { parentId: 'loc-zn-west-arsi', level: 'WOREDA' })[0]?.officialCode).toBe('ET041700');
    expect(searchLocations('Shakiso Town', { parentId: 'loc-zn-guji', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Adele', { parentId: 'loc-zn-east-hararghe', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Nejo Town', { parentId: 'loc-zn-west-wollega', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Bicho', { parentId: 'loc-zn-illubabor', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Harenfema', { parentId: 'loc-zn-guji', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Honkolo Wabe', { parentId: 'loc-zn-arsi', level: 'WOREDA' })).toHaveLength(1);
    expect(searchLocations('Oborso', { parentId: 'loc-zn-east-borena', level: 'WOREDA' })).toHaveLength(1);

    // Confirmed Admin-4 municipal urban kebeles (Jimma, Adama, Bishoftu, Shashemene) & OFWE forest parcels
    expect(getKebelesByWoreda('loc-wr-jimma-hermata')).toHaveLength(8);
    expect(getKebelesByWoreda('loc-wr-jimma-ginjo')).toHaveLength(9);
    expect(getKebelesByWoreda('loc-wr-bishoftu-town').length).toBeGreaterThanOrEqual(13);
    expect(getKebelesByWoreda('loc-wr-wa-shashemene-town').length).toBeGreaterThanOrEqual(9);
    expect(getKebelesByWoreda('loc-wr-adama-abbagada')).toHaveLength(1);
    expect(getLocationById('loc-kb-csa-40405401')?.verificationStatus).toBe('VERIFIED');
    expect(getLocationById('loc-kb-csa-40405401')?.name).toContain('Belete-Gera');

    // Preserved Bedeno roster + complete CSA CSV kebeles across diverse zones
    const bedenoKebeles = getKebelesByWoreda('loc-wr-bedeno');
    expect(bedenoKebeles.length).toBe(42);
    expect(getKebelesByWoreda('loc-wr-mana').length).toBeGreaterThanOrEqual(20);
    expect(getKebelesByWoreda('loc-wr-tyo').length).toBeGreaterThanOrEqual(15);
    expect(getKebelesByWoreda('loc-wr-yabello').length).toBeGreaterThanOrEqual(10);
    expect(getKebelesByWoreda('loc-wr-ginir').length).toBeGreaterThanOrEqual(20);
    expect(getKebelesByWoreda('loc-wr-gimbi').length).toBeGreaterThanOrEqual(25);

    const path = getLocationPath('loc-kb-denkaka');
    expect(path.map((u) => u.id)).toEqual([
      'loc-oromia',
      'loc-zn-east-shewa',
      'loc-wr-adaa',
      'loc-kb-denkaka',
    ]);

    expect(getLocationById('loc-wr-adaa')?.name).toBe("Ada'a Woreda");
    expect(getChildrenByLocationId('loc-oromia').length).toBe(24);
    expect(getLocationsByLevel('zone').length).toBe(24);
    expect(getLocationsByLevel('WOREDA').length).toBe(OROMIA_COMPLETENESS_GAPS.woredasAndTownsCount);

    // Search supports English, Afaan Oromo, and official codes with optional filters
    const kersaMatches = searchLocations('Kersa');
    expect(kersaMatches.length).toBeGreaterThanOrEqual(3);
    const jimmaKersa = searchLocations('Kersa', { parentId: 'loc-zn-jimma', level: 'WOREDA' });
    expect(jimmaKersa).toHaveLength(1);
    expect(jimmaKersa[0].zoneId).toBe('loc-zn-jimma');
  });

  it('prevents cross-zone cascading mismatches and ID collisions on identically named woredas', () => {
    // Kersa exists in East Hararghe and Jimma; Gololcha exists in Arsi and East Bale
    const kersaEastHarargheId = generateLocationId(
      { name: 'Kersa Woreda', level: 'WOREDA', parentId: 'loc-zn-east-hararghe' },
      OROMIA_LOCATIONS
    );
    const kersaJimmaId = generateLocationId(
      { name: 'Kersa Woreda', level: 'WOREDA', parentId: 'loc-zn-jimma' },
      OROMIA_LOCATIONS
    );
    expect(kersaEastHarargheId).not.toBe(kersaJimmaId);

    // Cascading options for Jimma must not include East Hararghe's Kersa
    const jimmaOptions = getLocationHierarchyOptions(OROMIA_LOCATIONS, {
      regionId: 'loc-oromia',
      zoneId: 'loc-zn-jimma',
      woredaId: '',
    });
    expect(jimmaOptions.woredas.some((w) => w.id === 'loc-wr-kersa-eh')).toBe(false);
    expect(jimmaOptions.woredas.some((w) => w.name === 'Kersa Woreda (Jimma)')).toBe(true);

    // Invalid IDs fail gracefully without throwing
    expect(getLocationById('nonexistent-id')).toBeUndefined();
    expect(getWoredasByZone('nonexistent-zone')).toEqual([]);
    expect(getKebelesByWoreda('nonexistent-woreda')).toEqual([]);
    expect(getLocationPath('nonexistent-id')).toEqual([]);
    const fallbackSel = resolveSelectionFromId(OROMIA_LOCATIONS, 'nonexistent-id');
    expect(fallbackSel.regionId).toBe('loc-oromia');
    expect(fallbackSel.zoneId).toBe('');
  });

  it('maintains backward compatibility on legacy IDs and upgrades older saved states cleanly', () => {
    const seed = createInitialSeedState();
    const legacySnapshot = {
      ...seed,
      schemaVersion: 5,
      config: {
        ...seed.config,
        geoDatasetVersion: '2026.11-oromia-eh-bedeno',
      },
      // Simulate older 10-unit subset + user-verified East Borena override
      locations: [
        ...seed.locations.slice(0, 10),
        {
          ...seed.locations.find((l) => l.id === 'loc-zn-east-borena')!,
          verificationStatus: 'VERIFIED' as const,
          officialCode: 'ET0423',
        },
      ],
    };

    const migrated = migrateAppState(legacySnapshot, seed);
    expect(migrated.locations.length).toBe(OROMIA_LOCATIONS.length);
    expect(migrated.config.geoDatasetVersion).toBe(OROMIA_DATASET_VINTAGE.version);
    expect(migrated.locations.some((l) => l.id === 'loc-wr-adaa')).toBe(true);
    const upgradedEastBorena = migrated.locations.find((l) => l.id === 'loc-zn-east-borena');
    expect(upgradedEastBorena?.verificationStatus).toBe('VERIFIED');
    expect(upgradedEastBorena?.officialCode).toBe('ET0423');
    expect(validateLocationHierarchy(migrated.locations, OROMIA_GEOJSON_BOUNDARIES).isValid).toBe(true);
  });

  it('executes indexed queries, searches, and full-tree validation rapidly across 7,258 units', () => {
    const t0 = performance.now();
    for (let i = 0; i < 500; i += 1) {
      getAllZones();
      getWoredasByZone('loc-zn-arsi');
      getKebelesByWoreda('loc-wr-bedeno');
      getLocationPath('loc-kb-denkaka');
      searchLocations('Bedeno');
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(250);

    const tVal0 = performance.now();
    const fullReport = validateLocationHierarchy();
    const valElapsedMs = performance.now() - tVal0;
    expect(fullReport.isValid).toBe(true);
    expect(valElapsedMs).toBeLessThan(250);
  });

  it('losslessly compacts 7,258 baseline locations within 5MB quota while preserving edits and custom units', async () => {
    const { compactStateForPersistence, estimateStorageFootprintBytes } = await import(
      '../lib/offlineStorage'
    );
    const seed = createInitialSeedState();
    const edited = {
      ...seed,
      locations: seed.locations
        .map((l) =>
          l.id === 'loc-wr-br-moyale-town'
            ? { ...l, verificationStatus: 'VERIFIED' as const, officialCode: 'ET041299' }
            : l
        )
        .concat([
          {
            id: 'loc-kb-custom-pilot',
            code: 'KB-CUSTOM-01',
            name: 'Custom Pilot Kebele',
            englishName: 'Custom Pilot Kebele',
            afaanOromoName: 'Custom Pilot Kebele',
            level: 'KEBELE' as const,
            administrativeType: 'RURAL_KEBELE' as const,
            parentId: 'loc-wr-adaa',
            regionId: 'loc-oromia',
            zoneId: 'loc-zn-east-shewa',
            woredaId: 'loc-wr-adaa',
            kebeleId: 'loc-kb-custom-pilot',
            depth: 3,
            path: ['loc-oromia', 'loc-zn-east-shewa', 'loc-wr-adaa', 'loc-kb-custom-pilot'],
            parentAncestryPath: ['loc-oromia', 'loc-zn-east-shewa', 'loc-wr-adaa'],
            latitude: 8.76,
            longitude: 38.99,
            verificationStatus: 'VERIFIED' as const,
            coordinateQuality: 'VERIFIED_GPS' as const,
            boundaryQuality: 'NONE' as const,
            active: true,
            organizationUnitId: seed.config.organizationUnitId,
            createdByUserId: 'usr-admin-1',
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ]),
    };

    const footprint = estimateStorageFootprintBytes(edited);
    expect(footprint.locationCount).toBe(OROMIA_LOCATIONS.length + 1);
    expect(footprint.localStoragePercentOf5Mb).toBeLessThan(20);

    const compacted = compactStateForPersistence(edited);
    expect(compacted.locationBaselineCompacted).toBe(true);
    expect(compacted.locations).toHaveLength(2);

    const rehydrated = migrateAppState(JSON.parse(JSON.stringify(compacted)), seed);
    expect(rehydrated.locations).toHaveLength(OROMIA_LOCATIONS.length + 1);
    expect(rehydrated.locations.find((l) => l.id === 'loc-wr-br-moyale-town')?.officialCode).toBe('ET041299');
    expect(rehydrated.locations.find((l) => l.id === 'loc-kb-custom-pilot')?.name).toBe('Custom Pilot Kebele');
  });
});
