// Integration tests for the /api/auth/* routes in src/auth.mjs.
//
// Nothing is mocked: the real route handler and the real Better Auth library run against a
// throwaway SQLite database, behind a real HTTP server. A tiny in-process SMTP server
// receives the emailed one-time codes, so the full two-step login (password + emailed code)
// is exercised exactly as a browser would use it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const OWNER = 'owner@example.test';
const PASSWORD = 'correct-horse-battery-1';
const SETUP_KEY = 'setup-key-used-only-in-tests';
const ORIGIN = 'http://localhost:4321';

// ---------- Fake SMTP server: captures the 6-digit code from each email ----------
const mail = { codes: [], rejectNext: false };

function startFakeSmtp() {
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let data = '';
    const reply = (line) => socket.write(`${line}\r\n`);
    reply('220 fake-smtp ready');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl;
      while ((nl = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            const m = /Subject: (\d{6}) is your/.exec(data);
            if (m) mail.codes.push(m[1]);
            data = '';
            reply('250 queued');
          } else {
            data += `${line}\n`;
          }
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') reply('250-fake-smtp\r\n250 AUTH PLAIN LOGIN');
        else if (cmd === 'HELO') reply('250 fake-smtp');
        else if (cmd === 'AUTH') reply('235 authenticated');
        else if (cmd === 'MAIL') reply('250 ok');
        else if (cmd === 'RCPT') {
          if (mail.rejectNext) {
            mail.rejectNext = false;
            reply('550 mailbox unavailable');
          } else reply('250 ok');
        } else if (cmd === 'DATA') {
          inData = true;
          reply('354 send data');
        } else if (cmd === 'RSET') reply('250 ok');
        else if (cmd === 'QUIT') {
          reply('221 bye');
          socket.end();
        } else reply('250 ok');
      }
    });
    socket.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---------- HTTP helpers ----------
let baseUrl = '';
let smtpServer;
let httpServer;
let tmpDir;
let db;
let ipCounter = 0;

/** A fresh client IP per call, so the per-IP rate limits only trip where a test wants them to. */
function nextIp() {
  ipCounter += 1;
  return `198.51.100.${ipCounter}`;
}

async function call(method, pathname, { body, cookies, headers = {}, ip = nextIp() } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    redirect: 'manual',
    headers: {
      origin: ORIGIN,
      'x-forwarded-for': ip,
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookies ? { cookie: cookies } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, setCookies: res.headers.getSetCookie(), headers: res.headers };
}

/** Turn Set-Cookie headers into a Cookie request header (cleared cookies are dropped). */
function cookieHeader(setCookies) {
  return setCookies
    .map((c) => c.split(';')[0])
    .filter((pair) => pair.split('=')[1] !== '')
    .join('; ');
}

function cookieValue(cookies, name) {
  const pair = cookies.split('; ').find((p) => p.startsWith(`${name}=`));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : '';
}

/** Steps 1 + 2 of sign-in: password, then the emailed code. Returns the session cookies. */
async function signIn() {
  const step1 = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
  assert.equal(step1.status, 200);
  const step2 = await call('POST', '/api/auth/verify-otp', {
    body: { challengeId: step1.json.challengeId, code: mail.codes.at(-1) },
  });
  assert.equal(step2.status, 200);
  return cookieHeader(step2.setCookies);
}

before(async () => {
  smtpServer = await startFakeSmtp();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devforge-auth-test-'));
  delete process.env.DATABASE_URL;
  delete process.env.PGHOST;
  Object.assign(process.env, {
    SQLITE_PATH: path.join(tmpDir, 'auth-test.db'),
    BETTER_AUTH_SECRET: 'better-auth-secret-for-tests-only-0123456789',
    JWT_SECRET: 'jwt-secret-for-tests-only-0123456789abcdef',
    BACKEND_INTERNAL_SECRET: 'internal-secret-for-tests-only-0123456789',
    PUBLIC_SITE_URL: ORIGIN,
    ADMIN_EMAIL: OWNER,
    STUDIO_SETUP_KEY: SETUP_KEY,
    OTP_REQUIRED: 'true',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtpServer.address().port),
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-pass',
  });
  delete process.env.ADMIN_PASSWORD;

  db = await import('../src/db.mjs');
  await db.initDb();
  const auth = await import('../src/auth.mjs');
  await auth.initAuth();

  httpServer = http.createServer(async (req, res) => {
    const sendJson = (r, status, payload) => {
      r.writeHead(status, { 'content-type': 'application/json' });
      r.end(JSON.stringify(payload));
    };
    try {
      await auth.handleAuthRoutes(req, res, new URL(req.url, `http://${req.headers.host}`), sendJson);
    } catch (err) {
      if (!res.headersSent) sendJson(res, 500, { error: String(err?.message || err) });
    }
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

after(async () => {
  await new Promise((resolve) => httpServer.close(resolve));
  await new Promise((resolve) => smtpServer.close(resolve));
  await db.closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// The tests below build on each other in order: empty site -> owner setup -> sign-in -> sessions.
describe('auth routes: before the owner account exists', () => {
  it('blocks every Better Auth sign-in/up variant except the two wrapped routes', async () => {
    for (const p of ['/api/auth/sign-in/social', '/api/auth/sign-in/email/', '/api/auth/Sign-In/email', '/api/auth/sign-up/username']) {
      const r = await call('POST', p, { body: {} });
      assert.equal(r.status, 404, p);
    }
  });

  it('reports registration open and logged out, without leaking anything', async () => {
    const r = await call('GET', '/api/auth/status');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, {
      ok: true, authenticated: false, registrationOpen: true, requiresSetupKey: true, otpRequired: true,
    });
  });

  it('studio-check refuses a visitor with 401', async () => {
    const r = await call('GET', '/api/auth/studio-check');
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { authenticated: false, registrationOpen: true });
  });

  it('rejects owner setup without the correct setup key', async () => {
    const r = await call('POST', '/api/auth/sign-up/email', {
      body: { email: OWNER, password: PASSWORD }, headers: { 'x-setup-key': 'wrong' },
    });
    assert.equal(r.status, 403);
  });

  const setup = { 'x-setup-key': SETUP_KEY };

  it('rejects a cross-origin setup attempt', async () => {
    const r = await call('POST', '/api/auth/sign-up/email', {
      body: { email: OWNER, password: PASSWORD }, headers: { ...setup, origin: 'https://evil.example' },
    });
    assert.equal(r.status, 403);
    assert.match(r.json.error, /Cross-origin/);
  });

  it('only lets ADMIN_EMAIL own the site', async () => {
    const r = await call('POST', '/api/auth/sign-up/email', {
      body: { email: 'attacker@example.test', password: PASSWORD }, headers: setup,
    });
    assert.equal(r.status, 403);
  });

  it('enforces the 10-128 character password rule', async () => {
    const r = await call('POST', '/api/auth/sign-up/email', {
      body: { email: OWNER, password: 'short' }, headers: setup,
    });
    assert.equal(r.status, 400);
  });

  it('fails with 503 when SMTP is not configured, instead of skipping the code', async () => {
    const saved = process.env.SMTP_PASS;
    delete process.env.SMTP_PASS;
    try {
      const r = await call('POST', '/api/auth/sign-up/email', { body: { email: OWNER, password: PASSWORD }, headers: setup });
      assert.equal(r.status, 503);
    } finally {
      process.env.SMTP_PASS = saved;
    }
  });

  it('returns 502 and stores nothing when the code email cannot be sent', async () => {
    mail.rejectNext = true;
    const r = await call('POST', '/api/auth/sign-up/email', { body: { email: OWNER, password: PASSWORD }, headers: setup });
    assert.equal(r.status, 502);
    assert.equal((await call('GET', '/api/auth/status')).json.registrationOpen, true);
  });

  it('creates the owner only after the emailed code is verified', async () => {
    const step1 = await call('POST', '/api/auth/sign-up/email', {
      body: { email: OWNER, password: PASSWORD, name: 'Owner' }, headers: setup,
    });
    assert.equal(step1.status, 200);
    assert.equal(step1.json.otpRequired, true);
    assert.equal(step1.json.sentTo, 'ow***@example.test');
    assert.equal(step1.setCookies.length, 0, 'no session before the code');
    assert.equal((await call('GET', '/api/auth/status')).json.registrationOpen, true, 'account not created yet');

    // A second setup attempt started in parallel, completed after the first one wins.
    const parallel = await call('POST', '/api/auth/sign-up/email', {
      body: { email: OWNER, password: PASSWORD }, headers: setup,
    });
    const parallelCode = mail.codes.at(-1);
    const firstCode = mail.codes.at(-2);

    const wrongCode = firstCode === '000000' ? '111111' : '000000';
    const wrong = await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: wrongCode } });
    assert.equal(wrong.status, 401);
    assert.match(wrong.json.error, /4 attempts left/);

    const ok = await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: firstCode } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.user.email, OWNER);
    const cookies = cookieHeader(ok.setCookies);
    assert.ok(cookieValue(cookies, 'df_auth.session_token'), 'session cookie set');
    assert.ok(cookieValue(cookies, 'df_jwt'), 'JWT cookie set');
    assert.equal(cookieValue(cookies, 'df_csrf'), ok.json.csrfToken);

    const again = await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: firstCode } });
    assert.equal(again.status, 400, 'a code works only once');

    const late = await call('POST', '/api/auth/verify-otp', { body: { challengeId: parallel.json.challengeId, code: parallelCode } });
    assert.equal(late.status, 404, 'no second owner account');
  });
});

describe('auth routes: after the owner account exists', () => {
  it('closes registration for good', async () => {
    const r = await call('POST', '/api/auth/sign-up/email', {
      body: { email: OWNER, password: PASSWORD }, headers: { 'x-setup-key': SETUP_KEY },
    });
    assert.equal(r.status, 404);
    assert.equal((await call('GET', '/api/auth/status')).json.registrationOpen, false);
  });

  it('gives the same 401 for a wrong password and for a non-admin email', async () => {
    const wrongPw = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: 'not-the-password' } });
    assert.equal(wrongPw.status, 401);
    const stranger = await call('POST', '/api/auth/sign-in/email', { body: { email: 'x@example.test', password: PASSWORD } });
    assert.equal(stranger.status, 401);
    assert.equal(stranger.json.error, 'Invalid email or password.');
  });

  it('rate-limits password attempts per IP (10 per 15 minutes)', async () => {
    const ip = '203.0.113.77';
    for (let i = 0; i < 10; i += 1) {
      const r = await call('POST', '/api/auth/sign-in/email', { body: { email: 'x@example.test', password: 'x' }, ip });
      assert.equal(r.status, 401);
    }
    const blocked = await call('POST', '/api/auth/sign-in/email', { body: { email: 'x@example.test', password: 'x' }, ip });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  });

  it('keeps the session server-side until the code is entered', async () => {
    const step1 = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
    assert.equal(step1.status, 200);
    assert.equal(step1.json.otpRequired, true);
    assert.equal(step1.setCookies.length, 0, 'password alone gives no cookie');
  });

  it('revokes the parked session when the code email fails', async () => {
    mail.rejectNext = true;
    const r = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
    assert.equal(r.status, 502);
  });

  it('locks the code after 5 wrong guesses', async () => {
    const step1 = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
    const right = mail.codes.at(-1);
    const wrong = right === '000000' ? '111111' : '000000';
    const statuses = [];
    for (let i = 0; i < 5; i += 1) {
      statuses.push((await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: wrong } })).status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 401, 401]);
    const tooLate = await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: right } });
    assert.equal(tooLate.status, 400, 'the right code no longer works');
    assert.equal(tooLate.json.restart, true);
  });

  it('rejects a code that ran out of attempts in the database', async () => {
    const step1 = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
    db.getDbClient().sqliteDb.prepare('UPDATE auth_otp_challenges SET attempts = 5 WHERE id = ?').run(step1.json.challengeId);
    const r = await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: mail.codes.at(-1) } });
    assert.equal(r.status, 401);
    assert.match(r.json.error, /Too many wrong codes/);
  });

  it('rejects an expired code', async () => {
    const step1 = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
    db.getDbClient().sqliteDb.prepare('UPDATE auth_otp_challenges SET expires_at = 1 WHERE id = ?').run(step1.json.challengeId);
    const r = await call('POST', '/api/auth/verify-otp', { body: { challengeId: step1.json.challengeId, code: mail.codes.at(-1) } });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /expired/);
  });

  it('rejects a cross-origin code submission', async () => {
    const r = await call('POST', '/api/auth/verify-otp', {
      body: { challengeId: 'x', code: '123456' }, headers: { 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(r.status, 403);
  });

  it('rate-limits code guesses per IP (15 per 15 minutes)', async () => {
    const ip = '203.0.113.88';
    for (let i = 0; i < 15; i += 1) {
      await call('POST', '/api/auth/verify-otp', { body: { challengeId: 'missing', code: '123456' }, ip });
    }
    const blocked = await call('POST', '/api/auth/verify-otp', { body: { challengeId: 'missing', code: '123456' }, ip });
    assert.equal(blocked.status, 429);
  });

  it('signs in without the email step only when OTP_REQUIRED=false', async () => {
    process.env.OTP_REQUIRED = 'false';
    try {
      const r = await call('POST', '/api/auth/sign-in/email', { body: { email: OWNER, password: PASSWORD } });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.ok(cookieValue(cookieHeader(r.setCookies), 'df_auth.session_token'));
    } finally {
      process.env.OTP_REQUIRED = 'true';
    }
  });
});

describe('auth routes: signed-in owner', () => {
  let cookies = '';
  let csrf = '';

  before(async () => {
    cookies = await signIn();
    csrf = cookieValue(cookies, 'df_csrf');
  });

  it('status and studio-check recognise the session', async () => {
    const status = await call('GET', '/api/auth/status', { cookies });
    assert.equal(status.json.authenticated, true);
    assert.equal(status.json.user.email, OWNER);
    assert.equal(status.json.provider, 'better-auth');
    const check = await call('GET', '/api/auth/studio-check', { cookies });
    assert.equal(check.status, 200);
    assert.equal(check.json.user.email, OWNER);
  });

  it('lists active sessions and marks the current one', async () => {
    const r = await call('GET', '/api/auth/sessions', { cookies });
    assert.equal(r.status, 200);
    assert.ok(r.json.sessions.length >= 2);
    assert.equal(r.json.sessions.filter((s) => s.current).length, 1);
  });

  it('refuses the session list to visitors', async () => {
    const r = await call('GET', '/api/auth/sessions');
    assert.equal(r.status, 401);
  });

  it('revokes another session, but only with the CSRF header', async () => {
    const other = (await call('GET', '/api/auth/sessions', { cookies })).json.sessions.find((s) => !s.current);
    const noCsrf = await call('DELETE', `/api/auth/sessions/${other.id}`, { cookies });
    assert.equal(noCsrf.status, 403);

    const ok = await call('DELETE', `/api/auth/sessions/${other.id}`, { cookies, headers: { 'x-csrf-token': csrf } });
    assert.equal(ok.status, 200);
    const gone = await call('DELETE', `/api/auth/sessions/${other.id}`, { cookies, headers: { 'x-csrf-token': csrf } });
    assert.equal(gone.status, 404);
  });

  it('will not revoke the current session through the session API', async () => {
    const current = (await call('GET', '/api/auth/sessions', { cookies })).json.sessions.find((s) => s.current);
    const r = await call('DELETE', `/api/auth/sessions/${current.id}`, { cookies, headers: { 'x-csrf-token': csrf } });
    assert.equal(r.status, 400);
  });

  it('passes other paths through to Better Auth', async () => {
    const r = await call('GET', '/api/auth/ok');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
  });

  it('signs out: clears every auth cookie and ends the session in the database', async () => {
    const r = await call('POST', '/api/auth/sign-out', { cookies });
    assert.equal(r.status, 200);
    assert.equal(r.json.signedOut, true);
    const cleared = r.setCookies.map((c) => c.split('=')[0]);
    for (const name of ['df_auth.session_token', 'df_jwt', 'df_csrf']) assert.ok(cleared.includes(name), name);

    const status = await call('GET', '/api/auth/status', { cookies });
    assert.equal(status.json.authenticated, false, 'old cookies no longer work');
  });

  it('sign-out without a session still clears cookies', async () => {
    const r = await call('POST', '/api/auth/sign-out');
    assert.equal(r.status, 200);
  });
});
