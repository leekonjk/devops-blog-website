---
title: "Football Game AI Bugs: Keepers, Throw-Ins, Runaway Players"
description: "Debugging a Unity football game AI: a keeper who never chases loose balls, throw-ins taken off the line, players leaving the pitch, and each fix."
pubDate: 2026-12-19
category: ai-gamedev
tags: ["unity", "game-ai", "football", "csharp", "fsm"]
heroImage: /images/posts/unity-football-ai-goalkeeper-throw-in-bugs.png
hasAffiliateLinks: false
draft: false
---

On a Unity football game built on a commercial football AI kit, playtests kept turning up the same four bugs. Whole teams wandered out of the stadium. Throw-ins were taken from inside the pitch. The goalkeeper watched loose balls roll past him. And no foul was ever given, so there were no free kicks or penalties. Each one turned out to be a small, specific gap in the AI logic.

![Diagram: Four football AI bugs and their causes — Keeper ignores loose balls, then Throw-ins from inside, then Players leave the stadium, then Fix each cause](/images/posts/unity-football-ai-goalkeeper-throw-in-bugs-flow.svg)

## Bug 1: The Goalkeeper Never Chases a Loose Ball

The kit decides who goes for the ball by finding each team's **closest player to the ball**. That search only looped over **outfield** players. The keeper was never a candidate, so he could never be told to chase. He only reacted to shots, through separate save logic.

**Fix:** give the keeper his own decision instead of adding him to the outfield search. Every tick:

```csharp
// Keeper decides for himself; outfield "closest player" logic stays unchanged.
bool ballInBox   = penaltyArea.Contains(ball.position);
bool ballIsSlow  = ball.velocity.sqrMagnitude < claimSpeed * claimSpeed;
bool nobodyOwnsIt = ball.Owner == null;

if (ballInBox && ballIsSlow && nobodyOwnsIt)
    ChangeState(KeeperState.ClaimBall);
else if (ballInBox && ball.Owner != null && IsOpponent(ball.Owner) &&
         DistanceTo(ball.Owner) < smotherRange)
    ChangeState(KeeperState.Smother);
else
    ChangeState(KeeperState.Position);   // stay on the ball–goal line
```

In `Position`, the keeper stands on the line between the ball and the centre of the goal and comes off his line as the ball gets closer. Fast shots still go to the existing save logic.

## Bug 2: Throw-Ins Taken From Inside the Pitch

The out-of-play triggers sat about **0.45 m inside** the touchline. The throw-in code put the taker at the exact point where the ball entered the trigger, never snapped to the line. So every throw-in started almost half a metre inside the pitch.

**Fix:** snap the restart position to the line, then place the taker just outside it:

```csharp
Vector3 RestartSpot(Vector3 exitPoint, float halfWidth)
{
    float side = Mathf.Sign(exitPoint.x);                    // which touchline
    return new Vector3(side * halfWidth, 0f, exitPoint.z);   // exactly on the line
}

Vector3 TakerSpot(Vector3 restartSpot) =>
    restartSpot + new Vector3(Mathf.Sign(restartSpot.x) * 0.5f, 0f, 0f);  // outside it
```

The same idea fixes corners and goal kicks. Decide the restart from **who touched the ball last**, snap it to the correct spot, move opponents back, and pause the match clock while it's set up.

## Bug 3: Players Running Out of the Stadium

The chase behaviour followed the ball's position even after the ball left the pitch. When the ball flew into the stands, the chasing players followed it, and with team shape built around the ball, everyone else drifted after them.

**Fix:** clamp every AI movement target to the pitch plus a small margin, in one place:

```csharp
public static Vector3 ClampToPitch(Vector3 target, float halfWidth, float halfLength, float margin = 2f)
{
    target.x = Mathf.Clamp(target.x, -halfWidth - margin, halfWidth + margin);
    target.z = Mathf.Clamp(target.z, -halfLength - margin, halfLength + margin);
    return target;
}
```

Run every steering target through it, not just the ball chase. That includes support runs, marking and positioning.

## Bug 4: No Fouls, Free Kicks or Penalties

The kit had no concept of a foul at all. Tackles always succeeded or failed cleanly. A small **Referee** component added them. Each standing or sliding tackle has a chance to be called a foul, higher when it comes from behind. A foul outside the box gives a free kick with the wall 9.15 m back. A foul inside the box gives a penalty with everyone except the keeper outside the box. Keep those chances in a tuning asset so designers can adjust them without code changes.

## The Lesson: Check Who Owns Each Player

The biggest time-sink was that **two AI systems were driving the same players**: the kit's built-in AI and our own layer on top. Fixes went into scripts that weren't running in the real match scene. Before fixing AI behaviour, confirm which component actually controls the player in the scene you test. For structuring AI states without garbage, see [a zero-allocation Unity NPC state machine](/blog/unity-ai-npc-state-machine/).

## FAQ

### Why does my football AI goalkeeper ignore the ball?

Most often, the "closest player to the ball" logic excludes the keeper, or the keeper's state machine has no state for loose balls and only reacts to shots. Give the keeper his own claim-ball state for slow balls inside his box.

### How do I stop AI players leaving the pitch in Unity?

Clamp every AI movement target to the pitch bounds plus a small margin in one shared function, and stop chase behaviour from following the ball once it is out of play.
