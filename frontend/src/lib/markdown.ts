import { Marked } from 'marked';
import { createHighlighter, type Highlighter } from 'shiki';
import { stripTags } from './html';

export interface MarkdownHeading {
  depth: number;
  slug: string;
  text: string;
}

interface RenderResult {
  html: string;
  headings: MarkdownHeading[];
}

const MAX_RENDER_CACHE = 100;
const renderCache = new Map<string, RenderResult>();
let highlighterPromise: Promise<Highlighter> | null = null;

function getHighlighter() {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: ['github-light', 'github-dark'],
      langs: [
        'csharp',
        'bash',
        'json',
        'yaml',
        'dockerfile',
        'javascript',
        'typescript',
        'sql',
        'text',
      ],
    });
  }
  return highlighterPromise;
}

function slugifyHeading(text: string): string {
  return stripTags(text.toLowerCase())
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function escapeAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function renderMarkdown(source: string, cacheKey?: string): Promise<RenderResult> {
  const text = source || '';
  if (cacheKey) {
    const cached = renderCache.get(cacheKey);
    if (cached) {
      renderCache.delete(cacheKey);
      renderCache.set(cacheKey, cached);
      return cached;
    }
  }

  const highlighter = await getHighlighter();
  const headings: MarkdownHeading[] = [];
  const slugCounts = new Map<string, number>();

  const renderer = {
    heading(this: any, token: { depth: number; text: string; tokens?: any[] }): string {
      const plainText = token.text.replace(/`([^`]+)`/g, '$1').trim();
      const baseSlug = slugifyHeading(plainText) || 'section';
      const seen = slugCounts.get(baseSlug) || 0;
      slugCounts.set(baseSlug, seen + 1);
      const slug = seen > 0 ? `${baseSlug}-${seen}` : baseSlug;

      headings.push({ depth: token.depth, slug, text: plainText });
      const inner = this.parser.parseInline(token.tokens || []);
      return `<h${token.depth} id="${slug}">${inner}</h${token.depth}>\n`;
    },
    image(token: { href: string; title?: string | null; text: string }): string {
      const src = escapeAttr(token.href);
      const alt = escapeAttr(token.text || '');
      const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : '';
      return `<img src="${src}" alt="${alt}"${titleAttr} loading="lazy" decoding="async" />`;
    },
    code(token: { text: string; lang?: string }): string {
      const rawLang = (token.lang || 'text').toLowerCase().trim();
      const loaded = highlighter.getLoadedLanguages();
      const lang = loaded.includes(rawLang) ? rawLang : 'text';
      return highlighter.codeToHtml(token.text, {
        lang,
        themes: {
          light: 'github-light',
          dark: 'github-dark',
        },
        defaultColor: 'light',
      });
    },
  };

  const marked = new Marked();
  marked.use({ renderer: renderer as any, gfm: true, breaks: false });
  const html = await marked.parse(text);
  const result = { html, headings };

  if (cacheKey) {
    while (renderCache.size >= MAX_RENDER_CACHE) {
      const oldest = renderCache.keys().next().value;
      if (oldest) renderCache.delete(oldest);
      else break;
    }
    renderCache.set(cacheKey, result);
  }

  return result;
}
