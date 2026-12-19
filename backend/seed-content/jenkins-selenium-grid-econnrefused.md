---
title: "Fix Selenium ECONNREFUSED :4444 in a Jenkins E2E Stage"
description: "Why a Dockerized Selenium Chrome container says Started but refuses WebDriver sessions in Jenkins, and the readiness poll that makes E2E tests stable."
pubDate: 2026-12-18
category: cloud-devops
tags: ["jenkins", "selenium", "docker", "devops", "ci-cd"]
heroImage: /images/posts/jenkins-selenium-grid-econnrefused.png
hasAffiliateLinks: false
draft: false
---

Our Jenkins E2E stage failed with `connect ECONNREFUSED selenium:4444` even though `docker compose up -d` had reported the `selenium` container as **Started** a few seconds earlier. The 3-tier stack (Postgres, API and Astro frontend) was healthy, so the failure was a race between Docker reporting the container as running and Selenium Grid being ready to accept a WebDriver session.

![Diagram: Started is not ready — compose up -d returns, then Tests hit :4444 at once, then Port open isn't enough, then Poll /status for ready](/images/posts/jenkins-selenium-grid-econnrefused-flow.svg)

## Root Cause

`docker compose up -d` returns when every container's **process** has started. It does not wait for the service inside the container to be ready. The `selenium/standalone-chrome` image still has to boot its supervisor, Xvfb, the Grid router and the Chrome node, and that takes roughly 10–30 seconds on a small EC2 agent.

Our pipeline already waited for the frontend with a `/healthz?ready=1` poll. Nothing waited for Selenium, though. The smoke test (`tests/e2e/selenium-smoke.mjs`) opened a session as soon as the frontend answered and hit port 4444 before anything was listening on it.

You can't rely on a TCP port check here either. Grid can accept connections on 4444 while `/status` still reports `"ready": false` because no Chrome node has registered yet. In that window a new session request is queued or rejected. The only signal you can trust is `value.ready === true` from the status endpoint.

## Working Fix

Add a readiness gate between `compose up` and the test run. It runs a throwaway `node:22-alpine` container on the compose network, so it can resolve `selenium` by its service name. The gate polls `/wd/hub/status` every 2 seconds for up to 2 minutes and fails the build with a clear message if Grid never becomes ready.

```bash
# devops/Jenkinsfile — stage('E2E Test: Selenium & Ephemeral 3-Tier Stack')
docker compose -p "${COMPOSE_PROJECT_NAME}" -f docker-compose.test.yml up -d --build
NET_NAME="${COMPOSE_PROJECT_NAME}_default"

# Selenium Chrome takes ~10-30s after "Started" before the Grid accepts sessions.
docker run --rm --network "${NET_NAME}" node:22-alpine node -e '
  (async () => {
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch("http://selenium:4444/wd/hub/status");
        const j = await r.json();
        if (j && j.value && j.value.ready) { console.log("Selenium Grid ready."); process.exit(0); }
      } catch {}
      await new Promise(res => setTimeout(res, 2000));
    }
    console.error("Selenium Grid did not become ready in time.");
    process.exit(1);
  })();
'

docker run --rm --network "${NET_NAME}" \
  -v "${WORKSPACE}:/app" -w /app \
  -e BASE_URL="http://frontend-test:4321" \
  -e SELENIUM_URL="http://selenium:4444/wd/hub" \
  node:22-alpine node tests/e2e/selenium-smoke.mjs
```

The stage's `post { always { ... } }` block still runs `docker compose down -v`, so a timeout doesn't leave containers or volumes on the Jenkins agent.

The same pipeline scans every image before it is pushed; see [Trivy critical CVEs in npm on node:alpine](/blog/trivy-critical-cve-npm-node-alpine/).

## FAQ

### How does this affect Unity or DevOps builds?

It applies to any pipeline that starts a service with `docker compose up -d` and then calls it right away. That includes Selenium checks for a Unity WebGL build, a headless game server or a leaderboard API. Without a readiness gate, the build passes or fails depending on how busy the agent is. The poll costs only as long as Selenium actually takes to boot, usually 10–30 seconds, and it fails with a clear message instead of a misleading connection error.

### What common error happens if you skip this step?

You get `Error: connect ECONNREFUSED <ip>:4444` from the WebDriver client. It happens most on a cold or busy agent and can pass on a rerun, so the bug looks flaky instead of broken. If you only add a `sleep 15`, you hide the race on a fast agent and it comes back on a slow one. Poll `value.ready` instead.
