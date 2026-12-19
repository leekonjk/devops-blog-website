import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_IMPORT_MARKDOWN_BYTES,
  buildPostFromMarkdown,
  decideRemoteImport,
  isImportTokenValid,
} from '../src/post-import.mjs';

const goodMarkdown = [
  '---',
  'title: "A Valid Post Title For Import Tests"',
  'description: "A description long enough to describe the post."',
  'pubDate: 2026-12-19',
  'category: cloud-devops',
  'tags: ["docker", "ci"]',
  'draft: false',
  '---',
  '',
  'Body text.',
].join('\n');

describe('buildPostFromMarkdown', () => {
  it('parses frontmatter and takes the slug from the file name', () => {
    const { post, errors } = buildPostFromMarkdown('my-first-post.md', goodMarkdown);
    assert.deepEqual(errors, []);
    assert.equal(post.slug, 'my-first-post');
    assert.equal(post.category, 'cloud-devops');
    assert.deepEqual(post.tags, ['docker', 'ci']);
    assert.equal(post.pubDate, '2026-12-19');
  });

  it('forces drafts unless publish is requested', () => {
    assert.equal(buildPostFromMarkdown('a.md', goodMarkdown).post.draft, true);
    assert.equal(buildPostFromMarkdown('a.md', goodMarkdown, { publish: true }).post.draft, false);
  });

  it('prefers a frontmatter slug and sanitizes it', () => {
    const md = goodMarkdown.replace('draft: false', 'slug: Custom Slug!');
    assert.equal(buildPostFromMarkdown('ignored.md', md).post.slug, 'custom-slug');
  });

  it('rejects a bad category, missing description and empty body', () => {
    const md = '---\ntitle: "Bad"\ncategory: nonsense\n---\n   \n';
    const { errors } = buildPostFromMarkdown('bad.md', md);
    assert.ok(errors.some((e) => e.includes('category')));
    assert.ok(errors.some((e) => e.includes('description')));
    assert.ok(errors.some((e) => e.includes('body')));
  });

  it('rejects oversized markdown', () => {
    const huge = goodMarkdown + 'x'.repeat(MAX_IMPORT_MARKDOWN_BYTES);
    const { post, errors } = buildPostFromMarkdown('huge.md', huge);
    assert.equal(post, null);
    assert.equal(errors.length, 1);
  });
});

describe('isImportTokenValid', () => {
  it('fails closed when no token is configured', () => {
    assert.equal(isImportTokenValid('Bearer anything', ''), false);
    assert.equal(isImportTokenValid('Bearer ', undefined), false);
  });

  it('accepts only the exact Bearer token', () => {
    assert.equal(isImportTokenValid('Bearer s3cret-token', 's3cret-token'), true);
    assert.equal(isImportTokenValid('Bearer wrong', 's3cret-token'), false);
    assert.equal(isImportTokenValid('s3cret-token', 's3cret-token'), false);
    assert.equal(isImportTokenValid(undefined, 's3cret-token'), false);
  });
});

describe('decideRemoteImport', () => {
  it('creates new posts and never touches published ones', () => {
    assert.equal(decideRemoteImport(null), 'create');
    assert.equal(decideRemoteImport({ draft: false }), 'refuse-published');
    assert.equal(decideRemoteImport({ draft: false }, { overwrite: true }), 'refuse-published');
  });

  it('skips existing drafts unless overwrite is set', () => {
    assert.equal(decideRemoteImport({ draft: true }), 'skip');
    assert.equal(decideRemoteImport({ draft: true }, { overwrite: true }), 'update');
  });
});
