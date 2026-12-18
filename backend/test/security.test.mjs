import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { describe, it } from 'node:test';
import {
  applySecurityHeaders,
  assertSafeExternalUrl,
  assertValidSlug,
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
  sanitizeObjectKeys,
  verifyAccessJwt,
  verifyCsrfToken,
  verifySameOriginRequest,
} from '../src/security.mjs';

const SECRET = 'unit-test-secret-not-used-anywhere-else-0123456789';

describe('SSRF guard: assertSafeExternalUrl', () => {
  const blocked = [
    ['IPv4 cloud metadata service', 'http://169.254.169.254/latest/meta-data/'],
    ['GCP metadata host name', 'http://metadata.google.internal/computeMetadata/v1/'],
    ['any *.internal host', 'http://db.internal/'],
    ['private 10.x (our VPC)', 'http://10.20.1.71:8080/'],
    ['private 172.16-31.x', 'http://172.20.0.5/'],
    ['private 192.168.x', 'http://192.168.1.1/'],
    ['carrier-grade NAT', 'http://100.64.0.1/'],
    ['unspecified 0.0.0.0', 'http://0.0.0.0/'],
    ['multicast', 'http://224.0.0.1/'],
    ['IPv6 loopback in brackets', 'http://[::1]:4322/'],
    ['IPv6 unspecified', 'http://[::]/'],
    ['IPv4-mapped metadata IP', 'http://[::ffff:169.254.169.254]/'],
    ['IPv4-mapped loopback', 'http://[::ffff:127.0.0.1]/'],
    ['IPv4-compatible loopback', 'http://[::127.0.0.1]/'],
    ['IPv6 unique-local (AWS IMDS v6)', 'http://[fd00:ec2::254]/'],
    ['IPv6 link-local', 'http://[fe80::1]/'],
    ['localhost', 'http://localhost:4322/api'],
    ['localhost with trailing dot', 'http://localhost./'],
    ['*.localhost', 'http://admin.localhost/'],
    ['embedded credentials', 'https://user:pass@example.com/'],
    ['file scheme', 'file:///etc/passwd'],
    ['gopher scheme', 'gopher://example.com/'],
    ['not a URL', 'not a url'],
    ['empty', ''],
  ];
  for (const [name, url] of blocked) {
    it(`blocks ${name}`, () => {
      assert.throws(() => assertSafeExternalUrl(url));
    });
  }

  for (const url of ['https://example.com/feed.xml', 'http://8.8.8.8/', 'https://[2606:4700::1111]/']) {
    it(`allows public target ${url}`, () => {
      assert.equal(assertSafeExternalUrl(url), new URL(url).toString());
    });
  }

  it('allows localhost only when explicitly enabled', () => {
    assert.equal(assertSafeExternalUrl('http://localhost:5678/hook', { allowLocalhost: true }), 'http://localhost:5678/hook');
  });
});

describe('client IP and rate limiting', () => {
  it('uses the X-Forwarded-For entry appended by our own proxy, not the forgeable first one', () => {
    assert.equal(getClientIp({ headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' } }), '203.0.113.9');
  });
  it('falls back to the socket address, then "unknown"', () => {
    assert.equal(getClientIp({ headers: {}, socket: { remoteAddress: '10.0.0.7' } }), '10.0.0.7');
    assert.equal(getClientIp({ headers: {} }), 'unknown');
  });
  it('allows maxHits requests in the window, then rejects with Retry-After', () => {
    const key = `ip-${Math.random()}`;
    for (let i = 0; i < 3; i++) assert.equal(checkSlidingRateLimit('test', key, 3, 60_000).allowed, true);
    const denied = checkSlidingRateLimit('test', key, 3, 60_000);
    assert.equal(denied.allowed, false);
    assert.ok(denied.retryAfterSec >= 1);
    assert.equal(checkSlidingRateLimit('test', `${key}-other`, 3, 60_000).remaining, 2);
  });
});

describe('JWT access tokens', () => {
  it('round-trips a token signed with the right secret', async () => {
    const token = await issueAccessJwt({ userId: 7, email: 'a@b.co', sessionId: 's1', secret: SECRET });
    const payload = await verifyAccessJwt(token, SECRET);
    assert.equal(payload.sub, '7');
    assert.equal(payload.sid, 's1');
    assert.equal(payload.role, 'admin');
  });
  it('rejects a token signed with another secret, a tampered token and junk', async () => {
    const token = await issueAccessJwt({ userId: 7, sessionId: 's1', secret: SECRET });
    assert.equal(await verifyAccessJwt(token, `${SECRET}x`), null);
    assert.equal(await verifyAccessJwt(`${token.slice(0, -2)}xx`, SECRET), null);
    assert.equal(await verifyAccessJwt('a.b.c', SECRET), null);
    assert.equal(await verifyAccessJwt('', SECRET), null);
    assert.equal(await verifyAccessJwt(token, ''), null);
  });
  it('rejects the "none" algorithm', async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const forged = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '1', sid: 's', iss: 'devforge-auth', aud: 'devforge-api' })}.`;
    assert.equal(await verifyAccessJwt(forged, SECRET), null);
  });
});

describe('CSRF tokens', () => {
  it('accepts a token for the session it was minted for', () => {
    const token = mintCsrfToken('session-1', SECRET);
    assert.equal(verifyCsrfToken(token, 'session-1', SECRET), true);
  });
  it('rejects it for another session, another secret or a malformed value', () => {
    const token = mintCsrfToken('session-1', SECRET);
    assert.equal(verifyCsrfToken(token, 'session-2', SECRET), false);
    assert.equal(verifyCsrfToken(token, 'session-1', 'other'), false);
    assert.equal(verifyCsrfToken('no-dot', 'session-1', SECRET), false);
    assert.equal(verifyCsrfToken('.sig', 'session-1', SECRET), false);
    assert.equal(verifyCsrfToken('', 'session-1', SECRET), false);
  });
  it('compares secrets in constant time and never matches empty values', () => {
    assert.equal(safeEqualStrings('abc', 'abc'), true);
    assert.equal(safeEqualStrings('abc', 'abd'), false);
    assert.equal(safeEqualStrings('abc', 'abcd'), false);
    assert.equal(safeEqualStrings('', ''), false);
  });
});

describe('cookies', () => {
  it('builds hardened cookies', () => {
    assert.equal(
      buildCookie('df_jwt', 'a b', { maxAge: 900.7, httpOnly: true, secure: true }),
      'df_jwt=a%20b; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Strict'
    );
    assert.equal(clearCookie('df_jwt', { httpOnly: true }), 'df_jwt=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');
  });
  it('parses a Cookie header and tolerates bad encoding', () => {
    assert.deepEqual(parseCookies({ headers: { cookie: 'a=1; b=x%20y; bad=%E0%A4%A; =skip; noeq' } }), {
      a: '1',
      b: 'x y',
      bad: '%E0%A4%A',
    });
    assert.deepEqual(parseCookies({ headers: {} }), {});
  });
  it('detects HTTPS from the proxy header', () => {
    assert.equal(isRequestHttps({ headers: { 'x-forwarded-proto': 'https' } }), true);
  });
});

describe('request hygiene', () => {
  it('strips prototype-pollution keys at every depth', () => {
    const dirty = JSON.parse('{"a":1,"__proto__":{"x":1},"nested":[{"constructor":{"y":1},"ok":true}],"prototype":2}');
    const clean = sanitizeObjectKeys(dirty);
    assert.deepEqual(clean, { a: 1, nested: [{ ok: true }] });
    assert.equal({}.x, undefined);
  });
  it('reads and sanitises a JSON body', async () => {
    const body = await readJsonBodySafe(Readable.from([Buffer.from('{"title":"Hi","__proto__":{"admin":true}}')]));
    assert.deepEqual(body, { title: 'Hi' });
    assert.deepEqual(await readJsonBodySafe(Readable.from([])), {});
  });
  it('refuses bodies over 1.5 MB', async () => {
    await assert.rejects(readJsonBodySafe(Readable.from([Buffer.alloc(1_600_000, 'a')])), /1\.5 MB/);
  });
  it('validates slugs', () => {
    assert.equal(assertValidSlug('  Unity-6-Upgrade '), 'unity-6-upgrade');
    for (const bad of ['', '../etc/passwd', 'a--b', '-a', 'a b', 'x'.repeat(121)]) {
      assert.throws(() => assertValidSlug(bad));
    }
  });
  it('accepts same-origin requests and rejects cross-site ones', () => {
    assert.equal(verifySameOriginRequest({ headers: { host: 'blog.test:4321', origin: 'http://blog.test:4321' } }), true);
    assert.equal(verifySameOriginRequest({ headers: { host: 'blog.test', origin: 'https://evil.example' } }), false);
    assert.equal(verifySameOriginRequest({ headers: { 'sec-fetch-site': 'cross-site' } }), false);
    assert.equal(verifySameOriginRequest({ headers: { host: 'blog.test', origin: 'not a url' } }), false);
    assert.equal(verifySameOriginRequest({ headers: {} }), true);
  });
  it('sets baseline security headers', () => {
    const headers = {};
    applySecurityHeaders({ setHeader: (k, v) => { headers[k] = v; } });
    assert.equal(headers['X-Frame-Options'], 'DENY');
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  });
});
