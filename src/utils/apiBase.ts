const PROD_API_ORIGIN = 'https://erenoia-whitboard.vercel.app';

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
}

/**
 * Returns true when running inside a native Capacitor shell (Android / iOS).
 */
export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (typeof cap?.isNativePlatform === 'function') {
    return cap.isNativePlatform();
  }
  const { protocol, origin } = window.location;
  return (
    protocol === 'capacitor:' ||
    protocol === 'file:' ||
    origin === 'capacitor://localhost'
  );
}

/**
 * Resolves `/api/...` routes so native Capacitor WebViews (`https://localhost`,
 * `capacitor://localhost`, or `file://`) talk to the production backend while web
 * builds keep same-origin relative paths.
 */
export function getApiUrl(path: string): string {
  if (typeof window !== 'undefined') {
    const { origin } = window.location;
    if (isNativeCapacitor() || origin === 'https://localhost') {
      return `${PROD_API_ORIGIN}${path}`;
    }
  }
  return path;
}
