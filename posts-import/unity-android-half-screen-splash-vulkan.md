---
title: "Unity Android Build Shows Half-Screen Unity Logo: Vulkan Fix"
description: "A landscape Unity 6 Android game drew into a 1080-px strip while the splash stayed on the rest of the screen. A Vulkan display rotation setting caused it."
pubDate: 2026-12-19
category: play-store
tags: ["unity", "android", "vulkan", "mobile", "build"]
heroImage: /images/posts/unity-android-half-screen-splash-vulkan.png
hasAffiliateLinks: false
draft: false
---

A landscape-only Unity 6000.5 game built for Android started, showed the Unity splash, and then never fully left it. The game drew into a strip about 1080 pixels wide on one side of the screen. The rest of the screen kept showing the old Unity logo, cut in half. Nothing appeared in the Console, and the same scene ran fine in the Editor.

![Diagram: Half the screen stuck on the splash — Landscape game on Vulkan, then Rotation applied in rendering, then Only a 1080 px strip redraws, then Turn the option off](/images/posts/unity-android-half-screen-splash-vulkan-flow.svg)

## Root Cause: Vulkan's "Apply Display Rotation During Rendering"

In **Project Settings → Player → Android → Other Settings**, Unity has a Vulkan option called **Apply display rotation during rendering**. With it on, Unity does the rotation from the phone's natural portrait orientation to your game's orientation inside its own rendering, instead of leaving it to the Android compositor. It's meant as a performance optimisation.

On this landscape-only game it went wrong. The game rendered into a surface sized for portrait, 1080 px wide, on a screen being shown in landscape. Only that strip was ever redrawn. Everything outside it was never cleared, so the last thing drawn there, the splash image, stayed visible.

### How to Recognise It

- The app runs and responds to input, but only part of the screen updates.
- The part that doesn't update shows the splash screen or a frozen earlier frame.
- The width of the drawn area matches the phone's **short** side (1080 px on a 1080×2400 phone).
- **Graphics APIs** lists Vulkan first (the default in Unity 6).

To compare the drawn strip with the screen size, grab both over USB with `adb`:

```bash
adb shell wm size                      # e.g. "Physical size: 1080x2400"
adb exec-out screencap -p > screen.png # what the phone is really showing
```

If the updating part of `screen.png` is as wide as the phone's short side, you're looking at this bug.

## The Fix

1. Open **Edit → Project Settings → Player** and select the **Android** tab.
2. Under **Other Settings → Vulkan Settings**, untick **Apply display rotation during rendering**.
3. Rebuild the APK or AAB. This is a build setting, so you need a new build, not a reinstall of the old one.

The setting is saved to `ProjectSettings/ProjectSettings.asset`, so commit that file so your CI builds and teammates get the fix too.

Check the new build on a real phone rather than an emulator, since emulators can handle display rotation differently.

## If It's Not the Vulkan Setting

The same symptom can come from:

- **Orientation settings fighting each other.** Under **Resolution and Presentation**, set **Default Orientation** to **Landscape Left** (or **Auto Rotation** with only the landscape options ticked) for a landscape-only game.
- **A custom splash or loading canvas** that disables the camera before the first scene camera is ready. Check that a camera is always rendering.
- **Graphics API.** As a test, move **OpenGLES3** above Vulkan in **Graphics APIs** and rebuild. If the problem goes away, it's Vulkan-specific, which points back to the rotation setting.

## Build-Time Tip

Don't send commands to the Unity Editor, from scripts or editor tools, while a build is running. A timed-out editor command during a build gets logged as an error, and Unity fails the build because of it. Wait for the build to finish first.

If your Android builds are also slow, see [how to cut Unity Android IL2CPP build times](/blog/unity-android-il2cpp-build-time/).

## FAQ

### Should I turn off Vulkan for Android in Unity 6?

Usually not. Vulkan is faster on most modern Android phones. Turn off only the **Apply display rotation during rendering** option if it breaks your game's orientation. Drop to OpenGLES3 only if your target devices have Vulkan driver problems.

### Why does the Unity Editor not show this bug?

The Editor renders on your PC's graphics API, never through Android's display rotation. The setting only affects Vulkan on Android devices, so the bug can only be reproduced in a device build.
