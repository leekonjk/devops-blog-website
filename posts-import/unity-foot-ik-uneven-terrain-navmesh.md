---
title: "Unity Foot IK on Uneven Terrain for NavMesh Characters"
description: "Stop NavMesh zombies and players floating or clipping on uneven terrain. A step-by-step OnAnimatorIK foot IK script with raycasts and pelvis lowering."
pubDate: 2026-12-19
category: unity
tags: ["unity", "animation", "ik", "navmesh", "csharp"]
heroImage: /images/posts/unity-foot-ik-uneven-terrain-navmesh.png
hasAffiliateLinks: false
draft: false
---

My zombies used a `NavMeshAgent` to chase the player across bumpy terrain. The agent kept them on the NavMesh, but their feet didn't follow the ground: one foot floated over a dip while the other sank into a rock. A NavMeshAgent only moves the character's root. The walk animation still assumes flat ground. Foot IK fixes the feet.

![Diagram: Foot IK each frame, per foot — Feet float or clip, then Raycast down from above the foot, then SetIKPosition + SetIKRotation, then Lower the hips](/images/posts/unity-foot-ik-uneven-terrain-navmesh-flow.svg)

## How Foot IK Works

For each foot, every frame:

1. **Look down** where the animation put the foot. That's a raycast.
2. **Put the foot on the ground** where the ray hit, with `SetIKPosition`.
3. **Tilt the foot** to match the slope, with `SetIKRotation`.
4. If one foot's ground is lower, **lower the hips** so that leg can reach it, with `bodyPosition`.

Unity bends the knee and hip joints for you. You only tell it where the foot should end up.

## Setup Before Any Code

1. **The rig must be Humanoid.** Select the model, open **Rig**, set **Animation Type** to **Humanoid** and click **Apply**.
2. **Turn on IK Pass.** In the Animator window, click the gear on **Base Layer** and tick **IK Pass**. Without it, `OnAnimatorIK` is never called.
3. **Put the script on the object that has the Animator**, usually the model child, not the root that holds the NavMeshAgent.
4. **Put the terrain on a `Ground` layer** and make sure the character isn't on it, so the ray can't hit the character itself.

## The FootIK Script

```csharp
using UnityEngine;

[RequireComponent(typeof(Animator))]
public class FootIK : MonoBehaviour
{
    [SerializeField] LayerMask groundMask;
    [SerializeField] float rayStartHeight = 0.5f;  // start the ray above the foot
    [SerializeField] float rayLength = 1.5f;
    [SerializeField] float footHeight = 0.08f;     // ankle height above the ground, per model
    [SerializeField] float pelvisSmooth = 8f;
    [SerializeField, Range(0, 1)] float ikWeight = 1f;

    Animator anim;
    float pelvisOffset;

    void Awake() => anim = GetComponent<Animator>();

    void OnAnimatorIK(int layerIndex)
    {
        bool leftHit  = FindGround(AvatarIKGoal.LeftFoot,  out Vector3 leftPos,  out Quaternion leftRot,  out float leftDrop);
        bool rightHit = FindGround(AvatarIKGoal.RightFoot, out Vector3 rightPos, out Quaternion rightRot, out float rightDrop);

        // Lower the hips so the foot on lower ground can reach it (never raise them).
        float target = Mathf.Min(leftHit ? leftDrop : 0f, rightHit ? rightDrop : 0f, 0f);
        pelvisOffset = Mathf.Lerp(pelvisOffset, target, pelvisSmooth * Time.deltaTime);
        anim.bodyPosition += Vector3.up * pelvisOffset;

        ApplyFoot(AvatarIKGoal.LeftFoot,  leftHit,  leftPos,  leftRot);
        ApplyFoot(AvatarIKGoal.RightFoot, rightHit, rightPos, rightRot);
    }

    bool FindGround(AvatarIKGoal foot, out Vector3 pos, out Quaternion rot, out float drop)
    {
        Vector3 footPos = anim.GetIKPosition(foot);
        Vector3 origin = footPos + Vector3.up * rayStartHeight;

        if (Physics.Raycast(origin, Vector3.down, out RaycastHit hit, rayLength, groundMask))
        {
            pos  = hit.point + Vector3.up * footHeight;
            rot  = Quaternion.FromToRotation(Vector3.up, hit.normal) * anim.GetIKRotation(foot);
            drop = hit.point.y - transform.position.y;   // negative = ground lower than the root
            return true;
        }

        pos = footPos; rot = anim.GetIKRotation(foot); drop = 0f;
        return false;
    }

    void ApplyFoot(AvatarIKGoal foot, bool hit, Vector3 pos, Quaternion rot)
    {
        float w = hit ? ikWeight : 0f;
        anim.SetIKPositionWeight(foot, w);
        anim.SetIKRotationWeight(foot, w);
        anim.SetIKPosition(foot, pos);
        anim.SetIKRotation(foot, rot);
    }
}
```

### Why the Ray Starts Above the Foot

On a step or a rock, the ground can be *higher* than where the animation put the foot. A ray that starts at the foot begins inside the rock and misses it. Starting 0.5 m higher finds ground both above and below the foot. The code never decides "up" or "down": the hit point is simply above or below the foot, and the foot moves there.

### Why the Hips Only Move Down

A foot that needs to go *up* is easy, the knee bends. A foot that needs to go *down* is a problem: the leg is already nearly straight and can't stretch, so the foot floats. Lowering the hips by the larger drop brings both feet within reach. `Mathf.Min(..., 0f)` picks the foot that needs to reach down most and stops the hips from ever rising.

## Tuning

- **Feet sink in or float:** adjust **Foot Height** for your model.
- **Feet look glued to the ground while walking:** full IK weight fights the walk cycle. Lower `ikWeight` while moving, or add `LeftFootIK` and `RightFootIK` animation curves to the walk clip and use them as weights, so IK is strong only while each foot is planted.

Learn it in steps if it feels like a lot. First make one foot follow a cube with two lines of `SetIKPositionWeight` and `SetIKPosition`, then swap the cube for a raycast, then add the second foot, rotation and finally the pelvis. For hands rather than feet, see [why an Animation Rigging hand keeps snapping back](/blog/unity-animation-rigging-hand-snaps-back/).

## FAQ

### Can a NavMeshAgent keep feet on uneven terrain by itself?

No. The agent moves and rotates the root along the NavMesh surface. Baking with **Build Height Mesh** places the root more accurately on slopes, but the feet still follow the animation. Only IK adapts each foot to the ground.

### Do I need the Animation Rigging package for foot IK?

No. Humanoid rigs get `OnAnimatorIK` built in, which is all this script uses. Animation Rigging is useful for generic (non-Humanoid) rigs or more complex constraints, like keeping a hand on a weapon.
