# DevForge 3-Tier DevOps Architecture & API Reference

## 1. 4-EC2 Cluster Topology

| Node | Services | Ports | Provisioning |
| --- | --- | --- | --- |
| **Control Node (Laptop)** | Terraform, Ansible, Load Test Bot (`tests/load/bot-stress.mjs`) | Outbound SSH (`22`) & HTTP (`80`) | Local CLI |
| **EC2 #1 — CI & Security** | Jenkins LTS, SonarQube LTS, Docker, Trivy, Selenium Chrome, VirusTotal | `22`, `8080`, `9000` | Terraform + Ansible |
| **EC2 #2 — K3s Master + LB** | K3s Server, NGINX Ingress Load Balancer, Blog Pods, `HPA`, `NetworkPolicy` | `80`, `443`, `6443` (admin/CI) | Terraform + Ansible |
| **EC2 #3 — K3s Worker** | K3s Agent, Replica Blog Pods | Cluster VPC (`10.20.0.0/16`), pods `10.42.0.0/16` | Terraform + Ansible |
| **EC2 #4 — Observability** | Prometheus (`9090`), Grafana (`3000`), Logstash (`5000`/`5044`), optional Datadog | `22`, `3000`, `9090`, VPC `5000-5044` | Terraform + Ansible |

## 2. Public vs Protected API Surface

- **Public Presentation Endpoints (Tier 1 `:4321` / Ingress `:80`):**
  - `GET /`, `/blog/<slug>/`, `/category/<slug>/`, `/search`, `/rss.xml`, `/feed.json`, `/sitemap-index.xml`, `/llms.txt`
  - `GET /healthz` (liveness) and `GET /healthz?ready=1` (readiness verifying Tier 2 DB connectivity)
  - `POST /subscribe` (same-origin + rate-limited newsletter subscription)
- **Stealth-Protected Admin BFF (`/api/*`):**
  - Any unauthenticated probe to `/api/*` (including `/api/health`, `/api/posts`, `/api/metrics`) returns `404` on Tier 1.
  - `/studio` requires verified Better Auth HttpOnly DB session + 15-minute rotating HS256 JWT + HMAC `X-CSRF-Token`.
- **Internal Tier-2 Observability (`:4322` / NodePort `30432` VPC-only):**
  - `GET /api/health` (minimal health JSON; full metrics/counts when authenticated)
  - `GET /metrics` (Prometheus exposition format; requires `Authorization: Bearer <METRICS_TOKEN>` if set, and rejects `X-Forwarded-For` unauthenticated access)
  - All HTTP requests emit structured JSON logs (`ts`, `tier`, `level`, `event`, `method`, `path`, `status`, `durationMs`, `ip`) ready for Logstash ingestion.

## 3. Deployment & Stress-Testing Runbook

```bash
# 1. Provision 4 EC2 nodes & generate Ansible inventory automatically
cd devops/terraform
cp terraform.tfvars.example terraform.tfvars
terraform init && terraform apply

# 2. Configure Jenkins, SonarQube, K3s Master/Worker & Observability across all 4 EC2s
cd ../ansible
ansible-playbook playbook.yml

# 3. Run bot traffic load test from your laptop against EC2 #2 NGINX Ingress LB
node tests/load/bot-stress.mjs --url http://<K8S_MASTER_PUBLIC_IP> --concurrency 60 --duration 30
```
