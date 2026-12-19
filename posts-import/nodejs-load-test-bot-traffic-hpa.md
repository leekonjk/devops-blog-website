---
title: "Load Test Kubernetes With Simulated Bot Traffic in Node.js"
description: "A dependency-free Node.js script that sends crawler-like traffic at a site and reports RPS, status codes and p95 latency, used to check our HPA under load."
pubDate: 2026-12-20
category: cloud-devops
tags: ["load-testing", "nodejs", "kubernetes", "performance"]
heroImage: /images/posts/nodejs-load-test-bot-traffic-hpa.png
hasAffiliateLinks: false
draft: false
---

Most traffic to a small blog isn't people. It's crawlers, scanners and bots probing `/wp-admin`. To know whether my K3s setup survives a burst, and whether the autoscaler actually adds pods, I wanted a load test that looks like that traffic. Hitting `/` in a loop only tests the cache.

![Flow: workers request a mix of bot routes for N seconds, record status and latency, report and fail on errors](/images/posts/nodejs-load-test-bot-traffic-hpa-flow.svg)

## A Route Mix That Looks Like Bots

```javascript
const BOT_ROUTES = [
  '/', '/search?q=unity', '/search?q=docker',
  '/category/unity/', '/category/cloud-devops/',
  '/robots.txt', '/rss.xml',
  '/api/health',      // a private route: should answer a stealth 404, cheaply
];
```

Search pages hit the database. Category pages hit the cache. The private API probe checks that rejected requests stay cheap. That mix reflects reality better than a single URL.

## The Core Loop

Node 18+ has `fetch` built in, so no dependencies are needed:

```javascript
async function worker(deadline, stats) {
  while (Date.now() < deadline) {
    const route = BOT_ROUTES[Math.floor(Math.random() * BOT_ROUTES.length)];
    const t0 = performance.now();
    try {
      const res = await fetch(TARGET_URL + route, { redirect: 'manual' });
      await res.arrayBuffer();                  // read the body: that's real work
      stats.record(res.status, performance.now() - t0);
    } catch {
      stats.record('error', performance.now() - t0);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(Date.now() + DURATION_SEC * 1000, stats)));
```

The report prints requests per second, a status breakdown (200, 404, 429, 5xx), and p50, p95 and max latency. It **exits non-zero** if the error rate exceeds a threshold (`--max-error-pct 2`), so it can gate a pipeline.

```bash
node tests/load/bot-stress.mjs --url http://127.0.0.1:4321 --concurrency 25 --duration 10
```

## What to Watch While It Runs

```bash
kubectl -n devforge get hpa -w
```

Watch whether replicas rise during the test and fall afterwards. If CPU climbs but replicas don't, check that the pods have CPU **requests** set: the HPA computes utilization against requests. Expect some 429s on rate-limited routes, which is correct behaviour and not an error.

For tuning how fast the HPA reacts, see [Kubernetes HPA fast scale-up tuning](/blog/kubernetes-hpa-fast-scale-up-tuning/).

## FAQ

### Should I load test production?

Only gently and with a plan, because rate limits and alerts will fire. Prefer a staging copy of the same cluster. Never load test a site you don't own.

### Why do I need to read the response body in a load test?

Until the body is read, the request isn't finished and the connection isn't reused. Skipping it under-measures latency and can exhaust sockets.
