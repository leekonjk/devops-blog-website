import fs from 'node:fs/promises';
import path from 'node:path';
import { insertSource, listPosts, listSources, upsertPost } from './db.mjs';
import { parseMarkdownPost } from './seo.mjs';

const DEFAULT_SOURCES = [
  {
    id: 'gamedev-blogs',
    name: 'Game Developer — Gaming & Engine Trends',
    url: 'https://www.gamedeveloper.com/rss.xml',
    category: 'unity',
    enabled: true,
  },
  {
    id: 'unity-blog',
    name: 'Unity Engine Official Blog',
    url: 'https://unity.com/blog/rss.xml',
    category: 'unity',
    enabled: true,
  },
  {
    id: 'kubernetes-blog',
    name: 'Kubernetes Official Blog',
    url: 'https://kubernetes.io/feed.xml',
    category: 'cloud-devops',
    enabled: true,
  },
  {
    id: 'github-changelog',
    name: 'GitHub Changelog (CI/CD & DevOps)',
    url: 'https://github.blog/changelog/feed/',
    category: 'cloud-devops',
    enabled: true,
  },
  {
    id: 'aws-devops-blog',
    name: 'AWS DevOps & Cloud Engineering',
    url: 'https://aws.amazon.com/blogs/devops/feed/',
    category: 'cloud-devops',
    enabled: false,
  },
  {
    id: 'android-devs',
    name: 'Android Developers & Play Store Blog',
    url: 'https://android-developers.googleblog.com/feeds/posts/default',
    category: 'play-store',
    enabled: false,
  },
];

export async function seedDatabaseIfEmpty() {
  const existingPosts = await listPosts({ includeDrafts: true });
  if (existingPosts.length === 0) {
    const seedDir = path.join(process.cwd(), 'seed-content');
    try {
      const files = await fs.readdir(seedDir, { withFileTypes: true });
      for (const entry of files) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
        const slug = entry.name.replace(/\.md$/, '');
        const raw = await fs.readFile(path.join(seedDir, entry.name), 'utf8');
        const { frontmatter, body } = parseMarkdownPost(raw);
        await upsertPost({
          slug,
          title: frontmatter.title || slug,
          description: frontmatter.description || '',
          body,
          category: frontmatter.category || 'unity',
          tags: Array.isArray(frontmatter.tags) ? frontmatter.tags : [],
          heroImage: frontmatter.heroImage || null,
          hasAffiliateLinks: Boolean(frontmatter.hasAffiliateLinks),
          draft: Boolean(frontmatter.draft),
          pubDate: frontmatter.pubDate || new Date().toISOString().slice(0, 10),
          updatedDate: frontmatter.updatedDate || null,
        });
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }

  const existingSources = await listSources();
  const existingIds = new Set(existingSources.map((s) => s.id));
  if (existingSources.length <= 3) {
    for (const src of DEFAULT_SOURCES) {
      if (!existingIds.has(src.id)) {
        await insertSource(src);
      }
    }
  }
}
