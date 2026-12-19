/**
 * Browsers that open /rss.xml directly get a readable HTML page instead of raw XML.
 * Chrome dropped XSLT, so an XSL stylesheet no longer works there.
 *
 * Only a top-level browser navigation sends `Sec-Fetch-Dest: document`; feed readers and
 * crawlers don't, so they keep getting the XML. `?raw` forces the XML in a browser too.
 */
export function wantsFeedHtmlView(request: Request, url: URL): boolean {
  if (url.searchParams.has('raw')) return false;
  return (
    request.headers.get('sec-fetch-dest') === 'document' &&
    request.headers.get('sec-fetch-mode') === 'navigate'
  );
}

export const FEED_VARY = 'Accept-Encoding, Sec-Fetch-Dest';
