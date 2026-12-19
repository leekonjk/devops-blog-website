---
title: "Football Game AI: Off-the-Ball Support Runs That Look Real"
description: "Our football AI teammates stood still when you had the ball. A tactical layer added short support, runs in behind, held width and overlaps, all tunable."
pubDate: 2026-12-20
category: ai-gamedev
tags: ["game-ai", "unity", "football", "tactics"]
heroImage: /images/posts/football-ai-off-ball-support-runs.png
hasAffiliateLinks: false
draft: false
---

The client's request was blunt: the AI doesn't behave like a real football match. The clearest symptom was off the ball. When you had possession, your AI teammates drifted with the ball or stood still. Nobody offered a pass, nobody ran in behind, and the wide players drifted inside. Real teams move to create options **before** the ball arrives.

![Flow: carrier gets the ball, tactical brain assigns roles, players make support, depth and width runs](/images/posts/football-ai-off-ball-support-runs-flow.svg)

## A Tactical Layer Above Each Player

Rather than make every player smarter on its own, we added a **tactical brain** per team. When possession changes, it looks at the ball carrier and assigns off-ball roles:

| Role | Behaviour |
|---|---|
| **Short support** | Two players come short at an angle, inside support distance, to offer a safe pass |
| **Run in behind** | A striker waits on the last defender's shoulder and sprints in behind when the carrier faces forward with space |
| **Hold width** | Wide players stay near the touchline, minus a margin, to stretch the defence |
| **Overlap** | When the carrier goes wide, the full-back runs past them on the outside |

```csharp
void AssignRoles(Player carrier)
{
    var mates = team.OutfieldPlayersExcept(carrier);
    foreach (var p in ClosestTo(carrier, mates, 2)) p.Role = Role.ShortSupport;
    var striker = MostAdvanced(mates);
    if (carrier.FacingForward && carrier.SpaceAhead > tuning.runInBehindSpace
        && Time.time - lastRun > tuning.runCooldown)
    {
        striker.Role = Role.RunInBehind;
        lastRun = Time.time;
    }
    foreach (var w in WidePlayers(mates)) if (w.Role == Role.None) w.Role = Role.HoldWidth;
    if (IsWide(carrier)) NearestFullBack(carrier).Role = Role.Overlap;
}
```

## Make It Tunable

Every distance and timer lives in a tuning asset: **Run Cooldown**, **Run In Behind Depth**, **Support Distance Min/Max**, **Width Margin**. A run cooldown matters more than it looks: without it, strikers sprint in behind constantly and the team loses its shape.

## Runs Need a Passer

The first version had a known gap: the **ball carrier** still decided like the old engine, so it didn't play through balls or crosses, and many runs went unused. Off-ball movement and on-ball decisions have to be built together, or the runs are only decoration. Measure that with an automated match; see [testing AI with CPU vs CPU matches](/blog/unity-ai-test-match-cpu-vs-cpu/).

## FAQ

### How do football games make AI teammates move off the ball?

A team-level system assigns roles based on the ball carrier's position and direction, such as support, depth, width and overlap. Individual players then steer toward the positions their role defines.

### Why do AI strikers run offside all the time?

The run target ignores the last defender, or the run starts before the passer can see it. Anchor the run to the defensive line and trigger it only when the carrier faces forward with space.
