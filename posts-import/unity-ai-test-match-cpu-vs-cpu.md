---
title: "Test Sports Game AI With Automated CPU vs CPU Matches"
description: "Instead of judging football AI by feel, we added a CPU vs CPU test match at 2x speed that prints a stats report, so every AI change could be measured."
pubDate: 2026-12-20
category: ai-gamedev
tags: ["unity", "game-ai", "testing", "football"]
heroImage: /images/posts/unity-ai-test-match-cpu-vs-cpu.png
hasAffiliateLinks: false
draft: false
---

Tuning football AI by playing is slow and misleading. You notice the one weird moment and miss the pattern. On a mobile football game we hit a clear example: on a full-size 105×68 m pitch, the AI produced **zero shots** in a whole match. Nobody had noticed, because in hand-played matches the human always had the ball. We needed numbers, so we built a test match.

![Flow: one menu item starts a CPU vs CPU match at 2x speed, stops at full time and prints stats to compare](/images/posts/unity-ai-test-match-cpu-vs-cpu-flow.svg)

## The AI Test Match

A menu item, **Tools → AI Test Match**, starts a match with both teams under CPU control:

- runs at **2× speed** with **3-minute halves**,
- stops itself at full time,
- prints a **stats report** in the Console.

```csharp
public static class AiTestMatch
{
    [MenuItem("Tools/AI Test Match")]
    static void Run()
    {
        MatchSettings.HumanTeam = Team.None;   // both sides AI
        MatchSettings.HalfLengthMinutes = 3;
        Time.timeScale = 2f;
        MatchEvents.FullTime += PrintReport;
        EditorApplication.EnterPlaymode();
    }
}
```

## What the Report Measures

Pick numbers that expose the failures you care about:

| Stat | What it caught |
|---|---|
| Shots per team | The zero-shot stall in the final third |
| Passes and pass completion | Teams that only dribble |
| Runs in behind made and used | Runs that the ball carrier never picks |
| Defensive block length | Defending block of about 43 m against a 35 m target |
| Time ball out of play | Restart loops |

The defensive block number is a good example. It turned "the defence feels loose" into a measurable target that could be checked after every change.

## Tune Live, Then Save

All the AI knobs (run cooldown, run-in-behind depth, support distance, width margin, dribble touch length) live in one `GameplayTuning` ScriptableObject, with a **Use Tactical Brain** toggle to compare against the old behaviour side by side. Remember that changes made in Play mode are lost when you stop. Write the good values down and set them in Edit mode.

For the runs themselves, see [making football AI make support runs](/blog/football-ai-off-ball-support-runs/).

## FAQ

### How do I test game AI automatically in Unity?

Let the AI play itself: run AI vs AI matches at increased `Time.timeScale`, stop after a fixed time, and log the stats that matter. Compare those numbers before and after each change.

### Does a higher timeScale change AI behaviour?

It can, if logic uses frame counts instead of `Time.deltaTime`, or if physics steps get too large. Keep the speed-up moderate (2× to 4×) and check results at 1× before you trust them.
