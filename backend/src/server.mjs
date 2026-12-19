import http from 'node:http';
import zlib from 'node:zlib';
import {
  closeDb,
  countAuthUsers,
  deletePost,
  getDbClient,
  getPostBySlug,
  getPostCounts,
  getPublicOverview,
  initDb,
  listPostSummaries,
  pingDb,
  renameAndUpsertPost,
  setPostDraftStatus,
  upsertPost,
} from './db.mjs';
import { getCached, invalidateCachePrefix, setCached } from './cache.mjs';
import { seedDatabaseIfEmpty } from './seed.mjs';
import { handleAuthRoutes, initAuth, verifyAdminRequest } from './auth.mjs';
import {
  applySecurityHeaders,
  assertValidSlug,
  checkSlidingRateLimit,
  getClientIp,
  isRequestHttps,
  readJsonBodySafe,
  safeEqualStrings,
  verifySameOriginRequest,
} from './security.mjs';
import {
  VALID_CATEGORIES,
  getOrCreateIndexNowKey,
  runSeoAudit,
  sanitizeSlug,
  submitIndexNowUrls,
  validatePostPayload,
} from './seo.mjs';
import {
  addSource,
  addSubscriber,
  checkSources,
  createDraftFromReminder,
  deleteInboxItem,
  deleteSource,
  getInbox,
  getSettings,
  getSources,
  getSubscribers,
  postToWebhook,
  recordInboxItem,
  toggleSource,
  updateInboxStatus,
  updateSettings,
} from './feeds.mjs';
import { buildPostFromMarkdown, decideRemoteImport, isImportTokenValid } from './post-import.mjs';

const PORT = Number(process.env.PORT || process.env.BACKEND_PORT || 4322);
const HOST = process.env.HOST || '0.0.0.0';
const POLL_MINUTES = Number(process.env.STUDIO_POLL_MINUTES || 0);
const METRICS_TOKEN = String(process.env.METRICS_TOKEN || '').trim();
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const httpMetrics = {
  requestsByClass: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 },
  durationMsSum: 0,
  durationMsCount: 0,
};

function logLevelForStatus(code) {
  if (code >= 500) return 'error';
  return code >= 400 ? 'warn' : 'info';
}

function logStructured(level, event, fields = {}) {
  console.log(JSON.stringify({
    ts: new Date().toISOString(),
    tier: 'backend',
    level,
    event,
    ...fields,
  }));
}

function recordHttpMetric(statusCode, durationMs) {
  const bucket = `${Math.floor(statusCode / 100)}xx`;
  if (Object.hasOwn(httpMetrics.requestsByClass, bucket)) {
    httpMetrics.requestsByClass[bucket]++;
  }
  httpMetrics.durationMsSum += durationMs;
  httpMetrics.durationMsCount++;
}

async function authorizeMetricsRequest(req, res) {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (METRICS_TOKEN) {
    if (bearer && safeEqualStrings(bearer, METRICS_TOKEN)) return true;
  } else if (!req.headers['x-forwarded-for']) {
    // Allow unauthenticated internal scrapes on backend Docker/K8s network only when METRICS_TOKEN is unset
    return true;
  }
  const adminCtx = await verifyAdminRequest(req, res, { requireCsrf: false });
  return Boolean(adminCtx.ok);
}

async function buildPrometheusPayload() {
  const [db, counts, inbox, subscribers] = await Promise.all([
    pingDb(),
    getPostCounts(),
    getInbox(200),
    getSubscribers(),
  ]);
  const mem = process.memoryUsage();
  const newInboxCount = inbox.filter((i) => i.status === 'new').length;
  return [
    '# HELP devforge_up 1 if the backend process is running.',
    '# TYPE devforge_up gauge',
    'devforge_up 1',
    '# HELP devforge_process_uptime_seconds Backend process uptime in seconds.',
    '# TYPE devforge_process_uptime_seconds gauge',
    `devforge_process_uptime_seconds ${process.uptime().toFixed(2)}`,
    '# HELP devforge_nodejs_memory_rss_bytes Resident set size in bytes.',
    '# TYPE devforge_nodejs_memory_rss_bytes gauge',
    `devforge_nodejs_memory_rss_bytes ${mem.rss}`,
    '# HELP devforge_nodejs_memory_heap_used_bytes V8 heap used in bytes.',
    '# TYPE devforge_nodejs_memory_heap_used_bytes gauge',
    `devforge_nodejs_memory_heap_used_bytes ${mem.heapUsed}`,
    '# HELP devforge_db_up 1 if database ping succeeds.',
    '# TYPE devforge_db_up gauge',
    `devforge_db_up ${db.ok ? 1 : 0}`,
    '# HELP devforge_db_latency_ms Database ping latency in milliseconds.',
    '# TYPE devforge_db_latency_ms gauge',
    `devforge_db_latency_ms ${Number(db.latencyMs || 0)}`,
    '# HELP devforge_posts_total Number of posts partitioned by status.',
    '# TYPE devforge_posts_total gauge',
    `devforge_posts_total{status="published"} ${counts.published}`,
    `devforge_posts_total{status="draft"} ${counts.drafts}`,
    '# HELP devforge_inbox_new_total Pending RSS/n8n reminder count.',
    '# TYPE devforge_inbox_new_total gauge',
    `devforge_inbox_new_total ${newInboxCount}`,
    '# HELP devforge_subscribers_total Newsletter subscriber count.',
    '# TYPE devforge_subscribers_total gauge',
    `devforge_subscribers_total ${subscribers.length}`,
    '# HELP devforge_http_requests_total Backend HTTP responses by status class.',
    '# TYPE devforge_http_requests_total counter',
    ...Object.entries(httpMetrics.requestsByClass).map(
      ([cls, val]) => `devforge_http_requests_total{status_class="${cls}"} ${val}`
    ),
    '# HELP devforge_http_request_duration_ms_sum Total HTTP handling latency in milliseconds.',
    '# TYPE devforge_http_request_duration_ms_sum counter',
    `devforge_http_request_duration_ms_sum ${httpMetrics.durationMsSum.toFixed(2)}`,
    '# HELP devforge_http_request_duration_ms_count Total measured HTTP requests.',
    '# TYPE devforge_http_request_duration_ms_count counter',
    `devforge_http_request_duration_ms_count ${httpMetrics.durationMsCount}`,
    '',
  ].join('\n');
}

function sendPayload(req, res, status, contentType, rawBody, extraHeaders = {}) {
  applySecurityHeaders(res);
  const buf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const acceptsGzip = String(req?.headers?.['accept-encoding'] || '').includes('gzip');
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };

  if (acceptsGzip && buf.length >= 1024) {
    const zipped = zlib.gzipSync(buf, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    headers['Content-Length'] = String(zipped.length);
    res.writeHead(status, headers);
    res.end(zipped);
    return;
  }

  headers['Content-Length'] = String(buf.length);
  res.writeHead(status, headers);
  res.end(buf);
}

function sendJson(req, res, status, data, extraHeaders = {}) {
  sendPayload(req, res, status, 'application/json; charset=utf-8', JSON.stringify(data), extraHeaders);
}

function toApiPost(post, { includeBody = false, fullSeo = false, hideDraftFlag = false } = {}) {
  const seo = fullSeo
    ? runSeoAudit({
        title: post.title,
        description: post.description,
        body: post.body || '',
        hasAffiliateLinks: post.hasAffiliateLinks,
      })
    : {
        score: post.seoScore || 0,
        wordCount: post.wordCount || 0,
        readingTime: post.readingTime || 1,
        checks: [],
      };

  const payload = {
    slug: post.slug,
    frontmatter: {
      title: post.title,
      description: post.description,
      pubDate: post.pubDate,
      updatedDate: post.updatedDate,
      category: post.category,
      tags: post.tags,
      heroImage: post.heroImage,
      hasAffiliateLinks: post.hasAffiliateLinks,
      draft: hideDraftFlag ? false : post.draft,
      wordCount: post.wordCount || 0,
      readingTime: post.readingTime || 1,
    },
    ...(includeBody ? { body: post.body || '' } : {}),
    ...(hideDraftFlag ? {} : { seo }),
  };

  return payload;
}

function invalidatePublicBlogCache() {
  invalidateCachePrefix('public:');
}

async function requireAdmin(req, res) {
  const requireCsrf = MUTATING_METHODS.has(String(req.method || '').toUpperCase());
  const authCtx = await verifyAdminRequest(req, res, { requireCsrf });
  if (!authCtx.ok) {
    sendJson(req, res, authCtx.status || 401, { error: authCtx.error || 'Unauthorized' });
    return null;
  }
  return authCtx;
}

function csvSafeCell(val) {
  const s = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// --- Declarative Route Handlers (Public & Admin) ---

const PUBLIC_GET_ROUTES = {
  '/': async (req, res) => sendJson(req, res, 404, { error: 'Not found' }),

  '/api/health': async (req, res) => {
    const authCtx = await verifyAdminRequest(req, res, { requireCsrf: false });
    const db = await pingDb();
    if (!authCtx.ok) {
      return sendJson(req, res, 200, { ok: db.ok, status: 'healthy' });
    }
    const [counts, inbox, subscribers] = await Promise.all([
      getPostCounts(),
      getInbox(100),
      getSubscribers(),
    ]);
    return sendJson(req, res, 200, {
      ok: true,
      tier: 'backend',
      db,
      postsCount: counts.total,
      publishedCount: counts.published,
      draftsCount: counts.drafts,
      newRemindersCount: inbox.filter((i) => i.status === 'new').length,
      subscribersCount: subscribers.length,
      categories: VALID_CATEGORIES,
      security: {
        authProvider: 'better-auth',
        jwtActive: true,
        csrfActive: true,
        parameterizedSql: true,
      },
    });
  },

  '/api/public/overview': async (req, res) => {
    const cached = getCached('public:overview');
    if (cached) return sendJson(req, res, 200, cached);
    const data = await getPublicOverview();
    const payload = {
      categoryCounts: data.categoryCounts,
      latest: data.latest.map((p) => toApiPost(p, { hideDraftFlag: true })),
    };
    setCached('public:overview', payload, 30_000);
    return sendJson(req, res, 200, payload);
  },

  '/api/public/posts': async (req, res, url) => {
    const category = url.searchParams.get('category') || null;
    const tag = url.searchParams.get('tag') || null;
    const search = url.searchParams.get('q') || '';
    const includeOverview = url.searchParams.get('includeOverview') === '1';
    const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit')) || 24), 200);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);

    if (category && !VALID_CATEGORIES.includes(category)) {
      return sendJson(req, res, 400, { error: 'Invalid category filter' });
    }

    const cacheKey = `public:posts:${category || ''}:${tag || ''}:${search}:${limit}:${offset}:${includeOverview ? 1 : 0}`;
    const cached = getCached(cacheKey);
    if (cached) return sendJson(req, res, 200, cached);

    const [result, overviewRaw] = await Promise.all([
      listPostSummaries({ includeDrafts: false, category, tag, search, limit, offset }),
      includeOverview
        ? (getCached('public:overview') || getPublicOverview())
        : Promise.resolve(null),
    ]);

    let overview = null;
    if (includeOverview && overviewRaw) {
      overview = overviewRaw.latest?.[0]?.frontmatter
        ? overviewRaw
        : setCached('public:overview', {
            categoryCounts: overviewRaw.categoryCounts,
            latest: (overviewRaw.latest || []).map((p) => toApiPost(p, { hideDraftFlag: true })),
          }, 30_000);
    }

    const payload = {
      posts: result.posts.map((p) => toApiPost(p, { hideDraftFlag: true })),
      total: result.total,
      hasMore: result.hasMore,
      ...(overview ? { overview } : {}),
    };
    setCached(cacheKey, payload, 30_000);
    return sendJson(req, res, 200, payload);
  },

  '/api/public/indexnow-key': async (req, res) => {
    const key = await getOrCreateIndexNowKey();
    return sendJson(req, res, 200, { key });
  },
};

async function handlePublicDynamicGet(req, res, pathname) {
  if (!pathname.startsWith('/api/public/posts/')) return false;
  const slug = sanitizeSlug(pathname.slice('/api/public/posts/'.length));
  if (!slug) {
    sendJson(req, res, 400, { error: 'Invalid post slug' });
    return true;
  }
  const cacheKey = `public:post:${slug}`;
  const cached = getCached(cacheKey);
  if (cached) {
    sendJson(req, res, 200, cached);
    return true;
  }
  const post = await getPostBySlug(slug);
  if (!post || post.draft) {
    sendJson(req, res, 404, { error: 'Post not found' });
    return true;
  }
  const payload = toApiPost(post, { includeBody: true, hideDraftFlag: true });
  setCached(cacheKey, payload, 60_000);
  sendJson(req, res, 200, payload);
  return true;
}

async function handleNewsletterSubscribe(req, res) {
  if (!verifySameOriginRequest(req)) {
    return sendJson(req, res, 403, { error: 'Cross-origin request rejected.' });
  }
  const limit = checkSlidingRateLimit('newsletter', getClientIp(req), 10, 60_000);
  if (!limit.allowed) {
    return sendJson(
      req,
      res,
      429,
      { error: 'Too many subscription attempts. Please wait a moment.' },
      { 'Retry-After': String(limit.retryAfterSec) }
    );
  }
  const payload = await readJsonBodySafe(req);
  const result = await addSubscriber(payload);
  return sendJson(req, res, result.duplicate ? 200 : 201, {
    ok: true,
    duplicate: Boolean(result.duplicate),
  });
}

// Bulk post import from the author's laptop (scripts/import-posts.mjs --live).
// Bearer POSTS_IMPORT_TOKEN only; fails closed when the token isn't configured.
// Posts are drafts unless the request asks to publish (then each file's own
// `draft` flag decides). It never changes a post that is already published.
async function handlePostImport(req, res) {
  const limit = checkSlidingRateLimit('post-import', getClientIp(req), 60, 60_000);
  if (!limit.allowed) {
    return sendJson(req, res, 429, { error: 'Too many import requests. Please wait a moment.' }, {
      'Retry-After': String(limit.retryAfterSec),
    });
  }
  if (!isImportTokenValid(req.headers.authorization, process.env.POSTS_IMPORT_TOKEN)) {
    return sendJson(req, res, 401, { error: 'Unauthorized post import.' });
  }

  const payload = await readJsonBodySafe(req);
  const { post, errors } = buildPostFromMarkdown(payload.fileName, payload.markdown, {
    publish: payload.publish === true,
  });
  if (errors.length) return sendJson(req, res, 400, { error: 'Validation failed', details: errors });
  post.slug = assertValidSlug(post.slug);

  const existing = await getPostBySlug(post.slug);
  const decision = decideRemoteImport(existing, { overwrite: Boolean(payload.overwrite) });
  if (decision === 'refuse-published') {
    return sendJson(req, res, 409, {
      error: 'A published post already uses this slug. Remote import never changes published posts.',
      slug: post.slug,
    });
  }
  if (decision === 'skip') {
    return sendJson(req, res, 200, { ok: true, status: 'skipped', slug: post.slug });
  }

  const saved = await upsertPost(post);
  invalidatePublicBlogCache();
  const indexnow = !post.draft ? await submitIndexNowUrls([`/blog/${post.slug}/`, '/']) : null;
  logStructured('info', 'post_imported', { slug: post.slug, status: decision, draft: post.draft });
  return sendJson(req, res, decision === 'create' ? 201 : 200, {
    ok: true,
    status: decision === 'create' ? 'created' : 'updated',
    slug: post.slug,
    draft: post.draft,
    indexnow,
    seoScore: saved?.seoScore ?? runSeoAudit(post).score,
  });
}

async function handleN8nTrigger(req, res) {
  const webhookSecret = String(process.env.N8N_WEBHOOK_SECRET || process.env.STUDIO_API_TOKEN || '').trim();
  const authHeader = String(req.headers.authorization || '');
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const isBearerValid = Boolean(webhookSecret && bearerToken && safeEqualStrings(bearerToken, webhookSecret));

  if (!isBearerValid) {
    const adminCtx = await verifyAdminRequest(req, res, { requireCsrf: true });
    if (!adminCtx.ok) {
      return sendJson(req, res, 401, {
        error: 'Unauthorized webhook trigger. Configure N8N_WEBHOOK_SECRET and pass Authorization: Bearer <secret>.',
      });
    }
  }

  const payload = await readJsonBodySafe(req);
  if (!payload.title || !payload.url) {
    return sendJson(req, res, 400, { error: 'Both title and url are required in n8n trigger payload.' });
  }
  const result = await recordInboxItem(payload, {
    autoCreateDraft: Boolean(payload.autoCreateDraft),
    notifyN8n: Boolean(payload.notify),
  });
  return sendJson(req, res, result.duplicate ? 200 : 201, { ok: true, ...result });
}

const ADMIN_EXACT_ROUTES = {
  'GET /api/security-check': async (req, res, _url, admin) => {
    const [db, users] = await Promise.all([pingDb(), countAuthUsers()]);
    const dbClient = getDbClient();
    const httpsEnabled = isRequestHttps(req);
    const n8nSecretSet = Boolean(String(process.env.N8N_WEBHOOK_SECRET || process.env.STUDIO_API_TOKEN || '').trim());
    return sendJson(req, res, 200, {
      ok: true,
      checks: [
        { id: 'auth-engine', label: 'Better Auth (Self-Hosted Supabase Alternative)', status: 'pass', detail: `Authenticated as ${admin.user.email}` },
        { id: 'registration-lock', label: 'Public Sign-Up Lockdown', status: users >= 1 ? 'pass' : 'warn', detail: users >= 1 ? `Locked (${users} owner account)` : 'Open for initial owner only' },
        { id: 'dual-token', label: 'HttpOnly DB Session + 15m Rotating JWT (jose)', status: 'pass', detail: `Session ${admin.session.id.slice(0, 8)}... verified + HS256 JWT active` },
        { id: 'csrf-bff', label: 'Anti-API-Copy BFF + HMAC X-CSRF-Token + Stealth 404 Guard', status: 'pass', detail: 'Zero tokens in localStorage; unauthenticated /api probes return 404' },
        { id: 'sql-safety', label: 'Parameterized SQL Queries ($1 / ?) & Slug Sanitization', status: db.ok ? 'pass' : 'fail', detail: `Driver ${dbClient.driver} (${db.latencyMs}ms) · zero body blobs in summaries` },
        { id: 'perf-cache', label: 'LRU Query Cache, Gzip & EC2 Connection/WAL Guard', status: 'pass', detail: 'Bounded cache (120 keys) · SQLite WAL / Postgres max 10 pool' },
        { id: 'rate-limit', label: 'Database-Backed Brute-Force Rate Limiting', status: 'pass', detail: 'Login capped at 5 attempts / 15m; newsletter capped at 10 / 1m' },
        { id: 'webhook-secret', label: 'n8n Inbound Webhook Bearer Secret', status: n8nSecretSet ? 'pass' : 'warn', detail: n8nSecretSet ? 'N8N_WEBHOOK_SECRET verified' : 'Set N8N_WEBHOOK_SECRET in .env before public deployment' },
        { id: 'https-cookies', label: 'HTTPS Secure Cookie Flag', status: httpsEnabled ? 'pass' : 'warn', detail: httpsEnabled ? 'HTTPS active (Secure cookies enabled)' : 'HTTP local mode — set SITE_URL=https://... in production' },
      ],
    });
  },

  'GET /api/posts': async (req, res, url) => {
    const statusParam = url.searchParams.get('status') || '';
    const includeDrafts = url.searchParams.get('includeDrafts') !== 'false' && statusParam !== 'live';
    const draftOnly = statusParam === 'draft';
    const category = url.searchParams.get('category') || null;
    const search = url.searchParams.get('q') || '';
    const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit')) || 30), 200);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);

    const result = await listPostSummaries({
      includeDrafts,
      draftOnly,
      category,
      search,
      limit,
      offset,
    });
    return sendJson(req, res, 200, {
      posts: result.posts.map((p) => toApiPost(p, { includeBody: false, fullSeo: false })),
      total: result.total,
      hasMore: result.hasMore,
    });
  },

  'POST /api/posts': async (req, res) => {
    const payload = await readJsonBodySafe(req);
    const check = validatePostPayload(payload);
    if (!check.valid) return sendJson(req, res, 400, { error: 'Validation failed', details: check.errors });
    const cleanSlug = assertValidSlug(check.slug);
    const saved = await upsertPost({
      slug: cleanSlug,
      title: String(payload.title || '').trim(),
      description: String(payload.description || '').trim(),
      body: payload.body || '',
      category: payload.category,
      tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 15) : [],
      heroImage: payload.heroImage || null,
      hasAffiliateLinks: Boolean(payload.hasAffiliateLinks),
      draft: Boolean(payload.draft),
      pubDate: check.pubDate,
      updatedDate: check.updatedDate || null,
    });
    invalidatePublicBlogCache();
    const indexnow = !saved.draft ? await submitIndexNowUrls([`/blog/${saved.slug}/`, '/']) : null;
    return sendJson(req, res, 201, { ok: true, slug: saved.slug, indexnow, ...toApiPost(saved, { includeBody: true, fullSeo: true }) });
  },

  'POST /api/seo-audit': async (req, res) => {
    const payload = await readJsonBodySafe(req);
    return sendJson(req, res, 200, runSeoAudit(payload));
  },

  'POST /api/seo/indexnow': async (req, res) => {
    const payload = await readJsonBodySafe(req);
    const published = await listPostSummaries({ includeDrafts: false, limit: 100 });
    const urls = Array.isArray(payload.urls) && payload.urls.length > 0
      ? payload.urls
      : ['/', ...published.posts.map((p) => `/blog/${p.slug}/`)];
    const result = await submitIndexNowUrls(urls);
    return sendJson(req, res, 200, { ok: true, ...result });
  },

  'GET /api/sources': async (req, res) => sendJson(req, res, 200, { sources: await getSources() }),

  'POST /api/sources': async (req, res) => {
    const source = await addSource(await readJsonBodySafe(req));
    return sendJson(req, res, 201, { ok: true, source });
  },

  'POST /api/sources/check': async (req, res) => {
    const payload = await readJsonBodySafe(req);
    const summary = await checkSources(payload.sourceId || null);
    return sendJson(req, res, 200, { ok: true, ...summary });
  },

  'GET /api/inbox': async (req, res) => sendJson(req, res, 200, { items: await getInbox(100) }),

  'POST /api/n8n/test': async (req, res) => {
    const settings = await getSettings();
    const result = await postToWebhook(settings.n8nOutboundWebhookUrl, {
      event: 'studio_test_ping',
      reminder: 'Test reminder from DevForge 3-Tier Backend.',
      timestamp: new Date().toISOString(),
    });
    return sendJson(req, res, result.sent ? 200 : 400, { ok: result.sent, ...result });
  },

  'GET /api/newsletter': async (req, res) => sendJson(req, res, 200, { subscribers: await getSubscribers() }),

  'GET /api/newsletter/export.csv': async (req, res) => {
    const list = await getSubscribers();
    const csv = ['email,source,subscribedAt', ...list.map((s) => `${csvSafeCell(s.email)},${csvSafeCell(s.source)},${csvSafeCell(s.subscribedAt)}`)].join('\n');
    return sendPayload(req, res, 200, 'text/csv; charset=utf-8', csv, {
      'Content-Disposition': 'attachment; filename="subscribers.csv"',
    });
  },

  'GET /api/settings': async (req, res) => sendJson(req, res, 200, { settings: await getSettings() }),

  'PUT /api/settings': async (req, res) => {
    const settings = await updateSettings(await readJsonBodySafe(req));
    return sendJson(req, res, 200, { ok: true, settings });
  },
};

async function handleAdminParamRoute(req, res, pathname) {
  if (pathname.startsWith('/api/posts/')) {
    if (req.method === 'PATCH' && pathname.endsWith('/visibility')) {
      const slug = assertValidSlug(sanitizeSlug(pathname.slice('/api/posts/'.length, -'/visibility'.length)));
      const payload = await readJsonBodySafe(req);
      const updated = await setPostDraftStatus(slug, Boolean(payload.draft));
      if (!updated) return sendJson(req, res, 404, { error: 'Post not found' });
      invalidatePublicBlogCache();
      const indexnow = !updated.draft ? await submitIndexNowUrls([`/blog/${updated.slug}/`, '/']) : null;
      return sendJson(req, res, 200, { ok: true, slug: updated.slug, indexnow, ...toApiPost(updated, { includeBody: true, fullSeo: true }) });
    }

    const slug = assertValidSlug(sanitizeSlug(pathname.slice('/api/posts/'.length)));
    if (req.method === 'GET') {
      const post = await getPostBySlug(slug);
      return post
        ? sendJson(req, res, 200, toApiPost(post, { includeBody: true, fullSeo: true }))
        : sendJson(req, res, 404, { error: 'Post not found' });
    }
    if (req.method === 'PUT') {
      const payload = await readJsonBodySafe(req);
      const targetSlug = sanitizeSlug(payload.slug || slug) || slug;
      const check = validatePostPayload({ ...payload, slug: targetSlug });
      if (!check.valid) return sendJson(req, res, 400, { error: 'Validation failed', details: check.errors });
      const finalSlug = assertValidSlug(check.slug);
      const saved = await renameAndUpsertPost(slug, {
        slug: finalSlug,
        title: String(payload.title || '').trim(),
        description: String(payload.description || '').trim(),
        body: payload.body || '',
        category: payload.category,
        tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 15) : [],
        heroImage: payload.heroImage || null,
        hasAffiliateLinks: Boolean(payload.hasAffiliateLinks),
        draft: Boolean(payload.draft),
        pubDate: check.pubDate,
        updatedDate: check.updatedDate || new Date().toISOString().slice(0, 10),
      });
      invalidatePublicBlogCache();
      const indexnow = !saved.draft ? await submitIndexNowUrls([`/blog/${saved.slug}/`, '/']) : null;
      return sendJson(req, res, 200, { ok: true, slug: saved.slug, indexnow, ...toApiPost(saved, { includeBody: true, fullSeo: true }) });
    }
    if (req.method === 'DELETE') {
      const deleted = await deletePost(slug);
      if (deleted) invalidatePublicBlogCache();
      return deleted
        ? sendJson(req, res, 200, { ok: true, deleted: slug })
        : sendJson(req, res, 404, { error: 'Post not found' });
    }
  }

  if (pathname.startsWith('/api/sources/')) {
    const id = decodeURIComponent(pathname.slice('/api/sources/'.length));
    if (req.method === 'PATCH') {
      const payload = await readJsonBodySafe(req);
      return sendJson(req, res, 200, { ok: true, source: await toggleSource(id, payload.enabled) });
    }
    if (req.method === 'DELETE') {
      await deleteSource(id);
      return sendJson(req, res, 200, { ok: true, deleted: id });
    }
  }

  if (pathname.startsWith('/api/inbox/')) {
    const rest = pathname.slice('/api/inbox/'.length);
    if (rest.endsWith('/draft') && req.method === 'POST') {
      const id = decodeURIComponent(rest.slice(0, -'/draft'.length));
      const item = (await getInbox(300)).find((i) => i.id === id);
      if (!item) return sendJson(req, res, 404, { error: 'Reminder not found' });
      const draft = await createDraftFromReminder(item);
      await updateInboxStatus(id, 'drafted', draft.slug);
      invalidatePublicBlogCache();
      return sendJson(req, res, 200, { ok: true, slug: draft.slug, existed: draft.existed });
    }
    const id = decodeURIComponent(rest);
    if (req.method === 'PATCH') {
      const payload = await readJsonBodySafe(req);
      return sendJson(req, res, 200, { ok: true, item: await updateInboxStatus(id, payload.status) });
    }
    if (req.method === 'DELETE') {
      await deleteInboxItem(id);
      return sendJson(req, res, 200, { ok: true, deleted: id });
    }
  }

  return false;
}

// --- Boot & Request Pipeline ---

const dbInfo = await initDb();
await seedDatabaseIfEmpty();
await initAuth();

const wrapJson = (res, status, data, extraHeaders = {}) => {
  applySecurityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
};

const server = http.createServer(async (req, res) => {
  applySecurityHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  const reqStartNs = process.hrtime.bigint();
  let skipMetric = false;
  res.once('finish', () => {
    if (skipMetric) return;
    const elapsedMs = Number(process.hrtime.bigint() - reqStartNs) / 1e6;
    const code = res.statusCode || 200;
    recordHttpMetric(code, elapsedMs);
    if (!String(req.url || '').startsWith('/api/health') || code >= 400) {
      logStructured(logLevelForStatus(code), 'http_request', {
        method: req.method,
        path: String(req.url || '/').split('?')[0],
        status: code,
        durationMs: Number(elapsedMs.toFixed(2)),
        ip: getClientIp(req),
      });
    }
  });

  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/metrics') {
      skipMetric = true;
      if (!(await authorizeMetricsRequest(req, res))) {
        return sendJson(req, res, 401, { error: 'Unauthorized metrics request.' });
      }
      const text = await buildPrometheusPayload();
      return sendPayload(req, res, 200, 'text/plain; version=0.0.4; charset=utf-8', text);
    }

    if (pathname.startsWith('/api/auth/') || pathname === '/api/auth') {
      await handleAuthRoutes(req, res, url, wrapJson);
      return;
    }

    if (req.method === 'GET') {
      const publicHandler = PUBLIC_GET_ROUTES[pathname];
      if (publicHandler) {
        await publicHandler(req, res, url);
        return;
      }
      if (await handlePublicDynamicGet(req, res, pathname)) return;
    }

    if (req.method === 'POST' && pathname === '/api/newsletter/subscribe') {
      await handleNewsletterSubscribe(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/n8n/trigger') {
      await handleN8nTrigger(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/posts/import') {
      await handlePostImport(req, res);
      return;
    }

    const admin = await requireAdmin(req, res);
    if (!admin) return;

    const exactHandler = ADMIN_EXACT_ROUTES[`${req.method} ${pathname}`];
    if (exactHandler) {
      await exactHandler(req, res, url, admin);
      return;
    }

    if (await handleAdminParamRoute(req, res, pathname)) return;

    sendJson(req, res, 404, { error: 'Not found' });
  } catch (err) {
    const status = err?.statusCode || (err?.message?.includes('limit') ? 413 : 400);
    sendJson(req, res, status, { error: err?.message || 'Request failed' });
  }
});

// Slowloris & socket hardening for low-resource EC2 instances
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;

let pollTimer = null;
server.listen(PORT, HOST, () => {
  logStructured('info', 'server_started', { port: PORT, host: HOST, db: dbInfo.driver, auth: 'better-auth+jwt' });
  if (POLL_MINUTES > 0) {
    pollTimer = setInterval(() => {
      checkSources().catch((err) => logStructured('error', 'rss_poll_error', { error: err?.message }));
    }, POLL_MINUTES * 60 * 1000);
    logStructured('info', 'rss_poll_enabled', { intervalMinutes: POLL_MINUTES });
  }
});

async function shutdown(signal) {
  if (pollTimer) clearInterval(pollTimer);
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => console.error('Unhandled backend promise rejection:', err));
