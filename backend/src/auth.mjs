import crypto from 'node:crypto';
import { APIError, betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { jwt } from 'better-auth/plugins';
import {
  countAuthUsers,
  getDbClient,
  getSettingsMap,
  listUserSessionsFromDb,
  revokeSessionById,
  setSetting,
} from './db.mjs';
import {
  CSRF_COOKIE_NAME,
  JWT_COOKIE_NAME,
  JWT_TTL_SECONDS,
  SESSION_TTL_SECONDS,
  buildCookie,
  clearCookie,
  isRequestHttps,
  issueAccessJwt,
  mintCsrfToken,
  parseCookies,
  readJsonBodySafe,
  safeEqualStrings,
  verifyAccessJwt,
  verifyCsrfToken,
  verifySameOriginRequest,
} from './security.mjs';

let authInstance = null;
let nodeHandler = null;
let authSecret = '';
let jwtSecret = '';
let internalSecret = '';

async function resolveOrCreateSecret(envVal, settingKey, settingsMap) {
  const clean = String(envVal || '').trim();
  if (clean && clean.length >= 24) return clean;
  if (settingsMap[settingKey] && settingsMap[settingKey].length >= 24) {
    return settingsMap[settingKey];
  }
  const generated = crypto.randomBytes(32).toString('base64url');
  await setSetting(settingKey, generated);
  return generated;
}

export function getInternalSecret() {
  return internalSecret;
}

export async function initAuth() {
  const { pgPool, sqliteDb } = getDbClient();
  const settings = await getSettingsMap();

  authSecret = await resolveOrCreateSecret(
    process.env.BETTER_AUTH_SECRET,
    '__better_auth_secret',
    settings
  );
  jwtSecret = await resolveOrCreateSecret(
    process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET,
    '__jwt_signing_secret',
    settings
  );
  internalSecret = await resolveOrCreateSecret(
    process.env.BACKEND_INTERNAL_SECRET,
    '__backend_internal_secret',
    settings
  );

  const siteUrl = String(process.env.PUBLIC_SITE_URL || process.env.SITE_URL || 'http://localhost:4321').replace(/\/$/, '');
  const isHttps = siteUrl.startsWith('https://');
  const trustedOrigins = new Set([
    siteUrl,
    'http://localhost:4321',
    'http://127.0.0.1:4321',
    'http://localhost:4322',
    'http://127.0.0.1:4322',
  ]);
  for (const extra of String(process.env.TRUSTED_ORIGINS || '').split(',')) {
    const trimmed = extra.trim().replace(/\/$/, '');
    if (trimmed) trustedOrigins.add(trimmed);
  }

  authInstance = betterAuth({
    database: pgPool || sqliteDb,
    secret: authSecret,
    baseURL: siteUrl,
    basePath: '/api/auth',
    trustedOrigins: [...trustedOrigins],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: false,
      },
    },
    advanced: {
      cookiePrefix: 'df_auth',
      useSecureCookies: isHttps,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      storage: 'database',
      customRules: {
        '/sign-in/email': { window: 900, max: 5 },
        '/sign-up/email': { window: 900, max: 3 },
      },
    },
    plugins: [jwt()],
    databaseHooks: {
      user: {
        create: {
          before: async () => {
            const count = await countAuthUsers();
            if (count >= 1) {
              throw new APIError('FORBIDDEN', {
                message: 'Registration is closed. Site administrator account already exists.',
              });
            }
          },
        },
      },
    },
  });

  const migrations = await getMigrations(authInstance.options);
  if (migrations.toBeCreated.length > 0 || migrations.toBeAdded.length > 0) {
    await migrations.runMigrations();
  }

  nodeHandler = toNodeHandler(authInstance);

  // Optional automated admin seed from environment variables on clean deploy
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || '');
  const adminName = String(process.env.ADMIN_NAME || 'Site Admin').trim();
  if (adminEmail && adminPassword.length >= 10 && (await countAuthUsers()) === 0) {
    await authInstance.api.signUpEmail({
      body: { email: adminEmail, password: adminPassword, name: adminName },
    });
    console.log(`Seeded primary administrator account: ${adminEmail}`);
  }
}

function appendSetCookies(res, newCookies) {
  const existing = res.getHeader('Set-Cookie');
  const base = Array.isArray(existing) ? existing : existing ? [String(existing)] : [];
  res.setHeader('Set-Cookie', [...base, ...newCookies]);
}

function extractSessionCookiePair(setCookies) {
  for (const raw of setCookies) {
    const semi = raw.indexOf(';');
    const pair = semi === -1 ? raw : raw.slice(0, semi);
    if (pair.startsWith('df_auth.session_token=')) {
      return pair;
    }
  }
  return '';
}

async function issueSecurityTokensForSession({ user, session, secure }) {
  const jwtToken = await issueAccessJwt({
    userId: user.id,
    email: user.email,
    sessionId: session.id,
    role: 'admin',
    secret: jwtSecret,
  });
  const csrfToken = mintCsrfToken(session.id, authSecret);

  const cookies = [
    buildCookie(JWT_COOKIE_NAME, jwtToken, {
      httpOnly: true,
      sameSite: 'Strict',
      secure,
      maxAge: JWT_TTL_SECONDS,
      path: '/',
    }),
    buildCookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      sameSite: 'Strict',
      secure,
      maxAge: SESSION_TTL_SECONDS,
      path: '/',
    }),
  ];

  return { jwtToken, csrfToken, cookies };
}

export async function verifyAdminRequest(req, res, { requireCsrf = false } = {}) {
  if (!authInstance) return { ok: false, status: 503, error: 'Auth service initializing' };

  if (requireCsrf && !verifySameOriginRequest(req)) {
    return { ok: false, status: 403, error: 'Cross-origin request rejected.' };
  }

  const cookies = parseCookies(req);
  let sessionRes = null;
  try {
    sessionRes = await authInstance.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
  } catch {
    sessionRes = null;
  }

  if (!sessionRes || !sessionRes.session || !sessionRes.user) {
    return { ok: false, status: 401, error: 'Authentication required. Please sign in at /studio/login.' };
  }

  const { session, user } = sessionRes;
  const secure = isRequestHttps(req);
  const rawJwt = cookies[JWT_COOKIE_NAME];
  let jwtPayload = null;

  if (rawJwt) {
    jwtPayload = await verifyAccessJwt(rawJwt, jwtSecret);
    if (jwtPayload && (jwtPayload.sid !== session.id || jwtPayload.sub !== user.id)) {
      return { ok: false, status: 401, error: 'Token/session binding mismatch.' };
    }
  }

  // Sliding short-lived JWT rotation whenever Better Auth session is verified live in DB
  if (!jwtPayload) {
    const minted = await issueSecurityTokensForSession({ user, session, secure });
    appendSetCookies(res, minted.cookies);
    jwtPayload = await verifyAccessJwt(minted.jwtToken, jwtSecret);
  }

  // Double-submit HMAC CSRF verification bound strictly to active DB session ID
  let csrfToken = cookies[CSRF_COOKIE_NAME] || '';
  if (!csrfToken || !verifyCsrfToken(csrfToken, session.id, authSecret)) {
    if (requireCsrf) {
      return { ok: false, status: 403, error: 'Missing or invalid CSRF token header (X-CSRF-Token).' };
    }
    csrfToken = mintCsrfToken(session.id, authSecret);
    appendSetCookies(res, [
      buildCookie(CSRF_COOKIE_NAME, csrfToken, {
        httpOnly: false,
        sameSite: 'Strict',
        secure,
        maxAge: SESSION_TTL_SECONDS,
        path: '/',
      }),
    ]);
  }

  if (requireCsrf) {
    const headerCsrf = String(req.headers['x-csrf-token'] || '');
    if (
      !headerCsrf ||
      !safeEqualStrings(headerCsrf, csrfToken) ||
      !verifyCsrfToken(headerCsrf, session.id, authSecret)
    ) {
      return { ok: false, status: 403, error: 'Invalid or missing X-CSRF-Token header.' };
    }
  }

  return {
    ok: true,
    user: { id: user.id, email: user.email, name: user.name },
    session,
    jwt: jwtPayload,
    csrfToken,
  };
}

export async function handleAuthRoutes(req, res, url, sendJson) {
  const pathname = url.pathname;
  const secure = isRequestHttps(req);

  // Public auth status check (never leaks admin email or sensitive metadata when logged out)
  if (req.method === 'GET' && pathname === '/api/auth/status') {
    const userCount = await countAuthUsers();
    const requiresSetupKey = Boolean(String(process.env.STUDIO_SETUP_KEY || '').trim());
    const authCtx = await verifyAdminRequest(req, res, { requireCsrf: false });
    if (!authCtx.ok) {
      sendJson(res, 200, {
        ok: true,
        authenticated: false,
        registrationOpen: userCount === 0,
        requiresSetupKey,
      });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      authenticated: true,
      registrationOpen: false,
      requiresSetupKey: false,
      provider: 'better-auth',
      user: { name: authCtx.user.name, email: authCtx.user.email },
      csrfToken: authCtx.csrfToken,
      jwtExpiresAt: authCtx.jwt?.exp ? new Date(authCtx.jwt.exp * 1000).toISOString() : null,
      sessionExpiresAt: authCtx.session.expiresAt,
    });
    return true;
  }

  // Server-side Studio page gate (called by Tier 1 Astro SSR /studio & /studio/login)
  if (req.method === 'GET' && pathname === '/api/auth/studio-check') {
    const authCtx = await verifyAdminRequest(req, res, { requireCsrf: false });
    const setCookies = res.getHeader('Set-Cookie');
    if (!authCtx.ok) {
      sendJson(res, 401, {
        authenticated: false,
        registrationOpen: (await countAuthUsers()) === 0,
      });
      return true;
    }
    sendJson(res, 200, {
      authenticated: true,
      user: { name: authCtx.user.name, email: authCtx.user.email },
      csrfToken: authCtx.csrfToken,
      rotatedCookies: Array.isArray(setCookies) ? setCookies : setCookies ? [String(setCookies)] : [],
    });
    return true;
  }

  // Hard lock on registration once administrator exists (+ optional setup key verification)
  if (pathname.startsWith('/api/auth/sign-up')) {
    const count = await countAuthUsers();
    if (count >= 1) {
      sendJson(res, 404, { error: 'Not found' });
      return true;
    }
    const setupKey = String(process.env.STUDIO_SETUP_KEY || '').trim();
    if (setupKey) {
      const provided = String(req.headers['x-setup-key'] || '').trim();
      if (!safeEqualStrings(provided, setupKey)) {
        sendJson(res, 403, { error: 'Invalid STUDIO_SETUP_KEY for initial owner setup.' });
        return true;
      }
    }
  }

  // Session login & initial owner setup: wrap Better Auth to attach HttpOnly JWT + HMAC CSRF
  if (
    req.method === 'POST' &&
    (pathname === '/api/auth/sign-in/email' || pathname === '/api/auth/sign-up/email')
  ) {
    if (!verifySameOriginRequest(req)) {
      sendJson(res, 403, { error: 'Cross-origin authentication attempt blocked.' });
      return true;
    }
    const body = await readJsonBodySafe(req);
    const webHeaders = fromNodeHeaders(req.headers);
    webHeaders.set('content-type', 'application/json');
    const targetUrl = `http://${req.headers.host || 'localhost:4321'}${pathname}`;
    const webReq = new Request(targetUrl, {
      method: 'POST',
      headers: webHeaders,
      body: JSON.stringify(body),
    });

    const baRes = await authInstance.handler(webReq);
    const setCookies = typeof baRes.headers.getSetCookie === 'function'
      ? baRes.headers.getSetCookie()
      : baRes.headers.get('set-cookie')
        ? [baRes.headers.get('set-cookie')]
        : [];
    const textBody = await baRes.text();
    let parsedJson = {};
    try { parsedJson = textBody ? JSON.parse(textBody) : {}; } catch {}

    if (baRes.ok) {
      const sessionPair = extractSessionCookiePair(setCookies);
      const sessionData = sessionPair
        ? await authInstance.api.getSession({
            headers: new Headers({ cookie: sessionPair }),
          })
        : null;

      let extraCookies = [];
      let csrfToken = '';
      if (sessionData?.session && sessionData?.user) {
        const tokens = await issueSecurityTokensForSession({
          user: sessionData.user,
          session: sessionData.session,
          secure,
        });
        extraCookies = tokens.cookies;
        csrfToken = tokens.csrfToken;
      }
      appendSetCookies(res, [...setCookies, ...extraCookies]);
      sendJson(res, baRes.status, {
        ok: true,
        user: parsedJson.user || sessionData?.user || null,
        csrfToken,
      });
      return true;
    }

    appendSetCookies(res, setCookies);
    sendJson(res, baRes.status, {
      error: parsedJson.message || parsedJson.error || 'Authentication failed.',
      code: parsedJson.code || 'AUTH_FAILED',
    });
    return true;
  }

  // Sign out cleanly + revoke DB session immediately + purge HttpOnly JWT & CSRF cookies
  if (req.method === 'POST' && pathname === '/api/auth/sign-out') {
    const authCtx = await verifyAdminRequest(req, res, { requireCsrf: false });
    if (authCtx.ok) {
      try {
        await revokeSessionById(authCtx.user.id, authCtx.session.id);
      } catch {}
      try {
        await authInstance.api.signOut({
          headers: fromNodeHeaders(req.headers),
        });
      } catch {}
    }
    appendSetCookies(res, [
      clearCookie('df_auth.session_token', { httpOnly: true, sameSite: 'Lax', secure }),
      clearCookie('df_auth.session_data', { httpOnly: true, sameSite: 'Lax', secure }),
      clearCookie(JWT_COOKIE_NAME, { httpOnly: true, sameSite: 'Strict', secure }),
      clearCookie(CSRF_COOKIE_NAME, { httpOnly: false, sameSite: 'Strict', secure }),
    ]);
    sendJson(res, 200, { ok: true, signedOut: true });
    return true;
  }

  // Session Management Endpoints (List / Revoke active DB sessions)
  if (req.method === 'GET' && pathname === '/api/auth/sessions') {
    const authCtx = await verifyAdminRequest(req, res, { requireCsrf: false });
    if (!authCtx.ok) {
      sendJson(res, authCtx.status, { error: authCtx.error });
      return true;
    }
    const rows = await listUserSessionsFromDb(authCtx.user.id);
    sendJson(res, 200, {
      ok: true,
      sessions: rows.map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress || 'unknown',
        userAgent: s.userAgent || 'Browser',
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        current: s.id === authCtx.session.id,
      })),
    });
    return true;
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/auth/sessions/')) {
    const authCtx = await verifyAdminRequest(req, res, { requireCsrf: true });
    if (!authCtx.ok) {
      sendJson(res, authCtx.status, { error: authCtx.error });
      return true;
    }
    const targetSessionId = decodeURIComponent(pathname.slice('/api/auth/sessions/'.length));
    if (!targetSessionId || targetSessionId === authCtx.session.id) {
      sendJson(res, 400, { error: 'Use Sign Out to terminate the current active session.' });
      return true;
    }
    const removed = await revokeSessionById(authCtx.user.id, targetSessionId);
    sendJson(res, removed ? 200 : 404, { ok: removed });
    return true;
  }

  // Delegate remaining standard Better Auth paths (e.g. /api/auth/ok, /api/auth/jwks)
  await nodeHandler(req, res);
  return true;
}
