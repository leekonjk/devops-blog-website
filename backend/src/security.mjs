import crypto from 'node:crypto';
import net from 'node:net';
import { SignJWT, jwtVerify } from 'jose';

export const JWT_COOKIE_NAME = 'df_jwt';
export const CSRF_COOKIE_NAME = 'df_csrf';
export const JWT_TTL_SECONDS = 15 * 60; // 15-minute rolling JWT assertion
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7-day DB session window
const MAX_JSON_BODY_BYTES = 1_500_000;

const rateBuckets = new Map();

export function safeEqualStrings(a, b) {
  const s1 = Buffer.from(String(a || ''), 'utf8');
  const s2 = Buffer.from(String(b || ''), 'utf8');
  if (s1.length === 0 || s1.length !== s2.length) return false;
  return crypto.timingSafeEqual(s1, s2);
}

export function isRequestHttps(req) {
  const xfProto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  if (xfProto.includes('https')) return true;
  const siteUrl = String(process.env.SITE_URL || process.env.PUBLIC_SITE_URL || '').toLowerCase();
  return siteUrl.startsWith('https://');
}

export function parseCookies(req) {
  const raw = String(req?.headers?.cookie || '');
  const out = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || '/'}`);
  if (typeof options.maxAge === 'number') {
    parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }
  if (options.httpOnly) parts.push('HttpOnly');
  if (options.secure) parts.push('Secure');
  parts.push(`SameSite=${options.sameSite || 'Strict'}`);
  return parts.join('; ');
}

export function clearCookie(name, { httpOnly = false, secure = false, sameSite = 'Strict' } = {}) {
  return buildCookie(name, '', { path: '/', maxAge: 0, httpOnly, secure, sameSite });
}

export async function issueAccessJwt({ userId, email, sessionId, role = 'admin', secret }) {
  const key = new TextEncoder().encode(secret);
  return new SignJWT({
    sub: String(userId),
    email: String(email || ''),
    sid: String(sessionId),
    role,
    jti: crypto.randomUUID(),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('devforge-auth')
    .setAudience('devforge-api')
    .setIssuedAt()
    .setExpirationTime(`${JWT_TTL_SECONDS}s`)
    .sign(key);
}

export async function verifyAccessJwt(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, {
      issuer: 'devforge-auth',
      audience: 'devforge-api',
      algorithms: ['HS256'],
    });
    if (!payload.sub || !payload.sid) return null;
    return payload;
  } catch {
    return null;
  }
}

export function mintCsrfToken(sessionId, secret) {
  const nonce = crypto.randomBytes(18).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${nonce}`)
    .digest('base64url');
  return `${nonce}.${sig}`;
}

export function verifyCsrfToken(token, sessionId, secret) {
  if (!token || !sessionId || !secret) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;
  const [nonce, sig] = parts;
  if (!nonce || !sig) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${nonce}`)
    .digest('base64url');
  return safeEqualStrings(sig, expected);
}

export function sanitizeObjectKeys(input) {
  if (Array.isArray(input)) return input.map(sanitizeObjectKeys);
  if (input && typeof input === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(input)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = sanitizeObjectKeys(v);
    }
    return clean;
  }
  return input;
}

export async function readJsonBodySafe(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new Error('Request payload exceeds maximum 1.5 MB limit.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  return sanitizeObjectKeys(parsed);
}

export function assertValidSlug(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean || clean.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean)) {
    throw new Error('Invalid slug format. Use lowercase letters, numbers, and hyphens only.');
  }
  return clean;
}

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT (100.64.0.0/10)
  if (a === 169 && b === 254) return true; // link-local, incl. the cloud metadata service
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking range
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * True for IPv6 loopback, unspecified, unique-local (fc00::/7), link-local (fe80::/10) and
 * IPv4-mapped/compatible addresses whose embedded IPv4 address is private or reserved.
 */
function isPrivateOrReservedIpv6(ip) {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (/^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)) return true;
  const mapped = /^(?:0{0,4}:){0,5}(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (mapped && lower.startsWith('::')) {
    const hi = Number.parseInt(mapped[1], 16);
    const lo = Number.parseInt(mapped[2], 16);
    return isPrivateOrReservedIpv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const dotted = /^::(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(lower);
  return dotted ? isPrivateOrReservedIpv4(dotted[1]) : false;
}

export function assertSafeExternalUrl(rawUrl, { allowLocalhost = false } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted.');
  }

  // URL keeps IPv6 literals in brackets ("[::1]") and allows a trailing root dot
  // ("localhost."); normalise both so every check below sees the bare host.
  let host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  while (host.endsWith('.')) host = host.slice(0, -1);
  if (host === 'metadata.google.internal' || host.endsWith('.internal')) {
    throw new Error('Cloud metadata endpoints are blocked for SSRF protection.');
  }

  const isLocalHost =
    host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1';
  if (isLocalHost) {
    if (!allowLocalhost) {
      throw new Error('Localhost targets are disabled in production SSRF mode.');
    }
    return parsed.toString();
  }

  const ipType = net.isIP(host);
  if (ipType === 4 && isPrivateOrReservedIpv4(host)) {
    throw new Error('Private or reserved IPv4 addresses are blocked.');
  }
  if (ipType === 6 && isPrivateOrReservedIpv6(host)) {
    throw new Error('Private or link-local IPv6 addresses are blocked.');
  }

  return parsed.toString();
}

/**
 * The client address as seen by our own reverse proxy. Each proxy appends the address it
 * received the request from, so the last X-Forwarded-For entry is the one our ingress
 * wrote; earlier entries come from the client and can be forged to dodge rate limits.
 */
export function getClientIp(req) {
  const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',').pop().trim();
  return xff || req?.socket?.remoteAddress || 'unknown';
}

export function checkSlidingRateLimit(bucketName, key, maxHits, windowMs) {
  const now = Date.now();
  const mapKey = `${bucketName}:${key}`;
  const prev = (rateBuckets.get(mapKey) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxHits) {
    rateBuckets.set(mapKey, prev);
    const retryAfterSec = Math.max(1, Math.ceil((prev[0] + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  prev.push(now);
  rateBuckets.set(mapKey, prev);
  if (rateBuckets.size > 5000) {
    for (const [k, list] of rateBuckets.entries()) {
      if (list.every((ts) => now - ts >= windowMs)) rateBuckets.delete(k);
    }
  }
  return { allowed: true, remaining: maxHits - prev.length, retryAfterSec: 0 };
}

export function verifySameOriginRequest(req) {
  const secFetch = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetch && secFetch !== 'same-origin' && secFetch !== 'same-site' && secFetch !== 'none') {
    return false;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
    const siteUrl = String(process.env.SITE_URL || process.env.PUBLIC_SITE_URL || '').trim();
    const allowedHosts = new Set([expectedHost, 'localhost', '127.0.0.1']);
    if (siteUrl) {
      try { allowedHosts.add(new URL(siteUrl).hostname.toLowerCase()); } catch {}
    }
    return allowedHosts.has(o.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}
