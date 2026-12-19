---
title: "Rate Limits Bypassed via X-Forwarded-For? Use the Last Hop"
description: "Our Node.js rate limiter keyed on the first X-Forwarded-For IP, which any client can forge. Use the entry your own reverse proxy appended: the last one."
pubDate: 2026-12-20
category: cloud-devops
tags: ["security", "nodejs", "kubernetes", "nginx"]
heroImage: /images/posts/x-forwarded-for-rate-limit-bypass.png
hasAffiliateLinks: false
draft: false
---

My blog's newsletter signup and login endpoints are rate-limited per client IP. Behind the Kubernetes ingress, the backend never sees the visitor's IP on the socket, only the proxy's, so it reads `X-Forwarded-For`. The original code took the **first** entry in that header. A security review pointed out that any client can put anything there.

![Flow: client sends a fake X-Forwarded-For, the proxy appends the real IP, so the backend trusts only the last entry](/images/posts/x-forwarded-for-rate-limit-bypass-flow.svg)

## How the Header Is Built

By convention, each proxy **appends** the address it received the request from:

```text
X-Forwarded-For: <whatever the client sent>, <IP the ingress saw>
```

If the client sends `X-Forwarded-For: 1.2.3.4`, an appending proxy turns it into `1.2.3.4, 203.0.113.50`. Reading the first entry means the client picks its own IP. (ingress-nginx with default settings goes further and replaces the header with the connecting IP, but that changes as soon as you enable `use-forwarded-headers` or put a CDN in front. Code that reads the right entry stays correct either way.) Send a different fake value on each request and the rate limit never triggers.

## The Fix: Trust Only Your Own Proxy's Entry

With one trusted proxy in front of the backend, the last entry is the one that proxy wrote, and the client can't control it:

```javascript
export function getClientIp(req) {
  const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',').pop().trim();
  return xff || req?.socket?.remoteAddress || 'unknown';
}
```

With **N** trusted proxies in a chain, take the entry N from the end. Never take the first.

### Our Chain Has Two Hops

On this stack the request goes ingress-nginx → Astro frontend → backend. The frontend's API proxy forwards the `X-Forwarded-For` it received rather than adding its own, so the ingress's value stays last. If your app server proxies too, check what it appends. An extra hop shifts which entry is trustworthy.

## Don't Expose the Backend Directly

This only holds if clients **can't reach the backend without going through the proxy**. If the backend port is open, a client can connect directly and send any header it likes. In Kubernetes, keep the backend Service `ClusterIP` and add a NetworkPolicy; see [locking down the database with a NetworkPolicy](/blog/kubernetes-networkpolicy-database/).

## FAQ

### Is X-Forwarded-For safe to use for rate limiting?

Only the entries added by proxies you control. The leftmost entries come from the client and can be forged. Use the entry your own outermost proxy appended.

### What about the X-Real-IP header?

ingress-nginx sets `X-Real-IP` from the connecting address, which is safe only if clients can't reach the backend directly, and only if you've configured which upstream proxies the ingress itself should trust.
