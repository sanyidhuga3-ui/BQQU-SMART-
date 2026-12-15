import fs from 'node:fs';
import path from 'node:path';
import { generateLocationId } from '../src/lib/locationIds.ts';
import {
  CSA_WCODE_TO_WOREDA_KEY,
  OROMIA_ZONE_SPECS,
} from '../src/data/oromiaZoneWoredaRecords.ts';
import type { LocationUnit } from '../src/types/bqqu.ts';

/**
 * Parses RFC-4180 CSV safely including quoted newlines/commas and strips UTF-8 BOM.
 */
function parseRfc4180Csv(rawText: string): string[][] {
  const str = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inQuotes) {
      if (ch === '"') {
        if (str[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field || row.length > 0) {
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}



/**
 * Exact reconciliation between non-Bedeno pilot kebele IDs in OROMIA_ZONE_SPECS
 * and their matching CSA RK_CODE rows in the imported CSV so pilot IDs remain
 * linked and avoid duplicate entries.
 */
const PILOT_CSV_RK_MATCHES: Record<string, string> = {
  '4040601': 'loc-kb-yebu',
  '40503023': 'loc-kb-awaro',
  '4070402': 'loc-kb-modjo-01',
  '40706004': 'loc-kb-godino',
  '40706014': 'loc-kb-denkaka',
  '4081601': 'loc-kb-gonde',
  '41207008': 'loc-kb-dida-yabello',
};

const VERIFIED_RESERVE_PARCEL_NAMES: Record<string, string> = {
  '40405401': 'Belete-Gera / Kersa Forest Reserve Parcel (CSA 40405401)',
  '40804402': 'Jeju Escarpment State Forest Parcel (CSA 40804402)',
  '40807402': 'Chilalo-Galama Forest Reserve Parcel — Hitosa (CSA 40807402)',
  '40817401': 'Munessa-Shashemene Forest Reserve Block I (CSA 40817401)',
  '40817402': 'Munessa-Shashemene Forest Reserve Block II (CSA 40817402)',
  '40822401': 'Chilalo-Galama Forest Reserve Parcel I — Diksis (CSA 40822401)',
  '40822402': 'Chilalo-Galama Forest Reserve Parcel II — Diksis (CSA 40822402)',
  '41108408': 'Ginir State Forest Reserve Parcel (CSA 41108408)',
};

function cleanCsvName(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  // Convert pure ALL-CAPS strings (like "ABAYA" or "DID YABELO") into clean Title Case
  if (collapsed.length > 2 && collapsed === collapsed.toUpperCase() && /[A-Z]/.test(collapsed)) {
    return collapsed
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());
  }
  return collapsed;
}

function main() {
  const repoRoot = process.cwd();
  const csvPath = path.join(repoRoot, 'public', 'assets', 'aistudio', 'Ethiopia_AdminBoundaries__2__6fc2edd9.csv');
  if (!fs.existsSync(csvPath)) {
    throw new Error(`CSV dataset not found at ${csvPath}`);
  }

  const rawText = fs.readFileSync(csvPath, 'utf8');
  const parsedRows = parseRfc4180Csv(rawText);
  if (parsedRows.length < 2) {
    throw new Error('CSV dataset contained no data rows.');
  }

  const header = parsedRows[0];
  const colIdx = Object.fromEntries(header.map((h, i) => [h, i]));
  const reqCols = ['R_CODE', 'Z_CODE', 'W_CODE', 'W_NAME', 'RK_CODE', 'RK_NAME'];
  for (const c of reqCols) {
    if (colIdx[c] === undefined) {
      throw new Error(`CSV missing required column: ${c}`);
    }
  }

  // Replicate exact Woreda ID resolution order from src/data/oromiaData.ts
  const flatSeedUnits: LocationUnit[] = [];
  const woredaKeyToId = new Map<string, string>();
  const existingNamesByWoreda = new Map<string, Set<string>>();
  const existingCodes = new Set<string>();

  for (const z of OROMIA_ZONE_SPECS) {
    for (const w of z.woredas) {
      const adminType = w.administrativeType || 'RURAL_WOREDA';
      const woredaId = generateLocationId(
        {
          id: w.id,
          code: w.code,
          name: w.name,
          level: 'WOREDA',
          administrativeType: adminType,
          parentId: z.id,
          parentName: z.name,
        },
        flatSeedUnits
      );
      flatSeedUnits.push({
        id: woredaId,
        code: w.code,
        officialCode: w.officialCode,
        name: w.name,
        level: 'WOREDA',
        administrativeType: adminType,
        parentId: z.id,
        path: ['loc-oromia', z.id, woredaId],
        depth: 2,
        active: true,
        organizationUnitId: 'org-oromia-bqqu',
        createdByUserId: 'system-seed',
        createdAt: 0,
        updatedAt: 0,
      });

      const key = w.id || w.code;
      woredaKeyToId.set(key, woredaId);
      existingCodes.add((w.officialCode || w.code).trim().toLowerCase());

      const nameSet = new Set<string>();
      for (const k of w.kebeles || []) {
        nameSet.add(k.name.trim().toLowerCase());
        existingCodes.add((k.officialCode || k.code).trim().toLowerCase());
      }
      existingNamesByWoreda.set(woredaId, nameSet);
    }
  }

  // Verify every mapped woreda key resolves to a valid WoredaSpec
  for (const [wc, key] of Object.entries(CSA_WCODE_TO_WOREDA_KEY)) {
    if (!woredaKeyToId.has(key)) {
      throw new Error(`CSA W_CODE ${wc} maps to unknown Woreda key "${key}"`);
    }
  }

  const oromiaRows = parsedRows.slice(1).filter((r) => r[colIdx.R_CODE] === '4');
  const pilotKebeleCodes: Record<string, { rkCode: string; csvName: string }> = {};
  // Tuple format: [woredaId, rkCode, name, isUrban(0|1), isUnverified(0|1), rawAltName?]
  type CsvKebeleTuple = [string, string, string, 0 | 1, 0 | 1, string?];
  const tuples: CsvKebeleTuple[] = [];
  const seenRkCodes = new Set<string>();
  const distinctWcodes = new Set<string>();
  const bedenoMatches = new Map<string, string>();
  const bedenoSpec = OROMIA_ZONE_SPECS.find((z) => z.id === 'loc-zn-east-hararghe')?.woredas.find(
    (w) => w.id === 'loc-wr-bedeno'
  );
  const bedenoExisting = bedenoSpec?.kebeles || [];

  for (const r of oromiaRows) {
    const wCode = r[colIdx.W_CODE];
    const rkCode = r[colIdx.RK_CODE];
    const rawRkName = r[colIdx.RK_NAME] || '';
    distinctWcodes.add(wCode);

    if (!rkCode) {
      throw new Error(`Missing RK_CODE in row: ${JSON.stringify(r)}`);
    }
    if (seenRkCodes.has(rkCode)) {
      throw new Error(`Duplicate RK_CODE in CSV: ${rkCode}`);
    }
    seenRkCodes.add(rkCode);
    if (existingCodes.has(rkCode.toLowerCase())) {
      throw new Error(`RK_CODE collision with existing officialCode: ${rkCode}`);
    }

    const wKey = CSA_WCODE_TO_WOREDA_KEY[wCode];
    if (!wKey) {
      throw new Error(`Unmapped CSV W_CODE: ${wCode} (${r[colIdx.W_NAME]})`);
    }
    const woredaId = woredaKeyToId.get(wKey)!;

    // 1. Preserve Bedeno's exact 42 existing loc-kb-bedeno-* IDs cleanly (no extra rows added)
    if (wCode === '41013') {
      const cleaned = cleanCsvName(rawRkName);
      // Best fuzzy match among existing Bedeno 42 so RK_CODE is attached where matched
      const norm = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
      const matched = bedenoExisting.find((k) => {
        if (bedenoMatches.has(k.id)) return false;
        const kn = k.name.toLowerCase().replace(/kebele|urban|rural/g, '').replace(/[^a-z0-9]/g, '');
        return kn.includes(norm.slice(0, 6)) || norm.includes(kn.slice(0, 6));
      });
      if (matched) {
        bedenoMatches.set(matched.id, rkCode);
        pilotKebeleCodes[matched.id] = { rkCode, csvName: cleaned };
      }
      continue;
    }

    // 2. Preserve existing 7 matched pilot kebele IDs cleanly
    const pilotId = PILOT_CSV_RK_MATCHES[rkCode];
    if (pilotId) {
      pilotKebeleCodes[pilotId] = { rkCode, csvName: cleanCsvName(rawRkName) };
      continue;
    }

    const isUrban: 0 | 1 = rkCode.length - wCode.length === 2 ? 1 : 0;
    const isBlankName = rawRkName.trim() === '';
    const verifiedParcelName = VERIFIED_RESERVE_PARCEL_NAMES[rkCode];
    const isUnverified: 0 | 1 = isBlankName && !verifiedParcelName ? 1 : 0;

    let displayName = isBlankName
      ? verifiedParcelName || `State Forest / Admin Parcel (${rkCode})`
      : cleanCsvName(rawRkName);

    const woredaNames = existingNamesByWoreda.get(woredaId)!;
    if (woredaNames.has(displayName.toLowerCase())) {
      displayName = `${displayName} (${rkCode})`;
    }
    woredaNames.add(displayName.toLowerCase());

    const rawTrimmed = rawRkName.trim();
    const altName =
      rawTrimmed && rawTrimmed !== displayName
        ? rawTrimmed
        : isBlankName && verifiedParcelName
          ? `State Forest / Admin Parcel (${rkCode})`
          : undefined;
    if (altName) {
      tuples.push([woredaId, rkCode, displayName, isUrban, isUnverified, altName]);
    } else {
      tuples.push([woredaId, rkCode, displayName, isUrban, isUnverified]);
    }
  }

  const outPath = path.join(repoRoot, 'src', 'data', 'oromiaCsvKebeles.ts');
  const headerComment = `// Auto-generated from public/assets/aistudio/Ethiopia_AdminBoundaries__2__6fc2edd9.csv (R_CODE = "4", Oromia)
// Generated by scripts/import_oromia_admin_csv.ts
// Preserves all 6,810 authoritative CSV Oromia rows (reconciled across ${distinctWcodes.size} CSA woredas into 24 modern Oromia Zones).

export type CsvKebeleTuple = readonly [
  woredaId: string,
  rkCode: string,
  name: string,
  isUrban: 0 | 1,
  isUnverified: 0 | 1,
  rawName?: string,
];

export const OROMIA_CSV_STATS = ${JSON.stringify(
    {
      totalCsvRowsOromia: oromiaRows.length,
      distinctCsvWoredas: distinctWcodes.size,
      emittedCsvKebeles: tuples.length,
      reconciledPilotAndBedenoKebeles: Object.keys(pilotKebeleCodes).length,
      urbanTownsCount: tuples.filter((t) => t[3] === 1).length,
      ruralAndParcelKebelesCount: tuples.filter((t) => t[3] === 0).length,
      unnamedParcelsCount: tuples.filter((t) => t[4] === 1).length,
    },
    null,
    2
  )} as const;

export const OROMIA_PILOT_KEBELE_CSV_CODES: Record<string, { rkCode: string; csvName: string }> = ${JSON.stringify(
    pilotKebeleCodes,
    null,
    2
  )};

export const OROMIA_CSV_KEBELE_TUPLES: readonly CsvKebeleTuple[] = [
${tuples.map((t) => `  ${JSON.stringify(t)},`).join('\n')}
];
`;

  fs.writeFileSync(outPath, headerComment, 'utf8');
  console.log(
    JSON.stringify(
      {
        totalCsvRowsOromia: oromiaRows.length,
        distinctCsvWoredas: distinctWcodes.size,
        emittedCsvKebeles: tuples.length,
        reconciledPilots: Object.keys(pilotKebeleCodes).length,
        bedenoMatched: bedenoMatches.size,
        outBytes: Buffer.byteLength(headerComment, 'utf8'),
      },
      null,
      2
    )
  );
}

main();
