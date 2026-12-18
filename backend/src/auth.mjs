import { trimTrailingSlashes } from './text-scan.mjs';
import crypto from 'node:crypto';
import { APIError, betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { jwt } from 'better-auth/plugins';
import {
  countAuthUsers,
  createOtpChallenge,
  deleteOtpChallenge,
  getDbClient,
  getOtpChallenge,
  consumeOtpAttempt,
  listExpiredOtpChallenges,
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
  checkSlidingRateLimit,
  clearCookie,
  getClientIp,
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
import {
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MS,
  generateOtpCode,
  getAllowedAdminEmail,
  hashOtpCode,
  isOtpRequired,
  isSmtpConfigured,
  maskEmail,
  sendOtpEmail,
} from './otp.mjs';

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
          before: async (user) => {
            const allowed = getAllowedAdminEmail();
            if (allowed && String(user?.email || '').toLowerCase() !== allowed) {
              throw new APIError('FORBIDDEN', { message: 'This email is not allowed to own this site.' });
            }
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

/** A header value that may be missing, a string, or an array, as an array of strings. */
function toHeaderList(value) {
  if (Array.isArray(value)) return value;
  return value ? [String(value)] : [];
}

function readSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function appendSetCookies(res, newCookies) {
  const existing = res.getHeader('Set-Cookie');
  const base = toHeaderList(existing);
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

// ---------- Better Auth wrapper + OTP helpers ----------
async function runBetterAuthEmail(req, pathname, body) {
  const webHeaders = fromNodeHeaders(req.headers);
  webHeaders.set('content-type', 'application/json');
  webHeaders.delete('content-length');
  const targetUrl = `http://${req.headers.host || 'localhost:4321'}${pathname}`;
  const baRes = await authInstance.handler(new Request(targetUrl, {
    method: 'POST',
    headers: webHeaders,
    body: JSON.stringify(body),
  }));
  const setCookies = readSetCookies(baRes.headers);
  const textBody = await baRes.text();
  let json = {};
  try { json = textBody ? JSON.parse(textBody) : {}; } catch {}
  return { ok: baRes.ok, status: baRes.status, setCookies, json };
}

// Hand the browser the Better Auth session + our JWT/CSRF cookies.
async function finishLogin(res, r, secure, sendJson) {
  if (!r.ok) {
    sendJson(res, r.status, {
      error: r.json.message || r.json.error || 'Authentication failed.',
      code: r.json.code || 'AUTH_FAILED',
    });
    return;
  }
  const sessionPair = extractSessionCookiePair(r.setCookies);
  const sessionData = sessionPair
    ? await authInstance.api.getSession({ headers: new Headers({ cookie: sessionPair }) })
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
  appendSetCookies(res, [...r.setCookies, ...extraCookies]);
  sendJson(res, r.status, {
    ok: true,
    user: sessionData?.user ? { name: sessionData.user.name, email: sessionData.user.email } : null,
    csrfToken,
  });
}

// Remove expired challenges, revoking the parked sessions of abandoned sign-ins.
async function purgeExpiredOtpChallenges() {
  for (const row of await listExpiredOtpChallenges()) {
    if (row.kind === 'sign-in') {
      const p = decryptPayload(row.payload);
      if (p?.sessionId) await revokeSessionById(p.userId, p.sessionId).catch(() => {});
    }
    await deleteOtpChallenge(row.id);
  }
}

async function startOtpChallenge(res, sendJson, { kind, email, payload }) {
  await purgeExpiredOtpChallenges().catch(() => {});
  const id = crypto.randomBytes(24).toString('base64url');
  const code = generateOtpCode();
  await createOtpChallenge({
    id,
    kind,
    email,
    codeHash: hashOtpCode(id, code, authSecret),
    payload,
    expiresAt: Date.now() + OTP_TTL_MS,
  });
  try {
    await sendOtpEmail(email, code, kind);
  } catch (err) {
    await deleteOtpChallenge(id);
    console.error(`[auth] failed to send OTP email: ${err?.message || err}`);
    sendJson(res, 502, { error: 'Could not send the verification email. Check the SMTP settings.' });
    return false;
  }
  sendJson(res, 200, { ok: true, otpRequired: true, challengeId: id, sentTo: maskEmail(email) });
  return true;
}

// AES-256-GCM so pending passwords / session tokens are never stored in plain text.
function payloadKey() {
  return crypto.createHash('sha256').update(`otp-payload:${authSecret}`).digest();
}

function encryptPayload(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', payloadKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

function decryptPayload(str) {
  try {
    const [iv, tag, enc] = String(str).split('.').map((p) => Buffer.from(p, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', payloadKey(), iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8'));
  } catch {
    return null;
  }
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
  const pathname = trimTrailingSlashes(url.pathname);
  // Only the exact wrapped sign-in/sign-up routes may create sessions; block every other
  // Better Auth sign-in/up variant (trailing slashes, case tricks, other providers).
  const lowerPath = url.pathname.toLowerCase();
  if (
    /^\/api\/auth\/sign-(in|up)/.test(lowerPath) &&
    url.pathname !== '/api/auth/sign-in/email' &&
    url.pathname !== '/api/auth/sign-up/email'
  ) {
    sendJson(res, 404, { error: 'Not found' });
    return true;
  }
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
        otpRequired: isOtpRequired(),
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
      rotatedCookies: toHeaderList(setCookies),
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

  // Session login & initial owner setup.
  // Step 1 (POST sign-in/sign-up): only ADMIN_EMAIL is accepted. Sign-in checks the password;
  // sign-up only validates input. Neither hands the browser a session: an emailed 6-digit code
  // is required first (POST /api/auth/verify-otp). The owner account is created only after the
  // code is verified, so nobody can pre-register the admin email with their own password.
  if (
    req.method === 'POST' &&
    (pathname === '/api/auth/sign-in/email' || pathname === '/api/auth/sign-up/email')
  ) {
    if (!verifySameOriginRequest(req)) {
      sendJson(res, 403, { error: 'Cross-origin authentication attempt blocked.' });
      return true;
    }
    const isSignUp = pathname === '/api/auth/sign-up/email';
    const ip = getClientIp(req);
    const limit = checkSlidingRateLimit('auth-step1', ip, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
      return true;
    }

    const body = await readJsonBodySafe(req);
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const allowedEmail = getAllowedAdminEmail();
    if (allowedEmail && email !== allowedEmail) {
      console.warn(`[auth] rejected ${isSignUp ? 'sign-up' : 'sign-in'} for non-admin email from ${ip}`);
      sendJson(res, isSignUp ? 403 : 401, {
        error: isSignUp ? 'This email is not allowed to own this site.' : 'Invalid email or password.',
      });
      return true;
    }

    const otpOn = isOtpRequired();
    if (otpOn && !isSmtpConfigured()) {
      sendJson(res, 503, { error: 'Email verification is not configured on the server (SMTP_USER / SMTP_PASS).' });
      return true;
    }

    if (isSignUp) {
      const name = String(body?.name || 'Site Admin').trim().slice(0, 80) || 'Site Admin';
      if (password.length < 10 || password.length > 128) {
        sendJson(res, 400, { error: 'Password must be 10 to 128 characters.' });
        return true;
      }
      if (!otpOn) {
        const r = await runBetterAuthEmail(req, '/api/auth/sign-up/email', { name, email, password });
        await finishLogin(res, r, isRequestHttps(req), sendJson);
        return true;
      }
      const payload = encryptPayload({ name, email, password });
      await startOtpChallenge(res, sendJson, { kind: 'sign-up', email, payload });
      return true;
    }

    const r = await runBetterAuthEmail(req, '/api/auth/sign-in/email', { email, password });
    if (!r.ok || !otpOn) {
      await finishLogin(res, r, isRequestHttps(req), sendJson);
      return true;
    }
    // Password is correct, but keep the new session server-side until the code is verified.
    const pair = extractSessionCookiePair(r.setCookies);
    const sessionData = pair
      ? await authInstance.api.getSession({ headers: new Headers({ cookie: pair }) })
      : null;
    if (!sessionData?.session) {
      sendJson(res, 500, { error: 'Could not start session.' });
      return true;
    }
    const payload = encryptPayload({
      setCookies: r.setCookies,
      userId: sessionData.user.id,
      sessionId: sessionData.session.id,
    });
    const started = await startOtpChallenge(res, sendJson, { kind: 'sign-in', email, payload });
    if (!started) await revokeSessionById(sessionData.user.id, sessionData.session.id).catch(() => {});
    return true;
  }

  // Step 2: verify the emailed code, then create the account (setup) or release the session (sign-in).
  if (req.method === 'POST' && pathname === '/api/auth/verify-otp') {
    if (!verifySameOriginRequest(req)) {
      sendJson(res, 403, { error: 'Cross-origin request blocked.' });
      return true;
    }
    const ip = getClientIp(req);
    const limit = checkSlidingRateLimit('auth-otp', ip, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
      return true;
    }
    const body = await readJsonBodySafe(req);
    const challengeId = String(body?.challengeId || '').trim();
    const code = String(body?.code || '').replace(/\s+/g, '');
    const challenge = challengeId ? await getOtpChallenge(challengeId) : null;
    if (!challenge) {
      sendJson(res, 400, { error: 'Code expired or invalid. Start again.', restart: true });
      return true;
    }
    const dropChallenge = async () => {
      await deleteOtpChallenge(challenge.id);
      if (challenge.kind === 'sign-in') {
        const p = decryptPayload(challenge.payload);
        if (p?.sessionId) await revokeSessionById(p.userId, p.sessionId).catch(() => {});
      }
    };
    if (challenge.expires_at < Date.now()) {
      await dropChallenge();
      sendJson(res, 400, { error: 'Code expired. Start again.', restart: true });
      return true;
    }
    // Every guess (right or wrong) atomically uses up one of the attempts first.
    if (!(await consumeOtpAttempt(challenge.id, OTP_MAX_ATTEMPTS))) {
      await dropChallenge();
      sendJson(res, 401, { error: 'Too many wrong codes. Start again.', restart: true });
      return true;
    }
    const expected = hashOtpCode(challenge.id, code, authSecret);
    if (!/^\d{6}$/.test(code) || !safeEqualStrings(expected, challenge.code_hash)) {
      const left = OTP_MAX_ATTEMPTS - (challenge.attempts + 1);
      if (left <= 0) {
        await dropChallenge();
        console.warn(`[auth] OTP locked after ${OTP_MAX_ATTEMPTS} wrong codes from ${ip}`);
        sendJson(res, 401, { error: 'Too many wrong codes. Start again.', restart: true });
        return true;
      }
      sendJson(res, 401, { error: `Wrong code. ${left} attempt${left === 1 ? '' : 's'} left.` });
      return true;
    }

    // Single use: only the request that deletes the row may continue.
    if (!(await deleteOtpChallenge(challenge.id))) {
      sendJson(res, 400, { error: 'Code already used. Start again.', restart: true });
      return true;
    }
    const p = decryptPayload(challenge.payload);
    if (!p) {
      sendJson(res, 400, { error: 'Verification data invalid. Start again.', restart: true });
      return true;
    }
    const secure = isRequestHttps(req);
    if (challenge.kind === 'sign-up') {
      if ((await countAuthUsers()) >= 1) {
        sendJson(res, 404, { error: 'Not found' });
        return true;
      }
      const r = await runBetterAuthEmail(req, '/api/auth/sign-up/email', {
        name: p.name, email: p.email, password: p.password,
      });
      await finishLogin(res, r, secure, sendJson);
      return true;
    }
    await finishLogin(res, { ok: true, status: 200, setCookies: p.setCookies, json: {} }, secure, sendJson);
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
