/**
 * Cryptographically strong opaque identifier generator for offline client records,
 * audit entries, sync envelopes, and governance workflows.
 */
export function generateSecureId(prefix: string): string {
  const ts = Date.now();
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;

  if (c && typeof c.randomUUID === 'function') {
    return `${prefix}-${ts}-${c.randomUUID().slice(0, 8)}`;
  }

  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(6);
    c.getRandomValues(buf);
    const hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}-${ts}-${hex}`;
  }

  throw new Error('Cryptographically secure random generator is unavailable in this environment.');
}
