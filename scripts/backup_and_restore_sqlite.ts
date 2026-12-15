import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_DB_PATH } from '../server/db/database.ts';

export interface SqliteBackupManifest {
  createdAt: string;
  sourceDbPath: string;
  backupDbPath: string;
  manifestPath: string;
  backupSha256: string;
  sizeBytes: number;
  schemaVersion: number;
  tablesCount: number;
  totalRows: number;
  integrityCheck: 'ok';
  foreignKeyViolations: number;
}

export interface SqliteRestoreReport {
  restoredAt: string;
  backupDbPath: string;
  targetDbPath: string;
  verifiedSha256: string;
  schemaVersion: number;
  tablesCount: number;
  totalRows: number;
  integrityCheck: 'ok';
  foreignKeyViolations: number;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function inspectDatabaseMetrics(db: DatabaseSync): {
  schemaVersion: number;
  tablesCount: number;
  totalRows: number;
  integrityCheck: string;
  foreignKeyViolations: number;
} {
  db.exec('PRAGMA foreign_keys = ON;');
  const integrityRow = db.prepare('PRAGMA integrity_check;').get() as { integrity_check?: string };
  const integrityCheck = integrityRow?.integrity_check || 'unknown';
  const fkViolations = db.prepare('PRAGMA foreign_key_check;').all().length;

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;

  let totalRows = 0;
  for (const t of tables) {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM "${t.name}"`).get() as { cnt: number };
    totalRows += Number(row?.cnt || 0);
  }

  let schemaVersion = 0;
  if (tables.some((t) => t.name === 'schema_migrations')) {
    const v = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS ver FROM schema_migrations')
      .get() as { ver: number };
    schemaVersion = Number(v?.ver || 0);
  }

  return {
    schemaVersion,
    tablesCount: tables.length,
    totalRows,
    integrityCheck,
    foreignKeyViolations: fkViolations,
  };
}

/**
 * Creates an atomic, WAL-checkpointed, journal-free SQLite backup snapshot
 * using VACUUM INTO and verifies integrity + foreign keys + SHA-256 manifest.
 */
export function createVerifiedSqliteBackup(
  sourceDbPath = DEFAULT_DB_PATH,
  outputDir = path.resolve(process.cwd(), 'data', 'backups')
): SqliteBackupManifest {
  const resolvedSource = path.resolve(sourceDbPath);
  if (!fs.existsSync(resolvedSource)) {
    throw new Error(`Source SQLite database not found: ${resolvedSource}`);
  }
  const resolvedOutDir = path.resolve(outputDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDbPath = path.join(resolvedOutDir, `bqqu_smart_backup_${stamp}.sqlite`);
  const manifestPath = `${backupDbPath}.manifest.json`;

  const srcDb = new DatabaseSync(resolvedSource);
  try {
    srcDb.exec('PRAGMA foreign_keys = ON;');
    srcDb.exec('PRAGMA busy_timeout = 5000;');
    srcDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');

    const preMetrics = inspectDatabaseMetrics(srcDb);
    if (preMetrics.integrityCheck !== 'ok' || preMetrics.foreignKeyViolations > 0) {
      throw new Error(
        `Refusing backup: source DB check failed (integrity=${preMetrics.integrityCheck}, fk=${preMetrics.foreignKeyViolations}).`
      );
    }

    const escapedTarget = backupDbPath.replace(/'/g, "''");
    srcDb.exec(`VACUUM INTO '${escapedTarget}';`);
  } finally {
    srcDb.close();
  }

  const backupDb = new DatabaseSync(backupDbPath, { readOnly: true });
  let backupMetrics: ReturnType<typeof inspectDatabaseMetrics>;
  try {
    backupMetrics = inspectDatabaseMetrics(backupDb);
  } finally {
    backupDb.close();
  }

  if (backupMetrics.integrityCheck !== 'ok' || backupMetrics.foreignKeyViolations > 0) {
    fs.rmSync(backupDbPath, { force: true });
    throw new Error(
      `Backup verification failed (integrity=${backupMetrics.integrityCheck}, fk=${backupMetrics.foreignKeyViolations}).`
    );
  }

  const backupSha256 = sha256File(backupDbPath);
  const sizeBytes = fs.statSync(backupDbPath).size;
  const manifest: SqliteBackupManifest = {
    createdAt: new Date().toISOString(),
    sourceDbPath: resolvedSource,
    backupDbPath,
    manifestPath,
    backupSha256,
    sizeBytes,
    schemaVersion: backupMetrics.schemaVersion,
    tablesCount: backupMetrics.tablesCount,
    totalRows: backupMetrics.totalRows,
    integrityCheck: 'ok',
    foreignKeyViolations: 0,
  };

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

/**
 * Verifies a backup snapshot (and optional manifest SHA-256) before atomically
 * restoring over targetDbPath, clearing stale WAL/SHM sidecars, and re-verifying.
 */
export function restoreVerifiedSqliteBackup(
  backupDbPath: string,
  targetDbPath: string,
  expectedSha256?: string
): SqliteRestoreReport {
  const resolvedBackup = path.resolve(backupDbPath);
  const resolvedTarget = path.resolve(targetDbPath);
  if (!fs.existsSync(resolvedBackup)) {
    throw new Error(`Backup SQLite file not found: ${resolvedBackup}`);
  }

  const actualSha = sha256File(resolvedBackup);
  if (expectedSha256 && expectedSha256 !== actualSha) {
    throw new Error(`Backup SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha}`);
  }

  const verifyDb = new DatabaseSync(resolvedBackup, { readOnly: true });
  let preMetrics: ReturnType<typeof inspectDatabaseMetrics>;
  try {
    preMetrics = inspectDatabaseMetrics(verifyDb);
  } finally {
    verifyDb.close();
  }
  if (preMetrics.integrityCheck !== 'ok' || preMetrics.foreignKeyViolations > 0) {
    throw new Error(
      `Backup snapshot failed integrity check (integrity=${preMetrics.integrityCheck}, fk=${preMetrics.foreignKeyViolations}).`
    );
  }

  fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
  const stagingPath = `${resolvedTarget}.restore-staging-${process.pid}`;
  fs.copyFileSync(resolvedBackup, stagingPath);
  for (const sidecar of ['-wal', '-shm', '-journal']) {
    const p = `${resolvedTarget}${sidecar}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  fs.renameSync(stagingPath, resolvedTarget);

  const restoredDb = new DatabaseSync(resolvedTarget);
  let postMetrics: ReturnType<typeof inspectDatabaseMetrics>;
  try {
    restoredDb.exec('PRAGMA journal_mode = WAL;');
    postMetrics = inspectDatabaseMetrics(restoredDb);
  } finally {
    restoredDb.close();
  }

  if (postMetrics.integrityCheck !== 'ok' || postMetrics.foreignKeyViolations > 0) {
    throw new Error(
      `Post-restore verification failed (integrity=${postMetrics.integrityCheck}, fk=${postMetrics.foreignKeyViolations}).`
    );
  }

  return {
    restoredAt: new Date().toISOString(),
    backupDbPath: resolvedBackup,
    targetDbPath: resolvedTarget,
    verifiedSha256: actualSha,
    schemaVersion: postMetrics.schemaVersion,
    tablesCount: postMetrics.tablesCount,
    totalRows: postMetrics.totalRows,
    integrityCheck: 'ok',
    foreignKeyViolations: 0,
  };
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  process.argv[1].endsWith('backup_and_restore_sqlite.ts');

if (isCli) {
  const mode = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] || 'backup';
  const sourceArg = process.argv.find((a) => a.startsWith('--source='))?.split('=')[1] || DEFAULT_DB_PATH;
  const outArg = process.argv.find((a) => a.startsWith('--out='))?.split('=')[1];
  const backupArg = process.argv.find((a) => a.startsWith('--backup='))?.split('=')[1];
  const targetArg = process.argv.find((a) => a.startsWith('--target='))?.split('=')[1];
  const shaArg = process.argv.find((a) => a.startsWith('--sha256='))?.split('=')[1];

  if (mode === 'restore') {
    if (!backupArg || !targetArg) {
      throw new Error('Restore mode requires --backup=<file> and --target=<file>.');
    }
    console.log(JSON.stringify(restoreVerifiedSqliteBackup(backupArg, targetArg, shaArg), null, 2));
  } else {
    console.log(JSON.stringify(createVerifiedSqliteBackup(sourceArg, outArg), null, 2));
  }
}
