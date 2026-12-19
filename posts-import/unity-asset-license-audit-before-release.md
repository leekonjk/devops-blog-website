---
title: "Audit Unity Asset Licenses Before You Publish to Google Play"
description: "Before publishing a Unity game we checked every asset pack, model, animation and sound for a license. What to check and how to prove a paid pack is yours."
pubDate: 2026-12-20
category: play-store
tags: ["unity", "licensing", "google-play", "assets"]
heroImage: /images/posts/unity-asset-license-audit-before-release.png
hasAffiliateLinks: false
draft: false
---

Before publishing a Unity game to Google Play, it's worth auditing the project for anything that could get the app taken down: malware, piracy markers, and assets with no proof of a license. On a mobile shooter I went through exactly this. The code was clean; the work was in the assets. Paid packs need a purchase you can point to, and loose sound files need a known source. Neither gap proves anything is wrong, but both must be settled before publishing.

![Flow: list asset folders, classify by source, find proof of license, fix or replace gaps before release](/images/posts/unity-asset-license-audit-before-release-flow.svg)

## What We Checked

**Malware signs.** Search `Assets/` for `.exe`, `.bat` and unknown native DLLs, and for scripts that download files, start processes or delete things. There were none.

**Piracy markers.** Search file and folder names for "nulled", "cracked" or download-site names. Watch for false positives: Unity's *Cracked Earth* terrain textures matched "cracked".

**Every third-party folder, by source:**

| Source | Status |
|---|---|
| Kenney assets | CC0, free for commercial use |
| Unity packages (TextMesh Pro, URP, terrain samples) | From Unity, fine |
| Mixamo animations | Free to use in games with an Adobe account |
| Unity Tree Creator trees | Made in-project |
| Paid asset packs | **Needs proof of purchase** |
| Loose `.mp3` files | **No source recorded** |

## Proving a Paid Pack Is Yours

Don't rely on what one PC's download history shows. A pack can be missing from it and still be legitimately owned: bought from the publisher's own store, in a bundle sale, or on another account or machine. Check, in order:

1. **Package Manager → My Assets** in Unity.
2. The publisher's own store account (Synty sells directly too).
3. Bundle purchases, such as Humble Bundle.

If you can't find a purchase, **buy the pack or replace it before publishing**. Store takedowns for unlicensed assets happen after launch, when it hurts most.

## Keep a Credits File

For every asset without a store record, sounds especially, write down where it came from and its license in a `CREDITS.md` at the project root. Future you, and any client, will need it.

Missing packages can also show up as pink materials. See [fixing pink Synty HUD materials in URP](/blog/unity-synty-hud-materials-pink-urp/).

## FAQ

### Can I use Mixamo animations in a commercial Unity game?

Yes. Adobe allows Mixamo characters and animations in commercial games, royalty-free, as long as you don't redistribute the raw files as an asset pack.

### How do I check which Unity Asset Store packs I own?

Open **Window → Package Manager**, choose **My Assets**, and sign in with the Unity account that bought them. Packs bought from a publisher's own store appear in that store's account instead.
