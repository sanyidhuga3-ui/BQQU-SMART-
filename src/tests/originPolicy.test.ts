import { describe, expect, it } from 'vitest';
import { isAllowedRequestOrigin } from '../../server/middleware/originPolicy';

describe('HTTP origin policy', () => {
  const base = {
    requestHost: 'bqqu.example.org',
    requestProtocol: 'https',
    production: true,
  };

  it('allows an exact same-origin HTTPS request', () => {
    expect(isAllowedRequestOrigin({ ...base, origin: 'https://bqqu.example.org' })).toBe(true);
  });

  it('rejects attacker-controlled host suffixes and prefixes', () => {
    expect(isAllowedRequestOrigin({ ...base, origin: 'https://bqqu.example.org.attacker.test' })).toBe(false);
    expect(isAllowedRequestOrigin({ ...base, origin: 'https://attacker.test/bqqu.example.org' })).toBe(false);
  });

  it('rejects scheme changes, opaque origins, malformed origins and missing hosts', () => {
    expect(isAllowedRequestOrigin({ ...base, origin: 'http://bqqu.example.org' })).toBe(false);
    expect(isAllowedRequestOrigin({ ...base, origin: 'null' })).toBe(false);
    expect(isAllowedRequestOrigin({ ...base, origin: 'not a URL' })).toBe(false);
    expect(isAllowedRequestOrigin({ ...base, requestHost: undefined, origin: 'https://bqqu.example.org' })).toBe(false);
  });

  it('allows loopback only outside production', () => {
    expect(isAllowedRequestOrigin({ ...base, production: false, origin: 'http://localhost:5173' })).toBe(true);
    expect(isAllowedRequestOrigin({ ...base, production: false, origin: 'http://127.0.0.1:3000' })).toBe(true);
    expect(isAllowedRequestOrigin({ ...base, origin: 'http://localhost:5173' })).toBe(false);
  });
});
