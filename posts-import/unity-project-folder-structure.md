---
title: "A Unity Project Folder Structure That Survives Asset Packs"
description: "How we reorganized a messy Unity mobile project: one folder for our own work, untouched vendor packs, scripts grouped by feature, and no broken GUIDs."
pubDate: 2026-12-20
category: unity
tags: ["unity", "project-structure", "workflow", "mobile"]
heroImage: /images/posts/unity-project-folder-structure.png
hasAffiliateLinks: false
draft: false
---

A mobile shooter's `Assets/` folder had become a mess. Imported packs sat beside our own scripts, materials were scattered across folders named `New Folder (2)`, and nobody could tell which prefab was ours and which came from a pack. We reorganized it in one pass, and nothing broke because of how we did it.

![Flow: separate your own work from vendor packs, group scripts by feature, move only inside Unity](/images/posts/unity-project-folder-structure-flow.svg)

## The Layout

```text
Assets/
├── _Game/                 ← everything we made, sorted to the top by the underscore
│   ├── Scenes/
│   ├── Prefabs/
│   ├── Materials/
│   ├── Audio/
│   └── Scripts/
│       ├── Player/        PlayerMovement, PlayerAnimations, PlayerShooting, WeaponEffects
│       ├── Input/         FireInput, TouchGestures
│       ├── Enemies/       ZombieSpawner, SpawnArea
│       ├── Items/         PickupItem, Inventory, QuestItem
│       ├── Environment/   BladeRotator
│       └── Diagnostics/   FpsOverlay
├── PolygonMilitary/       ← vendor packs stay exactly where they imported
├── Synty/
└── Plugins/
```

### Three Rules

1. **Your work lives under one root folder** (`_Game`). Anything outside it came from somewhere else.
2. **Never reorganize vendor packs.** Updating a pack re-imports it at its original path. If you moved its files, you get duplicates. Copy what you modify into `_Game` instead.
3. **Group scripts by feature, not by type.** `Scripts/Enemies` beats `Scripts/Managers`. When you work on spawning, everything you need is in one folder.

## Move Files Inside Unity, Never in Explorer

Unity links assets by the **GUID** in each `.meta` file. Moving a file in the Project window moves its `.meta` with it and keeps every reference. Moving it in Windows Explorer without its `.meta` makes Unity treat it as a new asset with a new GUID, and every prefab and scene referencing it loses the link.

After the move:

1. Check the Console for compile errors and missing references.
2. Open each scene and look for **Missing (Mono Script)** or **Missing Prefab**.
3. Commit the moves on their own, separate from code changes, so the history stays readable.

Splitting scripts by responsibility went hand in hand with this; see [refactoring Unity scripts to one job each](/blog/unity-single-responsibility-refactor/).

## FAQ

### Is it safe to move Unity assets to a different folder?

Yes, if you move them inside the Unity Editor so each `.meta` file moves too. Unity references assets by GUID, not by path, so references survive the move.

### Should I move Asset Store packs into my own folder?

No. Leave packs where they import so updates apply cleanly. Copy any file you need to change into your own folder and edit the copy.
