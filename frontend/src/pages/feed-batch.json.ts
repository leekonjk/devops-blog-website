import type { APIRoute } from 'astro';
import { CATEGORIES, type CategorySlug } from '../consts';
import { formatDate, getPostCover, getPublishedPostsPage } from '../lib/api';

export const GET: APIRoute = async ({ url }) => {
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit')) || 10), 30);
  const rawCategory = url.searchParams.get('category') || undefined;
  const category = rawCategory && rawCategory in CATEGORIES ? (rawCategory as CategorySlug) : undefined;

  const result = await getPublishedPostsPage({ category, page, limit });
  const posts = result.posts.map((post) => ({
    slug: post.slug,
    title: post.data.title,
    description: post.data.description,
    category: post.data.category,
    categoryLabel: CATEGORIES[post.data.category].label,
    dateLabel: formatDate(post.data.pubDate),
    readingTime: post.data.readingTime,
    coverUrl: getPostCover(post),
  }));

  return new Response(
    JSON.stringify({
      posts,
      total: result.total,
      hasMore: result.hasMore,
      page,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
      },
    }
  );
};
