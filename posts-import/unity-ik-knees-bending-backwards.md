---
title: "Unity IK Knees Bending Backwards? Aim Them Over the Toes"
description: "Procedural foot placement made a batter's knees snap backwards. Rotate the leg around the hip-to-foot line toward the toes and clamp the knee below 180°."
pubDate: 2026-12-20
category: unity
tags: ["unity", "ik", "animation", "csharp"]
heroImage: /images/posts/unity-ik-knees-bending-backwards.png
hasAffiliateLinks: false
draft: false
---

A cricket batter had a procedural shuffle step: small foot movements in the stance, driven by IK rather than an animation clip. It mostly looked good, but every so often a knee **bent backwards**, like a bird's leg, for a frame or two. It happened most when the foot target landed almost straight below the hip.

![Flow: foot target near full leg length lets the knee flip; fix with a toe-facing pole and an angle clamp](/images/posts/unity-ik-knees-bending-backwards-flow.svg)

## Root Cause: Two-Bone IK Has Two Answers

A two-bone chain (thigh and shin) that must reach a foot target has **two** valid solutions: the knee bending forward or backward. Both put the foot in the same place. The solver picks one using a hint direction (a pole target). If that hint is missing, stale or parallel to the leg, the solver can flip to the wrong side.

It flips most easily when the leg is **almost fully straight**. At full extension the two solutions meet, so a tiny change in the target swaps which one wins.

## The Fix: Two Guards

**1. Point the knee over the toes.** After solving, rotate the whole leg around the hip-to-foot axis until the knee faces the direction the toes point. Rotating around that axis never moves the foot, so placement is unchanged.

```csharp
void AlignKneeToToes(Transform hip, Transform knee, Transform foot, Transform toe, Vector3 fallbackForward)
{
    Vector3 axis = (foot.position - hip.position).normalized;
    Vector3 toeDir = toe ? (toe.position - foot.position) : fallbackForward;

    // Directions of the knee and the toes, flattened onto the plane around the leg axis
    Vector3 kneeDir = Vector3.ProjectOnPlane(knee.position - hip.position, axis);
    Vector3 wantDir = Vector3.ProjectOnPlane(toeDir, axis);
    if (kneeDir.sqrMagnitude < 1e-6f || wantDir.sqrMagnitude < 1e-6f) return;

    float angle = Vector3.SignedAngle(kneeDir, wantDir, axis);
    hip.rotation = Quaternion.AngleAxis(angle, axis) * hip.rotation;
}
```

If the model has no toe bones, use the character's forward direction instead.

**2. Never let the leg go dead straight.** Clamp the knee to a maximum of about **175°**. Keeping a slight bend removes the point where the two solutions meet, so the knee can't flip. It also looks more natural in an athletic stance. Expose the limit (`MaxKneeAngle`) so animators can tune it: lower means more bend.

## When You're Using Animation Rigging

The same rule applies to a Two Bone IK Constraint: always assign a **Hint** object, placed in front of the knee, and parent it so it moves with the character. A missing hint is the most common cause of backwards knees. For snapping hand targets, see [why an Animation Rigging hand snaps back](/blog/unity-animation-rigging-hand-snaps-back/).

## FAQ

### Why does my IK leg flip at full extension?

At full extension the forward-bend and backward-bend solutions are the same pose, so tiny target changes can switch between them. A pole or hint and a small minimum bend stop the flip.

### Where should the IK hint go for a knee?

In front of the knee, in the direction the toes point, about half a leg length away. Parent it to the character so it follows turns.
