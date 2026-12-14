---
title: "Host app-ads.txt & Privacy Policies for Google Play Games"
description: "Fix Google Play Console and AdMob app-ads.txt verification errors in 10 minutes with Nginx or Cloudflare Pages, correct MIME headers, and root routing."
pubDate: 2026-12-01
category: play-store
tags: ["play-store", "app-ads-txt", "digitalocean", "devops"]
hasAffiliateLinks: true
draft: false
---

Google Play Console and AdMob reject or flag `app-ads.txt` verification when your developer website returns a 302 redirect to a different domain, blocks crawlers, or serves HTML instead of `text/plain`. Hosting a clean root domain solves this permanently.

## Why Play Console Fails to Crawl app-ads.txt

AdMob and Google Play look at the **Developer Website** URL listed in your Play Console Store Listing, strip the path down to the root domain, and request `https://yourdomain.com/app-ads.txt`.

Common failure causes:

- Using a `sites.google.com` or social profile URL where you do not control the root `/app-ads.txt` path.
- Blocking `Googlebot` or `Mediapartners-Google` in `robots.txt` or a WAF rule.
- Serving an expired TLS certificate or non-200 HTTP status.

## Quick Nginx Setup on a Small VPS

If you already run a backend API or game server on <a href="/go/digitalocean" rel="sponsored nofollow noopener" target="_blank">DigitalOcean</a>, you can serve `app-ads.txt` and your game's privacy policy directly from Nginx with almost zero overhead.

```bash
sudo mkdir -p /var/www/studio-site
sudo tee /var/www/studio-site/app-ads.txt > /dev/null <<'EOF'
google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0
EOF
```

Add an explicit `text/plain` location block in your Nginx site config:

```yaml
# Example /etc/nginx/sites-available/studio.conf snippet
server {
    listen 443 ssl http2;
    server_name example.com;

    root /var/www/studio-site;

    location = /app-ads.txt {
        default_type text/plain;
        try_files $uri =404;
    }
}
```

### Verify Before Submitting in Play Console

Run `curl` to confirm HTTP `200` and `text/plain`:

```bash
curl -I https://example.com/app-ads.txt
```

If you also use third-party mobile SDKs or UI kits from the <a href="/go/unity-assets" rel="sponsored nofollow noopener" target="_blank">Unity Asset Store</a>, double-check their documentation to see whether they bundle ad networks that require extra lines in `app-ads.txt`. If you are pairing that Nginx box with an API, check the [Dockerized game backend guide](/blog/docker-unity-headless-game-server).

## FAQ

### How long does AdMob take to verify app-ads.txt?

Usually 24 to 48 hours after the file is reachable with HTTP `200` at your root domain.

### Can I host app-ads.txt on Cloudflare Pages instead of a VPS?

Yes. Place `app-ads.txt` inside your static site's `public/` directory and it will be served at `/app-ads.txt` with zero server maintenance.
