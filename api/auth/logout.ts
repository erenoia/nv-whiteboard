import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  decryptToken,
  getAppBaseUrl,
  getValidatedCookieSecret,
  isHttpsUrl,
  parseCookies,
  PKCE_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  sendJson,
  serializeCookie,
  STATE_COOKIE_NAME,
} from './_shared.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (
    origin === 'https://localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'https://erenoia-whitboard.vercel.app'
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let secure: boolean;
  try {
    secure = isHttpsUrl(getAppBaseUrl(req));
  } catch {
    secure = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
  }

  const cookieSecret = getValidatedCookieSecret();

  if (cookieSecret) {
    const cookies = parseCookies(req);
    const encrypted = cookies[REFRESH_COOKIE_NAME];
    const refreshToken = encrypted ? decryptToken(encrypted, cookieSecret) : null;
    if (refreshToken) {
      try {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: refreshToken }),
        });
      } catch {
        // Best-effort revocation; still clear cookies cleanly
      }
    }
  }

  const clearOpts = {
    httpOnly: true,
    secure,
    sameSite: (secure ? 'None' : 'Lax') as 'None' | 'Lax',
    path: '/',
    maxAge: 0,
  };

  sendJson(res, 200, { ok: true }, [
    serializeCookie(REFRESH_COOKIE_NAME, '', clearOpts),
    serializeCookie(STATE_COOKIE_NAME, '', clearOpts),
    serializeCookie(PKCE_COOKIE_NAME, '', clearOpts),
  ]);
}
