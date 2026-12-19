import { getRuntimeSiteUrl } from '../lib/site-url';
import type { APIContext } from 'astro';

export async function GET(context: APIContext) {
  const site = getRuntimeSiteUrl(context);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>${site}/sitemap-0.xml</loc>
  </sitemap>
</sitemapindex>`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
