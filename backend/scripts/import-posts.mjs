#!/usr/bin/env node
// Bulk-import blog posts from markdown files, into the local database or straight to the live site.
//
//   node scripts/import-posts.mjs [folder-or-file ...] [--live] [--dry-run] [--publish] [--overwrite]
//
// Each <slug>.md file uses the same frontmatter as seed-content/ (title, description,
// pubDate, category, tags, heroImage, hasAffiliateLinks, draft). The slug comes from
// the frontmatter `slug` field, or else the file name. Files starting with "_" are skipped.
// With no folder or file given, it imports <repo>/posts-import. It works from any directory.
//
//   --live       send the posts to the live website instead of the local database.
//                Needs LIVE_SITE_URL and POSTS_IMPORT_TOKEN, from the environment or the
//                repo's git-ignored .env. The live site only ever stores drafts and never
//                changes a published post; publish them in the Studio.
//   --dry-run    validate and report only; nothing is written or sent
//   --publish    local only: keep each file's own `draft` value (default: import as drafts)
//   --overwrite  replace drafts whose slug already exists (default: skip them)
//
// Local mode uses the same DB env vars as the server (DATABASE_URL / PG* for Postgres,
// else SQLite at backend/data/blog.db).
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDb, getPostBySlug, initDb, upsertPost } from '../src/db.mjs';
import { buildPostFromMarkdown } from '../src/post-import.mjs';
import { runSeoAudit } from '../src/seo.mjs';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(backendDir, '..');

// The server keeps SQLite at backend/data/blog.db (it runs with backend/ as cwd).
// Pin the same file so running this from the repo root doesn't create a second database.
if (!process.env.DATABASE_URL && !process.env.PGHOST && !process.env.SQLITE_PATH) {
  process.env.SQLITE_PATH = path.join(backendDir, 'data', 'blog.db');
}

const KNOWN_FLAGS = ['--live', '--dry-run', '--publish', '--overwrite'];
const USAGE =
  'Usage: node scripts/import-posts.mjs [folder-or-file ...] [--live] [--dry-run] [--publish] [--overwrite]';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const targets = args.filter((a) => !a.startsWith('--'));
if (!targets.length) targets.push(path.join(repoDir, 'posts-import'));
const live = flags.has('--live');
const dryRun = flags.has('--dry-run');
const publish = flags.has('--publish');
const overwrite = flags.has('--overwrite');

const unknown = [...flags].filter((f) => !KNOWN_FLAGS.includes(f));
if (unknown.length) {
  console.error(`Unknown option(s): ${unknown.join(', ')}\n${USAGE}`);
  process.exit(2);
}
if (live && publish) {
  console.error('--publish cannot be used with --live: the live site only takes drafts. Publish them in the Studio.');
  process.exit(2);
}

/** Read KEY=value pairs for the given keys from the repo's .env, without touching other variables. */
function readDotEnv(keys) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path.join(repoDir, '.env'), 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && keys.includes(m[1])) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

async function collectFiles() {
  const files = [];
  for (const target of targets) {
    const full = path.resolve(target);
    const stat = await fs.stat(full).catch(() => null);
    if (!stat) throw new Error(`Not found: ${full}`);
    if (stat.isDirectory()) {
      const entries = await fs.readdir(full, { withFileTypes: true });
      entries
        .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md') && !e.name.startsWith('_'))
        .map((e) => path.join(full, e.name))
        .sort()
        .forEach((f) => files.push(f));
    } else if (full.toLowerCase().endsWith('.md')) {
      files.push(full);
    } else {
      throw new Error(`Not a .md file or folder: ${full}`);
    }
  }
  return files;
}

function liveConfig() {
  const fromFile = readDotEnv(['LIVE_SITE_URL', 'POSTS_IMPORT_TOKEN']);
  const siteUrl = String(process.env.LIVE_SITE_URL || fromFile.LIVE_SITE_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.POSTS_IMPORT_TOKEN || fromFile.POSTS_IMPORT_TOKEN || '').trim();
  const missing = [!siteUrl && 'LIVE_SITE_URL', !token && 'POSTS_IMPORT_TOKEN'].filter(Boolean);
  if (missing.length) {
    throw new Error(`--live needs ${missing.join(' and ')}. Set them in ${path.join(repoDir, '.env')} or the environment.`);
  }
  if (!/^https?:\/\//.test(siteUrl)) throw new Error('LIVE_SITE_URL must start with http:// or https://');
  return { siteUrl, token };
}

async function sendToLive(cfg, fileName, markdown) {
  let res;
  try {
    res = await fetch(`${cfg.siteUrl}/api/posts/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify({ fileName, markdown, overwrite }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return { ok: false, message: `could not reach ${cfg.siteUrl} (${err?.cause?.code || err?.name || err?.message})` };
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, data };
  if (res.status === 404) {
    return { ok: false, message: 'HTTP 404: the live site does not have the import route yet (deploy the new backend and frontend).' };
  }
  if (res.status === 401) return { ok: false, message: 'HTTP 401: POSTS_IMPORT_TOKEN does not match the one on the server.' };
  const details = Array.isArray(data.details) ? `: ${data.details.join('; ')}` : '';
  return { ok: false, message: `HTTP ${res.status} ${data.error || ''}${details}`.trim() };
}

async function main() {
  const files = await collectFiles();
  if (!files.length) {
    console.log(`No .md files found in ${targets.join(', ')}`);
    return 0;
  }

  let cfg = null;
  if (live) {
    cfg = liveConfig();
    console.log(`Target: live site ${cfg.siteUrl}`);
    if (cfg.siteUrl.startsWith('http://')) {
      console.log('  (plain HTTP: the token is sent unencrypted; add HTTPS to the site when you can)');
    }
  } else {
    const db = await initDb();
    console.log(`Database: ${db.driver}${db.path ? ` (${db.path})` : ''}`);
  }
  console.log(`${dryRun ? '[dry run] ' : ''}Importing ${files.length} file(s)\n`);

  const seen = new Set();
  const counts = { created: 0, updated: 0, skipped: 0, failed: 0 };
  const fail = (name, lines) => {
    counts.failed++;
    console.log(`  FAIL  ${name}\n        ${[].concat(lines).join('\n        ')}`);
  };

  for (const file of files) {
    const name = path.basename(file);
    const markdown = await fs.readFile(file, 'utf8');
    const { post, errors } = buildPostFromMarkdown(name, markdown, { publish: live ? false : publish });
    if (post?.slug && seen.has(post.slug)) errors.push(`Duplicate slug "${post.slug}" in this import.`);
    if (post?.slug) seen.add(post.slug);
    if (errors.length) {
      fail(name, errors);
      continue;
    }

    const score = runSeoAudit(post).score;

    if (live) {
      if (dryRun) {
        counts.created++;
        console.log(`  OK    ${post.slug}  [valid, SEO ${score}]`);
        continue;
      }
      const result = await sendToLive(cfg, name, markdown);
      if (!result.ok) {
        fail(name, result.message);
        if (/HTTP 40[14]|could not reach/.test(result.message)) break; // same answer for every file
        continue;
      }
      const status = result.data.status;
      if (status === 'skipped') {
        counts.skipped++;
        console.log(`  SKIP  ${post.slug}  (already on the site as a draft; use --overwrite to replace)`);
      } else {
        counts[status === 'updated' ? 'updated' : 'created']++;
        console.log(`  ${status === 'updated' ? 'UPD ' : 'NEW '}  ${post.slug}  [draft, SEO ${result.data.seoScore ?? score}]`);
      }
      continue;
    }

    const exists = Boolean(await getPostBySlug(post.slug));
    if (exists && !overwrite) {
      counts.skipped++;
      console.log(`  SKIP  ${post.slug}  (already exists; use --overwrite to replace)`);
      continue;
    }
    if (!dryRun) await upsertPost(post);
    counts[exists ? 'updated' : 'created']++;
    console.log(`  ${exists ? 'UPD ' : 'NEW '}  ${post.slug}  [${post.draft ? 'draft' : 'published'}, SEO ${score}]`);
  }

  console.log(
    `\n${dryRun ? '[dry run, nothing written] ' : ''}created ${counts.created}, updated ${counts.updated}, ` +
      `skipped ${counts.skipped}, failed ${counts.failed}`
  );
  return counts.failed ? 1 : 0;
}

main()
  .then(async (code) => {
    await closeDb();
    process.exit(code);
  })
  .catch(async (err) => {
    console.error(err?.message || err);
    await closeDb();
    process.exit(1);
  });
