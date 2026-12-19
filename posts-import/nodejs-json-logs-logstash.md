---
title: "Structured JSON Logs From Node.js Into Logstash"
description: "One-line JSON logs from a Node.js backend, parsed by Logstash into fields and tagged when status is 500+. The logger, the pipeline and what to never log."
pubDate: 2026-12-20
category: cloud-devops
tags: ["logging", "nodejs", "logstash", "observability"]
heroImage: /images/posts/nodejs-json-logs-logstash.png
hasAffiliateLinks: false
draft: false
---

My blog backend used to log lines like `GET /api/posts 200 12ms`. Fine to read, useless to query: to find every 500 from the import route, you need regexes. Switching to **one JSON object per line** made every field searchable, and it took about ten lines of code.

![Flow: backend prints one JSON line per event, Filebeat ships it, Logstash expands fields and tags 5xx](/images/posts/nodejs-json-logs-logstash-flow.svg)

## The Logger

```javascript
function logStructured(level, event, fields = {}) {
  console.log(JSON.stringify({
    ts: new Date().toISOString(),
    tier: 'backend',
    level,
    event,
    ...fields,
  }));
}

logStructured('info', 'http_request', { method: 'GET', path: '/api/posts', status: 200, ms: 12 });
logStructured('info', 'post_imported', { slug: 'my-post', status: 'create' });
```

Rules that keep it useful:

- **One event name per kind of thing** (`http_request`, `post_imported`), so you can filter by it.
- **Fixed field names.** `status` is always the HTTP status, never sometimes a string.
- **Write to stdout.** In Kubernetes, the container runtime captures stdout, so no log files to rotate.

## The Logstash Pipeline

Filebeat ships container logs to Logstash on port 5044, and each line arrives in `[message]`. Expand JSON lines into real fields, then tag what matters:

```ruby
filter {
  if [message] =~ /^\{/ {
    json {
      source => "message"
      skip_on_invalid_json => true
    }
  }
  if [tier] {
    mutate { add_tag => [ "devforge-app" ] }
  }
  if [status] and [status] >= 500 {
    mutate { add_tag => [ "server-error-alert" ] }
  }
}
```

The `=~ /^\{/` check skips non-JSON lines (startup banners, third-party output), so they pass through as plain messages instead of causing parse failures. Logstash also listens on TCP 5000 with `json_lines` for services that send directly.

Only the cluster can reach those ports; see [security groups per role](/blog/terraform-ec2-security-groups-per-role/).

## Never Log Secrets or Personal Data

Structured logs are easy to search, which also makes leaks easy to find. Never put tokens, passwords, cookies, full request bodies or email addresses in log fields. Log the **slug** of an imported post, not its markdown. Log that auth failed, not the token that failed.

## FAQ

### Why use JSON logs instead of plain text?

Each field (status, path, duration) becomes queryable without regexes, and log tools can aggregate on them. It also stops multi-word messages from being split wrongly.

### Do I need a logging library like pino or winston?

Not for a small service: `console.log(JSON.stringify(…))` is enough. Libraries add log levels, redaction and speed, which matter once you log at high volume.
