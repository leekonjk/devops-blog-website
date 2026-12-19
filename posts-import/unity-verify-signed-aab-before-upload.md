---
title: "Verify a Unity Android AAB Before Uploading to Google Play"
description: "A five-check list we run on every Unity release AAB: signature, package name, version code, the live AdMob App ID and minify, plus the commands for each."
pubDate: 2026-12-20
category: play-store
tags: ["unity", "android", "google-play", "release"]
heroImage: /images/posts/unity-verify-signed-aab-before-upload.png
hasAffiliateLinks: false
draft: false
---

Uploading an Android App Bundle to Google Play is easy to get wrong in ways the Play Console only tells you about later: wrong signing key, a version code that was already used, or a build that still has test ad IDs in it. For a client's football game we checked every release AAB against the same table before handing it over.

![Flow: build AAB, verify signature, check package and version, confirm live AdMob ID, then upload](/images/posts/unity-verify-signed-aab-before-upload-flow.svg)

## The Five Checks

| Check | Why it matters |
|---|---|
| Signature | Signed with the upload key registered in Play Console, or the upload is rejected |
| Package name | Must match the existing app exactly |
| Version code | Must be higher than every code already uploaded |
| AdMob App ID | Must be the live ID, not Google's sample ID |
| Minify setting | Same as the live version, so a release doesn't change behaviour unexpectedly |

## Commands

**Signature.** `jarsigner` comes with the JDK that Unity installs:

```bash
jarsigner -verify -verbose -certs MyGame.aab | tail -5
```

Look for `jar verified.` and check the certificate's owner line matches the client's keystore, not a debug key.

**Package name and version.** Use `bundletool`:

```bash
java -jar bundletool.jar dump manifest --bundle MyGame.aab \
  | grep -E 'package=|versionCode|versionName'
```

**AdMob App ID.** The App ID is written into the manifest as metadata:

```bash
java -jar bundletool.jar dump manifest --bundle MyGame.aab \
  | grep -A1 'com.google.android.gms.ads.APPLICATION_ID'
```

If it shows `ca-app-pub-3940256099942544~…`, that's Google's **sample** App ID, and the build isn't ready for release. See [test vs live AdMob IDs](/blog/unity-admob-test-ids-before-release/).

**Minify.** In Unity, **Player Settings → Publishing Settings → Minify**. Changing R8 or ProGuard minification between releases can strip classes that ad or Firebase SDKs load by reflection, so keep it the same unless you've tested the change.

## Ship Known Issues Deliberately

On one release the AAB passed every check, but testers had reported lag that wasn't fixed yet. That's a decision for the client, not something to hide: ship now and fix in the next version, or hold the build. Write the known issues down next to the checklist results.

## FAQ

### How do I check which key signed my AAB?

Run `jarsigner -verify -verbose -certs` on the AAB and read the certificate owner. Compare its SHA-1 or SHA-256 fingerprint with the upload certificate shown in Play Console under App integrity.

### Why does Google Play reject my version code?

Every upload needs a version code higher than any previous upload to that app, including closed tracks. Raise **Bundle Version Code** in Unity's Player Settings.
