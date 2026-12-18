// Linear-time string helpers that replace regular expressions which could backtrack
// heavily on hostile input (ReDoS, SonarQube rule S5852). Each function documents the
// regular expression it replaces and returns exactly what that expression returned.

const WHITESPACE = /\s/;
const isSpace = (ch) => ch !== undefined && WHITESPACE.test(ch);

/** Lines split on every JavaScript line terminator (what `^`/`$` with the m flag use). */
export function splitLines(text) {
  const lines = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r' || ch === ' ' || ch === ' ') {
      lines.push(text.slice(start, i));
      if (ch === '\r' && text[i + 1] === '\n') i++;
      start = i + 1;
    }
  }
  lines.push(text.slice(start));
  return lines;
}

/** Replaces `/\/+$/` : removes trailing slashes. */
export function trimTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
}

/** Replaces `/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)`. */
export function isValidEmail(value) {
  if (value.length === 0 || value.length > 254) return false;
  for (const ch of value) if (isSpace(ch)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || value.indexOf('@', at + 1) !== -1) return false;
  const domain = value.slice(at + 1);
  // a dot with at least one character before and after it
  return domain.slice(1, -1).includes('.');
}

/**
 * Replaces `.replace(/\s*[|–—-]\s*[^|–—-]+$/, '')` : drops a trailing " | Site name" /
 * " - suffix" from a title.
 */
export function stripTrailingTitleSuffix(title) {
  const SEPARATORS = '|–—-';
  let sep = -1;
  for (let i = title.length - 1; i >= 0; i--) {
    if (SEPARATORS.includes(title[i])) {
      sep = i;
      break;
    }
  }
  if (sep === -1 || sep === title.length - 1) return title;
  let start = sep;
  while (start > 0 && isSpace(title[start - 1])) start--;
  return title.slice(0, start);
}

/**
 * Counts Markdown ATX headings of one level, replacing `/^#\s+.+$/gm` (level 1) and
 * `/^##\s+.+$/gm` (level 2): `level` hashes, whitespace, then at least one more character.
 */
export function countHeadingLines(text, level) {
  const marker = '#'.repeat(level);
  return splitLines(text).filter(
    (line) => line.startsWith(marker) && isSpace(line[level]) && line.length >= level + 2
  ).length;
}

/** Replaces `text.match(/^###\s+.+\?\s*$/gm) || []` : H3 lines that end with a question mark. */
export function findQuestionHeadings(text) {
  return splitLines(text).filter((line) => {
    if (!line.startsWith('###') || !isSpace(line[3])) return false;
    const trimmed = line.trimEnd();
    return trimmed.endsWith('?') && trimmed.length >= 6;
  });
}

/**
 * Replaces `raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)`.
 * Returns `{ yaml, body }`, or null when the text has no front-matter block.
 */
export function splitFrontmatter(raw) {
  let start;
  if (raw.startsWith('---\n')) start = 4;
  else if (raw.startsWith('---\r\n')) start = 5;
  else return null;
  const close = raw.indexOf('\n---', start);
  if (close === -1) return null;
  let yaml = raw.slice(start, close);
  if (yaml.endsWith('\r')) yaml = yaml.slice(0, -1);
  let bodyStart = close + 4;
  if (raw[bodyStart] === '\r') bodyStart++;
  if (raw[bodyStart] === '\n') bodyStart++;
  return { yaml, body: raw.slice(bodyStart) };
}

/**
 * Replaces `html.match(/<a\s+[^>]*href=["']\/go\/[^"']+["'][^>]*>/gi) || []` :
 * the opening <a ...> tags whose href points to a /go/ affiliate link.
 */
export function findGoAnchorTags(html) {
  const lower = html.toLowerCase();
  const tags = [];
  let i = lower.indexOf('<a');
  while (i !== -1) {
    const end = lower.indexOf('>', i);
    if (end === -1) break;
    if (isSpace(lower[i + 2])) {
      const tag = html.slice(i, end + 1);
      if (hasQuotedAttrPrefix(tag, 'href', '/go/', true)) tags.push(tag);
      i = lower.indexOf('<a', end + 1);
    } else {
      i = lower.indexOf('<a', i + 2);
    }
  }
  return tags;
}

/**
 * Replaces `/rel=["'][^"']*sponsored[^"']*nofollow[^"']*["']/i.test(tag)`:
 * a rel attribute whose value contains "sponsored" and, after it, "nofollow".
 */
export function relHasSponsoredNofollow(tag) {
  return quotedAttrValues(tag, 'rel').some((value) => {
    const v = value.toLowerCase();
    const s = v.indexOf('sponsored');
    return s !== -1 && v.indexOf('nofollow', s + 'sponsored'.length) !== -1;
  });
}

/** Every value of `name="..."` / `name='...'` in a tag (case-insensitive name). */
export function quotedAttrValues(tag, name) {
  const lower = tag.toLowerCase();
  const needle = `${name.toLowerCase()}=`;
  const values = [];
  let i = lower.indexOf(needle);
  while (i !== -1) {
    const quote = tag[i + needle.length];
    if (quote === '"' || quote === "'") {
      const from = i + needle.length + 1;
      let to = from;
      while (to < tag.length && tag[to] !== '"' && tag[to] !== "'") to++;
      if (to < tag.length) values.push(tag.slice(from, to));
    }
    i = lower.indexOf(needle, i + 1);
  }
  return values;
}

function hasQuotedAttrPrefix(tag, name, prefix, needsMore) {
  return quotedAttrValues(tag, name).some(
    (v) => v.toLowerCase().startsWith(prefix) && (!needsMore || v.length > prefix.length)
  );
}

/**
 * Inner contents of every <tagName ...>...</tagName> element, in order, case-insensitive.
 * Replaces `[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => m[1])`
 * and the dynamic `<tag(?:\s[^>]*)?>([\s\S]*?)<\/tag>` pattern.
 * `boundary`: 'word' = the tag name may be followed by any non-word character (\b);
 * 'space' = it must be followed by whitespace or '>'.
 */
export function elementContents(xml, tagName, boundary = 'word', limit = Infinity) {
  const lower = xml.toLowerCase();
  const open = `<${tagName.toLowerCase()}`;
  const close = `</${tagName.toLowerCase()}>`;
  const out = [];
  let i = lower.indexOf(open);
  while (i !== -1 && out.length < limit) {
    const next = lower[i + open.length];
    const ok =
      boundary === 'word' ? next === undefined || !/\w/.test(next) : next === '>' || isSpace(next);
    if (!ok) {
      i = lower.indexOf(open, i + 1);
      continue;
    }
    const gt = lower.indexOf('>', i);
    if (gt === -1) break;
    const end = lower.indexOf(close, gt + 1);
    if (end === -1) break;
    out.push(xml.slice(gt + 1, end));
    i = lower.indexOf(open, end + close.length);
  }
  return out;
}

/**
 * The href of the first <link ...> tag, preferring one with rel="alternate".
 * Replaces the two `<link[^>]*href=["']([^"']+)["'][^>]*\/?>` patterns.
 */
export function findLinkHref(block) {
  const lower = block.toLowerCase();
  const tags = [];
  let i = lower.indexOf('<link');
  while (i !== -1) {
    const end = lower.indexOf('>', i);
    if (end === -1) break;
    tags.push(block.slice(i, end + 1));
    i = lower.indexOf('<link', end + 1);
  }
  for (const tag of tags) {
    if (quotedAttrValues(tag, 'rel').some((r) => r.toLowerCase() === 'alternate')) {
      const href = quotedAttrValues(tag, 'href').find((h) => h.length > 0);
      if (href) return href.trim();
    }
  }
  for (const tag of tags) {
    const href = quotedAttrValues(tag, 'href').find((h) => h.length > 0);
    if (href) return href.trim();
  }
  return '';
}

/**
 * Replaces `text.replace(/<[^>]+>/g, replacement)`: removes every "<...>" tag that has at
 * least one character between the angle brackets. A single forward scan instead of a
 * regex that rescans to the end of the input from every unmatched "<".
 */
export function stripTags(text, replacement = '') {
  let out = '';
  let i = 0;
  let nextGt = text.indexOf('>');
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1 || nextGt === -1) break;
    if (nextGt <= lt) nextGt = text.indexOf('>', lt + 1);
    if (nextGt === -1) break;
    if (nextGt === lt + 1) {
      out += text.slice(i, lt + 1);
      i = lt + 1;
      continue;
    }
    out += text.slice(i, lt) + replacement;
    i = nextGt + 1;
    nextGt = text.indexOf('>', i);
  }
  return out + text.slice(i);
}
