import type { APIRoute } from 'astro';
import { getBackendUrl } from '../../lib/api';
import { trimSlashes } from '../../lib/paths';

const FORWARDED_HEADERS = [
  'content-type',
  'authorization',
  'cookie',
  'origin',
  'referer',
  'x-csrf-token',
  'x-setup-key',
  'sec-fetch-site',
];

const PUBLIC_LOGIN_PATHS = new Set([
  'auth/sign-in/email',
  'auth/sign-up/email',
  'auth/verify-otp',
]);

function stealthNotFound() {
  return new Response('Not found', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

function hasSessionCookies(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.includes('df_auth.session_token=') && cookieHeader.includes('df_jwt=');
}

const proxyHandler: APIRoute = async ({ params, request, url, clientAddress }) => {
  const targetPath = trimSlashes(String(params.path || ''));
  const method = request.method.toUpperCase();

  // Internal-only SSR routes are never callable from browser Network tab
  if (
    !targetPath ||
    targetPath === 'auth/studio-check' ||
    targetPath === 'public' ||
    targetPath.startsWith('public/')
  ) {
    return stealthNotFound();
  }

  const isAuthAttempt = method === 'POST' && PUBLIC_LOGIN_PATHS.has(targetPath);
  // Bearer-token routes the backend authenticates itself (n8n webhook, laptop post import)
  const isWebhookTrigger =
    method === 'POST' &&
    (targetPath === 'n8n/trigger' || targetPath === 'posts/import') &&
    Boolean(request.headers.get('authorization')?.startsWith('Bearer '));
  const cookieHeader = request.headers.get('cookie');

  // Hide all private API endpoints behind 404 when no authenticated session cookies exist
  if (!isAuthAttempt && !isWebhookTrigger && !hasSessionCookies(cookieHeader)) {
    return stealthNotFound();
  }

  const targetUrl = `${getBackendUrl()}/api/${targetPath}${url.search}`;
  const headers = new Headers();

  for (const name of FORWARDED_HEADERS) {
    const val = request.headers.get(name);
    if (val) headers.set(name, val);
  }

  const reqHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (reqHost) headers.set('x-forwarded-host', reqHost);

  const xfProto = request.headers.get('x-forwarded-proto') || (url.protocol === 'https:' ? 'https' : 'http');
  headers.set('x-forwarded-proto', xfProto);

  const priorXff = request.headers.get('x-forwarded-for');
  const resolvedIp = priorXff || clientAddress || '';
  if (resolvedIp) headers.set('x-forwarded-for', resolvedIp);

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const body = hasBody ? await request.arrayBuffer() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
    });

    const respHeaders = new Headers();
    const upstreamType = upstream.headers.get('content-type');
    const disposition = upstream.headers.get('content-disposition');
    const retryAfter = upstream.headers.get('retry-after');
    if (upstreamType) respHeaders.set('content-type', upstreamType);
    if (disposition) respHeaders.set('content-disposition', disposition);
    if (retryAfter) respHeaders.set('retry-after', retryAfter);
    respHeaders.set('cache-control', 'no-store');
    respHeaders.set('x-robots-tag', 'noindex, nofollow');

    const getSetCookie = (upstream.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const cookies = typeof getSetCookie === 'function' ? getSetCookie.call(upstream.headers) : [];
    if (cookies.length > 0) {
      for (const c of cookies) respHeaders.append('set-cookie', c);
    } else {
      const single = upstream.headers.get('set-cookie');
      if (single) respHeaders.append('set-cookie', single);
    }

    const respBody = await upstream.arrayBuffer();
    return new Response(respBody, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch {
    return new Response(
      JSON.stringify({ error: 'Service temporarily unavailable' }),
      {
        status: 502,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }
    );
  }
};

export const ALL: APIRoute = proxyHandler;
