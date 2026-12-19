---
title: "Refactor Unity Scripts to One Job Each Without Broken Scenes"
description: "We split a Unity shooter's do-everything scripts so each class owns one job, moved spawn maths into SpawnArea, and kept every scene reference wired up."
pubDate: 2026-12-20
category: unity
tags: ["unity", "csharp", "refactoring", "architecture"]
heroImage: /images/posts/unity-single-responsibility-refactor.png
hasAffiliateLinks: false
draft: false
---

A mobile zombie shooter had grown the usual way: `PlayerAnimations` drove the Animator **and** the shell-ejection particles **and** the bullet decal. `ZombieSpawner` decided *when* to spawn **and** worked out *where* on the screen edge to spawn. The goal was a pure refactor: same behaviour, clearer ownership, and no broken references in the scene.

![Flow: one class doing three jobs is split by ownership while scene references are moved, not lost](/images/posts/unity-single-responsibility-refactor-flow.svg)

## The Rule: Move Logic to the Class That Owns the Knowledge

Ask *who knows the data this code needs?*

- **Weapon effects** got their own class, `WeaponEffects`. `PlayerAnimations` now only handles the Animator, and `PlayerShooting` tells both what to do, in the same order as before.
- **Spawn position maths** moved from `ZombieSpawner` to `SpawnArea`, because `SpawnArea` knows where the screen edges are:

```csharp
// SpawnArea owns "where"
public Vector3 GetRandomSpawnPosition(Vector3 origin)
{
    Edge edge = GetEdge(Random.Range(0, 4));   // now private: only SpawnArea needs it
    return PointOnEdge(edge, origin);
}

// ZombieSpawner owns "when"
Vector3 position = _spawnArea.GetRandomSpawnPosition(transform.position);
```

- **Misleading names got fixed.** `_fireRate` was never a fire rate; it was the 0→1 weight of the shooting animation. It's now `_shootBlend`.
- **Input classes moved** (`FireInput`, `TouchGestures`) into `Scripts/Input`. They read input; they aren't player logic.

## Don't Break the Scene

Unity refactors fail in the Inspector, not the compiler. When you move a serialized field to a new component, **re-link it** on the new component. Here the particle and decal references moved onto `WeaponEffects`. Then check:

1. The project compiles with 0 errors.
2. No GameObject shows **Missing (Mono Script)**.
3. The scene is saved.

Renaming a script file without its class (or the reverse) breaks the script's link. Rename both together, inside Unity, so the `.meta` GUID is kept.

## A Pure Refactor Keeps the Bugs

Three known bugs were still there afterwards: silent footsteps, a wrong spawn position and zombies that didn't move. That was deliberate. Fixing them would have changed behaviour, and mixing refactors with fixes makes both impossible to review. Fix them in the next change.

For folder structure, see [organizing a Unity project's folders](/blog/unity-project-folder-structure/).

## FAQ

### Should I use interfaces or inheritance in Unity?

Use an interface when unrelated classes share a capability, such as `IDamageable` for zombies, crates and players. Use inheritance when classes really are variants of one thing and share data and code, such as weapon types sharing a base `Weapon`.

### Why do my Unity components go missing after renaming a script?

The component is linked by the script's `.meta` GUID, and the class name must match the file name. Rename inside the Unity Editor so both stay in step.
