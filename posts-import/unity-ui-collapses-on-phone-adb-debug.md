---
title: "Unity UI Collapses Into a Thin Strip on Phone: How to Debug"
description: "A Unity game UI showed a tall, few-pixel-wide strip on Android but not in the Editor. How we ruled out causes from a screenshot, then read logs over adb."
pubDate: 2026-12-20
category: unity
tags: ["unity", "android", "ui", "debugging"]
heroImage: /images/posts/unity-ui-collapses-on-phone-adb-debug.png
hasAffiliateLinks: false
draft: false
---

A tester sent a screenshot from an Android build of a mobile game: one part of the UI had become a **strip almost as tall as the screen and only a few pixels wide**, with text stacked one word per line. The same screens looked perfect in the Editor. This post is about the method, because guessing at fixes for a device-only UI bug wastes builds.

![Flow: read clues from the screenshot, rule out causes, reproduce, then read the device log over adb](/images/posts/unity-ui-collapses-on-phone-adb-debug-flow.svg)

## Read the Screenshot Like Evidence

Before touching code, we ruled out causes from what the picture showed:

- **The game window was the right size.** The "Development Build" label still sat in the corner of a full-size screen, so this wasn't a resolution or orientation problem.
- **Not the screen transition.** Those only slide and fade; they never change widths.
- **Not the pop-up dialog.** Its stylesheet is always loaded, so its fixed width applies.
- **The shape points to a panel losing its width.** Very tall and very thin, with text wrapping one word per line, is exactly what a container looks like when its width collapses to near zero and its content wraps.

So one specific panel was collapsing on that phone. The remaining question was which one, and when.

## Ask Two Questions

1. **When does it appear?** Right at launch, on the hub, after a specific tap, at match start, or after rotating or switching apps? The moment narrows it to one screen.
2. **What does the device log say?** A layout that fails often follows an exception that stopped a script from finishing setup.

## Read the Log Over adb

Enable USB debugging, connect the phone, reproduce the bug, and filter for Unity:

```bash
adb logcat -c                           # clear old logs
adb logcat -s Unity ActivityManager DEBUG
```

Red errors in Unity's Console become `E Unity` lines here. A `NullReferenceException` during a screen's setup can leave a panel with unset width, and that never shows in the Editor if the Editor takes a different code path.

## Check Which Build the Tester Has

One more trap: the APK on the tester's phone was older than the latest UI changes. Always check the build time on the device before debugging. A fix can't show in a build that predates it.

For another device-only rendering bug, see [the half-screen Unity logo on Android](/blog/unity-android-half-screen-splash-vulkan/).

## FAQ

### How do I see Unity logs from an Android phone?

Enable USB debugging, connect the phone and run `adb logcat -s Unity`. In a development build you can also connect the Unity Console to the device through the Console's player dropdown.

### Why does my Unity UI look different on a phone than in the Editor?

Different resolutions, aspect ratios, safe areas and DPI scaling, plus code paths that only run on devices. Test the target aspect ratios in the Game view and verify on real hardware.
