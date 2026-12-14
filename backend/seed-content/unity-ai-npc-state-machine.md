---
title: "Zero-Allocation Unity NPC State Machine in C# (No GC Spikes)"
description: "Eliminate Unity GC.Alloc spikes in NPC AI loops by replacing per-frame delegates with a zero-allocation struct and enum C# state machine pattern."
pubDate: 2026-11-28
category: ai-gamedev
tags: ["unity", "csharp", "ai-gamedev", "performance"]
hasAffiliateLinks: false
draft: false
---

Per-frame delegate allocations inside an NPC update loop can trigger 40+ KB of managed heap garbage every few seconds on mobile devices. Moving to a lightweight interface-free `enum` + `struct` state machine removes those allocations while keeping transitions readable.

## Why Traditional State Objects Hurt Mobile Frame Times

When each NPC allocates closures or `System.Action` callbacks on state entry, the Unity Profiler shows recurring `GC.Alloc` spikes inside `PlayerLoop`. Even small allocations add up across 30 active enemies.

### What to Look For in the Profiler

1. Open **Window > Analysis > Profiler** and enable **Deep Profile** in Editor (or **Allocation Callstacks** on a development build).
2. Filter `Update()` for `GC.Alloc` > `0 B`.
3. Look for lambda captures or `new State()` calls during transitions.

## Zero-Allocation C# State Machine Pattern

Below is a minimal, allocation-free pattern you can scaffold quickly with an AI coding assistant and drop into any `MonoBehaviour`:

```csharp
using UnityEngine;

public enum NpcState : byte
{
    Idle,
    Patrol,
    Chase,
    Attack
}

public sealed class NpcBrain : MonoBehaviour
{
    [SerializeField] private float detectionRange = 8f;
    [SerializeField] private float attackRange = 2f;

    private NpcState _state = NpcState.Idle;
    private float _stateTimer;
    private Transform _target;

    public void SetTarget(Transform target) => _target = target;

    private void Update()
    {
        _stateTimer += Time.deltaTime;

        switch (_state)
        {
            case NpcState.Idle:
                TickIdle();
                break;
            case NpcState.Patrol:
                TickPatrol();
                break;
            case NpcState.Chase:
                TickChase();
                break;
            case NpcState.Attack:
                TickAttack();
                break;
        }
    }

    private void TransitionTo(NpcState next)
    {
        if (_state == next) return;
        _state = next;
        _stateTimer = 0f;
    }

    private void TickIdle()
    {
        if (IsTargetWithin(detectionRange))
        {
            TransitionTo(NpcState.Chase);
            return;
        }

        if (_stateTimer > 2f)
        {
            TransitionTo(NpcState.Patrol);
        }
    }

    private void TickPatrol()
    {
        if (IsTargetWithin(detectionRange))
        {
            TransitionTo(NpcState.Chase);
        }
    }

    private void TickChase()
    {
        if (!IsTargetWithin(detectionRange * 1.25f))
        {
            TransitionTo(NpcState.Idle);
            return;
        }

        if (IsTargetWithin(attackRange))
        {
            TransitionTo(NpcState.Attack);
        }
    }

    private void TickAttack()
    {
        if (!IsTargetWithin(attackRange))
        {
            TransitionTo(NpcState.Chase);
        }
    }

    private bool IsTargetWithin(float range)
    {
        if (_target == null) return false;
        Vector3 delta = _target.position - transform.position;
        return delta.sqrMagnitude <= range * range;
    }
}
```

## Prompting AI Tools Without Introducing Allocations

When using an AI coding assistant to expand this state machine:

- Explicitly forbid `LINQ`, `new WaitForSeconds()` inside loops, and `Action` closures in `Update()`.
- Require `sqrMagnitude` instead of `Vector3.Distance` for range checks.
- Keep state data in flat `private` fields on the `MonoBehaviour` or a `struct` context.

Once your runtime C# loop is allocation-free, see [how to cut Unity Android IL2CPP build times](/blog/unity-android-il2cpp-build-time) before your next QA APK export.

## FAQ

### Should I use ScriptableObject states instead?

`ScriptableObject` states are great for designer-tunable behavior, as long as runtime per-instance state is stored on the NPC component rather than mutating the shared asset.

### Does `enum` switching scale to 20+ states?

For 4–10 states, a `switch` statement is fast and easy to debug. Above that, consider splitting combat and navigation into separate components or using a behavior tree.
