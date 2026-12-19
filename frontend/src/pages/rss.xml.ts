import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { AUTHOR_NAME, CATEGORIES, SITE_DESCRIPTION, SITE_TITLE } from '../consts';
import { getPublishedPosts } from '../lib/api';
import { getRuntimeSiteUrl } from '../lib/site-url';

export async function GET(context: APIContext) {
  const posts = await getPublishedPosts();
  return rss({
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    site: getRuntimeSiteUrl(context),
    stylesheet: '/rss-styles.xsl',
    customData: '<language>en-us</language>',
    items: posts.map((post) => ({
      title: post.data.title,
      pubDate: post.data.pubDate,
      description: post.data.description || post.data.title,
      link: `/blog/${post.id}/`,
      author: AUTHOR_NAME,
      categories: [CATEGORIES[post.data.category].label, ...post.data.tags],
    })),
  });
}
