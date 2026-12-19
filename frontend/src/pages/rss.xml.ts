import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { AUTHOR_NAME, CATEGORIES, SITE_DESCRIPTION, SITE_TITLE } from '../consts';
import { getPublishedPosts } from '../lib/api';
import { FEED_VARY, wantsFeedHtmlView } from '../lib/feed-view';
import { getRuntimeSiteUrl } from '../lib/site-url';

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type FeedItem = { title: string; link: string; description: string; pubDate: Date; category: string };

function renderHtml(site: string, items: FeedItem[]): string {
  const feedUrl = `${site}/rss.xml`;
  const list = items
    .map((item) => {
      const date = item.pubDate.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
      return `<li>
        <a href="${escapeHtml(item.link)}">${escapeHtml(item.title)}</a>
        <div class="meta">${escapeHtml(date)} · ${escapeHtml(item.category)}</div>
        <p>${escapeHtml(item.description)}</p>
      </li>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(SITE_TITLE)} · RSS feed</title>
<link rel="alternate" type="application/rss+xml" title="${escapeHtml(SITE_TITLE)}" href="${escapeHtml(feedUrl)}">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #131617; color: #ece9e2; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 48px 20px 80px; }
  .mono, .meta, .badge { font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace; }
  .badge { display: inline-block; border: 2px solid #e0534d; color: #e0534d; border-radius: 6px; padding: 2px 10px; font-size: 13px; font-weight: 700; letter-spacing: 1.5px; }
  h1 { font-size: 32px; line-height: 1.2; margin: 18px 0 8px; }
  .lead { color: #9c988f; margin: 0 0 20px; }
  .how { background: #1c2022; border: 1px solid rgba(255,255,255,.12); border-radius: 10px; padding: 14px 16px; color: #9c988f; font-size: 15px; }
  .how code { background: #272c2f; color: #ece9e2; padding: 2px 6px; border-radius: 4px; word-break: break-all; }
  .how a, .back { color: #e0534d; }
  ul { list-style: none; padding: 0; margin: 32px 0 0; }
  li { border-top: 1px solid rgba(255,255,255,.08); padding: 18px 0; }
  li > a { color: #ece9e2; font-size: 19px; font-weight: 650; text-decoration: none; }
  li > a:hover { color: #e0534d; }
  .meta { color: #9c988f; font-size: 13px; margin-top: 2px; }
  li p { color: #c9c5bc; margin: 6px 0 0; font-size: 15px; }
</style>
</head>
<body>
<main>
  <span class="badge">RSS FEED</span>
  <h1>${escapeHtml(SITE_TITLE)}</h1>
  <p class="lead">${escapeHtml(SITE_DESCRIPTION)}</p>
  <div class="how">
    This is the blog's RSS feed. To follow new posts, paste this address into a feed reader such as Feedly, Inoreader or NetNewsWire:
    <br><code>${escapeHtml(feedUrl)}</code>
    <br><a href="/rss.xml?raw">View the raw XML</a> · <a class="back" href="/">Back to the blog →</a>
  </div>
  <ul>
${list}
  </ul>
</main>
</body>
</html>`;
}

export async function GET(context: APIContext) {
  const posts = await getPublishedPosts();
  const site = getRuntimeSiteUrl(context);

  if (wantsFeedHtmlView(context.request, context.url)) {
    const items: FeedItem[] = posts.map((post) => ({
      title: post.data.title,
      link: `${site}/blog/${post.id}/`,
      description: post.data.description || post.data.title,
      pubDate: post.data.pubDate,
      category: CATEGORIES[post.data.category].label,
    }));
    return new Response(renderHtml(site, items), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', Vary: FEED_VARY },
    });
  }

  const response = await rss({
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    site,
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
  response.headers.set('Vary', FEED_VARY);
  return response;
}
