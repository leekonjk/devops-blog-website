---
title: "Crash-Safe JSON Save Files in Unity (With a Backup)"
description: "A crash mid-write can corrupt a Unity save.json and wipe player progress. Write to a temp file, swap it in, keep a .bak, and load the backup if needed."
pubDate: 2026-12-20
category: unity
tags: ["unity", "csharp", "save-system", "mobile"]
heroImage: /images/posts/unity-crash-safe-json-save.png
hasAffiliateLinks: false
draft: false
---

A mobile cricket game saved squads, tournament progress and settings to a single `save.json` with `File.WriteAllText`. It worked, until you ask what happens if the app is killed **while** writing. Android kills background apps freely, and a battery can die mid-save. The result is a half-written file. The old loader then failed to parse it and started fresh, silently wiping the player's progress.

![Flow: write to temp file, keep backup, swap, and fall back to the backup on load](/images/posts/unity-crash-safe-json-save-flow.svg)

## Root Cause: Writing Over the Only Copy

`File.WriteAllText(path, json)` truncates the file first and then writes. For a moment, the only copy of the save is empty or partial. A crash in that window loses everything, and a loader that "recovers" by resetting to defaults makes it permanent.

## The Fix: Temp File, Swap, Backup

```csharp
using System.IO;
using UnityEngine;

public static class SafeSave
{
    static string Dir => Application.persistentDataPath;
    static string MainPath => Path.Combine(Dir, "save.json");
    static string TempPath => MainPath + ".tmp";
    static string BackupPath => MainPath + ".bak";

    public static void Write<T>(T data)
    {
        string json = JsonUtility.ToJson(data);
        File.WriteAllText(TempPath, json);        // 1. full new copy beside the old one

        if (File.Exists(MainPath))
            File.Replace(TempPath, MainPath, BackupPath);   // 2. swap, old file becomes .bak
        else
            File.Move(TempPath, MainPath);
    }

    public static bool TryRead<T>(out T data)
    {
        if (TryParse(MainPath, out data)) return true;
        if (TryParse(BackupPath, out data))       // 3. main damaged: use the backup
        {
            Debug.LogWarning("save.json was unreadable; loaded save.json.bak");
            return true;
        }
        return false;                             // genuinely new player
    }

    static bool TryParse<T>(string path, out T data)
    {
        data = default;
        if (!File.Exists(path)) return false;
        try
        {
            string json = File.ReadAllText(path);
            if (string.IsNullOrWhiteSpace(json)) return false;
            data = JsonUtility.FromJson<T>(json);
            return data != null;
        }
        catch { return false; }
    }
}
```

At every moment there is at least one complete save on disk: either the old `save.json`, the new `.tmp`, or the `.bak`.

### Never Reset on a Parse Error

The other half of the fix is the loader's attitude. "Can't read it, start over" is the worst possible default. Try the backup first. If both fail, keep the broken file (rename it to `save.corrupt.json`) instead of overwriting it, so the progress can still be recovered by hand.

### Back Up Before Migrating

When we moved squad edits from a separate file into `save.json`, the first run copied the existing save aside before migrating. A schema change is the second most common way to destroy saves.

Saving is part of shipping; see also [verifying a signed AAB before upload](/blog/unity-verify-signed-aab-before-upload/).

## FAQ

### Is PlayerPrefs safer than a JSON file in Unity?

PlayerPrefs is fine for small settings, but it isn't designed for large structured data, and it doesn't give you a backup either. For game progress, a JSON file written with the temp-and-swap pattern is easier to version and recover.

### Does File.Replace work on Android and iOS?

Yes, on the persistent data path. If a platform throws, fall back to delete-then-move. The backup file still protects you.
