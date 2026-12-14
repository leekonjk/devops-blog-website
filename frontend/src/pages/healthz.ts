import type { APIRoute } from 'astro';
import { getBackendUrl } from '../lib/api';

const HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
};

export const GET: APIRoute = async ({ url }) => {
  if (url.searchParams.get('ready') === '1') {
    try {
      const upstream = await fetch(`${getBackendUrl()}/api/health`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!upstream.ok) {
        return new Response('backend-unhealthy\n', { status: 503, headers: HEADERS });
      }
    } catch {
      return new Response('backend-unreachable\n', { status: 503, headers: HEADERS });
    }
  }
  return new Response('ok\n', { status: 200, headers: HEADERS });
};
