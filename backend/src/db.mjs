import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { runSeoAudit } from './seo.mjs';

const { Pool } = pg;
const USE_POSTGRES = Boolean(process.env.DATABASE_URL || process.env.PGHOST);

let pgPool = null;
let sqliteDb = null;

const SUMMARY_COLUMNS =
  'slug, title, description, category, tags, hero_image, has_affiliate_links, draft, word_count, seo_score, pub_date, updated_date, created_at, updated_at';

export function getDbClient() {
  return {
    driver: pgPool ? 'postgres' : 'sqlite',
    pgPool,
    sqliteDb,
  };
}

function parseTags(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return []; }
  }
  return [];
}

function mapPostRow(row, includeBody = true) {
  if (!row) return null;
  const wordCount = Number(row.word_count || 0);
  const readingTime = Math.max(1, Math.ceil(wordCount / 200));
  const out = {
    slug: row.slug,
    title: row.title,
    description: row.description,
    category: row.category,
    tags: parseTags(row.tags),
    heroImage: row.hero_image || null,
    hasAffiliateLinks: Boolean(row.has_affiliate_links),
    draft: Boolean(row.draft),
    wordCount,
    readingTime,
    seoScore: Number(row.seo_score || 0),
    pubDate: new Date(row.pub_date).toISOString(),
    updatedDate: row.updated_date ? new Date(row.updated_date).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
  if (includeBody) out.body = row.body ?? '';
  return out;
}

function mapSourceRow(row) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    category: row.category,
    enabled: Boolean(row.enabled),
    lastCheckedAt: row.last_checked_at ? new Date(row.last_checked_at).toISOString() : null,
    lastError: row.last_error || null,
  };
}

function mapInboxRow(row) {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    sourceName: row.source_name,
    category: row.category,
    pubDate: row.pub_date || '',
    summary: row.summary || '',
    status: row.status,
    draftSlug: row.draft_slug || null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function mapSubscriberRow(row) {
  return {
    email: row.email,
    source: row.source,
    subscribedAt: new Date(row.subscribed_at).toISOString(),
  };
}

// Unified database helpers so PostgreSQL and SQLite share clean repository queries
async function queryAll(pgSql, sqSql, params = []) {
  if (pgPool) {
    const res = await pgPool.query(pgSql, params);
    return res.rows;
  }
  return sqliteDb.prepare(sqSql).all(...params);
}

async function queryOne(pgSql, sqSql, params = []) {
  const rows = await queryAll(pgSql, sqSql, params);
  return rows[0] || null;
}

async function execWrite(pgSql, sqSql, params = []) {
  if (pgPool) {
    const res = await pgPool.query(pgSql, params);
    return { row: res.rows[0] || null, changes: res.rowCount || 0 };
  }
  const info = sqliteDb.prepare(sqSql).run(...params);
  return { row: null, changes: Number(info.changes || 0) };
}

const PG_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS posts (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('unity', 'ai-gamedev', 'play-store', 'cloud-devops')),
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  hero_image TEXT,
  has_affiliate_links BOOLEAN NOT NULL DEFAULT FALSE,
  draft BOOLEAN NOT NULL DEFAULT FALSE,
  word_count INTEGER NOT NULL DEFAULT 0,
  seo_score INTEGER NOT NULL DEFAULT 0,
  pub_date TIMESTAMPTZ NOT NULL,
  updated_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS word_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS seo_score INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_posts_published ON posts (draft, pub_date DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts (category, draft, pub_date DESC);
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('unity', 'ai-gamedev', 'play-store', 'cloud-devops')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_checked_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS inbox_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  category TEXT NOT NULL,
  pub_date TEXT,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'drafted', 'dismissed')),
  draft_slug TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_items (status, created_at DESC);
CREATE TABLE IF NOT EXISTS subscribers (
  email TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT '/',
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS auth_otp_challenges (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL
);
`;

const SQLITE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS posts (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('unity', 'ai-gamedev', 'play-store', 'cloud-devops')),
  tags TEXT NOT NULL DEFAULT '[]',
  hero_image TEXT,
  has_affiliate_links INTEGER NOT NULL DEFAULT 0,
  draft INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  seo_score INTEGER NOT NULL DEFAULT 0,
  pub_date TEXT NOT NULL,
  updated_date TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_posts_published ON posts (draft, pub_date DESC);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts (category, draft, pub_date DESC);
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS inbox_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  category TEXT NOT NULL,
  pub_date TEXT,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  draft_slug TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_items (status, created_at DESC);
CREATE TABLE IF NOT EXISTS subscribers (
  email TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT '/',
  subscribed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS auth_otp_challenges (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL
);
`;

async function ensureMetricsColumnsAndBackfill() {
  if (!pgPool) {
    const cols = sqliteDb.prepare('PRAGMA table_info(posts)').all().map((c) => c.name);
    if (!cols.includes('word_count')) {
      sqliteDb.exec('ALTER TABLE posts ADD COLUMN word_count INTEGER NOT NULL DEFAULT 0');
    }
    if (!cols.includes('seo_score')) {
      sqliteDb.exec('ALTER TABLE posts ADD COLUMN seo_score INTEGER NOT NULL DEFAULT 0');
    }
  }

  const unindexed = await queryAll(
    'SELECT slug, title, description, body, has_affiliate_links FROM posts WHERE word_count = 0 AND LENGTH(body) > 0',
    'SELECT slug, title, description, body, has_affiliate_links FROM posts WHERE word_count = 0 AND LENGTH(body) > 0'
  );
  for (const row of unindexed) {
    const audit = runSeoAudit({
      title: row.title,
      description: row.description,
      body: row.body,
      hasAffiliateLinks: Boolean(row.has_affiliate_links),
    });
    await execWrite(
      'UPDATE posts SET word_count = $2, seo_score = $3 WHERE slug = $1',
      'UPDATE posts SET word_count = ?, seo_score = ? WHERE slug = ?',
      [row.slug, audit.wordCount, audit.score]
    );
  }
}

/** PostgreSQL takes a real boolean; SQLite stores booleans as 1/0. */
function toDbBoolean(value) {
  if (pgPool) return Boolean(value);
  return value ? 1 : 0;
}

export async function initDb() {
  if (USE_POSTGRES) {
    const baseCfg = process.env.DATABASE_URL
      ? { connectionString: process.env.DATABASE_URL }
      : {
          host: process.env.PGHOST || 'database',
          port: Number(process.env.PGPORT || 5432),
          user: process.env.PGUSER || 'bloguser',
          password: process.env.PGPASSWORD || 'blogpass',
          database: process.env.PGDATABASE || 'blogdb',
        };
    pgPool = new Pool({
      ...baseCfg,
      max: Number(process.env.PG_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    let lastErr;
    for (let attempt = 1; attempt <= 15; attempt++) {
      try {
        await pgPool.query('SELECT 1');
        await pgPool.query(PG_SCHEMA_SQL);
        await ensureMetricsColumnsAndBackfill();
        return { driver: 'postgres' };
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    throw lastErr;
  }

  const { DatabaseSync } = await import('node:sqlite');
  const dbPath = path.resolve(process.env.SQLITE_PATH || path.join(process.cwd(), 'data', 'blog.db'));
  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
  sqliteDb.exec(SQLITE_SCHEMA_SQL);
  await ensureMetricsColumnsAndBackfill();
  return { driver: 'sqlite', path: dbPath };
}

export async function closeDb() {
  if (pgPool) await pgPool.end().catch(() => {});
  if (sqliteDb) try { sqliteDb.close(); } catch {}
}

export async function pingDb() {
  const start = Date.now();
  await queryOne('SELECT 1', 'SELECT 1 AS ok');
  return { ok: true, driver: pgPool ? 'postgres' : 'sqlite', latencyMs: Date.now() - start };
}

function buildPostFilter({ includeDrafts = true, category = null, draftOnly = false, search = '' }) {
  const pgCond = [];
  const sqCond = [];
  const pgParams = [];
  const sqParams = [];

  if (draftOnly) {
    pgCond.push('draft = TRUE');
    sqCond.push('draft = 1');
  } else if (!includeDrafts) {
    pgCond.push('draft = FALSE');
    sqCond.push('draft = 0');
  }

  if (category) {
    pgParams.push(category);
    sqParams.push(category);
    pgCond.push(`category = $${pgParams.length}`);
    sqCond.push('category = ?');
  }

  const q = String(search || '').trim();
  if (q) {
    const pattern = `%${q.toLowerCase()}%`;
    pgParams.push(pattern);
    const p = `$${pgParams.length}`;
    pgCond.push(`(LOWER(title) LIKE ${p} OR LOWER(slug) LIKE ${p} OR LOWER(description) LIKE ${p})`);
    sqParams.push(pattern, pattern, pattern);
    sqCond.push('(LOWER(title) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(description) LIKE ?)');
  }

  return {
    pgWhere: pgCond.length ? `WHERE ${pgCond.join(' AND ')}` : '',
    sqWhere: sqCond.length ? `WHERE ${sqCond.join(' AND ')}` : '',
    pgParams,
    sqParams,
  };
}

// Fast projection without markdown bodies (scales cleanly to 1,000+ articles on EC2)
export async function listPostSummaries({
  includeDrafts = true,
  draftOnly = false,
  category = null,
  tag = null,
  search = '',
  limit = 50,
  offset = 0,
} = {}) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 200);
  const safeOffset = Math.max(0, Number(offset) || 0);
  const f = buildPostFilter({ includeDrafts, draftOnly, category, search });

  // Tag filtering checks normalized JSON array efficiently in app layer when tag is requested
  if (tag) {
    const allRows = await queryAll(
      `SELECT ${SUMMARY_COLUMNS} FROM posts ${f.pgWhere} ORDER BY pub_date DESC`,
      `SELECT ${SUMMARY_COLUMNS} FROM posts ${f.sqWhere} ORDER BY pub_date DESC`,
      pgPool ? f.pgParams : f.sqParams
    );
    const targetTag = String(tag).toLowerCase();
    const matched = allRows
      .map((r) => mapPostRow(r, false))
      .filter((p) => p.tags.some((t) => t.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-') === targetTag));
    return {
      posts: matched.slice(safeOffset, safeOffset + safeLimit),
      total: matched.length,
      hasMore: safeOffset + safeLimit < matched.length,
    };
  }

  const countRow = await queryOne(
    `SELECT COUNT(*)::int AS total FROM posts ${f.pgWhere}`,
    `SELECT COUNT(*) AS total FROM posts ${f.sqWhere}`,
    pgPool ? f.pgParams : f.sqParams
  );
  const total = Number(countRow?.total || 0);

  const pgLim = `$${f.pgParams.length + 1}`;
  const pgOff = `$${f.pgParams.length + 2}`;
  const rows = await queryAll(
    `SELECT ${SUMMARY_COLUMNS} FROM posts ${f.pgWhere} ORDER BY pub_date DESC LIMIT ${pgLim} OFFSET ${pgOff}`,
    `SELECT ${SUMMARY_COLUMNS} FROM posts ${f.sqWhere} ORDER BY pub_date DESC LIMIT ? OFFSET ?`,
    [...(pgPool ? f.pgParams : f.sqParams), safeLimit, safeOffset]
  );

  return {
    posts: rows.map((r) => mapPostRow(r, false)),
    total,
    hasMore: safeOffset + rows.length < total,
  };
}

export async function getPublicOverview() {
  const [counts, latest] = await Promise.all([
    queryAll(
      'SELECT category, COUNT(*)::int AS count FROM posts WHERE draft = FALSE GROUP BY category',
      'SELECT category, COUNT(*) AS count FROM posts WHERE draft = 0 GROUP BY category'
    ),
    queryAll(
      `SELECT ${SUMMARY_COLUMNS} FROM posts WHERE draft = FALSE ORDER BY pub_date DESC LIMIT 5`,
      `SELECT ${SUMMARY_COLUMNS} FROM posts WHERE draft = 0 ORDER BY pub_date DESC LIMIT 5`
    ),
  ]);

  const categoryCounts = {};
  for (const r of counts) categoryCounts[r.category] = Number(r.count || 0);
  return {
    categoryCounts,
    latest: latest.map((r) => mapPostRow(r, false)),
  };
}

export async function listPosts({ includeDrafts = true, category = null } = {}) {
  const f = buildPostFilter({ includeDrafts, category });
  const rows = await queryAll(
    `SELECT * FROM posts ${f.pgWhere} ORDER BY pub_date DESC`,
    `SELECT * FROM posts ${f.sqWhere} ORDER BY pub_date DESC`,
    pgPool ? f.pgParams : f.sqParams
  );
  return rows.map((r) => mapPostRow(r, true));
}

export async function getPostBySlug(slug) {
  const row = await queryOne(
    'SELECT * FROM posts WHERE slug = $1',
    'SELECT * FROM posts WHERE slug = ?',
    [slug]
  );
  return mapPostRow(row, true);
}

export async function upsertPost(post) {
  const tagsJson = JSON.stringify(Array.isArray(post.tags) ? post.tags : []);
  const pubIso = new Date(post.pubDate).toISOString();
  const updIso = post.updatedDate ? new Date(post.updatedDate).toISOString() : null;
  const audit = runSeoAudit({
    title: post.title,
    description: post.description,
    body: post.body || '',
    hasAffiliateLinks: Boolean(post.hasAffiliateLinks),
  });

  if (pgPool) {
    const res = await pgPool.query(
      `INSERT INTO posts (slug, title, description, body, category, tags, hero_image, has_affiliate_links, draft, word_count, seo_score, pub_date, updated_date, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, NOW())
       ON CONFLICT (slug) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         body = EXCLUDED.body,
         category = EXCLUDED.category,
         tags = EXCLUDED.tags,
         hero_image = EXCLUDED.hero_image,
         has_affiliate_links = EXCLUDED.has_affiliate_links,
         draft = EXCLUDED.draft,
         word_count = EXCLUDED.word_count,
         seo_score = EXCLUDED.seo_score,
         pub_date = EXCLUDED.pub_date,
         updated_date = EXCLUDED.updated_date,
         updated_at = NOW()
       RETURNING *`,
      [
        post.slug,
        post.title,
        post.description,
        post.body,
        post.category,
        tagsJson,
        post.heroImage || null,
        Boolean(post.hasAffiliateLinks),
        Boolean(post.draft),
        audit.wordCount,
        audit.score,
        pubIso,
        updIso,
      ]
    );
    return mapPostRow(res.rows[0], true);
  }

  sqliteDb
    .prepare(
      `INSERT INTO posts (slug, title, description, body, category, tags, hero_image, has_affiliate_links, draft, word_count, seo_score, pub_date, updated_date, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(slug) DO UPDATE SET
         title = excluded.title,
         description = excluded.description,
         body = excluded.body,
         category = excluded.category,
         tags = excluded.tags,
         hero_image = excluded.hero_image,
         has_affiliate_links = excluded.has_affiliate_links,
         draft = excluded.draft,
         word_count = excluded.word_count,
         seo_score = excluded.seo_score,
         pub_date = excluded.pub_date,
         updated_date = excluded.updated_date,
         updated_at = CURRENT_TIMESTAMP`
    )
    .run(
      post.slug,
      post.title,
      post.description,
      post.body,
      post.category,
      tagsJson,
      post.heroImage || null,
      post.hasAffiliateLinks ? 1 : 0,
      post.draft ? 1 : 0,
      audit.wordCount,
      audit.score,
      pubIso,
      updIso
    );

  return getPostBySlug(post.slug);
}

export async function renameAndUpsertPost(previousSlug, post) {
  if (!previousSlug || previousSlug === post.slug) return upsertPost(post);
  const existingTarget = await getPostBySlug(post.slug);
  if (existingTarget) throw new Error(`Slug "${post.slug}" already exists. Choose a unique slug.`);
  const saved = await upsertPost(post);
  await deletePost(previousSlug);
  return saved;
}

export async function setPostDraftStatus(slug, draft) {
  await execWrite(
    'UPDATE posts SET draft = $2, updated_date = COALESCE(updated_date, NOW()), updated_at = NOW() WHERE slug = $1',
    'UPDATE posts SET draft = ?, updated_date = COALESCE(updated_date, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE slug = ?',
    [slug, toDbBoolean(draft)]
  );
  return getPostBySlug(slug);
}

export async function deletePost(slug) {
  const res = await execWrite('DELETE FROM posts WHERE slug = $1', 'DELETE FROM posts WHERE slug = ?', [slug]);
  return res.changes > 0;
}

export async function getPostCounts() {
  const row = await queryOne(
    'SELECT COUNT(*)::int AS total, SUM(CASE WHEN draft = FALSE THEN 1 ELSE 0 END)::int AS published FROM posts',
    'SELECT COUNT(*) AS total, SUM(CASE WHEN draft = 0 THEN 1 ELSE 0 END) AS published FROM posts'
  );
  const total = Number(row?.total || 0);
  const published = Number(row?.published || 0);
  return { total, published, drafts: total - published };
}

export async function listSources() {
  const rows = await queryAll('SELECT * FROM sources ORDER BY created_at ASC', 'SELECT * FROM sources ORDER BY created_at ASC');
  return rows.map(mapSourceRow);
}

export async function insertSource(src) {
  await execWrite(
    'INSERT INTO sources (id, name, url, category, enabled) VALUES ($1, $2, $3, $4, $5)',
    'INSERT INTO sources (id, name, url, category, enabled) VALUES (?, ?, ?, ?, ?)',
    [src.id, src.name, src.url, src.category, toDbBoolean(src.enabled)]
  );
  const row = await queryOne('SELECT * FROM sources WHERE id = $1', 'SELECT * FROM sources WHERE id = ?', [src.id]);
  return mapSourceRow(row);
}

export async function setSourceEnabled(id, enabled) {
  await execWrite(
    'UPDATE sources SET enabled = $2 WHERE id = $1',
    'UPDATE sources SET enabled = ? WHERE id = ?',
    pgPool ? [id, Boolean(enabled)] : [enabled ? 1 : 0, id]
  );
  const row = await queryOne('SELECT * FROM sources WHERE id = $1', 'SELECT * FROM sources WHERE id = ?', [id]);
  return row ? mapSourceRow(row) : null;
}

export async function updateSourceCheckResult(id, lastError) {
  await execWrite(
    'UPDATE sources SET last_checked_at = NOW(), last_error = $2 WHERE id = $1',
    'UPDATE sources SET last_checked_at = CURRENT_TIMESTAMP, last_error = ? WHERE id = ?',
    [id, lastError || null]
  );
}

export async function removeSource(id) {
  await execWrite('DELETE FROM sources WHERE id = $1', 'DELETE FROM sources WHERE id = ?', [id]);
}

export async function listInbox(limit = 100) {
  const n = Math.min(Math.max(1, Number(limit) || 100), 300);
  const rows = await queryAll(
    'SELECT * FROM inbox_items ORDER BY created_at DESC LIMIT $1',
    'SELECT * FROM inbox_items ORDER BY created_at DESC LIMIT ?',
    [n]
  );
  return rows.map(mapInboxRow);
}

export async function findInboxByIdOrUrl(id, url) {
  const row = await queryOne(
    "SELECT * FROM inbox_items WHERE id = $1 OR ($2 <> '' AND url = $2) LIMIT 1",
    "SELECT * FROM inbox_items WHERE id = ? OR (? <> '' AND url = ?) LIMIT 1",
    pgPool ? [id, url || ''] : [id, url || '', url || '']
  );
  return row ? mapInboxRow(row) : null;
}

export async function insertInboxItem(item) {
  await execWrite(
    `INSERT INTO inbox_items (id, title, url, source_name, category, pub_date, summary, status, draft_slug)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    `INSERT INTO inbox_items (id, title, url, source_name, category, pub_date, summary, status, draft_slug)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      item.id,
      item.title,
      item.url,
      item.sourceName,
      item.category,
      item.pubDate,
      item.summary,
      item.status,
      item.draftSlug || null,
    ]
  );
  const row = await queryOne('SELECT * FROM inbox_items WHERE id = $1', 'SELECT * FROM inbox_items WHERE id = ?', [item.id]);
  return mapInboxRow(row);
}

export async function updateInboxItem(id, { status, draftSlug }) {
  await execWrite(
    'UPDATE inbox_items SET status = COALESCE($2, status), draft_slug = COALESCE($3, draft_slug) WHERE id = $1',
    'UPDATE inbox_items SET status = COALESCE(?, status), draft_slug = COALESCE(?, draft_slug) WHERE id = ?',
    pgPool ? [id, status || null, draftSlug || null] : [status || null, draftSlug || null, id]
  );
  const row = await queryOne('SELECT * FROM inbox_items WHERE id = $1', 'SELECT * FROM inbox_items WHERE id = ?', [id]);
  return row ? mapInboxRow(row) : null;
}

export async function removeInboxItem(id) {
  await execWrite('DELETE FROM inbox_items WHERE id = $1', 'DELETE FROM inbox_items WHERE id = ?', [id]);
}

export async function listSubscribers() {
  const rows = await queryAll(
    'SELECT * FROM subscribers ORDER BY subscribed_at DESC',
    'SELECT * FROM subscribers ORDER BY subscribed_at DESC'
  );
  return rows.map(mapSubscriberRow);
}

export async function insertSubscriber({ email, source }) {
  const existing = await queryOne('SELECT * FROM subscribers WHERE email = $1', 'SELECT * FROM subscribers WHERE email = ?', [email]);
  if (existing) return { duplicate: true, subscriber: mapSubscriberRow(existing) };
  await execWrite(
    'INSERT INTO subscribers (email, source) VALUES ($1, $2)',
    'INSERT INTO subscribers (email, source) VALUES (?, ?)',
    [email, source]
  );
  const row = await queryOne('SELECT * FROM subscribers WHERE email = $1', 'SELECT * FROM subscribers WHERE email = ?', [email]);
  return { duplicate: false, subscriber: mapSubscriberRow(row) };
}

export async function getSettingsMap() {
  const rows = await queryAll('SELECT key, value FROM settings', 'SELECT key, value FROM settings');
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

export async function setSetting(key, value) {
  await execWrite(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [key, String(value)]
  );
}

export async function countAuthUsers() {
  try {
    const row = await queryOne('SELECT COUNT(*)::int AS cnt FROM "user"', 'SELECT COUNT(*) AS cnt FROM "user"');
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

export async function listUserSessionsFromDb(userId) {
  return queryAll(
    'SELECT id, "userId", "expiresAt", "ipAddress", "userAgent", "createdAt", "updatedAt" FROM "session" WHERE "userId" = $1 ORDER BY "createdAt" DESC',
    'SELECT id, userId, expiresAt, ipAddress, userAgent, createdAt, updatedAt FROM "session" WHERE userId = ? ORDER BY createdAt DESC',
    [userId]
  );
}

export async function revokeSessionById(userId, sessionId) {
  const res = await execWrite(
    'DELETE FROM "session" WHERE id = $1 AND "userId" = $2',
    'DELETE FROM "session" WHERE id = ? AND userId = ?',
    [sessionId, userId]
  );
  return res.changes > 0;
}

// ---------- Email OTP challenges (second login factor; shared by all backend pods) ----------
export async function listExpiredOtpChallenges() {
  return queryAll(
    'SELECT id, kind, payload FROM auth_otp_challenges WHERE expires_at < $1',
    'SELECT id, kind, payload FROM auth_otp_challenges WHERE expires_at < ?',
    [Date.now()]
  );
}

export async function createOtpChallenge({ id, kind, email, codeHash, payload, expiresAt }) {
  await execWrite(
    'INSERT INTO auth_otp_challenges (id, kind, email, code_hash, payload, attempts, expires_at) VALUES ($1, $2, $3, $4, $5, 0, $6)',
    'INSERT INTO auth_otp_challenges (id, kind, email, code_hash, payload, attempts, expires_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    [id, kind, email, codeHash, payload, expiresAt]
  );
}

export async function getOtpChallenge(id) {
  const row = await queryOne(
    'SELECT id, kind, email, code_hash, payload, attempts, expires_at FROM auth_otp_challenges WHERE id = $1',
    'SELECT id, kind, email, code_hash, payload, attempts, expires_at FROM auth_otp_challenges WHERE id = ?',
    [id]
  );
  if (!row) return null;
  return { ...row, attempts: Number(row.attempts), expires_at: Number(row.expires_at) };
}

// Atomically consume one attempt; returns false once the limit is reached (race-safe).
export async function consumeOtpAttempt(id, maxAttempts) {
  const res = await execWrite(
    'UPDATE auth_otp_challenges SET attempts = attempts + 1 WHERE id = $1 AND attempts < $2',
    'UPDATE auth_otp_challenges SET attempts = attempts + 1 WHERE id = ? AND attempts < ?',
    [id, maxAttempts]
  );
  return res.changes > 0;
}

export async function deleteOtpChallenge(id) {
  const res = await execWrite('DELETE FROM auth_otp_challenges WHERE id = $1', 'DELETE FROM auth_otp_challenges WHERE id = ?', [id]);
  return res.changes > 0;
}
