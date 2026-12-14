---
title: "Cut Unity Android IL2CPP Build Times in Half (Gradle + Cache)"
description: "Speed up slow Unity Android IL2CPP builds using incremental Gradle caching, C++ compiler thread tuning, and stripped development ABI targets."
pubDate: 2026-11-25
category: unity
tags: ["unity", "android", "il2cpp", "performance"]
hasAffiliateLinks: false
draft: false
---

Unity Android IL2CPP release builds routinely stall for 12–20 minutes when Gradle downloads dependencies cold or builds both ARMv7 and ARM64 slices during local iteration. Tuning `gradle.properties` and restricting development ABIs cuts iteration builds by more than half.

## Target One ABI During Local Testing

Building both `ARMv7` and `ARM64` doubles C++ compilation and linking time in `il2cpp`. Keep both architectures enabled for your final [Google Play Store](/category/play-store) release bundle, and restrict local test APKs to `ARM64`.

### Player Settings Checklist

1. Open **Edit > Project Settings > Player > Android > Other Settings**.
2. Set **Scripting Backend** to `IL2CPP`.
3. Under **Target Architectures**, keep only `ARM64` checked during local QA, then re-enable `ARMv7` if required before generating your final `.aab`.

## Tune Gradle Daemon and Build Cache

Create or update `Assets/Plugins/Android/gradleTemplate.properties` (or global `~/.gradle/gradle.properties`) to allocate enough JVM heap and enable parallel workers:

```yaml
org.gradle.jvmargs=-Xmx4096m -XX:+HeapDumpOnOutOfMemoryError
org.gradle.parallel=true
org.gradle.caching=true
org.gradle.daemon=true
```

For runtime CPU and allocation gains alongside faster builds, pair this setup with a [zero-allocation C# NPC state machine](/blog/unity-ai-npc-state-machine).

## FAQ

### Does disabling ARMv7 affect Google Play submissions?

Google Play requires 64-bit (`ARM64`) support for Unity games. Many modern Android titles ship `ARM64`-only unless older 32-bit devices represent a meaningful share of their target audience.

### Why does the first IL2CPP build still take longer?

`il2cpp` converts managed assemblies into C++ and compiles native object files from scratch on a clean `Library/Bee` cache. Subsequent incremental builds reuse unchanged object files.
