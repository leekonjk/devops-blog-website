---
title: "Rewarded Ad Not Ready? Fall Back Without Breaking the Game"
description: "At match end our Unity game showed a rewarded ad if loaded and an interstitial otherwise. The flow, the preload timing and the rules that keep ads fair."
pubDate: 2026-12-20
category: play-store
tags: ["unity", "admob", "monetization", "game-design"]
heroImage: /images/posts/unity-rewarded-ad-fallback-interstitial.png
hasAffiliateLinks: false
draft: false
---

A mobile football game had ad breaks at natural pauses: half time, and between matches. The client wanted coins or XP for watching a **rewarded** ad, and something to show when a rewarded ad wasn't available. The tricky part is that ads load asynchronously and fail often. A flow that assumes an ad is ready either stalls the game or shows nothing.

![Flow: break point checks rewarded ready, else interstitial ready, else continue; always preload the next](/images/posts/unity-rewarded-ad-fallback-interstitial-flow.svg)

## The Decision at Each Break

```csharp
public void OnMatchEnded(System.Action continueGame)
{
    if (ads.IsRewardedReady)
    {
        // Opt-in: the player chooses to watch for a reward
        ui.OfferReward("Watch an ad for +50 coins?",
            onAccept: () => ads.ShowRewarded(
                onReward: () => wallet.Add(50),
                onClosed: continueGame),
            onDecline: continueGame);
    }
    else if (ads.IsInterstitialReady && breaks.InterstitialAllowedNow())
    {
        ads.ShowInterstitial(onClosed: continueGame);
    }
    else
    {
        continueGame();                     // never block the player on an ad
    }
    ads.PreloadNext();                       // ready for the next break
}
```

## Rules That Keep It Fair (and Policy-Safe)

- **Rewarded ads are opt-in.** The player must choose to watch, and the reward must be granted in the reward callback, not on close. Google's policies require a clear offer before a rewarded ad.
- **Grant the reward from the reward event.** Players who close early don't get it, and players whose connection drops after the reward event still do.
- **Always have a "no ad" path.** If nothing is loaded, continue immediately. A spinner waiting on an ad network loses players.
- **Preload after every show.** Ads take seconds to load. Request the next one as soon as the current one closes, so the next break has one ready.
- **Cap interstitials.** Use a minimum time between interstitials so the fallback doesn't turn every pause into an ad.
- **Pause game audio and time** while a full-screen ad is open, and resume on close.

## Test With Sample IDs

Build this flow with Google's sample ad units, and simulate "not ready" by skipping a preload, so you test every branch. See [test vs live AdMob IDs](/blog/unity-admob-test-ids-before-release/).

## FAQ

### When should a Unity game grant the rewarded ad reward?

In the rewarded ad's reward callback (`OnUserEarnedReward` in Google Mobile Ads), not when the ad closes. Players who skip early don't earn it, and the reward survives the app being backgrounded after the event.

### What should happen if no ad is loaded?

Continue the game immediately and request a new ad. Never block gameplay waiting for an ad to load.
