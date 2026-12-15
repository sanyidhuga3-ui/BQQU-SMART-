/**
 * Allow only an exact same-origin request in production. Local HTTP loopback
 * origins are permitted for development tooling, but never for production.
 */
export function isAllowedRequestOrigin(input: {
  origin: string;
  requestHost?: string;
  requestProtocol: string;
  production: boolean;
}): boolean {
  const { origin, requestHost, requestProtocol, production } = input;
  if (!requestHost || !origin || origin === 'null') return false;

  try {
    const parsed = new URL(origin);
    const exactSameOrigin = parsed.host.toLowerCase() === requestHost.toLowerCase()
      && parsed.protocol === `${requestProtocol.replace(/:$/, '')}:`
      && parsed.username === ''
      && parsed.password === ''
      && parsed.pathname === '/'
      && parsed.search === ''
      && parsed.hash === '';
    if (exactSameOrigin) return true;
    if (production || parsed.protocol !== 'http:') return false;
    return ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  } catch {
    return false;
  }
}
