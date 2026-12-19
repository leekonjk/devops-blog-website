---
title: "Add a VirusTotal Hash Check Stage to a Jenkins Pipeline"
description: "Our Jenkins pipeline hashes key build files with SHA-256 and checks them on VirusTotal when an API key is set, without uploading code. How it works."
pubDate: 2026-12-20
category: cloud-devops
tags: ["jenkins", "security", "ci-cd", "virustotal"]
heroImage: /images/posts/jenkins-virustotal-hash-check-stage.png
hasAffiliateLinks: false
draft: false
---

My blog's Jenkins pipeline already had SonarQube for code quality and Trivy for known CVEs. Neither answers a different question: *is a file we're about to ship something security vendors already flag as malicious?* For that I added a small VirusTotal stage. It checks hashes, never uploads source, and still produces a useful record when no API key is configured.

![Flow: hash key files, write a manifest, look up each hash on VirusTotal if a key exists, fail on detections in strict mode](/images/posts/jenkins-virustotal-hash-check-stage-flow.svg)

## Hash, Don't Upload

Uploading files to VirusTotal shares them with its community and partners. Fine for a random download, wrong for private source code. A **hash lookup** asks "have you seen a file with this SHA-256?" and sends nothing else.

```javascript
const FILES_TO_HASH = [
  'backend/src/server.mjs',
  'backend/src/auth.mjs',
  'backend/src/security.mjs',
  'frontend/dist/server/entry.mjs',   // the built server bundle
];

for (const rel of FILES_TO_HASH) {
  if (!fs.existsSync(rel)) continue;
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(rel)).digest('hex');
  hashes.push({ file: rel, sha256 });
}
console.log('Artifact SHA-256 manifest:', JSON.stringify(hashes, null, 2));
```

For each hash, with a key, the script calls `GET https://www.virustotal.com/api/v3/files/{sha256}`. A **404 is the normal result** for your own code: VirusTotal has never seen it. A hit with malicious detections is what you're looking for.

## Optional Key, Useful Either Way

```groovy
stage('Security: VirusTotal Hash Verification') {
  steps {
    script {
      try {
        withCredentials([string(credentialsId: 'virustotal-api-key', variable: 'VT_API_KEY')]) {
          sh 'node scripts/virustotal-scan.mjs'
        }
      } catch (err) {
        if (err.toString().contains('virustotal-api-key')) {
          echo 'virustotal-api-key credential not found: running hash manifest only.'
          sh 'node scripts/virustotal-scan.mjs'
        } else {
          throw err          // a real scan failure must still fail the build
        }
      }
    }
  }
}
```

Only the missing-credential error is caught. Catching every error would turn a real detection or a script crash into a green build. Without a key, the stage still prints the SHA-256 manifest. That's a record of exactly what each build shipped, which helps when comparing builds. With `--strict`, any detection fails the build.

## Keep It Honest About What It Covers

A clean result means "no vendor recognizes these exact bytes as bad", nothing more. It doesn't find vulnerabilities (that's Trivy) or bad code (that's SonarQube). The free API is also rate-limited, so hash a short list of entry points and built bundles, not `node_modules`.

How the coverage side is wired up is in [SonarQube coverage from node:test](/blog/sonarqube-coverage-node-test-lcov/).

## FAQ

### Does a VirusTotal hash lookup upload my file?

No. A lookup by SHA-256 only sends the hash. Uploading through the files endpoint shares the file itself, so avoid that for private code.

### What does a 404 from the VirusTotal files API mean?

VirusTotal has no record of a file with that hash. For freshly built private code, that's expected and not an error.
