---
title: "Unity AdMob: Test Ad IDs vs Live IDs Without Getting Banned"
description: "How we set up Google Mobile Ads in Unity with Google's sample IDs during development and switched to live ad unit IDs only for the release build."
pubDate: 2026-12-20
category: play-store
tags: ["unity", "admob", "android", "monetization"]
heroImage: /images/posts/unity-admob-test-ids-before-release.png
hasAffiliateLinks: false
draft: false
---

Two mobile games I worked on used Google Mobile Ads: app open, banner, interstitial and rewarded. The rule that keeps an AdMob account safe is simple. **Never load your own live ads while developing.** Clicking or even repeatedly loading live ads from your own test devices is invalid traffic, and AdMob can limit or disable the account. The trick is making the switch to live IDs deliberate and checkable.

![Flow: sample IDs in development, one config switch, live IDs only in the release build, then verify the AAB](/images/posts/unity-admob-test-ids-before-release-flow.svg)

## Use Google's Sample IDs During Development

Google publishes sample IDs that always serve labelled test ads. These are public:

| Format | Sample ad unit ID |
|---|---|
| App open | `ca-app-pub-3940256099942544/9257395921` |
| Banner (fixed size) | `ca-app-pub-3940256099942544/6300978111` |
| Interstitial | `ca-app-pub-3940256099942544/1033173712` |
| Rewarded | `ca-app-pub-3940256099942544/5224354917` |
| Rewarded interstitial | `ca-app-pub-3940256099942544/5354046379` |

The sample **App ID** for Android is `ca-app-pub-3940256099942544~3347511713`. It goes in **Assets → Google Mobile Ads → Settings**.

In the Editor you only see placeholder ads. Real test ads, marked "Test Ad", appear only in a build on a phone.

## Keep All IDs in One Config

Put every ad unit ID in one place, switched by a single flag:

```csharp
public static class AdConfig
{
#if ADS_LIVE
    public const string Interstitial = "ca-app-pub-XXXXXXXX/XXXXXXXX";   // live
    public const string Rewarded     = "ca-app-pub-XXXXXXXX/XXXXXXXX";
#else
    public const string Interstitial = "ca-app-pub-3940256099942544/1033173712";
    public const string Rewarded     = "ca-app-pub-3940256099942544/5224354917";
#endif
}
```

Add `ADS_LIVE` to **Scripting Define Symbols** only in the release build configuration. Remember that the **App ID** lives in the Google Mobile Ads settings asset, not in code, so it must be switched to the live App ID as well.

### Register Test Devices for Live Testing

If you must test live ad units, add your phone's hashed ID with `RequestConfiguration.TestDeviceIds`. You'll find it printed in logcat the first time an ad loads. Live units then serve test ads to that device only.

## Verify Before You Upload

Before sending a release AAB, confirm it contains the **live** App ID and not the sample one. The checklist is in [verifying a signed AAB before upload](/blog/unity-verify-signed-aab-before-upload/).

## FAQ

### Can I get banned for clicking my own AdMob ads?

Yes. Clicks and impressions from your own devices on live ad units count as invalid traffic and can get the account limited. Use sample IDs or register test devices.

### Why do I see no test ads in the Unity Editor?

The Editor shows placeholder ads only. Build to an Android device to see Google's real test ads labelled "Test Ad".
