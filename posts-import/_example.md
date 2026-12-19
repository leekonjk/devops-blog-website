---
title: "Your SEO Title Here, 30 to 60 Characters Long"
description: "One-sentence meta description for search results. Aim for 145 to 155 characters so Google shows it in full without cutting it off at the end."
slug: optional-custom-slug
pubDate: 2026-12-19
category: unity
tags: ["unity", "example"]
heroImage: /images/posts/my-post-slug.png
hasAffiliateLinks: false
draft: true
---

Files whose names start with "_" are ignored by the importer, so this template is never imported.
Copy it to a new file such as my-post-slug.md and replace this text with the post body in markdown.

Images: add a diagram spec for the slug to _diagrams.json, run `npm run images:posts`, and reference
/images/posts/<slug>.png (hero) and /images/posts/<slug>-flow.svg (body). Images ship with the
frontend, so commit and deploy them before importing posts that use them.
`draft: false` + `npm run import:posts -- --live --publish` publishes; without --publish everything is a draft.

category must be one of: unity, ai-gamedev, play-store, cloud-devops.
slug is optional; without it the file name (minus .md) is the slug.

## First Section

Body text...

## FAQ

### A long-tail question readers search for?

Answer.
