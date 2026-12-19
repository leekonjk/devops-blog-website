import { getRuntimeSiteUrl } from '../lib/site-url';
import type { APIContext } from 'astro';
import { AUTHOR_NAME, CATEGORIES, SITE_DESCRIPTION, SITE_TITLE } from '../consts';
import { getPostCover, getPublishedPosts } from '../lib/api';

export async function GET(context: APIContext) {
  const site = getRuntimeSiteUrl(context);
  const posts = await getPublishedPosts();

  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: SITE_TITLE,
    home_page_url: `${site}/`,
    feed_url: `${site}/feed.json`,
    description: SITE_DESCRIPTION,
    authors: [{ name: AUTHOR_NAME, url: `${site}/about/` }],
    language: 'en-US',
    items: posts.map((post) => ({
      id: `${site}/blog/${post.id}/`,
      url: `${site}/blog/${post.id}/`,
      title: post.data.title,
      summary: post.data.description || post.data.title,
      image: `${site}${getPostCover(post)}`,
      date_published: post.data.pubDate.toISOString(),
      ...(post.data.updatedDate ? { date_modified: post.data.updatedDate.toISOString() } : {}),
      tags: [CATEGORIES[post.data.category].label, ...post.data.tags],
    })),
  };

  return new Response(JSON.stringify(feed, null, 2), {
    headers: {
      'Content-Type': 'application/feed+json; charset=utf-8',
    },
  });
}
