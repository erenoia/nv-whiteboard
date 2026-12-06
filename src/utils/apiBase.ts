const PROD_API_ORIGIN = 'https://erenoia-whitboard.vercel.app';

/**
 * Resolves `/api/...` routes so native Capacitor WebViews (`https://localhost`,
 * `capacitor://localhost`, or `file://`) talk to the production backend while web
 * builds keep same-origin relative paths.
 */
export function getApiUrl(path: string): string {
  if (typeof window !== 'undefined') {
    const { protocol, origin } = window.location;
    if (
      protocol === 'capacitor:' ||
      protocol === 'file:' ||
      origin === 'https://localhost' ||
      origin === 'capacitor://localhost'
    ) {
      return `${PROD_API_ORIGIN}${path}`;
    }
  }
  return path;
}
