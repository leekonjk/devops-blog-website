import type { CategorySlug } from '../consts';
import coverUnity from '../assets/covers/unity.svg?url';
import coverAiGamedev from '../assets/covers/ai-gamedev.svg?url';
import coverPlayStore from '../assets/covers/play-store.svg?url';
import coverCloudDevops from '../assets/covers/cloud-devops.svg?url';

const CATEGORY_COVERS: Record<CategorySlug, string> = {
  unity: coverUnity,
  'ai-gamedev': coverAiGamedev,
  'play-store': coverPlayStore,
  'cloud-devops': coverCloudDevops,
};

export interface BlogPost {
  id: string;
  slug: string;
  body: string;
  data: {
    title: string;
    description: string;
    pubDate: Date;
    updatedDate?: Date;
    category: CategorySlug;
    tags: string[];
    heroImage?: string;
    hasAffiliateLinks: boolean;
    draft: boolean;
    wordCount: number;
    readingTime: number;
  };
}

export interface PostsPageResult {
  posts: BlogPost[];
  total: number;
  hasMore: boolean;
  overview?: PublicOverview;
}

export interface PublicOverview {
  categoryCounts: Record<string, number>;
  latest: BlogPost[];
}

export function getBackendUrl(): string {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const raw = import.meta.env.BACKEND_URL || procEnv?.BACKEND_URL || 'http://127.0.0.1:4322';
  return raw.replace(/\/$/, '');
}

function normalizePost(raw: any): BlogPost {
  const fm = raw.frontmatter || raw;
  const body = raw.body || '';
  const wordCount = Number(fm.wordCount || (body ? body.trim().split(/\s+/).filter(Boolean).length : 0));
  const readingTime = Number(fm.readingTime || Math.max(1, Math.ceil(wordCount / 200)));

  return {
    id: raw.slug,
    slug: raw.slug,
    body,
    data: {
      title: fm.title || raw.slug,
      description: fm.description || '',
      pubDate: new Date(fm.pubDate),
      updatedDate: fm.updatedDate ? new Date(fm.updatedDate) : undefined,
      category: (fm.category || 'unity') as CategorySlug,
      tags: Array.isArray(fm.tags) ? fm.tags : [],
      heroImage: fm.heroImage || undefined,
      hasAffiliateLinks: Boolean(fm.hasAffiliateLinks),
      draft: Boolean(fm.draft),
      wordCount,
      readingTime,
    },
  };
}

export async function getPublishedPostsPage({
  category,
  tag,
  query,
  page = 1,
  limit = 10,
  includeOverview = false,
}: {
  category?: CategorySlug;
  tag?: string;
  query?: string;
  page?: number;
  limit?: number;
  includeOverview?: boolean;
} = {}): Promise<PostsPageResult> {
  try {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.min(Math.max(1, Number(limit) || 10), 200);
    const url = new URL(`${getBackendUrl()}/api/public/posts`);
    url.searchParams.set('limit', String(safeLimit));
    url.searchParams.set('offset', String((safePage - 1) * safeLimit));
    if (category) url.searchParams.set('category', category);
    if (tag) url.searchParams.set('tag', tag);
    if (query) url.searchParams.set('q', query);
    if (includeOverview) url.searchParams.set('includeOverview', '1');

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { posts: [], total: 0, hasMore: false };
    const json = await res.json();
    const list = Array.isArray(json.posts) ? json.posts : [];
    const overview = json.overview
      ? {
          categoryCounts: json.overview.categoryCounts || {},
          latest: Array.isArray(json.overview.latest) ? json.overview.latest.map(normalizePost) : [],
        }
      : undefined;
    return {
      posts: list.map(normalizePost).filter((p: BlogPost) => !p.data.draft),
      total: Number(json.total || list.length),
      hasMore: Boolean(json.hasMore),
      overview,
    };
  } catch (err) {
    console.error('Failed to fetch published posts page:', err);
    return { posts: [], total: 0, hasMore: false };
  }
}

export async function getPublishedPosts(category?: CategorySlug): Promise<BlogPost[]> {
  const result = await getPublishedPostsPage({ category, page: 1, limit: 200 });
  return result.posts;
}

export async function getPublicOverview(): Promise<PublicOverview> {
  try {
    const res = await fetch(`${getBackendUrl()}/api/public/overview`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { categoryCounts: {}, latest: [] };
    const json = await res.json();
    return {
      categoryCounts: json.categoryCounts || {},
      latest: Array.isArray(json.latest) ? json.latest.map(normalizePost) : [],
    };
  } catch {
    return { categoryCounts: {}, latest: [] };
  }
}

export async function getPostBySlug(slug: string): Promise<BlogPost | null> {
  try {
    const res = await fetch(`${getBackendUrl()}/api/public/posts/${encodeURIComponent(slug)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const raw = await res.json();
    const post = normalizePost(raw);
    return post.data.draft ? null : post;
  } catch (err) {
    console.error('Failed to fetch post from backend:', err);
    return null;
  }
}

export async function getIndexNowKey(): Promise<string> {
  try {
    const res = await fetch(`${getBackendUrl()}/api/public/indexnow-key`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return '';
    const json = await res.json();
    return String(json.key || '');
  } catch {
    return '';
  }
}

export function getReadingTime(body: string | undefined, precomputed?: number): number {
  if (typeof precomputed === 'number' && precomputed > 0) return precomputed;
  if (!body) return 1;
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export function slugifyTag(tag: string): string {
  return tag
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export function getRelatedPosts(
  current: BlogPost,
  allPosts: BlogPost[],
  limit = 3
): BlogPost[] {
  const currentTags = new Set(current.data.tags.map((t) => t.toLowerCase()));

  return allPosts
    .filter((post) => post.id !== current.id)
    .map((post) => {
      let score = 0;
      if (post.data.category === current.data.category) score += 3;
      for (const tag of post.data.tags) {
        if (currentTags.has(tag.toLowerCase())) score += 2;
      }
      return { post, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.post.data.pubDate.valueOf() - a.post.data.pubDate.valueOf();
    })
    .slice(0, limit)
    .map((entry) => entry.post);
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function getPostCover(post: BlogPost): string {
  if (post.data.heroImage) return post.data.heroImage;
  return CATEGORY_COVERS[post.data.category] || coverUnity;
}
