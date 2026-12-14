import type { APIRoute } from 'astro';
import { getBackendUrl } from '../lib/api';
import studioHtml from '../studio/studio.html?raw';

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const headers = new Headers();
    const cookie = request.headers.get('cookie');
    const origin = request.headers.get('origin');
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
    const xfProto = request.headers.get('x-forwarded-proto') || (url.protocol === 'https:' ? 'https' : 'http');

    if (cookie) headers.set('cookie', cookie);
    if (origin) headers.set('origin', origin);
    if (host) headers.set('x-forwarded-host', host);
    headers.set('x-forwarded-proto', xfProto);

    const check = await fetch(`${getBackendUrl()}/api/auth/studio-check`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });

    if (!check.ok) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/studio/login',
          'Cache-Control': 'no-store, private',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    }

    const payload = await check.json();
    if (!payload?.authenticated) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/studio/login',
          'Cache-Control': 'no-store, private',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    }

    const respHeaders = new Headers({
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store, private',
    });

    if (Array.isArray(payload.rotatedCookies)) {
      for (const c of payload.rotatedCookies) {
        respHeaders.append('Set-Cookie', c);
      }
    }

    return new Response(studioHtml, {
      status: 200,
      headers: respHeaders,
    });
  } catch {
    return new Response(null, {
      status: 302,
      headers: {
        Location: '/studio/login',
        'Cache-Control': 'no-store, private',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }
};
