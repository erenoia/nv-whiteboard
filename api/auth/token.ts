import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  decryptToken,
  getAppBaseUrl,
  getValidatedCookieSecret,
  isHttpsUrl,
  parseCookies,
  REFRESH_COOKIE_NAME,
  sendJson,
  serializeCookie,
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
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const cookieSecret = getValidatedCookieSecret();

  if (!clientId || !clientSecret || !cookieSecret) {
    sendJson(res, 401, { error: 'Server auth not configured' });
    return;
  }

  let secure: boolean;
  try {
    secure = isHttpsUrl(getAppBaseUrl(req));
  } catch {
    sendJson(res, 500, { error: 'APP_URL environment variable is required in production' });
    return;
  }

  const clearRefreshCookie = serializeCookie(REFRESH_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: secure ? 'None' : 'Lax',
    path: '/',
    maxAge: 0,
  });

  const cookies = parseCookies(req);
  const encryptedCookie = cookies[REFRESH_COOKIE_NAME];
  if (!encryptedCookie) {
    sendJson(res, 401, { error: 'Not authenticated' });
    return;
  }

  const refreshToken = decryptToken(encryptedCookie, cookieSecret);
  if (!refreshToken) {
    sendJson(res, 401, { error: 'Invalid session cookie' }, [clearRefreshCookie]);
    return;
  }

  let tokenData: { access_token?: string; expires_in?: number };
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!tokenRes.ok) {
      if (tokenRes.status === 400 || tokenRes.status === 401) {
        sendJson(res, 401, { error: 'Refresh token revoked or expired' }, [clearRefreshCookie]);
        return;
      }
      sendJson(res, 502, { error: 'Failed to refresh Google access token' });
      return;
    }

    tokenData = (await tokenRes.json()) as {
      access_token?: string;
      expires_in?: number;
    };
  } catch {
    sendJson(res, 502, { error: 'Failed to reach Google OAuth token endpoint' });
    return;
  }

  if (!tokenData.access_token) {
    sendJson(res, 401, { error: 'No access token returned' }, [clearRefreshCookie]);
    return;
  }

  let user = {
    displayName: 'Google User',
    emailAddress: '',
    photoLink: undefined as string | undefined,
  };

  try {
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (profileRes.ok) {
      const profile = (await profileRes.json()) as {
        name?: string;
        email?: string;
        picture?: string;
      };
      user = {
        displayName: profile.name || profile.email || 'Google User',
        emailAddress: profile.email || '',
        photoLink: profile.picture,
      };
    }
  } catch {
    // Non-fatal; basic fallback user still works with Drive sync
  }

  sendJson(res, 200, {
    accessToken: tokenData.access_token,
    expiresIn: tokenData.expires_in ?? 3600,
    user,
  });
}
