---
title: "Fix Unity 6.5 GetInstanceID CS0619 in UI Extensions"
description: "Unity 6.5 turns GetInstanceID() into error CS0619 and breaks the UI Extensions release branch. Why PackageCache edits fail, and the commit to pin."
pubDate: 2026-12-19
category: unity
tags: ["unity", "unity-6", "csharp", "packages", "ui"]
heroImage: /images/posts/unity-6-5-getinstanceid-cs0619-ui-extensions.png
hasAffiliateLinks: false
draft: false
---

After upgrading a mobile project to **Unity 6000.5.2f1**, the Console filled with compile errors from a package I hadn't touched:

```text
error CS0619: 'Object.GetInstanceID()' is obsolete:
'GetInstanceID is deprecated. Use GetEntityId instead.'
```

The errors came from **Unity UI Extensions**, installed from its `#release` branch (v3.0.0). Nothing in my own scripts called `GetInstanceID()`, but one compile error in any package stops the whole project from entering Play mode.

![Diagram: From warning to compile error — Upgrade to Unity 6.5, then GetInstanceID obsolete, then Package still calls it, then Pin the fixed commit](/images/posts/unity-6-5-getinstanceid-cs0619-ui-extensions-flow.svg)

## Root Cause: A Deprecation Became a Compile Error

`Object.GetInstanceID()` was deprecated in earlier Unity 6 releases with a warning. In Unity 6.5 it is marked obsolete with `error: true`, so any call to it fails to compile. Unity's replacement is `GetEntityId()`.

UI Extensions' `release` branch still called `GetInstanceID()` in two places. The same project compiled fine on Unity 6000.4 and broke on 6000.5.

### Why Editing Library/PackageCache Doesn't Work

The obvious fix is to open the failing file and change the call. Don't. Git packages live in `Library/PackageCache`, which Unity overwrites every time it re-resolves packages: after an upgrade, after deleting `Library`, or on a teammate's machine or a CI agent. Your edit disappears and the error comes back.

## The Fix: Pin the Commit That Already Has the Fix

The package's `development` branch (3.0.1-pre.1) already fixes both calls. Each now uses `GetEntityId()` behind a version define, so the package still compiles on older Unity versions:

```csharp
#if UNITY_6000_5_OR_NEWER
    var id = target.GetEntityId();
#else
    var id = target.GetInstanceID();
#endif
```

The same branch also replaces other APIs removed in Unity 6.5 and 6.6, such as `FindObjectsOfType` → `FindObjectsByType`, plus layout-group changes. Comparing it with `release`, the only other changes were two small bug fixes (ColorPicker precision and a Gradient2 vertex colour).

Point `Packages/manifest.json` at that exact commit instead of the branch:

```diff
- "com.unity.uiextensions": "https://github.com/Unity-UI-Extensions/com.unity.uiextensions.git#release",
+ "com.unity.uiextensions": "https://github.com/Unity-UI-Extensions/com.unity.uiextensions.git#df2994464cd8eaf3cb7ac2e8c2be038140f389f7",
```

Save the file and switch back to Unity. It downloads that commit, updates `packages-lock.json` and recompiles.

### Why a Commit Hash and Not #development

A branch name is a moving target. `#development` can pick up a half-finished change the next time Unity resolves packages, and your build changes without anyone touching the project. A commit hash gives every machine and every CI build exactly the same code. When upstream publishes 3.0.1 to `release`, switch the line back to `#release`.

## Finding Which Package Is Failing

If the error doesn't name the package clearly, the file path in the Console tells you:

- `Library/PackageCache/com.unity.uiextensions@.../Runtime/...` → a git or registry package. Fix it in `manifest.json`.
- `Assets/...` → code you own. Fix it directly with `GetEntityId()`.

If you use UI Extensions because a Synty pack needs its shaders, see [why Synty HUD materials render pink in URP](/blog/unity-synty-hud-materials-pink-urp/).

## FAQ

### What replaces GetInstanceID in Unity 6.5?

`Object.GetEntityId()`. It returns an `EntityId` rather than an `int`, so code that stores IDs in `int` fields or dictionaries keyed by `int` needs its types updated as well as the method name.

### Can I suppress CS0619 with a pragma?

No. CS0619 is raised for APIs marked `[Obsolete(..., true)]`, and it is a hard error, not a warning. `#pragma warning disable` only works on warnings such as CS0618. The call has to be replaced.
