import type { APIContext } from 'astro';

/**
 * The public site address for absolute URLs in feeds, sitemaps and robots.txt.
 *
 * `astro.config` `site` is fixed at build time (still a placeholder until a domain is set),
 * so the runtime SITE_URL / PUBLIC_SITE_URL from the deployment wins. No trailing slash.
 */
export function getRuntimeSiteUrl(context: Pick<APIContext, 'site'>): string {
  const procEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const raw =
    procEnv?.SITE_URL?.trim() ||
    procEnv?.PUBLIC_SITE_URL?.trim() ||
    context.site?.toString() ||
    'http://localhost:4321';
  return raw.replace(/\/+$/, '');
}

/**
 * The same address as a URL with a trailing slash, for `new URL(path, base)` in pages.
 * Use instead of `Astro.site`, which is the build-time placeholder.
 */
export function getRuntimeSiteBase(site: URL | undefined): URL {
  return new URL(`${getRuntimeSiteUrl({ site })}/`);
}
