import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  encryptToken,
  getAppBaseUrl,
  isHttpsUrl,
  ONE_YEAR_SECONDS,
  parseCookies,
  redirect,
  REFRESH_COOKIE_NAME,
  sendJson,
  serializeCookie,
  STATE_COOKIE_NAME,
  timingSafeCompare,
} from './_shared.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const cookieSecret = process.env.COOKIE_SECRET?.trim();

  if (!clientId || !clientSecret || !cookieSecret) {
    sendJson(res, 500, { error: 'Missing Google OAuth server environment variables' });
    return;
  }

  const baseUrl = getAppBaseUrl(req);
  const secure = isHttpsUrl(baseUrl);
  const clearStateCookie = serializeCookie(STATE_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });

  const url = new URL(req.url ?? '/api/auth/callback', baseUrl);
  const error = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (error || !code || !state) {
    redirect(res, '/?auth_error=cancelled', [clearStateCookie]);
    return;
  }

  const cookies = parseCookies(req);
  const expectedState = cookies[STATE_COOKIE_NAME];
  if (!expectedState || !timingSafeCompare(state, expectedState)) {
    redirect(res, '/?auth_error=invalid_state', [clearStateCookie]);
    return;
  }

  const redirectUri = `${baseUrl}/api/auth/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    redirect(res, '/?auth_error=token_exchange_failed', [clearStateCookie]);
    return;
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
  };

  const outCookies = [clearStateCookie];

  if (tokenData.refresh_token) {
    const encrypted = encryptToken(tokenData.refresh_token, cookieSecret);
    outCookies.push(
      serializeCookie(REFRESH_COOKIE_NAME, encrypted, {
        httpOnly: true,
        secure,
        sameSite: 'Lax',
        path: '/',
        maxAge: ONE_YEAR_SECONDS,
      })
    );
  }

  redirect(res, '/', outCookies);
}
