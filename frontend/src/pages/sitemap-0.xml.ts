import type { APIContext } from 'astro';
import { CATEGORIES } from '../consts';
import { getPublishedPosts } from '../lib/api';

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

type SitemapUrl = { loc: string; lastmod?: string; changefreq?: string; priority?: string };

function urlEntry(u: SitemapUrl): string {
  const parts = ['<loc>' + escapeXml(u.loc) + '</loc>'];
  if (u.lastmod) parts.push('<lastmod>' + escapeXml(u.lastmod) + '</lastmod>');
  if (u.changefreq) parts.push('<changefreq>' + u.changefreq + '</changefreq>');
  if (u.priority) parts.push('<priority>' + u.priority + '</priority>');
  return '  <url>' + parts.join('') + '</url>';
}

export async function GET(context: APIContext) {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const site = (procEnv?.SITE_URL || context.site?.toString() || 'http://localhost:4321').replace(/\/$/, '');
  const posts = await getPublishedPosts();

  const staticPaths = [
    '/',
    '/about/',
    '/contact/',
    '/privacy-policy/',
    '/affiliate-disclosure/',
    '/search/',
    ...Object.keys(CATEGORIES).map((slug) => `/category/${slug}/`),
  ];

  const urls: SitemapUrl[] = [
    ...staticPaths.map((p) => ({
      loc: `${site}${p}`,
      changefreq: p === '/' ? 'daily' : 'monthly',
      priority: p === '/' ? '1.0' : '0.6',
    })),
    ...posts.map((post) => ({
      loc: `${site}/blog/${post.id}/`,
      lastmod: (post.data.updatedDate ?? post.data.pubDate).toISOString().slice(0, 10),
      changefreq: 'weekly',
      priority: '0.8',
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(urlEntry).join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
