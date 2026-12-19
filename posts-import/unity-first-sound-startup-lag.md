---
title: "Unity Mobile Lag on First Tap? All Your Audio Loads at Once"
description: "A Unity mobile game froze on the first menu tap because the first sound loaded all 288 audio clips. Load audio in the background behind the boot splash."
pubDate: 2026-12-20
category: unity
tags: ["unity", "audio", "performance", "mobile"]
heroImage: /images/posts/unity-first-sound-startup-lag.png
hasAffiliateLinks: false
draft: false
---

On a Unity mobile sports game, testers reported the same thing: the game opened fine, but the **first tap in the menu froze it** for a noticeable moment. After that everything was smooth. The freeze wasn't the menu, the scene load or the UI. It was the very first sound effect.

![Flow: first sound triggers loading of every clip, fixed by loading in the background behind the splash](/images/posts/unity-first-sound-startup-lag-flow.svg)

## Root Cause: One Sound Loaded 288 Clips

The audio manager kept every sound in one big lookup, built lazily the first time any sound played. The first `Play("ui_tap")` call walked the whole sound library and loaded **all 288 audio files** synchronously on the main thread. On a fast PC that's a blip. On a mid-range Android phone it's a visible hitch at the worst possible moment: the player's first interaction.

Lazy loading isn't wrong in itself. The problem was *when* the cost landed: on a user input, on the main thread, all at once.

## The Fix: Load Audio in the Background Behind the Splash

The game already had a Boot scene with a splash. That's the right place to pay the loading cost, because the player expects to wait there.

```csharp
public sealed class AudioPreloader : MonoBehaviour
{
    [SerializeField] AudioClip[] clips;

    public IEnumerator PreloadAll(System.Action<float> onProgress)
    {
        for (int i = 0; i < clips.Length; i++)
        {
            var clip = clips[i];
            if (clip.loadState == AudioDataLoadState.Unloaded)
                clip.LoadAudioData();                 // starts the load

            while (clip.loadState == AudioDataLoadState.Loading)
                yield return null;                    // don't block the main thread

            onProgress?.Invoke((i + 1) / (float)clips.Length);
        }
    }
}
```

The Boot scene runs this coroutine, shows progress on the splash, and only opens the menu when it's done. By the time the player taps anything, every clip is already in memory.

### Check the Import Settings Too

In each clip's import settings:

- **Load In Background** on, so `LoadAudioData` doesn't stall the main thread for large files.
- **Preload Audio Data** off for clips you preload yourself, so they don't all load with the scene.
- Short UI sounds: **Decompress On Load**. Long music: **Streaming**, which never needs a full preload.

## How to Find This Kind of Hitch

Connect the Profiler to a development build on the phone and record the first tap. A single tall frame with `AudioClip.LoadAudioData` or `AudioManager` under it points straight at this. Profile on the device: the Editor loads assets differently and hides it.

For other main-thread allocation problems, see [a zero-allocation NPC state machine](/blog/unity-ai-npc-state-machine/).

## FAQ

### Why does my Unity game lag only on the first sound?

The first play of an unloaded clip loads its audio data on demand. If your audio manager loads many clips the first time it's used, that cost lands on that first sound. Preload during a loading screen instead.

### Should all Unity audio be preloaded?

No. Preload short, frequent sounds like UI taps and hits. Stream long music tracks with the Streaming load type so they never occupy memory as a whole.
