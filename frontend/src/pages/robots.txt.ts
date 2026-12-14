import type { APIContext } from 'astro';

export async function GET(context: APIContext) {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const rawSite = procEnv?.SITE_URL || context.site?.toString() || 'http://localhost:4321';
  const site = rawSite.replace(/\/$/, '');

  // Keep admin/API routes unlisted here; they enforce X-Robots-Tag: noindex, nofollow headers directly
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /go/',
    'Content-Signal: search=yes, ai-input=yes, ai-train=no',
    '',
    'User-agent: Googlebot',
    'Allow: /',
    'Disallow: /go/',
    '',
    'User-agent: Bingbot',
    'Allow: /',
    'Disallow: /go/',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    'Disallow: /go/',
    'Content-Signal: search=yes, ai-input=yes, ai-train=no',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    'Disallow: /go/',
    'Content-Signal: search=yes, ai-input=yes, ai-train=no',
    '',
    'User-agent: Codex-SearchBot',
    'Allow: /',
    'Disallow: /go/',
    'Content-Signal: search=yes, ai-input=yes, ai-train=no',
    '',
    `Sitemap: ${site}/sitemap-index.xml`,
    '',
  ];

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
