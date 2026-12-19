---
title: "Hide Your Private API Behind a Stealth 404 in Astro SSR"
description: "Our Astro frontend proxies /api/* to a private Node.js backend and answers a plain 404 to callers with no session cookies, so scanners don't find the API."
pubDate: 2026-12-20
category: cloud-devops
tags: ["astro", "security", "nodejs", "api"]
heroImage: /images/posts/astro-api-proxy-stealth-404.png
hasAffiliateLinks: false
draft: false
---

My blog's backend listens on a private port that the internet can't reach. The only door is the Astro frontend, which proxies `/api/*`. Bots constantly probe paths like `/api/admin`, `/api/users` and `/api/health`. A `401 Unauthorized` tells them **the endpoint exists**, which is a reason to keep trying. So for anyone without a session, the proxy answers exactly like a page that doesn't exist.

![Flow: request to /api, sign-in, session cookies or a bearer route is forwarded, anything else gets a 404](/images/posts/astro-api-proxy-stealth-404-flow.svg)

## The Catch-All Proxy Route

`src/pages/api/[...path].ts` handles every `/api/*` request. Trimmed, with names made generic:

```typescript
const PUBLIC_LOGIN_PATHS = new Set(['auth/sign-in', 'auth/sign-up', 'auth/verify-otp']);
const BEARER_ROUTES = new Set(['webhooks/trigger']);   // checked by the backend itself

function stealthNotFound() {
  return new Response('Not found', {
    status: 404,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

function hasSessionCookies(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.includes('session_token=') && cookieHeader.includes('csrf_jwt=');  // your cookie names
}

const proxyHandler: APIRoute = async ({ params, request }) => {
  const targetPath = trimSlashes(String(params.path || ''));
  const method = request.method.toUpperCase();

  // Routes only the server itself uses are never reachable from a browser
  if (!targetPath || targetPath === 'public' || targetPath.startsWith('public/')) {
    return stealthNotFound();
  }

  const isAuthAttempt = method === 'POST' && PUBLIC_LOGIN_PATHS.has(targetPath);
  const isBearerRoute =
    method === 'POST' &&
    BEARER_ROUTES.has(targetPath) &&                          // automation endpoints
    Boolean(request.headers.get('authorization')?.startsWith('Bearer '));

  if (!isAuthAttempt && !isBearerRoute && !hasSessionCookies(request.headers.get('cookie'))) {
    return stealthNotFound();                                 // looks like nothing is here
  }
  // ...forward an allow-list of headers to the private backend
};
```

## This Is Camouflage, Not Authentication

The cookie check only asks whether a session cookie **is present**. It doesn't validate it. Real authentication still happens in the backend on every request. The stealth layer only:

- hides which API routes exist from scanners,
- keeps junk traffic off the backend, since rejected requests never leave the frontend,
- makes 404s cheap, which shows in load tests.

Sign-in requests pass because a visitor who is logging in has no session yet. Bearer-token routes skip the cookie check because automation has no browser session, and the backend checks those tokens itself. Public pages never call `/api/*` from the browser at all: Astro renders them on the server, talking to the backend directly.

## Make the Fake 404 Identical

A stealth 404 that differs from a real one (other headers, body or timing) still leaks. Return the same body and content type your real not-found responses use. Test with `curl -i` on a real missing page and a hidden API route, then compare.

To see what a flood of probes does to the stack, see [load testing with bot traffic](/blog/nodejs-load-test-bot-traffic-hpa/).

## FAQ

### Should a private API return 401 or 404?

401 is correct HTTP for "you need to authenticate", and many public APIs should use it. For an API that only your own frontend calls, a 404 to anonymous callers hides its surface from scanners. Either way, real auth checks stay in place.

### Is hiding endpoints security through obscurity?

On its own, yes. As an extra layer in front of real authentication, it reduces noise and reconnaissance without being relied on for access control.
