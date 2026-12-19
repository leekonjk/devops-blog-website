---
title: "Unity Build Failed Randomly? An Editor Command Timed Out"
description: "A Unity Android build failed with no code changes. An automation command sent mid-build timed out, Unity logged an error, and that error failed the build."
pubDate: 2026-12-20
category: unity
tags: ["unity", "build", "automation", "android"]
heroImage: /images/posts/unity-build-fails-editor-command-timeout.png
hasAffiliateLinks: false
draft: false
---

An Android build of a Unity 6 project failed. The next build, with no code changes at all, succeeded. The cause wasn't the project. An automation tool had sent a command to the open Unity Editor **while it was building**. The command timed out, the timeout was logged as an error, and Unity failed the build because an error was logged during it.

![Flow: build running, outside command arrives, times out and logs an error, build fails; fix by waiting for idle](/images/posts/unity-build-fails-editor-command-timeout-flow.svg)

## Root Cause: Errors During a Build Fail the Build

During `BuildPipeline.BuildPlayer`, Unity treats errors logged to the Console as build errors. Anything that logs an error in that window can fail the build, even if it has nothing to do with the player:

- editor tooling or AI assistants that talk to the Editor (Unity CLI bridges, MCP servers, custom editor sockets),
- `[InitializeOnLoad]` scripts that reload during the build's script compilation,
- asset postprocessors that throw.

While building, the Editor's main thread is busy, so a command that normally answers in milliseconds waits until it times out.

## The Fix: Check That Unity Isn't Building

Any tool that sends commands to the Editor should first check whether Unity is busy:

```csharp
[InitializeOnLoad]
static class EditorBusyGuard
{
    public static bool IsBusy =>
        BuildPipeline.isBuildingPlayer ||
        EditorApplication.isCompiling ||
        EditorApplication.isUpdating;
}
```

Expose that state to your automation, and have it **wait** (or refuse) while `IsBusy` is true. The rule for people is the same: don't run editor commands while a build is in progress.

### Make the Failure Readable

If a build fails with no obvious compile error, open the **Editor log** (`%LOCALAPPDATA%\Unity\Editor\Editor.log` on Windows) and search upward from "Build failed" for the first `Error`. If it mentions a timeout, a socket or a tool you know runs alongside Unity, you've found it.

For checking the output of a successful build, see [verifying an AAB before uploading](/blog/unity-verify-signed-aab-before-upload/).

## FAQ

### Why does a Unity build fail when the code compiles fine?

Any error logged during the build can fail it: asset import errors, postprocessor exceptions, or external tools logging errors while Unity is busy. Check Editor.log for the first error before "Build failed".

### How do I check whether Unity is currently building from a script?

`BuildPipeline.isBuildingPlayer` is true during a player build. Combine it with `EditorApplication.isCompiling` and `isUpdating` to know when the Editor is busy.
