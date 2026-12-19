---
title: "Node.js SSRF Guard Bypasses: IPv6, Trailing Dots and CGNAT"
description: "Our RSS feed fetcher blocked private IPs, but [::ffff:127.0.0.1], localhost. and 100.64.0.0/10 slipped through. How we closed each SSRF bypass in Node.js."
pubDate: 2026-12-20
category: cloud-devops
tags: ["security", "ssrf", "nodejs", "aws"]
heroImage: /images/posts/nodejs-ssrf-guard-ipv6-bypass.png
hasAffiliateLinks: false
draft: false
---

My blog backend fetches RSS feeds from URLs an admin adds. Any server that fetches user-supplied URLs is an SSRF target: point it at `http://169.254.169.254/` on EC2 and it may hand over cloud credentials. We had a guard that blocked private IPv4 ranges. A security review found several ways around it.

![Flow: URL parsed, host normalized, IPv4 and IPv6 ranges checked, only public hosts fetched](/images/posts/nodejs-ssrf-guard-ipv6-bypass-flow.svg)

## The Bypasses

| Input | Why the old check missed it |
|---|---|
| `http://[::1]/` | `URL.hostname` keeps the brackets, so `[::1]` didn't equal `::1` |
| `http://localhost./` | A trailing root dot is a valid hostname that resolves to localhost |
| `http://[::ffff:127.0.0.1]/` | IPv4-mapped IPv6 hides a private IPv4 address inside an IPv6 one |
| `http://[fd00::1]/`, `http://[fe80::1]/` | IPv6 unique-local and link-local ranges weren't checked at all |
| `http://100.64.0.1/` | Carrier-grade NAT (100.64.0.0/10) is internal on many networks |
| `http://metadata.google.internal/` | A metadata hostname, not an IP |

## The Fix: Normalize, Then Check Every Range

```javascript
let host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, ''); // strip IPv6 brackets
while (host.endsWith('.')) host = host.slice(0, -1);               // strip root dots

if (host === 'metadata.google.internal' || host.endsWith('.internal')) throw blocked();
if (host === 'localhost' || host.endsWith('.localhost')) throw blocked();

const type = net.isIP(host);
if (type === 4 && isPrivateOrReservedIpv4(host)) throw blocked();
if (type === 6 && isPrivateOrReservedIpv6(host)) throw blocked();
```

The IPv4 check covers `0/8`, `10/8`, `127/8`, `100.64/10`, `169.254/16` (link-local, including the metadata service), `172.16/12`, `192.168/16`, `198.18/15` and everything from `224/4` up. The IPv6 check blocks `::`, `::1`, `fc00::/7` and `fe80::/10`. It also **unwraps IPv4-mapped and IPv4-compatible addresses** and runs the IPv4 check on the embedded address, in both hex (`::ffff:7f00:1`) and dotted (`::ffff:127.0.0.1`) forms. Credentials in URLs (`http://user:pass@…`) and non-HTTP schemes are rejected outright.

## What a Literal-Host Check Can't Cover: DNS

Any guard like this checks the **literal** host. A public hostname that resolves to a private IP would still pass it. Closing that needs a resolve-then-connect check (resolve once, verify the IP, connect to that exact IP). Running the fetcher where it can't reach the metadata service is also worth doing: on EC2, require IMDSv2 with a hop limit of 1.

Unit tests for each bypass now run in CI; see [SonarQube coverage from node:test](/blog/sonarqube-coverage-node-test-lcov/).

## FAQ

### What is an IPv4-mapped IPv6 address?

An IPv6 address of the form `::ffff:a.b.c.d` that represents an IPv4 address. Many stacks connect to the embedded IPv4 address, so an SSRF guard must unwrap it and check the IPv4 part.

### How do I protect EC2 metadata from SSRF?

Require IMDSv2 (session tokens), set the metadata hop limit to 1 so containers can't reach it through extra network hops, and block 169.254.0.0/16 in any URL-fetching code.
