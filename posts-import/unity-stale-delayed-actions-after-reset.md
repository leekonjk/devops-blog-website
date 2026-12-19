---
title: "Unity NPCs Doing Random Actions? Cancel Stale Delayed Calls"
description: "Cricket fielders jumped for no reason on later balls. Delayed actions and queued animation commands survived a reset. Cancel and clear them every reset."
pubDate: 2026-12-20
category: ai-gamedev
tags: ["unity", "game-ai", "animation", "csharp"]
heroImage: /images/posts/unity-stale-delayed-actions-after-reset.png
hasAffiliateLinks: false
draft: false
---

In a cricket game, fielders occasionally did a **jump catch for no reason**: as the bowler ran in, or while the ball was already dead. It never happened on the ball where the jump made sense. It happened a ball or two later, which made it look random.

![Flow: an action is scheduled, the field resets, the stale action fires later; fix by cancelling on reset](/images/posts/unity-stale-delayed-actions-after-reset-flow.svg)

## Root Cause: Actions That Outlive the Moment They Were For

There were two ways an old decision could fire late:

1. **Delayed actions.** Jump catches and celebration jumps were scheduled to start after a short delay (with `Invoke`, a coroutine or a timer). When the ball ended and the field reset during that delay, nothing cancelled them. The jump then fired into the *next* ball.
2. **Queued animation commands.** If a jump or dive command arrived while the fielder was busy, it waited in a queue. Later, when the fielder became free, the leftover command ran and replaced his throw or idle with a jump.

Both are the same bug: work scheduled for one situation that runs in another.

## The Fix: Make Reset Mean Reset

Give every agent one reset method that clears *all* pending work, and call it whenever the situation changes:

```csharp
public sealed class Fielder : MonoBehaviour
{
    readonly Queue<FielderCommand> _pending = new();
    Coroutine _delayed;
    int _generation;                         // bumps on every reset

    public void ResetForNewBall()
    {
        _generation++;
        if (_delayed != null) { StopCoroutine(_delayed); _delayed = null; }
        CancelInvoke();
        _pending.Clear();
        _animator.ResetTrigger("Jump");
        _animator.ResetTrigger("Dive");
        _animator.Play("Idle", 0, 0f);
    }

    public void JumpAfter(float delay)
    {
        int gen = _generation;
        _delayed = StartCoroutine(Run());

        IEnumerator Run()
        {
            yield return new WaitForSeconds(delay);
            if (gen != _generation) yield break; // situation changed: drop it
            _animator.SetTrigger("Jump");
        }
    }
}
```

Three details matter:

- **Generation counter.** Even if some delayed path escapes cancellation, it checks whether the world it was planned for still exists.
- **Reset animator triggers.** A trigger set but not consumed stays set and fires on the next transition that listens for it, which is another source of "random" actions.
- **Clear the queue before every new action**, not only on reset.

## Debugging Tip

When behaviour looks random, log every command with the ball number it was created for and the ball number it executed on. A mismatch shows this bug at once. For the bigger structure of agent states, see [a zero-allocation NPC state machine](/blog/unity-ai-npc-state-machine/).

## FAQ

### Why does an Animator trigger fire later than expected?

A trigger stays set until a transition consumes it. If no transition uses it right away, it waits and fires on a later transition. Call `ResetTrigger` when the situation changes.

### Does StopAllCoroutines cancel Invoke calls in Unity?

No. `StopAllCoroutines` stops coroutines only. Methods scheduled with `Invoke` need `CancelInvoke`, so call both in your reset.
