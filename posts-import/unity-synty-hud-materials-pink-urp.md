---
title: "Fix Pink Synty HUD Materials in URP: Missing UI Shaders"
description: "Synty Interface HUD materials render pink in URP because their UI Extensions shaders are missing. Why the Render Pipeline Converter cannot fix it."
pubDate: 2026-12-19
category: unity
tags: ["unity", "urp", "synty", "shaders", "ui"]
heroImage: /images/posts/unity-synty-hud-materials-pink-urp.png
hasAffiliateLinks: false
draft: false
---

After importing Synty's **Interface Fantasy Warrior HUD** pack into a Unity 6 URP project, ten of its materials rendered bright pink: two HUD materials (`MAT_FantasyWarrior_HUD_Additive`, `MAT_FantasyWarrior_HUD_Multiply`) and eight `MAT_FantasyWarrior_ParticleFX_*` materials. Running **Window → Rendering → Render Pipeline Converter** changed nothing. The render pipeline was fine. The shaders were missing.

![Diagram: Why the Synty HUD materials were pink — 10 materials pink, then Shaders come from UI Extensions, then Install Unity UI Extensions, then One still pink in Project?](/images/posts/unity-synty-hud-materials-pink-urp-flow.svg)

## Root Cause: The Shader Doesn't Exist in the Project

Unity draws a material pink whenever it can't find or compile its shader. With a URP project, most people assume a Built-in shader needs converting, but that wasn't the case here.

Every material in the pack's `Materials` folder points at a shader from a third-party package, **Unity UI Extensions**. Synty lists it as a requirement. It was not in `Assets/` or `Packages/manifest.json`, so the materials pointed to shader GUIDs that didn't resolve to anything:

| Material | Missing shader (from UI Extensions) |
|---|---|
| `MAT_FantasyWarrior_HUD_Additive` | `UIAdditive.shader` |
| `MAT_FantasyWarrior_HUD_Multiply` | `UIMultiply.shader` |
| All 8 `MAT_FantasyWarrior_ParticleFX_*` | `UI Particle Add.shader` |

### Why the Render Pipeline Converter Can't Help

The converter only upgrades materials that use Unity's standard Built-in shaders (Standard, Particles and so on) to their URP versions. A material whose shader is missing has nothing to convert. These are also UI shaders, and they already work in URP once they exist.

Don't switch them to `URP/Unlit` by hand either. You lose the additive and multiply blending the HUD is designed around.

## The Fix: Install Unity UI Extensions

Open **Window → Package Manager → + → Add package from git URL** and paste:

```text
https://github.com/Unity-UI-Extensions/com.unity.uiextensions.git#release
```

Or add the line to `Packages/manifest.json` yourself:

```json
"com.unity.uiextensions": "https://github.com/Unity-UI-Extensions/com.unity.uiextensions.git#release"
```

After the import, the materials reconnect to their shaders automatically with no reassigning:

- The HUD materials use `UI Extensions/UIAdditive` and `UI Extensions/UIMultiply`.
- The particle materials use `UI Extensions/Particles/Additive`.

The same package fixes a second problem: six of the pack's prefabs use its `UIParticleSystem` script. Without the package those show **Missing Script** and their particles never play.

> On Unity 6.5 or newer, the `#release` branch fails to compile with a `GetInstanceID` error. See [how to fix UI Extensions CS0619 on Unity 6.5](/blog/unity-6-5-getinstanceid-cs0619-ui-extensions/) for the commit to pin instead.

## Still Pink After Installing? It's a Cached Thumbnail

One material still looked pink in the Project window after the shaders were working. The material itself rendered correctly in the scene. What was pink was its **thumbnail**.

Unity 6 generates asset previews in the background and caches them. The thumbnail had been generated at import time, before the shader existed, and was saved as a pink sphere. Installing the package didn't change the material's data, so Unity kept reusing the old picture. A normal **Reimport** didn't clear it.

Force-reimporting the materials from an editor script made Unity rebuild the previews:

```csharp
// Editor-only: force-reimport every material in a folder so Unity rebuilds its previews.
var guids = UnityEditor.AssetDatabase.FindAssets(
    "t:Material", new[] { "Assets/Synty/InterfaceFantasyWarriorHUD/Materials" });

UnityEditor.AssetDatabase.StartAssetEditing();
try
{
    foreach (var guid in guids)
        UnityEditor.AssetDatabase.ImportAsset(
            UnityEditor.AssetDatabase.GUIDToAssetPath(guid),
            UnityEditor.ImportAssetOptions.ForceUpdate);
}
finally
{
    UnityEditor.AssetDatabase.StopAssetEditing();
}
```

After that, `MAT_FantasyWarrior_HUD_Additive` showed as a **flat white square**. That's correct. The material has no texture of its own (the UI `Image` supplies the sprite), and its shader asks Unity to preview it on a plane rather than a sphere. If the Project window still shows pink, click another folder and come back.

## FAQ

### Why does Unity render a material pink?

Pink (magenta) is Unity's error shader. It means the material's shader is missing, failed to compile, or isn't supported by the active render pipeline. Check the material's Shader dropdown first: if it shows "Hidden/InternalErrorShader" or a missing reference, the shader isn't in the project.

### Should I run the Render Pipeline Converter on third-party UI shaders?

No. The converter only maps Unity's own Built-in shaders to URP equivalents. Third-party UI shaders like those in UI Extensions already work in URP. Running the converter on them does nothing, and replacing them by hand loses their blend modes.
