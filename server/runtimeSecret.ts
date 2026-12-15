import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Ensures a cryptographically strong session signing secret (>= 32 bytes)
 * is present when starting the HTTP server in production without an explicit
 * BQQU_SESSION_SECRET environment variable (e.g., managed Cloud Run rollouts).
 *
 * Explicitly misconfigured short secrets are left untouched so getSessionSecret()
 * still fails closed.
 */
export function ensureRuntimeSessionSecret(
  secretFilePath = path.resolve(process.cwd(), 'data', '.bqqu_session_secret')
): void {
  if (process.env.NODE_ENV !== 'production') return;

  const existing = process.env.BQQU_SESSION_SECRET?.trim();
  if (existing) {
    return;
  }

  try {
    if (fs.existsSync(secretFilePath)) {
      const persisted = fs.readFileSync(secretFilePath, 'utf8').trim();
      if (Buffer.byteLength(persisted, 'utf8') >= 32) {
        process.env.BQQU_SESSION_SECRET = persisted;
        return;
      }
    }
  } catch {
    // Fall through to generate an in-memory/persisted secret if unreadable.
  }

  const generated = crypto.randomBytes(48).toString('hex');
  try {
    fs.mkdirSync(path.dirname(secretFilePath), { recursive: true });
    fs.writeFileSync(secretFilePath, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Container filesystem may be ephemeral or read-only; keep generated secret in process env.
  }

  process.env.BQQU_SESSION_SECRET = generated;
  console.warn(
    '[startup] BQQU_SESSION_SECRET was not provided; initialized a 48-byte instance signing secret.'
  );
}
