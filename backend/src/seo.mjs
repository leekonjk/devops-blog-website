import crypto from 'node:crypto';
import { getSettingsMap, setSetting } from './db.mjs';
import {
  countHeadingLines,
  findGoAnchorTags,
  findQuestionHeadings,
  relHasSponsoredNofollow,
  splitFrontmatter,
} from './text-scan.mjs';

export const VALID_CATEGORIES = ['unity', 'ai-gamedev', 'play-store', 'cloud-devops'];

const FLUFF_OPENERS = [
  "in today's fast-paced world",
  "in today's world",
  'when it comes to',
  'in the ever-evolving landscape',
];

export function sanitizeSlug(input) {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function parseMarkdownPost(raw) {
  const fm = splitFrontmatter(raw);
  const match = fm && [null, fm.yaml, fm.body];
  if (!match) {
    return { frontmatter: {}, body: raw };
  }

  const yamlBlock = match[1];
  const body = match[2];
  const frontmatter = {};

  for (const line of yamlBlock.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;

    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();

    if (val.startsWith('[') && val.endsWith(']')) {
      frontmatter[key] = val
        .slice(1, -1)
        .split(',')
        .map((item) => item.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else if (val === 'true') {
      frontmatter[key] = true;
    } else if (val === 'false') {
      frontmatter[key] = false;
    } else {
      frontmatter[key] = val.replace(/^["']|["']$/g, '');
    }
  }

  return { frontmatter, body };
}

export function validatePostPayload(payload) {
  const errors = [];
  const title = String(payload.title || '').trim();
  const pubDate = String(payload.pubDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 10);
  const updatedDate = payload.updatedDate ? String(payload.updatedDate).trim().slice(0, 10) : '';
  const category = String(payload.category || 'unity').trim();
  const slug = sanitizeSlug(payload.slug || title);

  if (!slug) errors.push('Please enter a Title or Slug before saving.');
  if (!title) errors.push('Title is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pubDate)) {
    errors.push('pubDate must be in YYYY-MM-DD format.');
  }
  if (updatedDate && !/^\d{4}-\d{2}-\d{2}$/.test(updatedDate)) {
    errors.push('updatedDate must be in YYYY-MM-DD format.');
  }
  if (!VALID_CATEGORIES.includes(category)) {
    errors.push(`category must be one of: ${VALID_CATEGORIES.join(', ')}`);
  }

  return { valid: errors.length === 0, errors, slug, pubDate, updatedDate };
}

/** 'pass' when the pass condition holds, else 'warn' when the warn condition holds, else 'fail'. */
function checkStatus(passes, warns) {
  if (passes) return 'pass';
  return warns ? 'warn' : 'fail';
}

function faqDetail(faqPass, hasFaq, questionCount) {
  if (faqPass) return `${questionCount} FAQ question headings found under ## FAQ`;
  if (hasFaq) return 'Add at least 2 "### Question?" headings under ## FAQ for FAQ keywords';
  return 'Add a ## FAQ section with 2–3 "### Question?" long-tail headings';
}

function toAbsoluteUrl(siteUrl, url) {
  if (url.startsWith('http')) return url;
  const separator = url.startsWith('/') ? '' : '/';
  return `${siteUrl}${separator}${url}`;
}

export function runSeoAudit({ title = '', description = '', body = '', hasAffiliateLinks = false }) {
  const checks = [];
  const cleanBody = String(body || '').trim();
  const bodyWithoutCode = cleanBody.replace(/```[\s\S]*?```/g, '');
  const words = cleanBody.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const readingTime = Math.max(1, Math.ceil(wordCount / 200));

  const titleLen = title.trim().length;
  checks.push({
    id: 'title-length',
    label: 'SERP title length (30–60 chars)',
    status: checkStatus(titleLen >= 30 && titleLen <= 60, titleLen > 0),
    detail: `${titleLen} characters`,
  });

  const descLen = description.trim().length;
  checks.push({
    id: 'meta-description',
    label: 'Meta description (145–155 chars optimal)',
    status: checkStatus(descLen >= 145 && descLen <= 155, descLen >= 120 && descLen <= 160),
    detail: `${descLen} characters`,
  });

  const bodyH1Count = countHeadingLines(bodyWithoutCode, 1);
  checks.push({
    id: 'single-h1',
    label: 'No extra H1 in Markdown body',
    status: bodyH1Count === 0 ? 'pass' : 'fail',
    detail: bodyH1Count === 0 ? 'Layout renders the single H1' : `${bodyH1Count} H1 heading(s) found in body`,
  });

  const h2Count = countHeadingLines(bodyWithoutCode, 2);
  checks.push({
    id: 'headings',
    label: 'Scannable H2 sections (2+ recommended)',
    status: checkStatus(h2Count >= 2, h2Count === 1),
    detail: `${h2Count} H2 section(s)`,
  });

  const first50 = words.slice(0, 50).join(' ').toLowerCase();
  const hasFluff = FLUFF_OPENERS.some((phrase) => first50.includes(phrase));
  checks.push({
    id: 'direct-intro',
    label: 'Direct problem-first intro (no AI fluff)',
    status: checkStatus(wordCount > 0 && !hasFluff, wordCount > 0),
    detail: hasFluff ? 'Generic opener detected in first 50 words' : 'Starts directly with technical context',
  });

  const internalLinks = cleanBody.match(/\]\(\/(?:blog|category|tag|about|contact)[^)]*\)/gi) || [];
  checks.push({
    id: 'internal-links',
    label: 'Internal links to cluster/hub pages',
    status: internalLinks.length >= 1 ? 'pass' : 'warn',
    detail:
      internalLinks.length >= 1
        ? `${internalLinks.length} internal link(s) found`
        : 'Add 1–2 internal links (/blog/... or /category/...)',
  });

  const faqHeadingMatch = /^##\s+faq\b/im.exec(bodyWithoutCode);
  let faqQuestions = [];
  if (faqHeadingMatch) {
    const afterFaq = bodyWithoutCode.slice(faqHeadingMatch.index + faqHeadingMatch[0].length);
    const nextH2Match = /\r?\n##\s+/.exec(afterFaq);
    const faqSection = nextH2Match ? afterFaq.slice(0, nextH2Match.index) : afterFaq;
    faqQuestions = findQuestionHeadings(faqSection);
  }
  const hasFaq = Boolean(faqHeadingMatch);
  const faqPass = hasFaq && faqQuestions.length >= 2;
  checks.push({
    id: 'faq-section',
    label: 'FAQ long-tail keyword section (2+ Q&As)',
    status: faqPass ? 'pass' : 'warn',
    detail: faqDetail(faqPass, hasFaq, faqQuestions.length),
  });

  const goLinks = cleanBody.match(/\/go\/[a-z0-9-]+/gi) || [];
  const hasGoLinks = goLinks.length > 0;
  let affiliateStatus = 'pass';
  let affiliateDetail = 'No /go/* affiliate links detected';

  if (hasGoLinks) {
    const rawHtmlLinks = findGoAnchorTags(cleanBody);
    const missingRel = rawHtmlLinks.some(
      (tag) => !relHasSponsoredNofollow(tag)
    );
    if (!hasAffiliateLinks) {
      affiliateStatus = 'fail';
      affiliateDetail = 'Found /go/* link but hasAffiliateLinks is false';
    } else if (rawHtmlLinks.length === 0 || missingRel) {
      affiliateStatus = 'warn';
      affiliateDetail = 'Use <a href="/go/..." rel="sponsored nofollow noopener" target="_blank">';
    } else {
      affiliateDetail = `${goLinks.length} compliant affiliate link(s)`;
    }
  }

  checks.push({
    id: 'affiliate-compliance',
    label: 'Affiliate disclosure & rel="sponsored nofollow"',
    status: affiliateStatus,
    detail: affiliateDetail,
  });

  checks.push({
    id: 'content-depth',
    label: 'Substantive length for ranking & GEO (300+ words)',
    status: checkStatus(wordCount >= 300, wordCount >= 120),
    detail: `${wordCount} words (${readingTime} min read)`,
  });

  const hasCodeOrImage = /```[\s\S]*?```/.test(cleanBody) || /!\[[^\]]+\]\([^)]+\)/.test(cleanBody);
  checks.push({
    id: 'eeat-evidence',
    label: 'Tested code snippet or screenshot with alt text',
    status: hasCodeOrImage ? 'pass' : 'warn',
    detail: hasCodeOrImage ? 'Concrete code or visual proof present' : 'Add a tested C#/shell block or screenshot alt',
  });

  const passed = checks.filter((c) => c.status === 'pass').length;
  const score = Math.round((passed / checks.length) * 100);

  return { score, wordCount, readingTime, checks };
}

export async function getOrCreateIndexNowKey() {
  const envKey = String(process.env.INDEXNOW_KEY || '').trim();
  if (/^[a-zA-Z0-9-]{16,128}$/.test(envKey)) return envKey;
  const settings = await getSettingsMap();
  if (settings.__indexnow_key && /^[a-zA-Z0-9-]{16,128}$/.test(settings.__indexnow_key)) {
    return settings.__indexnow_key;
  }
  const key = crypto.randomBytes(16).toString('hex');
  await setSetting('__indexnow_key', key);
  return key;
}

export async function submitIndexNowUrls(urls = []) {
  const siteUrl = String(process.env.PUBLIC_SITE_URL || process.env.SITE_URL || '').trim().replace(/\/$/, '');
  const key = await getOrCreateIndexNowKey();
  if (!siteUrl) {
    return { submitted: false, key, reason: 'SITE_URL is not configured.' };
  }
  let host;
  try {
    host = new URL(siteUrl).hostname.toLowerCase();
  } catch {
    return { submitted: false, key, reason: 'Invalid SITE_URL.' };
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === 'example.com') {
    return {
      submitted: false,
      ready: true,
      key,
      keyLocation: `${siteUrl}/${key}.txt`,
      reason: `IndexNow ready (skipped ping for ${host}; auto-submits once a live public domain is set in SITE_URL).`,
    };
  }
  const cleanUrls = urls
    .map((u) => toAbsoluteUrl(siteUrl, u))
    .slice(0, 100);
  if (cleanUrls.length === 0) {
    return { submitted: false, key, reason: 'No URLs provided.' };
  }
  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${siteUrl}/${key}.txt`,
        urlList: cleanUrls,
      }),
      signal: AbortSignal.timeout(8000),
    });
    return {
      submitted: res.ok || res.status === 202,
      status: res.status,
      key,
      keyLocation: `${siteUrl}/${key}.txt`,
      urlCount: cleanUrls.length,
    };
  } catch (err) {
    return { submitted: false, key, reason: err?.message || 'IndexNow request failed.' };
  }
}
