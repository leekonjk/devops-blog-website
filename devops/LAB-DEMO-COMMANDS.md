# Lab demo: commands to show the teacher

Run the sections in order: they tell the story from code to cloud to monitoring.
Every command here was tested on the live servers on 19 December 2026.

**Where each command runs**

| Label | Open this terminal |
|---|---|
| **WSL** | Ubuntu (WSL) terminal |
| **PowerShell** | Windows PowerShell, in `D:\blog` |
| **Master** | SSH session on the K3s master (step 0 shows how) |

| Server | Address |
|---|---|
| Blog (live site) | http://98.92.151.207 |
| Jenkins | http://184.195.116.92:8080 |
| SonarQube | http://184.195.116.92:9000 |
| Grafana | http://3.239.254.153:3000 |
| Prometheus | http://3.239.254.153:9090 |

---

## 0. Before the lab (5 minutes, at home or before your turn)

If your internet IP changed, SSH and the dashboards will time out. Fix it first (**WSL**):

```bash
cd ~/blog
./devops/scripts/allow-my-ip.sh
```

Then open these browser tabs so you don't wait during the demo: the blog, Jenkins, SonarQube, Grafana (signed in), Prometheus, and GitHub (repository + pull requests).

---

## 1. Git and GitHub: version control (PowerShell)

```powershell
cd D:\blog
git log --oneline --graph -15
```
**Show:** the commit history with the merge commits of the pull requests (branches joining `main`).

```powershell
git log --oneline | Measure-Object -Line
gh pr list --state merged
```
**Show:** the total number of commits, and the merged pull requests (#1–#3, plus #4 once you merge it).

**Say:** "Every change goes through a branch and a pull request, and merging to `main` triggers Jenkins automatically."

---

## 2. Terraform: infrastructure as code (WSL)

```bash
cd ~/blog/devops/terraform
terraform state list
terraform output service_urls
```
**Show:** all AWS resources Terraform created (4 EC2 servers, VPC, subnet, internet gateway, 3 security groups) and the URLs of every service.

```bash
terraform plan
```
**Show:** "Terraform has compared your real infrastructure against your configuration and found no differences, so no changes are needed." This proves AWS exactly matches the code.
> Only `plan`. Never run `apply` in the lab.

---

## 3. Ansible: configuration management (WSL)

```bash
cd ~/blog/devops/ansible
ansible all -m ping
```
**Show:** 4 green `"ping": "pong"` lines, one per server.

```bash
ansible all -m shell -a "uptime; df -h / | tail -1"
```
**Show:** one command run on all 4 servers at once.

Optional, takes about 5 minutes:
```bash
ansible-playbook playbook.yml
```
**Show:** the final **PLAY RECAP** with `failed=0` on every server.
**Say:** "Ansible is idempotent: running it again changes nothing that is already correct."

---

## 4. Tests: 110 unit and integration tests (PowerShell)

```powershell
cd D:\blog\backend
npm test
```
**Show:** the end of the output: `# tests 110`, `# pass 110`, `# fail 0` (takes about 30 seconds).

---

## 5. Jenkins CI/CD pipeline (browser)

Open **Jenkins → the DevForge pipeline** and show:
- **Stage View:** the 11 stages, all green (Checkout → Tests → SonarQube → Trivy → VirusTotal → Build → Trivy image → Selenium E2E → Push → Deploy K8s → Monitoring).
- **Build history:** builds triggered automatically by the pull request merges.
- Click one build → **Console Output** → scroll to the Trivy scan and the `kubectl rollout status` lines.

Docker on the CI server (**WSL**):
```bash
ssh -i ~/.ssh/devops-key.pem ubuntu@184.195.116.92 "docker ps --format 'table {{.Names}}\t{{.Status}}'"
```
**Show:** `ci-jenkins`, `ci-sonarqube` and `ci-node-exporter` running as containers.

---

## 6. SonarQube: code quality and security (browser)

Open **SonarQube → DevForge 3-Tier Blog**.
**Show:** Quality Gate **Passed**, all ratings **A**, 0 issues, **60.3%** coverage.
**Say:** "The first scan failed with 0% coverage and 13 security hotspots. I fixed them and wrote tests until the gate passed."

---

## 7. Kubernetes: the running application (Master)

Connect once (**WSL**):
```bash
ssh -i ~/.ssh/devops-key.pem ubuntu@98.92.151.207
```

Then, on the master:
```bash
sudo kubectl get nodes -o wide
```
**Show:** 2 nodes (`k8s-master` and `k8s-worker`), both `Ready`, k3s v1.37.

```bash
sudo kubectl get all -n devforge
```
**Show:** the 3 tiers: frontend pods, backend pod, `blog-database-0` (StatefulSet), the Services, and the HPA.

```bash
sudo kubectl get pods -n devforge -o wide
```
**Show:** pods spread across both nodes (column `NODE`).

```bash
sudo kubectl get hpa,ingress,networkpolicy -n devforge
```
**Show:** the autoscaler (min 2, max 16, target 50% CPU), the NGINX Ingress, and the network policy that lets only the backend reach the database.

```bash
sudo kubectl top pods -n devforge
sudo kubectl rollout history deployment/blog-frontend -n devforge
```
**Show:** live CPU and memory per pod, and the list of rolling updates done by Jenkins.

```bash
sudo kubectl get ns
sudo kubectl get pods -n logging
```
**Show:** separate namespaces (`devforge`, `logging`, `monitoring`, `ingress-nginx`) and the Filebeat pods on each node.

---

## 8. Live autoscaling demo: the best moment (2 terminals + Grafana)

**Terminal 1 (WSL):** watch the autoscaler.
```bash
ssh -t -i ~/.ssh/devops-key.pem ubuntu@98.92.151.207 "sudo watch -n 3 kubectl get hpa,pods -n devforge"
```

**Terminal 2 (WSL):** send 2 minutes of traffic from 50 users.
```bash
hey -z 2m -c 50 http://98.92.151.207/
```

**Show, while it runs:**
- Terminal 1: CPU % climbs past 50% and new `blog-frontend` pods appear (2 → 4 or more).
- Grafana Full-Stack dashboard (Last 15 minutes, refresh 5s): the "Frontend replicas" and "Frontend CPU vs HPA target" graphs climb.
- At the end, Terminal 2 prints a summary: requests per second and response times.

**Say:** "Kubernetes added pods automatically because CPU passed 50%. In about 5 minutes it will scale back down to 2 by itself."

Press `Ctrl+C` in Terminal 1 to stop watching.

---

## 9. Monitoring and logging

**Prometheus (browser):** **Status → Target health**: every target **UP**.
In **Query**, type `up` → **Execute**: every row is `1`.

**Grafana (browser):** **Dashboards → DevForge → Full-Stack DevOps Observability**: website, backend and database **UP**, 4 servers up.

**Logstash: live logs from the cluster (WSL):**
```bash
ssh -i ~/.ssh/devops-key.pem ubuntu@3.239.254.153 "docker logs --tail 30 obs-logstash"
```
**Show:** structured JSON log lines from the Kubernetes pods (pod IP, namespace, message).
**Say:** "Filebeat on every node ships container logs to Logstash on the monitoring server."

---

## 10. Security check on the live site (WSL)

```bash
curl -i http://98.92.151.207/healthz?ready=1
```
**Show:** `HTTP/1.1 200 OK`: the frontend can reach the backend and the database.

```bash
curl -i http://98.92.151.207/api/posts
```
**Show:** `404 Not Found` with the security headers (`content-security-policy`, `x-frame-options`, `x-content-type-options: nosniff`…): the admin API is hidden from the internet.

---

## If something goes wrong

| Problem | Fix |
|---|---|
| SSH or a dashboard times out | Your IP changed: `cd ~/blog && ./devops/scripts/allow-my-ip.sh` |
| `kubectl: command not found` | You are in WSL: run it on the master (section 7) |
| Jenkins page not loading | `ssh -i ~/.ssh/devops-key.pem ubuntu@184.195.116.92 "docker start ci-jenkins"`, wait 1 minute |
| Grafana asks to sign in | Sign in before the demo (section 0) |

## Best order if time is short (about 10 minutes)

1. The blog in the browser → 2. `git log --graph` → 3. `terraform state list` →
4. `ansible all -m ping` → 5. Jenkins stage view → 6. SonarQube Passed →
7. `kubectl get all -n devforge` → 8. live autoscaling with `hey` + Grafana.
