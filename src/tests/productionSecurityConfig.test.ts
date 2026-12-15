import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackendApp } from '../../server/app';
import { getSessionSecret } from '../../server/middleware/auth';
import { ensureRuntimeSessionSecret } from '../../server/runtimeSecret';

describe('production session signing configuration', () => {
  const oldEnv = {
    nodeEnv: process.env.NODE_ENV,
    secret: process.env.BQQU_SESSION_SECRET,
  };

  afterEach(() => {
    if (oldEnv.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldEnv.nodeEnv;
    if (oldEnv.secret === undefined) delete process.env.BQQU_SESSION_SECRET;
    else process.env.BQQU_SESSION_SECRET = oldEnv.secret;
  });

  it('fails closed in production when the stable signing secret is missing or too short', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.BQQU_SESSION_SECRET;
    expect(() => getSessionSecret()).toThrow(/BQQU_SESSION_SECRET/);
    process.env.BQQU_SESSION_SECRET = 'short';
    expect(() => getSessionSecret()).toThrow(/32 bytes/);
  });

  it('uses the configured stable secret in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.BQQU_SESSION_SECRET = 'a'.repeat(48);
    expect(getSessionSecret()).toBe('a'.repeat(48));
  });

  it('initializes and persists a 48-byte instance secret on production server startup when BQQU_SESSION_SECRET is unset', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bqqu-secret-'));
    const secretFile = path.join(tmpDir, '.bqqu_session_secret');
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.BQQU_SESSION_SECRET;

      ensureRuntimeSessionSecret(secretFile);
      const firstSecret = getSessionSecret();
      expect(Buffer.byteLength(firstSecret, 'utf8')).toBeGreaterThanOrEqual(32);

      const appInstance = createBackendApp({
        dbPath: ':memory:',
        uploadDir: path.join(tmpDir, 'uploads'),
        skipSeed: true,
      });
      expect(appInstance.app).toBeDefined();
      appInstance.close();

      // Subsequent startup on same instance reuses the persisted secret
      delete process.env.BQQU_SESSION_SECRET;
      ensureRuntimeSessionSecret(secretFile);
      expect(getSessionSecret()).toBe(firstSecret);

      // Explicitly invalid short secret still fails closed
      process.env.BQQU_SESSION_SECRET = 'short';
      ensureRuntimeSessionSecret(secretFile);
      expect(() => getSessionSecret()).toThrow(/32 bytes/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
