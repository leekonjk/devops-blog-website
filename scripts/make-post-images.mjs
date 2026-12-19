#!/usr/bin/env node
// Generate post images in the site's cover style (dark charcoal, red accent, monospace).
//
//   node scripts/make-post-images.mjs [posts-folder]
//
// For every <slug>.md in the folder (default: posts-import/):
//   frontend/public/images/posts/<slug>.png       1200x675 hero, also used as og:image
//   frontend/public/images/posts/<slug>-flow.svg  flow diagram, if <slug> has an entry in
//                                                  <folder>/_diagrams.json
//
// _diagrams.json: { "<slug>": { "title": "...", "steps": [ { "label": "...", "note": "...",
//                   "kind": "problem" | "fix" | "step" } ] } }
//
// Images ship with the frontend build, so new images need a deploy before posts use them.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(repoDir, 'frontend', 'package.json'));
const sharp = require('sharp');

const folder = path.resolve(process.argv[2] || path.join(repoDir, 'posts-import'));
const outDir = path.join(repoDir, 'frontend', 'public', 'images', 'posts');

const C = {
  bg: '#131617',
  panel: '#1c2022',
  chip: '#272c2f',
  text: '#ece9e2',
  muted: '#9c988f',
  accent: '#e0534d',
  fix: '#5fb98a',
  line: '#ffffff',
};
const FONT = "'JetBrains Mono', 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace";
const CATEGORY_LABELS = {
  unity: 'UNITY',
  'ai-gamedev': 'AI GAME DEV',
  'play-store': 'PLAY STORE',
  'cloud-devops': 'CLOUD & DEVOPS',
};

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Greedy word wrap to at most maxLines lines of maxChars; the last line gets an ellipsis if cut. */
function wrap(text, maxChars, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) cur = next;
    else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[\s,.:;]+$/, '')}…`;
    return kept;
  }
  return lines;
}

function frontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const out = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (v.startsWith('[')) v = v.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, ''));
    else v = v.replace(/^["']|["']$/g, '');
    out[k] = v;
  }
  return out;
}

function grid(w, h, step) {
  let d = '';
  for (let y = step; y < h; y += step) d += `M0 ${y}h${w}`;
  for (let x = step; x < w; x += step) d += `M${x} 0v${h}`;
  return `<path d="${d}" stroke="${C.line}" stroke-opacity="0.05"/>`;
}

function heroSvg(fm) {
  const W = 1200;
  const H = 675;
  const label = CATEGORY_LABELS[fm.category] || 'DEVFORGE';
  const titleLines = wrap(fm.title || '', 30, 4);
  const size = titleLines.length > 3 ? 50 : 56;
  const lineH = Math.round(size * 1.22);
  const blockH = titleLines.length * lineH;
  const top = Math.round((H - blockH) / 2) + size - 10;
  const tags = (Array.isArray(fm.tags) ? fm.tags : []).slice(0, 4);

  let tagX = 96;
  const tagEls = tags
    .map((t) => {
      const w = 26 + t.length * 13;
      const el = `<rect x="${tagX}" y="560" width="${w}" height="40" rx="6" fill="${C.chip}"/>
  <text x="${tagX + w / 2}" y="586" text-anchor="middle" fill="${C.muted}" font-family="${FONT}" font-size="20">${esc(t)}</text>`;
      tagX += w + 14;
      return el;
    })
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  ${grid(W, H, 75)}
  <rect x="0" y="0" width="12" height="${H}" fill="${C.accent}"/>
  <rect x="96" y="78" width="${30 + label.length * 15}" height="46" rx="6" fill="none" stroke="${C.accent}" stroke-width="2"/>
  <text x="${96 + (30 + label.length * 15) / 2}" y="109" text-anchor="middle" fill="${C.accent}" font-family="${FONT}" font-size="22" font-weight="bold" letter-spacing="2">${esc(label)}</text>
  ${titleLines
    .map(
      (l, i) =>
        `<text x="96" y="${top + i * lineH}" fill="${C.text}" font-family="${FONT}" font-size="${size}" font-weight="bold">${esc(l)}</text>`
    )
    .join('\n  ')}
  ${tagEls}
  <text x="${W - 96}" y="109" text-anchor="end" fill="${C.muted}" font-family="${FONT}" font-size="22">DevForge Notes</text>
  <circle cx="${W - 150}" cy="560" r="70" fill="none" stroke="${C.line}" stroke-opacity="0.08" stroke-width="2"/>
  <circle cx="${W - 150}" cy="560" r="38" fill="none" stroke="${C.accent}" stroke-opacity="0.55" stroke-width="2"/>
  <circle cx="${W - 150}" cy="560" r="7" fill="${C.accent}"/>
</svg>`;
}

// Vertical flow: one full-width box per step, arrows pointing down. The article column is
// ~68ch and phones are ~360px, so the SVG is drawn 600px wide with large text: it shows at
// 1:1 on desktop and still reads at roughly half size on a phone.
function flowSvg(spec) {
  const steps = spec.steps || [];
  const W = 600;
  const pad = 36;
  const boxW = W - pad * 2;
  const gap = 40;
  const titleLines = wrap(spec.title || '', 36, 2);
  let y = 34 + titleLines.length * 32;
  const color = (k) => (k === 'problem' ? C.accent : k === 'fix' ? C.fix : C.line);
  const op = (k) => (k === 'problem' || k === 'fix' ? 1 : 0.22);

  const parts = titleLines.map(
    (l, i) =>
      `<text x="${pad}" y="${46 + i * 32}" fill="${C.text}" font-family="${FONT}" font-size="25" font-weight="bold">${esc(l)}</text>`
  );
  y += 14;

  steps.forEach((st, i) => {
    const k = st.kind || 'step';
    const tag = k === 'problem' ? 'PROBLEM' : k === 'fix' ? 'FIX' : `STEP ${i + 1}`;
    const labelLines = wrap(st.label, 36, 2);
    const noteLines = st.note ? wrap(st.note, 44, 3) : [];
    const h = 46 + labelLines.length * 30 + (noteLines.length ? 8 + noteLines.length * 26 : 0) + 18;
    parts.push(
      `<rect x="${pad}" y="${y}" width="${boxW}" height="${h}" rx="12" fill="${C.panel}" stroke="${color(k)}" stroke-opacity="${op(k)}" stroke-width="2"/>`,
      `<text x="${pad + 22}" y="${y + 32}" fill="${k === 'step' ? C.muted : color(k)}" font-family="${FONT}" font-size="16" font-weight="bold" letter-spacing="1.5">${tag}</text>`
    );
    let ty = y + 66;
    for (const l of labelLines) {
      parts.push(`<text x="${pad + 22}" y="${ty}" fill="${C.text}" font-family="${FONT}" font-size="24" font-weight="bold">${esc(l)}</text>`);
      ty += 30;
    }
    if (noteLines.length) ty += 6;
    for (const l of noteLines) {
      parts.push(`<text x="${pad + 22}" y="${ty}" fill="${C.muted}" font-family="${FONT}" font-size="19">${esc(l)}</text>`);
      ty += 26;
    }
    y += h;
    if (i < steps.length - 1) {
      const cx = pad + 48;
      parts.push(
        `<path d="M${cx} ${y + 6}v${gap - 14}" stroke="${C.accent}" stroke-width="3"/><path d="M${cx - 8} ${y + gap - 16}l8 9 8-9" fill="none" stroke="${C.accent}" stroke-width="3"/>`
      );
      y += gap;
    }
  });
  const H = y + 32;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title)}">
  <rect width="${W}" height="${H}" rx="14" fill="${C.bg}"/>
  ${grid(W, H, 60)}
  ${parts.join('\n  ')}
</svg>`;
}

async function main() {
  await fs.mkdir(outDir, { recursive: true });
  let specs = {};
  try {
    specs = JSON.parse(await fs.readFile(path.join(folder, '_diagrams.json'), 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const files = (await fs.readdir(folder)).filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort();
  for (const f of files) {
    const slug = f.replace(/\.md$/, '');
    const fm = frontmatter(await fs.readFile(path.join(folder, f), 'utf8'));
    const png = path.join(outDir, `${slug}.png`);
    await sharp(Buffer.from(heroSvg(fm))).png({ compressionLevel: 9, palette: true }).toFile(png);
    const made = [`${slug}.png`];
    if (specs[slug]) {
      await fs.writeFile(path.join(outDir, `${slug}-flow.svg`), flowSvg(specs[slug]));
      made.push(`${slug}-flow.svg`);
    }
    console.log(`  ${made.join('  ')}`);
  }
  const missing = files.map((f) => f.replace(/\.md$/, '')).filter((s) => !specs[s]);
  if (missing.length) console.log(`\nNo diagram spec for: ${missing.join(', ')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
