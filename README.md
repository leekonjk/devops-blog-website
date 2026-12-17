# DevForge Notes — 3-Tier DevOps Architecture

A production-ready **3-tier developer blog, SEO Publishing Studio, and Trending RSS / n8n Automation Stack** separated into dedicated Presentation (`frontend/`), Application (`backend/`), and Database (`database/`) tiers.

## Architecture

```
[ Browser / Client ]
         │  HTTP :4321 (or Nginx :80)
         ▼
┌───────────────────────────────────────────┐
│ Tier 1: Frontend (frontend/)              │  Network: frontend_net
│  - Astro SSR + Shiki + Tailwind CSS       │
│  - Publishing Studio UI (/studio)         │
│  - Auth-Gated BFF Proxy (/api/*)          │
│  - Health probes: /healthz, /healthz?ready=1
└───────────────────────────────────────────┘
         │  HTTP :4322 (frontend_net)
         ▼
┌───────────────────────────────────────────┐
│ Tier 2: Backend API (backend/)            │  Networks: frontend_net + backend_net
│  - REST API + Better Auth + 15m JWT       │
│  - SEO Audit Engine (FAQ keywords + GEO)  │
│  - Trending Gaming/Unity/DevOps RSS Poll  │
│  - Prometheus Metrics (/metrics internal) │
└───────────────────────────────────────────┘
         │  TCP :5432 (backend_net, internal)
         ▼
┌───────────────────────────────────────────┐
│ Tier 3: Database (database/)              │  Network: backend_net ONLY
│  - PostgreSQL 16 (or SQLite locally)      │
│  - Persistent volume: pgdata              │
└───────────────────────────────────────────┘
```

### Network Segmentation & Security
- **`frontend_net`**: Connects `frontend` (plus optional `nginx`, `prometheus`, `grafana`) to `backend`.
- **`backend_net` (`internal: true`)**: Isolates `database` so only `backend` can query PostgreSQL.
- **`/metrics`**: Served only on Tier 2 (`:4322`) internally or with `METRICS_TOKEN`; never exposed on public `:4321` / `:80`.

---

## Option 1: Full 3-Tier Stack with Docker Compose

```bash
cp .env.example .env
docker compose up --build -d
```

With Nginx reverse proxy (`:80`) and optional Prometheus (`127.0.0.1:9090`) + Grafana (`127.0.0.1:3000`):

```bash
docker compose --profile proxy --profile monitoring up --build -d
```

### Verify All 3 Tiers in Docker
```bash
docker compose ps
curl -s http://localhost:4321/healthz?ready=1
docker compose exec database psql -U bloguser -d blogdb -c "SELECT slug, category, draft FROM posts;"
```

---

## Option 2: Run Locally Without Docker (Node 22+)

When `DATABASE_URL` is omitted, `backend/` uses Node 22's built-in `node:sqlite` (`backend/data/blog.db`):

```bash
npm run install:all
npm start
```

- **Public Blog:** `http://localhost:4321`
- **Publishing Studio:** `http://localhost:4321/studio`
- **Health Probe:** `http://localhost:4321/healthz?ready=1`
- **Backend Metrics (Prometheus):** `http://127.0.0.1:4322/metrics`

---

## DevOps Toolchain Included

- **CI/CD (GitHub Actions):** `.github/workflows/ci-cd.yml` (`verify` -> `docker` GHCR image builds -> optional EC2 SSH deploy).
- **CI/CD (Jenkins):** `devops/Jenkinsfile` declarative pipeline.
- **Infrastructure as Code (Terraform):** `devops/terraform/` provisions AWS EC2 (`t3.micro`) + IMDSv2 + Docker Engine.
- **Configuration Management (Ansible):** `devops/ansible/playbook.yml` configures UFW, Docker, `.env`, and Compose stack.
- **Orchestration (Kubernetes):** `devops/k8s/` Kustomize manifests (`StatefulSet` DB, `Deployment` backend/frontend, readiness/liveness probes).
- **Observability (Prometheus & Grafana):** `devops/monitoring/` scrape config + auto-provisioned Grafana dashboard.
- **Trending News & FAQ Automation:** Built-in RSS polling (`STUDIO_POLL_MINUTES`) or optional `backend/n8n-workflow.json` watching Gaming, Unity, and DevOps feeds and generating FAQ-keyword-structured Markdown drafts.
# devops-blog-website
# devops-blog-website
# devops-blog-website
