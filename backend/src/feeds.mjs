import crypto from 'node:crypto';
import {
  findInboxByIdOrUrl,
  getPostBySlug,
  getSettingsMap,
  insertInboxItem,
  insertSource,
  insertSubscriber,
  listInbox,
  listSources,
  listSubscribers,
  removeInboxItem,
  removeSource,
  setSetting,
  setSourceEnabled,
  updateInboxItem,
  updateSourceCheckResult,
  upsertPost,
} from './db.mjs';
import { assertSafeExternalUrl } from './security.mjs';
import { VALID_CATEGORIES, sanitizeSlug } from './seo.mjs';

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractAtomLink(block) {
  const alt = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (alt) return alt[1].trim();
  const anyHref = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (anyHref) return anyHref[1].trim();
  return extractTag(block, 'link');
}

export function parseFeedXml(xml) {
  const items = [];
  const rssMatches = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  if (rssMatches.length > 0) {
    for (const m of rssMatches) {
      const block = m[1];
      const title = extractTag(block, 'title');
      const link = extractTag(block, 'link') || extractAtomLink(block);
      const guid = extractTag(block, 'guid') || link;
      const pubDate = extractTag(block, 'pubDate') || extractTag(block, 'dc:date');
      const summary = extractTag(block, 'description') || extractTag(block, 'content:encoded');
      if (title && link) {
        items.push({ title, url: link, guid, pubDate, summary: summary.slice(0, 320) });
      }
    }
    return items;
  }

  const atomMatches = [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)];
  for (const m of atomMatches) {
    const block = m[1];
    const title = extractTag(block, 'title');
    const link = extractAtomLink(block);
    const guid = extractTag(block, 'id') || link;
    const pubDate = extractTag(block, 'published') || extractTag(block, 'updated');
    const summary = extractTag(block, 'summary') || extractTag(block, 'content');
    if (title && link) {
      items.push({ title, url: link, guid, pubDate, summary: summary.slice(0, 320) });
    }
  }
  return items;
}

export async function getSettings() {
  const map = await getSettingsMap();
  return {
    n8nOutboundWebhookUrl: process.env.N8N_WEBHOOK_URL || map.n8nOutboundWebhookUrl || '',
    n8nNewsletterWebhookUrl: process.env.N8N_NEWSLETTER_WEBHOOK_URL || map.n8nNewsletterWebhookUrl || '',
    autoCreateDraftOnTrigger: map.autoCreateDraftOnTrigger === 'true',
  };
}

export async function updateSettings(patch) {
  const current = await getSettings();
  const rawOutbound = String(patch.n8nOutboundWebhookUrl ?? current.n8nOutboundWebhookUrl).trim();
  const rawNewsletter = String(
    patch.n8nNewsletterWebhookUrl ?? current.n8nNewsletterWebhookUrl
  ).trim();
  const allowLocal = process.env.ALLOW_LOCAL_WEBHOOKS === 'true' || process.env.NODE_ENV !== 'production';

  const next = {
    n8nOutboundWebhookUrl: rawOutbound ? assertSafeExternalUrl(rawOutbound, { allowLocalhost: allowLocal }) : '',
    n8nNewsletterWebhookUrl: rawNewsletter ? assertSafeExternalUrl(rawNewsletter, { allowLocalhost: allowLocal }) : '',
    autoCreateDraftOnTrigger: Boolean(
      patch.autoCreateDraftOnTrigger ?? current.autoCreateDraftOnTrigger
    ),
  };
  await setSetting('n8nOutboundWebhookUrl', next.n8nOutboundWebhookUrl);
  await setSetting('n8nNewsletterWebhookUrl', next.n8nNewsletterWebhookUrl);
  await setSetting('autoCreateDraftOnTrigger', String(next.autoCreateDraftOnTrigger));
  return next;
}

export async function getSources() {
  return listSources();
}

export async function addSource(payload) {
  const name = String(payload.name || '').trim().slice(0, 120);
  const rawUrl = String(payload.url || '').trim();
  const category = VALID_CATEGORIES.includes(payload.category) ? payload.category : 'unity';

  if (!name || !rawUrl) {
    throw new Error('Source name and valid http(s) RSS/Atom URL are required.');
  }
  const allowLocal = process.env.NODE_ENV !== 'production';
  const url = assertSafeExternalUrl(rawUrl, { allowLocalhost: allowLocal });

  const sources = await listSources();
  const baseId = sanitizeSlug(name) || `feed-${Date.now()}`;
  const id = sources.some((s) => s.id === baseId) ? `${baseId}-${Date.now().toString(36)}` : baseId;
  return insertSource({ id, name, url, category, enabled: payload.enabled !== false });
}

export async function toggleSource(id, enabled) {
  const updated = await setSourceEnabled(id, enabled);
  if (!updated) throw new Error('Source not found');
  return updated;
}

export async function deleteSource(id) {
  await removeSource(id);
}

export async function getInbox() {
  return listInbox();
}

export async function postToWebhook(webhookUrl, body) {
  if (!webhookUrl) {
    return { sent: false, reason: 'No webhook URL configured' };
  }
  try {
    const allowLocal = process.env.ALLOW_LOCAL_WEBHOOKS === 'true' || process.env.NODE_ENV !== 'production';
    const safeUrl = assertSafeExternalUrl(webhookUrl, { allowLocalhost: allowLocal });
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return { sent: res.ok, status: res.status };
  } catch (err) {
    return { sent: false, reason: err?.message || 'Webhook failed' };
  }
}

function makeItemHash(url, title) {
  return crypto
    .createHash('sha1')
    .update(String(url || title || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 12);
}

const CATEGORY_CODE_FENCE = {
  unity: 'csharp',
  'ai-gamedev': 'csharp',
  'play-store': 'bash',
  'cloud-devops': 'yaml',
};

const CATEGORY_FAQ_TEMPLATES = {
  unity: (topic) => [
    `How does ${topic} affect Unity LTS builds and runtime performance?`,
    `Which Unity packages or C# APIs should change for ${topic}?`,
    `What should mobile and PC teams verify before upgrading to ${topic}?`,
  ],
  'ai-gamedev': (topic) => [
    `How does ${topic} integrate into an existing Unity C# workflow?`,
    `What latency, memory, or GC allocation caveats apply to ${topic}?`,
    `How can game developers benchmark ${topic} locally before shipping?`,
  ],
  'play-store': (topic) => [
    `Does ${topic} change Google Play Console policy or target API compliance?`,
    `How do you verify ${topic} inside an Android App Bundle (AAB)?`,
    `What deadline or backward-compatibility constraints affect ${topic}?`,
  ],
  'cloud-devops': (topic) => [
    `How does ${topic} affect Docker builds, Kubernetes manifests, or CI/CD?`,
    `Which configuration or Prometheus/security rules change with ${topic}?`,
    `Is ${topic} safe for single-node AWS EC2 Free Tier deployments?`,
  ],
};

function extractTopicPhrase(title) {
  const cleaned = String(title || 'this release')
    .replace(/\s*[|–—-]\s*[^|–—-]+$/, '')
    .replace(/["'`]/g, '')
    .trim();
  if (!cleaned) return 'this update';
  return cleaned.length > 52 ? `${cleaned.slice(0, 49).trim()}...` : cleaned;
}

export function buildCategoryFaqQuestions(title, category, customKeywords = []) {
  const topic = extractTopicPhrase(title);
  const factory = CATEGORY_FAQ_TEMPLATES[category] || CATEGORY_FAQ_TEMPLATES.unity;
  const defaults = factory(topic);
  const custom = Array.isArray(customKeywords)
    ? customKeywords
        .map((q) => String(q || '').trim())
        .filter(Boolean)
        .map((q) => (q.endsWith('?') ? q : `${q}?`))
    : [];
  const merged = [...new Set([...custom, ...defaults])].slice(0, 3);
  return merged
    .map((question) => `### ${question}\n\n[Add concise direct answer with version numbers or commands.]`)
    .join('\n\n');
}

export async function createDraftFromReminder(reminder) {
  const slug = sanitizeSlug(reminder.title) || `news-${reminder.id}`;
  const existing = await getPostBySlug(slug);
  if (existing) {
    return { slug, existed: true };
  }

  const today = new Date().toISOString().slice(0, 10);
  const category = VALID_CATEGORIES.includes(reminder.category) ? reminder.category : 'unity';
  const summaryText =
    reminder.summary ||
    `Reference story from ${reminder.sourceName || 'external feed'}: ${reminder.title}.`;
  const desc = `${summaryText.slice(0, 148).trim()}${summaryText.length > 148 ? '...' : ''}`;
  const codeLang = CATEGORY_CODE_FENCE[category] || 'bash';
  const faqBlock = buildCategoryFaqQuestions(reminder.title, category, reminder.faqKeywords);

  const body = [
    `${summaryText} Here is what changed, how it affects production ${category} workflows, and the exact steps to test locally.`,
    '',
    '## Key Technical Changes & Impact',
    '',
    `- Source report: [${reminder.title}](${reminder.url}) (${reminder.sourceName || 'News Source'})`,
    `- Related topic hub: [Browse all ${category} guides](/category/${category}/)`,
    '- Version / environment impact: [Add affected Unity, Android API, or Docker/K8s versions]',
    '',
    '## Implementation & Verification Steps',
    '',
    `\`\`\`${codeLang}`,
    '# Replace with your tested command, config, or C# workaround',
    '```',
    '',
    '## FAQ',
    '',
    faqBlock,
    '',
  ].join('\n');

  await upsertPost({
    slug,
    title: String(reminder.title).slice(0, 60),
    description: desc.length >= 40 ? desc : `Engineering breakdown and FAQ answers for ${reminder.title}.`,
    body,
    category,
    tags: [category, 'news', 'faq'],
    heroImage: null,
    hasAffiliateLinks: false,
    draft: true,
    pubDate: today,
  });

  return { slug, existed: false };
}

export async function recordInboxItem(payload, options = {}) {
  const settings = await getSettings();
  const id = makeItemHash(payload.url || payload.guid, payload.title);
  const existing = await findInboxByIdOrUrl(id, payload.url);
  if (existing) {
    return { duplicate: true, item: existing, draftSlug: existing.draftSlug || null };
  }

  const category = VALID_CATEGORIES.includes(payload.category) ? payload.category : 'unity';
  const candidate = {
    id,
    title: String(payload.title || 'Untitled article').trim(),
    url: String(payload.url || '').trim(),
    sourceName: String(payload.sourceName || payload.source || 'External Website').trim(),
    category,
    pubDate: String(payload.pubDate || new Date().toISOString()),
    summary: String(payload.summary || '').trim(),
    status: 'new',
    draftSlug: null,
  };

  let draftSlug = null;
  if (options.autoCreateDraft || settings.autoCreateDraftOnTrigger) {
    const draft = await createDraftFromReminder({
      ...candidate,
      faqKeywords: payload.faqKeywords,
    });
    draftSlug = draft.slug;
    candidate.draftSlug = draftSlug;
    candidate.status = 'drafted';
  }

  const saved = await insertInboxItem(candidate);

  let webhookResult = { sent: false };
  if (options.notifyN8n !== false && settings.n8nOutboundWebhookUrl) {
    webhookResult = await postToWebhook(settings.n8nOutboundWebhookUrl, {
      event: 'new_source_article',
      reminder: `New article on ${saved.sourceName} — write your take in Publishing Studio.`,
      article: saved,
      draftSlug,
      studioUrl: '/studio',
    });
  }

  return { duplicate: false, item: saved, draftSlug, webhookResult };
}

export async function checkSources(sourceId = null) {
  const sources = await listSources();
  const targets = sources.filter((s) => (sourceId ? s.id === sourceId : s.enabled));
  const summary = { checked: 0, newItems: 0, errors: [], items: [] };

  for (const src of targets) {
    summary.checked++;
    try {
      const res = await fetch(src.url, {
        headers: { 'User-Agent': 'DevForgeStudio-RSS/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const parsed = parseFeedXml(xml).slice(0, 10);

      for (const entry of parsed) {
        const result = await recordInboxItem(
          {
            ...entry,
            sourceName: src.name,
            category: src.category,
          },
          { notifyN8n: true }
        );
        if (!result.duplicate) {
          summary.newItems++;
          summary.items.push(result.item);
        }
      }
      await updateSourceCheckResult(src.id, null);
    } catch (err) {
      const msg = err?.message || 'Fetch error';
      await updateSourceCheckResult(src.id, msg);
      summary.errors.push({ id: src.id, name: src.name, error: msg });
    }
  }

  return summary;
}

export async function updateInboxStatus(id, status, draftSlug = null) {
  const updated = await updateInboxItem(id, { status, draftSlug });
  if (!updated) throw new Error('Reminder item not found');
  return updated;
}

export async function deleteInboxItem(id) {
  await removeInboxItem(id);
}

export async function getSubscribers() {
  return listSubscribers();
}

export async function addSubscriber({ email, source = '/' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Valid email address is required.');
  }

  const res = await insertSubscriber({ email: cleanEmail, source: String(source || '/') });
  if (!res.duplicate) {
    const settings = await getSettings();
    if (settings.n8nNewsletterWebhookUrl) {
      await postToWebhook(settings.n8nNewsletterWebhookUrl, {
        event: 'newsletter_subscribed',
        ...res.subscriber,
      });
    }
  }
  return res;
}
