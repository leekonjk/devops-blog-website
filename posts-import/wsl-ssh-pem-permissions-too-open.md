---
title: "SSH to EC2 From WSL: Fix 'Permissions Too Open' on .pem Keys"
description: "SSH from WSL refused our EC2 key with 'UNPROTECTED PRIVATE KEY FILE' because the key lived on the Windows drive. Copy it into ~/.ssh and chmod 400."
pubDate: 2026-12-20
category: cloud-devops
tags: ["aws", "ec2", "wsl", "ssh"]
heroImage: /images/posts/wsl-ssh-pem-permissions-too-open.png
hasAffiliateLinks: false
draft: false
---

To run Ansible against my EC2 instances I use WSL, since Ansible doesn't run natively on Windows. Point `ssh -i` at a key that still sits in your Windows Downloads folder and it fails straight away:

```text
WARNING: UNPROTECTED PRIVATE KEY FILE!
Permissions 0777 for '/mnt/c/Users/me/Downloads/blog-key.pem' are too open.
This private key will be ignored.
```

And `chmod 400` on that file does nothing: `ls -l` still shows `-rwxrwxrwx`.

![Flow: key on /mnt/c always shows 0777, so ssh ignores it; copy it into the Linux home, chmod 400, connect](/images/posts/wsl-ssh-pem-permissions-too-open-flow.svg)

## Root Cause: Windows Drives Don't Keep Linux Permissions

Files under `/mnt/c` live on NTFS. By default WSL mounts Windows drives without Linux permission metadata, so every file shows as `0777` and `chmod` is silently ignored. OpenSSH refuses any private key that others could read, so a key on `/mnt/c` can never pass.

## The Fix: Keep the Key in the Linux Filesystem

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
cp /mnt/c/Users/<you>/Downloads/blog-key.pem ~/.ssh/
chmod 400 ~/.ssh/blog-key.pem
ssh -i ~/.ssh/blog-key.pem ubuntu@<ec2-public-ip>
```

`~` inside WSL is on the Linux ext4 filesystem, where permissions work. `400` means only you can read it, nobody can write it.

### Add an SSH Config Entry

Typing `-i` every time gets old:

```text
# ~/.ssh/config
Host blog-node1
    HostName <ec2-public-ip>
    User ubuntu
    IdentityFile ~/.ssh/blog-key.pem
```

Now `ssh blog-node1` works, and Ansible inventories can use the same alias.

## The Alternative: Enable Metadata on the Mount

You can make `chmod` work on Windows drives by adding this to `/etc/wsl.conf` and then running `wsl --shutdown`:

```text
[automount]
options = "metadata,umask=22,fmask=11"
```

That changes how every Windows file looks inside WSL. For one key, copying it is simpler and less surprising.

## If It Still Times Out

A permissions error appears immediately. A **hang** followed by "Connection timed out" is a different problem, usually the security group no longer allowing your IP. See [SSH timing out after your home IP changed](/blog/aws-security-group-home-ip-changed-terraform/).

## FAQ

### Why does chmod not work in WSL?

Files on `/mnt/c` and other Windows drives are mounted without Linux permission metadata by default, so `chmod` has no effect there. Work in the Linux home directory or enable the `metadata` mount option.

### What permissions should an SSH private key have?

`400` or `600`: readable (and optionally writable) only by you. The `~/.ssh` folder itself should be `700`.
