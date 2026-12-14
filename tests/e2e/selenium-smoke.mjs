/**
 * Selenium W3C WebDriver E2E & HTTP smoke test suite for Jenkins CI & local runs.
 * Uses native Node 22 fetch against W3C WebDriver HTTP endpoints (no heavyweight deps).
 *
 * Env options:
 *   BASE_URL=http://127.0.0.1:4321 (or http://frontend-test:4321 inside Docker Compose)
 *   SELENIUM_URL=http://127.0.0.1:14444/wd/hub (omit or pass --http-only to skip browser driver)
 */

const args = new Set(process.argv.slice(2));
const BASE_URL = String(process.env.BASE_URL || 'http://127.0.0.1:4321').replace(/\/+$/, '');
const SELENIUM_URL = args.has('--http-only') ? '' : String(process.env.SELENIUM_URL || '').replace(/\/+$/, '');

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function runHttpSecurityAndRenderChecks() {
  const ready = await fetch(`${BASE_URL}/healthz?ready=1`);
  assert(ready.status === 200, `/healthz?ready=1 expected 200, got ${ready.status}`);

  const home = await fetch(`${BASE_URL}/`);
  assert(home.status === 200, `/ expected 200, got ${home.status}`);
  const homeHtml = await home.text();
  assert(homeHtml.includes('DevForge Notes'), 'Homepage missing DevForge Notes heading');

  const searchRes = await fetch(`${BASE_URL}/search?q=Unity`);
  assert(searchRes.status === 200, `/search expected 200, got ${searchRes.status}`);

  // Verify unauthenticated private API probes are hidden behind stealth 404
  for (const hiddenPath of ['/api/posts', '/api/health', '/api/sources', '/metrics']) {
    const r = await fetch(`${BASE_URL}${hiddenPath}`);
    assert(r.status === 404, `Expected stealth 404 for ${hiddenPath}, got ${r.status}`);
  }

  // Verify unauthenticated /studio redirects cleanly to /studio/login
  const studioRes = await fetch(`${BASE_URL}/studio`, { redirect: 'manual' });
  assert([302, 303, 307].includes(studioRes.status), `/studio expected redirect, got ${studioRes.status}`);
  const loc = studioRes.headers.get('location') || '';
  assert(loc.includes('/studio/login'), `/studio redirect target invalid: ${loc}`);
  console.log('[E2E HTTP] Health, SSR search, Studio auth redirect, and stealth 404 checks PASSED.');
}

async function wdRequest(sessionUrl, method, path = '', body = undefined) {
  const res = await fetch(`${sessionUrl}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok || data?.value?.error) {
    throw new Error(`WebDriver ${method} ${path} failed: ${JSON.stringify(data)}`);
  }
  return data.value;
}

async function runSeleniumBrowserChecks() {
  if (!SELENIUM_URL) {
    console.log('[E2E Selenium] SELENIUM_URL not set; skipped WebDriver browser session.');
    return;
  }

  const session = await wdRequest(SELENIUM_URL, 'POST', '/session', {
    capabilities: {
      alwaysMatch: {
        browserName: 'chrome',
        'goog:chromeOptions': {
          args: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--window-size=1366,900'],
        },
      },
    },
  });
  const sessionId = session.sessionId;
  const sessBase = `${SELENIUM_URL}/session/${sessionId}`;

  try {
    await wdRequest(sessBase, 'POST', '/url', { url: `${BASE_URL}/` });
    const title = await wdRequest(sessBase, 'GET', '/title');
    assert(String(title).includes('DevForge'), `Unexpected browser page title: ${title}`);

    const firstPostLink = await wdRequest(sessBase, 'POST', '/element', {
      using: 'css selector',
      value: 'a[href^="/blog/"]',
    });
    const elemId = Object.values(firstPostLink)[0];
    await wdRequest(sessBase, 'POST', `/element/${elemId}/click`, {});

    const currentUrl = await wdRequest(sessBase, 'GET', '/url');
    assert(String(currentUrl).includes('/blog/'), `Navigation to blog article failed: ${currentUrl}`);

    await wdRequest(sessBase, 'POST', '/url', { url: `${BASE_URL}/studio/login` });
    const loginSource = await wdRequest(sessBase, 'GET', '/source');
    assert(String(loginSource).includes('type="password"'), 'Studio login form password field missing');
    console.log(`[E2E Selenium] Headless Chrome verified title="${title}" and navigation="${currentUrl}".`);
  } finally {
    await fetch(`${sessBase}`, { method: 'DELETE' }).catch(() => {});
  }
}

await runHttpSecurityAndRenderChecks();
await runSeleniumBrowserChecks();
console.log('E2E_SUITE_PASSED');
