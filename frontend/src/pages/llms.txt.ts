import type { APIContext } from 'astro';
import { CATEGORIES, SITE_DESCRIPTION, SITE_TITLE } from '../consts';
import { getPublishedPosts } from '../lib/api';

export async function GET(context: APIContext) {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const site = (procEnv?.SITE_URL || context.site?.toString() || 'http://localhost:4321').replace(/\/$/, '');
  const posts = await getPublishedPosts();

  const lines = [
    `# ${SITE_TITLE}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    '## Topics',
    ...Object.entries(CATEGORIES).map(
      ([slug, info]) => `- [${info.label}](${site}/category/${slug}/): ${info.description}`
    ),
    '',
    '## Published Engineering Guides (Markdown Editions)',
    ...posts.map(
      (post) =>
        `- [${post.data.title}](${site}/blog/${post.slug}.md): ${post.data.description || post.data.title}`
    ),
    '',
    '## Machine-Readable Feeds',
    `- [XML Sitemap](${site}/sitemap-index.xml)`,
    `- [RSS Feed](${site}/rss.xml)`,
    `- [JSON Feed](${site}/feed.json)`,
    '',
  ];

  return new Response(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
    },
  });
}
