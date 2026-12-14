import type { APIRoute } from 'astro';
import { getIndexNowKey } from '../lib/api';

export const GET: APIRoute = async ({ params }) => {
  const requestedKey = String(params.key || '').trim();
  if (!requestedKey || requestedKey === 'ads' || requestedKey === 'robots' || requestedKey === 'llms') {
    return new Response('Not found', { status: 404 });
  }
  const activeKey = await getIndexNowKey();
  if (!activeKey || requestedKey !== activeKey) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(activeKey, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
