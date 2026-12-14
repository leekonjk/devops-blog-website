# Tier 3: Database Layer (PostgreSQL 16)

This directory defines the persistent PostgreSQL relational schema used by the Backend tier (`backend/`).

## Tables
- `posts`: Articles, SEO metadata, categories, tags (`JSONB`), draft/published status, and timestamps.
- `sources`: External RSS/Atom websites monitored for new article reminders.
- `inbox_items`: Deduplicated incoming news items and draft links from RSS polling or n8n webhooks.
- `subscribers`: Newsletter subscriber emails and signup source paths.
- `settings`: Key-value automation settings (n8n webhooks, auto-draft flag).

## Verify Inside Docker Lab
```bash
docker compose exec database psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\dt"
docker compose exec database psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT slug, category, draft FROM posts;"
```
