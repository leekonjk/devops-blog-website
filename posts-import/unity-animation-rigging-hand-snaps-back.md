---
title: "Unity Animation Rigging: Why the Hand Keeps Snapping Back"
description: "Moving a Two Bone IK target in Unity and it snaps back to the animation pose? Animation window Preview mode overrides it, and it can disable the rig."
pubDate: 2026-12-19
category: unity
tags: ["unity", "animation-rigging", "ik", "animation", "fps"]
heroImage: /images/posts/unity-animation-rigging-hand-snaps-back.png
hasAffiliateLinks: false
draft: false
---

I was setting up a soldier holding a rifle with Unity's **Animation Rigging** package. The left hand was supposed to grip the rifle's front through a **Two Bone IK Constraint** targeting an `L_Hand` object. Every time I moved `L_Hand` into position, it jumped back to where it was. Unity also reported that the scene had **no unsaved changes**, even after several moves.

![Diagram: Why the IK hand kept snapping back — Move the L_Hand target, then Animation Preview is on, then Same cause in Play mode, then Preview off, then position](/images/posts/unity-animation-rigging-hand-snaps-back-flow.svg)

## Root Cause: Animation Window Preview Mode Was On

The **Animation** window had its **Preview** toggle on (**Record** does the same thing). While Preview is on, the Animation window takes control of the whole character hierarchy, including the rifle and the IK targets under it. Every editor frame it re-applies the clip's pose, which puts `L_Hand` back. When Preview turns off, Unity reverts any changes made during it.

That's why the scene showed no changes: moves made while Preview was on never counted as real edits.

### The Second Symptom: The Rig Is Off in Play Mode

The same mistake caused the earlier bug, where the hands never reached the gun in Play mode. If Preview is still on when you press **Play**, the Rig Builder doesn't take over the character properly and the constraints stay off. The character plays the raw animation, with the left hand nowhere near the rifle.

**Always turn Preview off before you press Play.**

## The Fix

1. Open **Window → Animation → Animation**.
2. Click **Preview** so it's off, and make sure the red **Record** button is off too.
3. Move `L_Hand` (or the rifle) where you want it. It stays put now.
4. Press **Ctrl+S** to save the scene.

### Positions Found in Play Mode Reset Too

Anything you move during Play mode resets when you press Stop. That's normal Unity behaviour, and it gets mistaken for the same bug. If you find a good hand position while playing:

1. Right-click the Transform header → **Copy Component**.
2. Press Stop.
3. Right-click the Transform again → **Paste Component Values**.

## The Rifle Grip Setup That Works

The standard setup for a two-handed weapon:

```text
Soldier (Animator, Rig Builder)
 ├─ Armature
 │   └─ ... Hand_R
 │        └─ Rifle              ← parented to the right hand, moves with the animation
 │             └─ L_Hand        ← IK target: where the left hand grips
 └─ Rig (Rig component)
      └─ LeftHandIK (Two Bone IK Constraint)
           Root: L_UpperArm   Mid: L_Forearm   Tip: L_Hand bone
           Target: Rifle/L_Hand
```

- The rifle follows the right hand, so the animation still drives aiming and recoil.
- The left hand's IK target sits **on the rifle**, so wherever the rifle goes, the left hand follows.
- One Two Bone IK on the left arm is enough. You don't need IK on the right arm when the weapon is parented to it.

Add a **Hint** object behind the elbow if the left elbow points the wrong way.

For feet rather than hands, Humanoid rigs can use `OnAnimatorIK` without the package. See [foot IK on uneven terrain](/blog/unity-foot-ik-uneven-terrain-navmesh/).

## FAQ

### Why does my IK target reset after I stop Play mode?

Unity discards every change made in Play mode when you press Stop. Copy the component in Play mode and paste its values after stopping, or make the change in Edit mode with Animation window Preview off.

### Why doesn't my Animation Rigging constraint work at runtime?

Check three things. The **Rig Builder** component on the Animator object must list your Rig. The Rig's **weight** and the constraint's **weight** must be above 0. And the Animation window's Preview must be off when you enter Play mode.
