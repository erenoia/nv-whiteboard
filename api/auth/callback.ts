import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  encryptToken,
  getAppBaseUrl,
  getValidatedCookieSecret,
  isHttpsUrl,
  ONE_YEAR_SECONDS,
  parseCookies,
  PKCE_COOKIE_NAME,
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
  const cookieSecret = getValidatedCookieSecret();

  if (!clientId || !clientSecret || !cookieSecret) {
    sendJson(res, 500, {
      error: 'Missing or invalid Google OAuth server environment variables (COOKIE_SECRET must be >= 32 chars)',
    });
    return;
  }

  let baseUrl: string;
  try {
    baseUrl = getAppBaseUrl(req);
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'APP_URL is not configured on the server',
    });
    return;
  }

  const secure = isHttpsUrl(baseUrl);
  const clearCookieOpts = {
    httpOnly: true,
    secure,
    sameSite: 'Lax' as const,
    path: '/',
    maxAge: 0,
  };
  const clearStateCookie = serializeCookie(STATE_COOKIE_NAME, '', clearCookieOpts);
  const clearPkceCookie = serializeCookie(PKCE_COOKIE_NAME, '', clearCookieOpts);
  const clearAuthTempCookies = [clearStateCookie, clearPkceCookie];

  const url = new URL(req.url ?? '/api/auth/callback', baseUrl);
  const error = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (error || !code || !state) {
    redirect(res, '/?auth_error=cancelled', clearAuthTempCookies);
    return;
  }

  const cookies = parseCookies(req);
  const expectedState = cookies[STATE_COOKIE_NAME];
  const codeVerifier = cookies[PKCE_COOKIE_NAME];
  if (!expectedState || !codeVerifier || !timingSafeCompare(state, expectedState)) {
    redirect(res, '/?auth_error=invalid_state', clearAuthTempCookies);
    return;
  }

  const redirectUri = `${baseUrl}/api/auth/callback`;
  let tokenData: { access_token?: string; refresh_token?: string };
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      redirect(res, '/?auth_error=token_exchange_failed', clearAuthTempCookies);
      return;
    }

    tokenData = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
    };
  } catch {
    redirect(res, '/?auth_error=token_exchange_failed', clearAuthTempCookies);
    return;
  }

  const outCookies = [...clearAuthTempCookies];

  if (tokenData.refresh_token) {
    const encrypted = encryptToken(tokenData.refresh_token, cookieSecret);
    outCookies.push(
      serializeCookie(REFRESH_COOKIE_NAME, encrypted, {
        httpOnly: true,
        secure,
        sameSite: secure ? 'None' : 'Lax',
        path: '/',
        maxAge: ONE_YEAR_SECONDS,
      })
    );
  }

  redirect(res, '/', outCookies);
}
