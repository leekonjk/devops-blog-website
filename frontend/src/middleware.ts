import { defineMiddleware } from 'astro:middleware';
import { FEED_VARY, wantsFeedHtmlView } from './lib/feed-view';

const IMMUTABLE_PREFIXES = ['/_astro/', '/fonts/', '/images/'];
const PRIVATE_PREFIXES = ['/studio', '/api', '/subscribe'];
const COMPRESSIBLE_RE = /^(?:text\/|application\/(?:json|javascript|xml|feed\+json)|image\/svg\+xml)/i;

const SSR_CACHE_TTL_MS = 15_000;
const SSR_CACHE_MAX = 40;
const ssrCache = new Map<string, { status: number; gzipBody?: Uint8Array; rawBody: Uint8Array; headers: [string, string][]; expiresAt: number }>();

function cacheSsrEntry(key: string, entry: { status: number; gzipBody?: Uint8Array; rawBody: Uint8Array; headers: [string, string][]; expiresAt: number }) {
  if (ssrCache.has(key)) ssrCache.delete(key);
  while (ssrCache.size >= SSR_CACHE_MAX) {
    const oldest = ssrCache.keys().next().value;
    if (oldest) ssrCache.delete(oldest);
    else break;
  }
  ssrCache.set(key, entry);
}

function isCacheablePublicRoute(pathname: string, method: string): boolean {
  if (method !== 'GET') return false;
  if (PRIVATE_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  if (IMMUTABLE_PREFIXES.some((p) => pathname.startsWith(p))) return false;
  return !pathname.includes('/search');
}

export const onRequest = defineMiddleware(async (context, next) => {
  const pathname = context.url.pathname;
  const method = context.request.method.toUpperCase();
  const acceptEnc = context.request.headers.get('accept-encoding') || '';
  const wantsGzip = acceptEnc.includes('gzip');
  // /rss.xml answers browsers with HTML and feed readers with XML: cache them separately
  const feedHtml = pathname === '/rss.xml' && wantsFeedHtmlView(context.request, context.url);
  const cacheKey = `${pathname}${context.url.search}${feedHtml ? '#html' : ''}`;
  const varyHeader = pathname === '/rss.xml' ? FEED_VARY : 'Accept-Encoding';

  // Invalidate micro-cache immediately on Studio post writes
  if (pathname.startsWith('/api/posts') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    ssrCache.clear();
  }

  // Serve warm pre-gzipped SSR HTML directly from RAM (< 1ms TTFB)
  const canCache = isCacheablePublicRoute(pathname, method) && !context.request.headers.get('cookie')?.includes('df_auth');
  if (canCache) {
    const hit = ssrCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      ssrCache.delete(cacheKey);
      ssrCache.set(cacheKey, hit);
      const h = new Headers(hit.headers);
      if (wantsGzip && hit.gzipBody) {
        h.set('Content-Encoding', 'gzip');
        h.set('Vary', varyHeader);
        h.set('Content-Length', String(hit.gzipBody.byteLength));
        return new Response(new Uint8Array(hit.gzipBody), { status: hit.status, headers: h });
      }
      h.set('Content-Length', String(hit.rawBody.byteLength));
      return new Response(new Uint8Array(hit.rawBody), { status: hit.status, headers: h });
    }
  }

  const response = await next();
  const hasAdsense = Boolean(import.meta.env.PUBLIC_ADSENSE_CLIENT);

  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(hasAdsense ? ['https://pagead2.googlesyndication.com', 'https://adservice.google.com', 'https://www.googletagmanager.com'] : []),
  ].join(' ');
  const frameSrc = hasAdsense ? 'https://googleads.g.doubleclick.net https://tpc.googlesyndication.com' : "'none'";

  const csp = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    `frame-src ${frameSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const headers = new Headers(response.headers);
  headers.delete('x-powered-by');
  headers.delete('server');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Content-Security-Policy', csp);

  if (PRIVATE_PREFIXES.some((p) => pathname.startsWith(p))) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('Cache-Control', 'no-store, private');
  } else if (IMMUTABLE_PREFIXES.some((p) => pathname.startsWith(p))) {
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (response.status === 200 && method === 'GET' && !headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  }

  const contentType = headers.get('content-type') || '';
  const alreadyEncoded = headers.has('content-encoding');
  const shouldCompress =
    response.status >= 200 &&
    response.status < 300 &&
    method !== 'HEAD' &&
    !alreadyEncoded &&
    COMPRESSIBLE_RE.test(contentType);

  if (shouldCompress && (wantsGzip || canCache)) {
    const rawBytes = new Uint8Array(await response.arrayBuffer());
    let gzBytes: Uint8Array | undefined;
    if (rawBytes.byteLength >= 1024 && typeof CompressionStream === 'function') {
      const stream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream('gzip'));
      gzBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }

    if (canCache && response.status === 200 && !headers.has('set-cookie')) {
      cacheSsrEntry(cacheKey, {
        status: response.status,
        rawBody: rawBytes,
        gzipBody: gzBytes,
        headers: [...headers.entries()],
        expiresAt: Date.now() + SSR_CACHE_TTL_MS,
      });
    }

    if (wantsGzip && gzBytes) {
      headers.set('Content-Encoding', 'gzip');
      headers.set('Vary', varyHeader);
      headers.set('Content-Length', String(gzBytes.byteLength));
      return new Response(new Uint8Array(gzBytes), { status: response.status, headers });
    }
    headers.set('Content-Length', String(rawBytes.byteLength));
    return new Response(new Uint8Array(rawBytes), { status: response.status, headers });
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
