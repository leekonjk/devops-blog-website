import type { APIRoute } from 'astro';
import { AUTHOR_NAME, CATEGORIES } from '../../consts';
import { getPostBySlug } from '../../lib/api';

export const GET: APIRoute = async ({ params, site }) => {
  const slug = String(params.slug || '').trim().toLowerCase();
  if (!slug) return new Response('Not found', { status: 404 });

  const post = await getPostBySlug(slug);
  if (!post) return new Response('Not found', { status: 404 });

  const base = (site ?? new URL('http://localhost:4321')).toString().replace(/\/$/, '');
  const canonical = `${base}/blog/${post.slug}/`;
  const cat = CATEGORIES[post.data.category]?.label || post.data.category;

  const md = [
    `# ${post.data.title}`,
    '',
    `> ${post.data.description || post.data.title}`,
    '',
    `- Author: ${AUTHOR_NAME}`,
    `- Category: ${cat}`,
    `- Published: ${post.data.pubDate.toISOString().slice(0, 10)}`,
    `- Canonical: ${canonical}`,
    '',
    post.body,
    '',
  ].join('\n');

  return new Response(md, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      Vary: 'Accept',
      'X-Robots-Tag': 'noindex, follow',
    },
  });
};
