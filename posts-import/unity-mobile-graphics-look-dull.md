---
title: "Unity Mobile Game Looks Dull? Fix Exposure Before Saturation"
description: "A client said our Unity stadium looked dull after an anti-neon pass. We raised exposure and ambient light, lowered contrast, and lightened the grass."
pubDate: 2026-12-20
category: unity
tags: ["unity", "urp", "lighting", "post-processing"]
heroImage: /images/posts/unity-mobile-graphics-look-dull.png
hasAffiliateLinks: false
draft: false
---

A client's verdict on our mobile cricket game was short: **the graphics look dull**. A few days earlier we'd done the opposite pass. The grass looked neon, so we pulled saturation and brightness down. We had overcorrected, and the whole match now looked grey and flat on a phone screen.

![Flow: neon fix overcorrects into dull; fix with exposure and ambient first, then small saturation](/images/posts/unity-mobile-graphics-look-dull-flow.svg)

## Root Cause: Turning Everything Down Instead of Balancing It

"Neon" and "dull" sound like opposites, but both come from treating colour as one slider. The anti-neon pass reduced saturation **and** brightness **and** raised contrast. Dark areas got darker and bright areas lost colour, which reads as dull on a small, bright phone screen. Phones also lose detail in dark tones outdoors, so a slightly dark grade on a PC monitor looks muddy on a phone.

## The Fix: Light First, Colour Second

We changed one lighting preset per look (day and night), in this order:

1. **Key light up.** Stronger sun for day, stronger floodlights for night.
2. **Ambient light up**, so shadowed stands and players' faces aren't murky.
3. **Exposure up** slightly in the URP Volume (Color Adjustments → Post Exposure).
4. **Contrast down.** High contrast crushes the darks on mobile.
5. **Saturation slightly positive**, not negative, now that brightness carries the image.
6. **Vignette lighter**, so the corners of a small screen don't go black.

Night matches also got less haze and a full-brightness crowd, since the crowd fills a big part of the frame.

### Brighten Materials by Value, Not Saturation

The grass was the original "neon" problem, so we didn't saturate it again. We made both mowing stripes **lighter** (a higher value in HSV) at the same saturation. The field reads brighter green without going neon.

### Leave a Comment for the Next Person

We added a comment to the lighting preset noting that the earlier anti-neon change went too far. Grading changes are easy to undo by accident when someone "fixes" them back.

## Check It on a Phone

Grade in the Editor, judge on a device: test one day and one night match on a mid-range phone at normal brightness. For a related device-only rendering bug, see [the half-screen Unity logo on Android](/blog/unity-android-half-screen-splash-vulkan/).

## FAQ

### Why does my Unity game look darker on a phone than in the Editor?

Phone screens, auto-brightness and outdoor viewing all crush dark tones. Contrast and shadows that look fine on a calibrated monitor read as muddy on a phone. Lift ambient light and lower contrast for mobile.

### Should I raise saturation to make a game look more vibrant?

Raise brightness and exposure first. Adding saturation to a dark image makes it look neon, not vibrant. Small positive saturation works once the image is bright enough.
