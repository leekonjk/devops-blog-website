/**
 * Browsers that open /rss.xml directly get a readable HTML page instead of raw XML.
 * Chrome dropped XSLT, so an XSL stylesheet no longer works there.
 *
 * Detecting a browser page load:
 * - `Sec-Fetch-Dest: document` + `Sec-Fetch-Mode: navigate`, when present. Browsers only send
 *   Sec-Fetch-* headers to HTTPS sites (and localhost), so on plain HTTP they're missing.
 * - Otherwise, the Accept header's first media type is `text/html`, which is how browsers ask
 *   for a page. Feed readers ask for RSS/Atom/XML or `* / *` first, so they keep getting XML.
 * `?raw` forces the XML in a browser too.
 */
export function wantsFeedHtmlView(request: Request, url: URL): boolean {
  if (url.searchParams.has('raw')) return false;

  const dest = request.headers.get('sec-fetch-dest');
  if (dest) {
    return dest === 'document' && request.headers.get('sec-fetch-mode') === 'navigate';
  }

  const firstType = (request.headers.get('accept') || '').split(',')[0].split(';')[0].trim().toLowerCase();
  return firstType === 'text/html';
}

export const FEED_VARY = 'Accept-Encoding, Accept, Sec-Fetch-Dest';
