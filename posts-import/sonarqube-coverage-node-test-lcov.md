---
title: "SonarQube Coverage From Node's Built-In Test Runner (LCOV)"
description: "SonarQube showed 0% coverage for our Node.js backend. node --test can write LCOV directly; point sonar.javascript.lcov.reportPaths at it. No Jest needed."
pubDate: 2026-12-20
category: cloud-devops
tags: ["sonarqube", "nodejs", "testing", "ci-cd"]
heroImage: /images/posts/sonarqube-coverage-node-test-lcov.png
hasAffiliateLinks: false
draft: false
---

My blog backend's tests use Node's built-in runner, `node --test`, with no Jest or Mocha. SonarQube scanned the code in Jenkins but showed **0.0% coverage**, so its quality gate could never check new code properly. SonarQube doesn't run your tests. It only reads a coverage report you hand it, and we weren't producing one.

![Flow: node --test writes lcov.info, Jenkins runs the scanner, SonarQube reads the report and shows coverage](/images/posts/sonarqube-coverage-node-test-lcov-flow.svg)

## Make node:test Write LCOV

Since Node 22 the runner has built-in coverage and an `lcov` reporter. You can use several reporters at once, each with its own destination:

```json
{
  "scripts": {
    "test:coverage": "cd .. && node --test --experimental-test-coverage --test-coverage-include=\"backend/src/**/*.mjs\" --test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=backend/coverage/lcov.info \"backend/test/**/*.test.mjs\""
  }
}
```

- `spec` to stdout keeps readable output in the Jenkins log.
- `lcov` to a file is what SonarQube reads.
- `--test-coverage-include` limits coverage to source files, so test files don't inflate the number.

The script `cd ..`s to the repo root first, so paths in `lcov.info` are relative to the root, the same base SonarQube uses.

## Point SonarQube at the Report

```properties
# sonar-project.properties
sonar.sources=backend/src,frontend/src,scripts
sonar.tests=backend/test
sonar.javascript.lcov.reportPaths=backend/coverage/lcov.info
```

In the pipeline, run `npm run test:coverage` in a stage **before** the SonarQube scan, in the same workspace, so the file exists when the scanner runs.

## Coverage Still 0%? Check the Paths

The usual cause is a path mismatch. Open `lcov.info` and look at the `SF:` lines:

```bash
grep '^SF:' backend/coverage/lcov.info | head -3
```

They must resolve to the same files SonarQube indexed. Absolute paths from another machine, or paths relative to `backend/` when SonarQube runs from the root, both make it match nothing and report 0% without an error.

## What the Number Was For

The point wasn't a pretty percentage. The security fixes for [SSRF bypasses](/blog/nodejs-ssrf-guard-ipv6-bypass/) and [ReDoS](/blog/nodejs-redos-regex-linear-scan/) came with tests, and coverage on new code proves those tests run the changed lines.

## FAQ

### Does SonarQube run my JavaScript tests?

No. It imports a coverage report your test step produced. For JavaScript and TypeScript, that's an LCOV file set with `sonar.javascript.lcov.reportPaths`.

### Is node --test coverage stable?

In Node 22 and 24 coverage still needs the `--experimental-test-coverage` flag, but the LCOV reporter works well for CI. Pin your Node version so output stays consistent.
