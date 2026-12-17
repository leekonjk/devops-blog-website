# DevOps Project: 10 Tool Categories

The app is a 3-tier blog (Astro frontend, Node API, PostgreSQL). Everything below builds, scans, tests, ships, runs and monitors it automatically.

```
 Laptop (WSL) ── Terraform ──► AWS: VPC + 4 EC2
            └── Ansible  ──► installs everything on the 4 EC2s

 git push ─► GitHub ─► Jenkins (EC2 #1)
                         ├─ build & check code
                         ├─ SonarQube (code quality / SAST)
                         ├─ Trivy (files + images)
                         ├─ VirusTotal (artifact hashes)
                         ├─ Docker build (3 images)
                         ├─ Selenium E2E test on a throwaway stack
                         ├─ push images ─► ghcr.io
                         └─ kubectl deploy ─► K3s (EC2 #2 master + EC2 #3 worker)
                                                   │ pod logs (Filebeat)   │ /metrics
                                                   ▼                       ▼
                                         EC2 #4: Logstash        Prometheus ─► Grafana
```

## The 10 categories

| # | Category | Tool(s) | Where in the repo | What to show in the demo |
|---|---|---|---|---|
| 1 | Version control | Git + GitHub | whole repo, `github.com/leekonjk/devops-blog-website` | Commit history, a push that triggers Jenkins |
| 2 | Containerization | Docker, Docker Compose | `frontend/Dockerfile`, `backend/Dockerfile`, `database/Dockerfile`, `docker-compose.yml` | `docker compose up` locally; 3 images in GitHub Packages |
| 3 | Orchestration | Kubernetes (K3s) | `devops/k8s/*.yaml` (Deployments, StatefulSet, Ingress, HPA, NetworkPolicy) | `kubectl get pods -o wide -n devforge` showing pods spread over 2 nodes; HPA scaling under load |
| 4 | Infrastructure as Code | Terraform | `devops/terraform/` | `terraform apply` creating VPC, security groups, 4 EC2s, and writing the Ansible inventory |
| 5 | Configuration management | Ansible | `devops/ansible/playbook.yml` | One `ansible-playbook` run installs Jenkins, SonarQube, K3s, Prometheus, Grafana, Logstash, Filebeat |
| 6 | CI/CD & automation | Jenkins (primary), GitHub Actions (backup) | `devops/Jenkinsfile`, `.github/workflows/ci-cd.yml` | Jenkins Stage View with all stages green |
| 7 | Testing | Selenium | `tests/e2e/selenium-smoke.mjs`, `docker-compose.test.yml` | Jenkins "E2E Test" stage log; optional load test `tests/load/bot-stress.mjs` |
| 8 | Monitoring | Prometheus + Grafana | `devops/monitoring/prometheus.yml`, `grafana-provisioning/` | Prometheus *Targets* page (both K3s nodes UP); Grafana "DevForge Overview" dashboard |
| 9 | Logging | Logstash (+ Filebeat shipper) | `devops/monitoring/logstash.conf`, `devops/ansible/files/filebeat-daemonset.yaml.j2` | `docker logs -f obs-logstash` on EC2 #4 showing live JSON request logs from the pods |
| 10 | Security (DevSecOps) | SonarQube, Trivy, VirusTotal | `sonar-project.properties`, Jenkinsfile security stages, `scripts/virustotal-scan.mjs` | SonarQube project dashboard; Trivy table in Jenkins log; VirusTotal SHA-256 manifest |

## Run order (from WSL Ubuntu)

```bash
# 1. Infrastructure
cd /mnt/d/blog/devops/terraform
cp terraform.tfvars.example terraform.tfvars   # set key_name, ansible_ssh_key_path, admin_cidr_blocks=["<your-ip>/32"]
terraform init && terraform validate           # free check, nothing created yet
terraform apply

# 2. Configuration (wait ~60 s after apply)
cd ../ansible
ansible-playbook playbook.yml --syntax-check
ansible all -m ping
# Recommended: pass a GitHub PAT with read:packages so K3s can pull the private ghcr.io images
ansible-playbook playbook.yml -e ghcr_user=leekonjk -e ghcr_pull_token=<PAT>
# (Alternative: after Jenkins' first push, make the 3 packages public in GitHub -> Packages.)
```

The last Ansible task prints the Jenkins URL and its initial admin password. The playbook is safe to re-run.

## One-time manual setup in Jenkins & SonarQube

1. **SonarQube** `http://<ci-ip>:9000`: log in `admin/admin`, change password, then *My Account → Security → Generate Token*.
2. **Jenkins** `http://<ci-ip>:8080`: paste the initial password and install suggested plugins.
3. Jenkins → *Manage Jenkins → Credentials → (global)* → add:

   | ID | Type | Value |
   |---|---|---|
   | `sonar-token` | Secret text | SonarQube token from step 1 |
   | `registry-creds` | Username + password | GitHub username + PAT (`write:packages`, plus `repo` if the repo is private) |
   | `virustotal-api-key` (optional) | Secret text | Free API key from virustotal.com |

4. *New Item → Pipeline* → "Pipeline script from SCM" → Git → repo URL, credentials `registry-creds`, branch `*/main`, script path `devops/Jenkinsfile`.
5. Click **Build Now** once. After that, Jenkins polls GitHub every 2 minutes and builds on each push.

## Demo checklist

- Push a small change → Jenkins picks it up within 2 minutes → all stages green.
- Blog live at `http://<k8s-master-ip>` (NGINX Ingress load balancer).
- `kubectl get pods,hpa -n devforge -o wide` on EC2 #2.
- Load test from the laptop to show HPA scaling:
  `node tests/load/bot-stress.mjs --url http://<k8s-master-ip> --concurrency 60 --duration 30`
- Prometheus `:9090/targets`, Grafana `:3000` dashboard, Logstash live logs.

## Cost: tear down when done

The 4 instances (t3.medium + 3× t3.small) are not free-tier. Stop the bill after the demo:

```bash
cd /mnt/d/blog/devops/terraform && terraform destroy
```

## Network & secrets notes

- VPC is `10.20.0.0/16`. It must not overlap K3s's pod network (`10.42.0.0/16`) or service network (`10.43.0.0/16`).
- Ansible creates the `blog-config` ConfigMap and `blog-secrets` Secret with random values. Don't apply `devops/k8s/01-config.example.yaml` on the cluster.
- The backend's `/metrics` requires a bearer token (`METRICS_TOKEN` in `blog-secrets`); Ansible copies it to Prometheus.
