import type { APIRoute } from 'astro';
import { getBackendUrl } from '../lib/api';

export const POST: APIRoute = async ({ request, url, clientAddress }) => {
  try {
    const contentType = request.headers.get('content-type') || 'application/json';
    const body = await request.arrayBuffer();
    const headers = new Headers({ 'content-type': contentType });

    const origin = request.headers.get('origin');
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
    const proto = request.headers.get('x-forwarded-proto') || (url.protocol === 'https:' ? 'https' : 'http');
    const ip = request.headers.get('x-forwarded-for') || clientAddress || '';
    if (origin) headers.set('origin', origin);
    if (host) headers.set('x-forwarded-host', host);
    headers.set('x-forwarded-proto', proto);
    if (ip) headers.set('x-forwarded-for', ip);

    const upstream = await fetch(`${getBackendUrl()}/api/newsletter/subscribe`, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(5000),
    });

    const data = await upstream.text();
    return new Response(data, {
      status: upstream.status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Unable to subscribe right now.' }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
};
