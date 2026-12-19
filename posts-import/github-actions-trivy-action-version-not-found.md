---
title: "GitHub Actions Can't Resolve Action? Check the v in the Tag"
description: "Our CI failed with 'unable to resolve action aquasecurity/trivy-action@0.30.0'. The tag is v0.30.0. How to look up real action tags and pin them safely."
pubDate: 2026-12-20
category: cloud-devops
tags: ["github-actions", "ci-cd", "trivy", "security"]
heroImage: /images/posts/github-actions-trivy-action-version-not-found.png
hasAffiliateLinks: false
draft: false
---

My blog's GitHub Actions workflow failed before a single step ran:

```text
Error: Unable to resolve action `aquasecurity/trivy-action@0.30.0`, unable to find version `0.30.0`
```

The workflow pinned the Trivy scanner action to `0.30.0`. That version exists, but the **tag** is named `v0.30.0`, with a `v`. GitHub resolves `@ref` as a literal git tag, branch or commit, so `0.30.0` didn't match anything.

![Flow: workflow asks for tag 0.30.0, GitHub finds no such ref, fix by using the exact tag v0.30.0 or a commit SHA](/images/posts/github-actions-trivy-action-version-not-found-flow.svg)

## The Fix

```yaml
- name: Trivy filesystem scan
  uses: aquasecurity/trivy-action@v0.30.0
  with:
    scan-type: fs
    severity: CRITICAL,HIGH
    exit-code: '1'
```

## Look Up the Real Tags Before Pinning

Don't guess the format. Ask git:

```bash
git ls-remote --tags https://github.com/aquasecurity/trivy-action | tail -5
```

Or with the GitHub CLI:

```bash
gh api repos/aquasecurity/trivy-action/tags --jq '.[0:5][].name'
```

Projects differ: some tag `v1.2.3`, some `1.2.3`, many also keep a moving major tag like `v4`.

## Pin to a Commit SHA for Security Tools

A tag can be moved to different code by anyone with write access to that repo, and supply-chain attacks on popular actions have done exactly that. For anything that runs with your repository's token, pin to the full commit SHA and keep the version in a comment:

```yaml
uses: aquasecurity/trivy-action@<full-40-char-commit-sha>  # v0.30.0
```

Dependabot can still update SHA-pinned actions and keeps the comment in step.

## Same Scan, Two Pipelines

The Jenkins pipeline runs Trivy too, as a filesystem scan and an image scan before push. What Trivy found once it ran is in [Trivy critical CVEs in npm on node:alpine](/blog/trivy-critical-cve-npm-node-alpine/).

## FAQ

### Why does GitHub Actions say it can't find a version that exists?

The `@ref` must exactly match a tag, branch or commit in the action's repository. A missing `v` prefix, or a release that has no tag, gives "unable to find version".

### Should I pin GitHub Actions to tags or SHAs?

SHAs are immutable and safest, especially for third-party actions with access to secrets. Tags are readable but can be moved. Pin by SHA and add the version as a comment.
