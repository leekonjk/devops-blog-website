// Shared logic for bulk-importing markdown posts, used by scripts/import-posts.mjs
// (local database or --live push) and by POST /api/posts/import on the server.
import { safeEqualStrings } from './security.mjs';
import { parseMarkdownPost, sanitizeSlug, validatePostPayload } from './seo.mjs';

export const MAX_IMPORT_MARKDOWN_BYTES = 400_000;

/**
 * Parse one markdown file (frontmatter + body) into a post ready for upsertPost.
 * The slug comes from the frontmatter `slug`, or else the file name.
 * `publish: false` (the default) forces the post to be a draft.
 */
export function buildPostFromMarkdown(fileName, raw, { publish = false } = {}) {
  const text = String(raw ?? '');
  if (Buffer.byteLength(text, 'utf8') > MAX_IMPORT_MARKDOWN_BYTES) {
    return { post: null, errors: [`Markdown is larger than ${MAX_IMPORT_MARKDOWN_BYTES} bytes.`] };
  }

  const { frontmatter: fm, body } = parseMarkdownPost(text);
  const slug = sanitizeSlug(fm.slug || String(fileName || '').replace(/\.md$/i, ''));
  const check = validatePostPayload({ ...fm, slug });
  const errors = [...check.errors];
  if (slug.length > 120) errors.push('Slug is longer than 120 characters.');
  if (!body.trim()) errors.push('Post body is empty.');
  if (fm.description === undefined) errors.push('description is required.');

  const post = {
    slug: check.slug,
    title: String(fm.title || '').trim(),
    description: String(fm.description || '').trim(),
    body,
    category: String(fm.category || 'unity').trim(),
    tags: Array.isArray(fm.tags) ? fm.tags.slice(0, 15) : [],
    heroImage: fm.heroImage || null,
    hasAffiliateLinks: Boolean(fm.hasAffiliateLinks),
    draft: publish ? Boolean(fm.draft) : true,
    pubDate: check.pubDate,
    updatedDate: check.updatedDate || null,
  };
  return { post, errors };
}

/** True only when a token is configured and the request's Bearer token matches it. */
export function isImportTokenValid(authorizationHeader, configuredToken) {
  const expected = String(configuredToken || '').trim();
  const header = String(authorizationHeader || '');
  const given = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  return Boolean(expected && given && safeEqualStrings(given, expected));
}

/**
 * Decide what a remote import may do with a post that may already exist.
 * Remote imports only ever write drafts, and never touch a published post.
 */
export function decideRemoteImport(existing, { overwrite = false } = {}) {
  if (!existing) return 'create';
  if (!existing.draft) return 'refuse-published';
  return overwrite ? 'update' : 'skip';
}
