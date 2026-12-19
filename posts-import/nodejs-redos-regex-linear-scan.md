---
title: "ReDoS in Node.js: Replace Super-Linear Regexes With Scans"
description: "SonarQube flagged regexes in our RSS parser that could backtrack for seconds on crafted input. We replaced tag stripping and Atom parsing with scans."
pubDate: 2026-12-20
category: cloud-devops
tags: ["security", "nodejs", "regex", "sonarqube"]
heroImage: /images/posts/nodejs-redos-regex-linear-scan.png
hasAffiliateLinks: false
draft: false
---

My blog backend parses RSS and Atom feeds from other sites and strips HTML tags out of summaries. SonarQube flagged several of those regular expressions as **super-linear**: on crafted input, they backtrack for a very long time. In Node.js that's a denial of service, because a regex runs on the single main thread. One evil feed can freeze every request.

![Flow: nested quantifier meets crafted input, backtracking blocks the event loop; fix with a linear scan](/images/posts/nodejs-redos-regex-linear-scan-flow.svg)

## Why Some Regexes Blow Up

Patterns with **nested or overlapping quantifiers** can match the same text in exponentially many ways. When the overall match fails, the engine tries them all:

```javascript
/<([a-z]+)(\s+[a-z]+="[^"]*")*\s*>/   // attribute group repeated inside a repeat
/(.*?<entry>)+.*?<\/entry>/s          // lazy scans that overlap each other
```

A long input that *almost* matches, such as a tag that never closes, triggers the worst case.

## The Fix: A Single Pass

For tag stripping we don't need a regex at all. A scan that tracks "inside a tag" visits each character once:

```javascript
export function stripTags(html) {
  let out = '';
  let inTag = false;
  for (let i = 0; i < html.length; i++) {
    const ch = html[i];
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    else if (!inTag) out += ch;
  }
  return out;
}
```

For Atom `<entry>` blocks, use `indexOf` to find each opening tag and its matching closing tag, slice between them, and continue from there. Each step only moves forward, so the total work is linear in the input length.

### Where a Regex Is Fine

Simple anchored patterns with no nested repetition, like `/^\d{4}-\d{2}-\d{2}$/` for dates, are linear and safe. The danger is repetition inside repetition and overlapping alternatives.

## Make Inputs Smaller Too

Defence in depth: cap feed response size before parsing, and set a fetch timeout. A 50 MB "feed" is an attack whether or not the parser is linear.

We also wrote tests with long adversarial strings that must finish in milliseconds. They run in CI; see [SonarQube coverage from node:test](/blog/sonarqube-coverage-node-test-lcov/). The same review fixed [SSRF bypasses in the feed fetcher](/blog/nodejs-ssrf-guard-ipv6-bypass/).

## FAQ

### What is ReDoS?

Regular expression denial of service: input crafted so a backtracking regex takes exponential or polynomial time, blocking the thread that runs it. In Node.js that stalls the whole server.

### How do I find vulnerable regexes in a Node.js project?

Static analysis such as SonarQube's super-linear regex rule, or tools like `safe-regex`, flags nested quantifiers. Then test the flagged patterns with long near-match inputs and time them.
