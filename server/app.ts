import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { API_V1_PREFIX, API_VERSION } from '../src/lib/apiContracts.ts';
import type { CentralAppState } from '../src/types/bqqu';
import { DEFAULT_UPLOAD_DIR, ensurePerformanceIndexes, openSqliteDatabase } from './db/database.ts';
import { runDatabaseMigrations } from './db/migrations.ts';
import { ensureDatabaseSeeded } from './db/seed.ts';
import { attachRequestIdMiddleware, errorMiddleware, sendSuccess } from './middleware/errorHandler.ts';
import { createApiV1Router } from './routes/apiV1.ts';
import { ensurePhase2PlanningTables } from './services/monitoringAndReportingService.ts';
import { seedWorkflowDefinitions } from '../scripts/migrate_phase7_workflow.ts';
import { isAllowedRequestOrigin } from './middleware/originPolicy.ts';
import { getSessionSecret } from './middleware/auth.ts';

export interface BackendAppOptions {
  dbPath?: string;
  uploadDir?: string;
  seedState?: CentralAppState;
  skipSeed?: boolean;
}

export interface BackendAppInstance {
  app: Express;
  db: DatabaseSync;
  uploadDir: string;
  close: () => void;
}

export function createBackendApp(options: BackendAppOptions = {}): BackendAppInstance {
  // Fail closed: a random per-process fallback would invalidate sessions on
  // restart and break token verification across production replicas.
  if (process.env.NODE_ENV === 'production') getSessionSecret();
  const db = openSqliteDatabase({ dbPath: options.dbPath });
  const migrationReport = runDatabaseMigrations(db);
  ensurePerformanceIndexes(db);
  ensurePhase2PlanningTables(db);
  if (!options.skipSeed) {
    ensureDatabaseSeeded(db, options.seedState);
  }
  seedWorkflowDefinitions(db);

  const uploadDir = options.uploadDir
    ? path.resolve(options.uploadDir)
    : process.env.BQQU_UPLOAD_DIR
      ? path.resolve(process.env.BQQU_UPLOAD_DIR)
      : DEFAULT_UPLOAD_DIR;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Strict non-wildcard CORS & security headers
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    const origin = req.header('origin');
    const originAllowed = !origin || isAllowedRequestOrigin({
      origin,
      requestHost: req.get('host'),
      requestProtocol: req.protocol,
      production: process.env.NODE_ENV === 'production',
    });
    if (origin) {
      res.vary('Origin');
      if (originAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-Request-Id, X-Requested-With');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      } else if (
        req.method === 'OPTIONS' ||
        req.method === 'POST' ||
        req.method === 'PUT' ||
        req.method === 'PATCH' ||
        req.method === 'DELETE'
      ) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Origin not permitted by server exact-origin policy.',
          },
        });
        return;
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(attachRequestIdMiddleware);
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (req: Request, res: Response) => {
    sendSuccess(req, res, {
      status: 'HEALTHY',
      service: 'bqqu-smart-modular-monolith',
      apiVersion: API_VERSION,
      schemaVersion: migrationReport.currentVersion,
    });
  });

  app.use(API_V1_PREFIX, createApiV1Router(db, uploadDir));
  app.use(errorMiddleware);

  return {
    app,
    db,
    uploadDir,
    close: () => {
      db.close();
    },
  };
}
