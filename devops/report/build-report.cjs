// Builds DevOps-Project-Report.docx from the text below and the PNGs in ./screenshots.
// Missing screenshots become yellow "SCREENSHOT NEEDED" boxes. Save the PNG under the
// exact name shown in the box, then run:  node build-report.cjs
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, Table, TableRow,
  TableCell, WidthType, ShadingType, BorderStyle, Footer, Header, PageNumber, PageBreak,
  TableOfContents, LevelFormat,
} = require('docx');

const SHOTS = path.join(__dirname, 'screenshots');
const FONT = 'Calibri';
const CONTENT_W = 9026; // A4 width minus 1" margins, in DXA
const IMG_MAX_W = 600;  // px

// ---------- helpers ----------
function runs(text, base = {}) {
  // **bold** and `code` inline markup
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).filter(Boolean).map((t) => {
    if (t.startsWith('**')) return new TextRun({ text: t.slice(2, -2), bold: true, ...base });
    if (t.startsWith('`')) return new TextRun({ text: t.slice(1, -1), font: 'Consolas', size: 20, ...base });
    return new TextRun({ text: t, ...base });
  });
}
const P = (t, opts = {}) => new Paragraph({ children: runs(t), spacing: { after: 120 }, alignment: AlignmentType.JUSTIFIED, ...opts });
const H1 = (t) => (listInst++, new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)], pageBreakBefore: true }));
const H2 = (t) => (listInst++, new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] }));
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const B = (t, level = 0) => new Paragraph({ children: runs(t), numbering: { reference: 'bullets', level }, spacing: { after: 60 } });
let listInst = 0;
const N = (t) => new Paragraph({ children: runs(t), numbering: { reference: 'steps', level: 0, instance: listInst }, spacing: { after: 60 } });

function code(lines) {
  return lines.map((l, i) => new Paragraph({
    children: [new TextRun({ text: l || ' ', font: 'Consolas', size: 18 })],
    shading: { type: ShadingType.CLEAR, fill: 'F2F4F7', color: 'auto' },
    spacing: { after: 0, before: i === 0 ? 80 : 0, line: 260 },
    indent: { left: 144, right: 144 },
    ...(i === lines.length - 1 ? { spacing: { after: 160, line: 260 } } : {}),
  }));
}

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFC5CE' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(headers, rows, widths) {
  const total = widths.reduce((a, b) => a + b, 0);
  const cell = (text, i, head) => new TableCell({
    width: { size: widths[i], type: WidthType.DXA },
    borders,
    shading: head ? { type: ShadingType.CLEAR, fill: '1F3A5F', color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: runs(String(text), head ? { bold: true, color: 'FFFFFF', size: 20 } : { size: 20 }) })],
  });
  return [new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      ...(headers ? [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) })] : []),
      ...rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, i, false)) })),
    ],
  }), new Paragraph({ spacing: { after: 120 }, children: [] })];
}

let figNo = 0;
const missing = [];
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
const allFigs = [];
const ORDER = [...fs.readFileSync(__filename, 'utf8').matchAll(/\.\.\.fig\('([^']+)'/g)].map((m) => m[1]);
const F = (name) => { const i = ORDER.findIndex((f) => f.startsWith(name)); if (i < 0) throw new Error('no figure ' + name); return i + 1; };
const FR = (a, b) => `Figs ${F(a)}–${F(b)}`;
function fig(file, caption, needed, maxW = IMG_MAX_W) {
  allFigs.push(file);
  figNo += 1;
  const full = path.join(SHOTS, file);
  const cap = new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { after: 200 },
    children: [new TextRun({ text: `Figure ${figNo}: `, bold: true, italics: true, size: 20 }), new TextRun({ text: caption, italics: true, size: 20 })],
  });
  if (fs.existsSync(full)) {
    const { w, h } = pngSize(full);
    const scale = Math.min(1, maxW / w);
    return [new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60 }, keepNext: true,
      children: [new ImageRun({ type: 'png', data: fs.readFileSync(full), transformation: { width: Math.round(w * scale), height: Math.round(h * scale) } })],
    }), cap];
  }
  missing.push({ fig: figNo, file, needed });
  return [new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60 }, keepNext: true,
    shading: { type: ShadingType.CLEAR, fill: 'FFF4CC', color: 'auto' },
    border: { top: { style: BorderStyle.DASHED, size: 8, color: 'C98A00', space: 8 }, bottom: { style: BorderStyle.DASHED, size: 8, color: 'C98A00', space: 8 }, left: { style: BorderStyle.DASHED, size: 8, color: 'C98A00', space: 8 }, right: { style: BorderStyle.DASHED, size: 8, color: 'C98A00', space: 8 } },
    children: [
      new TextRun({ text: 'SCREENSHOT NEEDED', bold: true, color: '8A5A00' }),
      new TextRun({ text: `Save as: screenshots/${file}`, break: 1, font: 'Consolas', size: 18 }),
      new TextRun({ text: needed, break: 1, size: 20 }),
    ],
  }), cap];
}

// ---------- content ----------
const cover = [
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 120 }, children: [new ImageRun({ type: 'png', data: fs.readFileSync(path.join(__dirname, 'assets', 'comsats-logo.png')), transformation: { width: 150, height: 150 } })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 500 }, children: [new TextRun({ text: 'COMSATS University Islamabad', bold: true, size: 32, color: '1F3A5F' })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'DevOps Semester Project — Final Report', size: 28, color: '555555' })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 300, after: 200 }, children: [new TextRun({ text: 'DevForge Notes', bold: true, size: 64, color: '1F3A5F' })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 600 }, children: [new TextRun({ text: 'An end-to-end DevSecOps pipeline that builds, scans, tests, deploys, autoscales and monitors a 3-tier web application on AWS with Kubernetes', size: 28 })] }),
  ...table(['Field', 'Details'], [
    ['Student name', 'Mustafa Riaz'],
    ['Registration number', 'SP23-BSE-035'],
    ['Course', 'DevOps for Cloud Computing (CSC418), 3 credit hours'],
    ['Instructor', 'Muhammad Ibrahim'],
    ['University', 'COMSATS University Islamabad'],
    ['Submission date', 'December 2026'],
    ['Source code', 'github.com/leekonjk/devops-blog-website'],
  ], [2800, 6226]),
];

const body = [];
const add = (...x) => body.push(...x.flat());

// Table of contents
add(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun('Table of Contents')] }),
  new TableOfContents('Table of Contents', { hyperlink: true, headingStyleRange: '1-2' }));

// 1 Abstract
add(H1('1. Abstract'),
  P('This project takes a real 3-tier web application, **DevForge Notes** (an Astro server-rendered frontend, a Node.js REST API and a PostgreSQL 16 database), and runs it through a fully automated DevSecOps lifecycle on Amazon Web Services. **Terraform** creates the network and four EC2 servers, **Ansible** configures all of them, and **Jenkins** runs an 11-stage pipeline on every push to GitHub: build and check the code, run three security scanners (**SonarQube**, **Trivy**, **VirusTotal**), build three **Docker** images, test them end to end with **Selenium** on a throw-away copy of the stack, push them to the GitHub Container Registry and roll them out to a two-node **Kubernetes (K3s)** cluster.'),
  P('In production, an **NGINX Ingress** controller load-balances visitors across the frontend pods, and a **Horizontal Pod Autoscaler (HPA)** adds or removes pods based on CPU. **Prometheus** and **Grafana** monitor the servers, the cluster and the application, and **Filebeat + Logstash** collect the application logs. A load test of 10,261 requests over three minutes drove the frontend from 2 to 6 pods. After the HPA was retuned, a second load run scaled it to 16 pods, with average CPU back under its target.'));

// 2 Introduction
add(H1('2. Why DevOps, and How This Project Achieves It'),
  H2('2.1 Why this project needs DevOps'),
  P('The blog already worked as an application. What it lacked was a way to release and run it: three tiers, a database, four cloud servers and a public website. Done by hand, every one of those jobs is slow and easy to get wrong. The table lists each job, the tool that now does it, and what changed as a result.'),
  ...table(['Without DevOps', 'What we use', 'What we achieved'], [
    ['Servers created by clicking through the AWS console; nobody can rebuild them the same way', '**Terraform**', 'The VPC, firewall rules and four EC2 servers come from code with one \x60terraform apply\x60; \x60terraform plan\x60 confirms the real servers still match the code'],
    ['Each server set up by hand, so the servers slowly differ', '**Ansible**', 'One playbook (5 plays) configures all four servers; a second run changes nothing and reports failed=0'],
    ['"It works on my machine": the app behaves differently on each server', '**Docker**', 'Each tier is one image; the image that passed the tests is the exact one that runs in production'],
    ['Copying files to the server and restarting it, with downtime', '**Jenkins + Kubernetes (K3s)**', 'A merge to main reaches production in about 2.5 minutes with a rolling update and no downtime; a rollback takes 23.8 s'],
    ['Vulnerable code or packages reach users unnoticed', '**SonarQube, Trivy, VirusTotal**', 'Every build is scanned, and a failed quality or security gate stops the release'],
    ['Bugs are found by visitors', '**node:test, Selenium, hey**', '110 tests and a browser test run on every build; load tests prove the site scales'],
    ['Nobody knows the site is overloaded until it is slow', '**Prometheus, Grafana, HPA**', 'Metrics from 10 targets, 9 alert rules, and the frontend scales from 2 to 16 pods under load'],
    ['Errors are scattered across many containers', '**Filebeat + Logstash**', 'Every pod log arrives in one place, one JSON line per request'],
  ], [3000, 2100, 3926]),
  H2('2.2 Objectives'),
  N('Keep all application **and** infrastructure code in Git as the single source of truth.'),
  N('Provision the cloud infrastructure as code (Terraform), so it can be rebuilt or destroyed with one command.'),
  N('Configure every server automatically and idempotently (Ansible).'),
  N('Package each tier as a Docker image and run it on Kubernetes with self-healing, rolling updates and autoscaling.'),
  N('Build a CI/CD pipeline (Jenkins) in which a security problem or a failing test stops the release.'),
  N('Shift security left with static analysis, dependency/image scanning and artifact hash verification.'),
  N('Monitor infrastructure, cluster and application metrics, and centralise logs.'),
  N('Show, under real load, that the system scales horizontally.'),
  H2('2.3 Scope'),
  P('The project covers the 10 DevOps tool categories listed in Section 5.3. The application itself (the blog) was already working. This report covers how it is built, delivered and operated, not its features.'));

// 3 Application
add(H1('3. The Application: DevForge Notes'),
  P('DevForge Notes is a technical blog about Unity, AI game development, Google Play and cloud/DevOps. Its three tiers map directly onto three containers:'),
  ...table(['Tier', 'Technology', 'Container / port', 'Responsibility'], [
    ['1 — Presentation', 'Astro (SSR) on Node 22', 'blog-frontend :4321', 'Renders pages, search, RSS/sitemap, newsletter form; exposes /healthz'],
    ['2 — Application', 'Node.js REST API', 'blog-backend :4322', 'Posts, admin studio auth (Better Auth, JWT, CSRF), Prometheus /metrics'],
    ['3 — Data', 'PostgreSQL 16', 'blog-database :5432', 'Persistent storage (Kubernetes StatefulSet + PersistentVolume)'],
  ], [1700, 2000, 2000, 3326]),
  P('Security design inside the app: unauthenticated requests to `/api/*` on the public tier return **404** (stealth), the admin studio requires an HttpOnly session plus a short-lived JWT and a CSRF token, and the backend `/metrics` endpoint requires a bearer token. Every HTTP request is logged as one JSON line (time, tier, method, path, status, duration), so Logstash can parse it.'),
  ...fig('fig01-live-blog.png', 'The deployed blog served through the NGINX Ingress on the K3s master\'s public IP (http://98.92.151.207).'));

// 4 Architecture
add(H1('4. System Architecture'),
  P('The system runs on four EC2 instances inside one AWS VPC (`10.20.0.0/16`, region us-east-1). The developer\'s laptop (Windows + WSL Ubuntu) is only the control node: it runs Terraform and Ansible, and pushes code to GitHub.'),
  P(`Figures ${F('fig02-')} and ${F('fig04a-')} follow the AWS architecture-diagram conventions: nested groups for the AWS Cloud, the Region, the VPC, the Availability Zone, the public subnet and each security group, with one EC2 icon per server.`),
  ...fig('fig02-architecture.png', 'System architecture. Numbered arrows: (1) git push; (2) Jenkins polls GitHub and clones the commit; (3) images pushed to GHCR; (4) kubectl apply through the K3s API; (5) public HTTP to the NGINX Ingress; (6) logs to Logstash and metrics to Prometheus; (7) monitoring config shipped over a restricted SSH key; (8) Terraform and Ansible from the admin workstation.'),
  ...table(['Server', 'Role', 'Main services', 'Ports'], [
    ['EC2 #1 — CI & Security', 'Build, scan, test, push, deploy', 'Jenkins, SonarQube, Docker, Trivy, Selenium Chrome', '22, 8080, 9000'],
    ['EC2 #2 — K3s master', 'Control plane + load balancer', 'K3s server, NGINX Ingress, frontend/backend pods, HPA', '80, 443, 6443'],
    ['EC2 #3 — K3s worker', 'Extra capacity', 'K3s agent, frontend/backend/database pods', 'VPC only'],
    ['EC2 #4 — Observability', 'Monitoring & logging', 'Prometheus, Grafana, Logstash, node-exporter', '3000, 9090, 5044 (VPC)'],
  ], [2100, 2100, 3326, 1500]),
  H2('4.1 Request flow'),
  N('A visitor opens `http://<master-ip>/`. K3s\'s ServiceLB exposes the NGINX Ingress controller on port 80.'),
  N('The Ingress routes `/` to the `blog-frontend` Service, which spreads requests across all frontend pods on both nodes.'),
  N('The frontend calls the `blog-backend` ClusterIP Service (never exposed to the internet).'),
  N('The backend talks to PostgreSQL. A NetworkPolicy allows **only** the backend to reach port 5432.'),
  H2('4.2 Delivery flow'),
  P('`git push` → Jenkins (polls GitHub every 2 minutes) → verify → SonarQube → Trivy FS → VirusTotal → Docker build → Trivy image → Selenium E2E → push to `ghcr.io` → `kubectl apply` (rolling update) → ship monitoring config to EC2 #4.'),
  H2('4.3 Network design'),
  B('VPC `10.20.0.0/16` with one public subnet `10.20.1.0/24`; chosen so it does **not** overlap K3s\'s pod network (`10.42.0.0/16`) or service network (`10.43.0.0/16`).'),
  B('Three security groups (CI, K8s nodes, observability). SSH and admin UIs (Jenkins, SonarQube, Grafana, Prometheus) are restricted to the admin\'s IP via `admin_cidr_blocks`; only port 80 on the master is public.'),
  B('Metrics and logs travel inside the VPC only (NodePort 30432 for backend metrics, 5044 for Filebeat → Logstash).'),
  ...fig('fig04a-aws-network.png', 'AWS network design: one VPC and public subnet, an internet gateway, and one security group per server role with its inbound rules. Only ports 80/443 on the Kubernetes nodes are open to the whole internet.'));

// 5 Tools
add(H1('5. DevOps Lifecycle and Our Tools'),
  P('This section maps the project onto the eight DevOps steps used in the course (Plan, Code, Build, Test, Release, Deploy, Operate and Monitor), lists the tools, and then explains what we did with each tool. Section 6 gives the step-by-step details and screenshots.'),
  H2('5.1 The eight DevOps steps in this project'),
  P(`Figure ${F('fig05a-')} places the project\'s tools on the lifecycle. The left loop (Dev) turns an idea into a tested build; the right loop (Ops) releases it, runs it and watches it. What monitoring shows feeds the next plan, which closes the loop.`),
  ...fig('fig05a-devops-lifecycle.png', 'The DevOps lifecycle with the tool used in each phase of this project.'),
  ...table(['Step', 'What was done', 'Tools', 'Evidence'], [
    ['Plan', 'Objectives fixed at the start (Section 2.2). Each change is planned as a feature branch whose pull request states its goal and how it was checked; four pull requests so far. One developer, so no separate issue tracker was used.', 'Git branches, GitHub pull requests', `Sec 2.2, Fig ${F('fig03e-')}`],
    ['Code', 'Application code, Dockerfiles, Kubernetes manifests, Terraform, Ansible and the pipeline all live in one Git repository. Conventional Commit messages; merge commits keep branch history.', 'Git, GitHub, VS Code', `Sec 6.1, ${FR('fig03i-', 'fig03j-')}`],
    ['Build', 'Jenkins polls GitHub every 2 minutes. It installs dependencies, builds the Astro frontend and builds three Docker images tagged with the commit SHA.', 'Jenkins, npm, Docker', `Secs 6.4–6.5, Figs ${F('fig08-')}, ${F('fig09a-')}`],
    ['Test', '110 unit and integration tests with coverage, the SonarQube quality gate, Trivy dependency and image scans, VirusTotal hash checks and a Selenium end-to-end test on a temporary copy of all three tiers. Any failure stops the pipeline.', 'node:test, SonarQube, Trivy, VirusTotal, Selenium', `Secs 6.6–6.8, Figs ${F('fig12-')}, ${F('fig15-')}`],
    ['Release', 'Merging a pull request into main approves the change. Only images that pass every gate are pushed to GHCR, each tagged with its commit SHA, so every release can be traced to its commit.', 'GitHub pull requests, GHCR', `Sec 6.9, ${FR('fig16-', 'fig16b-')}`],
    ['Deploy', 'Jenkins applies the Kubernetes manifests with the new image tag; Kubernetes replaces pods one by one (rolling update), so the site stays up, and Jenkins waits until the rollout finishes. A rollback drill restored the previous release in 23.8 s with no failed request.', 'Kubernetes (K3s), kubectl, Kustomize', `Sec 6.10, Figs ${F('fig29b-')}, ${F('fig29-')}`],
    ['Operate', 'Terraform creates the VPC and four EC2 servers; Ansible configures all of them. K3s keeps the pods running on two nodes, the HPA scales the frontend from 2 to 16 pods, and a NetworkPolicy isolates the database.', 'Terraform, Ansible, K3s, HPA', `Secs 6.2, 6.3, 6.13, Figs ${F('fig04-')}, ${F('fig07-')}, ${F('fig30-')}`],
    ['Monitor', 'Prometheus scrapes 10 targets and evaluates alert rules; Grafana dashboards are kept as code; Filebeat ships every pod log to Logstash.', 'Prometheus, Grafana, Filebeat, Logstash', `Secs 6.11–6.12, ${FR('fig18-', 'fig24-')}`],
  ], [1000, 4726, 1800, 1500]),
  P(`**The loop in practice.** The first load test (Section 6.13) showed in Grafana that the autoscaler stopped at its limit of 6 pods while CPU was still 161% of the target (Figure ${F('fig27-')}). That observation (Monitor) became the next plan: raise the limit to 16 pods and scale up faster. The change was coded, built, tested and deployed by the same pipeline, and the second test held CPU under the target with 16 pods (Figure ${F('fig30-')}).`),
  H2('5.2 How a change reaches production'),
  P('Every change merged into main goes to production automatically (continuous deployment). The human decision is the pull request merge. From then on, the 11-stage pipeline builds, tests, scans, pushes and deploys on its own, and only a failed stage can stop the change. For example, merging pull request #3 started Jenkins build #27 automatically at 14:24 UTC on 19 December 2026, and the whole pipeline, including the deployment to production, finished 148 seconds later. The push and deploy stages run only for main, so other branches get continuous integration only.'),
  H2('5.3 Tools used (ten categories)'),
  P('The project uses ten DevOps tool categories. The versions below were read from the running systems in December 2026 (for example `terraform version`, `k3s --version`, `trivy --version` and the running container images), not copied from documentation.'),
  ...table(['#', 'Category', 'Tool (version)', 'Runs on', 'Where in the repository'], [
    ['1', 'Version control', 'Git 2.43, GitHub (private repo)', 'Workstation, GitHub', 'Whole repository'],
    ['2', 'Containerization', 'Docker 29.10, Docker Compose 5.8', 'All servers', 'frontend/, backend/, database/ Dockerfiles; docker-compose*.yml'],
    ['3', 'Orchestration', 'K3s v1.37.4 (Kubernetes), NGINX Ingress v1.12.1, HPA autoscaling/v2, Kustomize', 'EC2 #2, #3', 'devops/k8s/*.yaml'],
    ['4', 'Infrastructure as Code', 'Terraform 1.17.3, AWS provider 5.100, local provider 2.9', 'Workstation', 'devops/terraform/'],
    ['5', 'Configuration management', 'Ansible core 2.16.3', 'Workstation → 4 servers', 'devops/ansible/playbook.yml'],
    ['6', 'CI/CD', 'Jenkins 2.580.3 (primary), GitHub Actions (manual backup)', 'EC2 #1', 'devops/Jenkinsfile, .github/workflows/ci-cd.yml'],
    ['7', 'Testing', 'node:test (110 unit/integration tests), Selenium Grid (Chrome 131), hey (load)', 'EC2 #1, workstation', 'backend/test/, tests/e2e/, docker-compose.test.yml'],
    ['8', 'Monitoring', 'Prometheus 3.2.1, Grafana 11.5.2, node-exporter 1.8.2, kube-state-metrics, cAdvisor', 'EC2 #4 (+ exporters on all)', 'devops/monitoring/'],
    ['9', 'Logging', 'Filebeat 8.17.3 (DaemonSet) → Logstash 8.17.3', 'EC2 #2, #3 → EC2 #4', 'devops/monitoring/logstash.conf, ansible/files/filebeat-daemonset.yaml.j2'],
    ['10', 'Security (DevSecOps)', 'SonarQube Community Build 26.12 + SonarScanner CLI 8.5, Trivy 0.77, VirusTotal API', 'EC2 #1', 'sonar-project.properties, Jenkinsfile, scripts/virustotal-scan.mjs'],
  ], [400, 1500, 2900, 1500, 2726]),
  H2('5.4 What we did with each tool'),
  H3('5.4.1 Git and GitHub (version control)'),
  ...table(null, [
    ['**Role**', 'The single source of truth for the application and the infrastructure.'],
    ['**What we did**', 'One repository holds the three tiers, the Dockerfiles, the Kubernetes manifests, Terraform, Ansible, the Jenkinsfile and the monitoring configuration. Changes are made on feature branches and merged through pull requests, with Conventional Commit messages.'],
    ['**Result**', 'Every running image is tagged with the commit it was built from, so any release can be traced back to its code change.'],
    ['**Evidence**', 'Section 6.1, ' + FR('fig03i-', 'fig03k-')],
  ], [2000, 7026]),
  H3('5.4.2 Terraform (infrastructure as code)'),
  ...table(null, [
    ['**Role**', 'Creates the AWS infrastructure.'],
    ['**What we did**', 'Defined the VPC (10.20.0.0/16), public subnet, internet gateway, route table, three security groups and the four EC2 servers with encrypted gp3 disks. Terraform also writes the Ansible inventory, and the admin IP is a variable updated by one script.'],
    ['**Result**', 'The whole environment is created or destroyed with one command, and terraform plan reports no difference between the code and AWS.'],
    ['**Evidence**', 'Section 6.2, Figures ' + F('fig04-') + ', ' + F('fig04e-')],
  ], [2000, 7026]),
  H3('5.4.3 Ansible (configuration management)'),
  ...table(null, [
    ['**Role**', 'Configures every server after Terraform creates it.'],
    ['**What we did**', 'One playbook with five plays: common setup (Docker, swap, firewall), the K3s master with NGINX Ingress, secrets, Filebeat and exporters, the K3s worker join, the monitoring server, and the CI server with Jenkins and SonarQube.'],
    ['**Result**', 'All four servers are configured in one run; re-running it reports failed=0 and unreachable=0.'],
    ['**Evidence**', 'Section 6.3, Figures ' + F('fig07-') + ', ' + F('fig07b-')],
  ], [2000, 7026]),
  H3('5.4.4 Docker (containerization)'),
  ...table(null, [
    ['**Role**', 'Packages each tier as an image.'],
    ['**What we did**', 'Three Dockerfiles: multi-stage node:22-alpine builds for the frontend and backend, running as a non-root user, and a PostgreSQL 16 image for the database. Docker Compose runs the CI services, the monitoring stack and the temporary test stack.'],
    ['**Result**', 'Images of 695 MB (frontend), 301 MB (backend) and 435 MB (database), tagged with the commit SHA; the tested image is the deployed image.'],
    ['**Evidence**', 'Section 6.4, Figures ' + F('fig08-') + ', ' + F('fig08b-')],
  ], [2000, 7026]),
  H3('5.4.5 Jenkins (CI/CD)'),
  ...table(null, [
    ['**Role**', 'Builds, tests, scans and deploys every change.'],
    ['**What we did**', 'An 11-stage declarative pipeline in devops/Jenkinsfile. Jenkins polls GitHub every 2 minutes, keeps credentials in its credential store, and pushes and deploys only from main. GitHub Actions is kept as a manual backup.'],
    ['**Result**', 'Builds #19 to #27 made 9 deployments with no failed change; median lead time from commit to production 4.1 minutes.'],
    ['**Evidence**', 'Sections 6.5 and 7.1, Figures ' + F('fig09-') + ', ' + F('fig13b-')],
  ], [2000, 7026]),
  H3('5.4.6 SonarQube, Trivy and VirusTotal (security)'),
  ...table(null, [
    ['**Role**', 'Stop insecure code and packages before release.'],
    ['**What we did**', 'SonarQube runs static analysis with a quality gate and coverage; Trivy scans dependencies and the built images (a fixable CRITICAL CVE in the backend or frontend fails the build); VirusTotal checks the SHA-256 hashes of the build artifacts.'],
    ['**Result**', '13 security hotspots and 27 code smells fixed and the quality gate green; the backend and frontend images have no HIGH or CRITICAL findings.'],
    ['**Evidence**', 'Sections 6.6 and 6.7, Figures ' + F('fig13b-') + ', ' + F('fig12-')],
  ], [2000, 7026]),
  H3('5.4.7 node:test, Selenium and hey (testing)'),
  ...table(null, [
    ['**Role**', 'Prove the code works before and after it is deployed.'],
    ['**What we did**', '110 unit and integration tests in 18 suites; a Selenium end-to-end test against a temporary copy of all three tiers; hey load tests against the live cluster.'],
    ['**Result**', '110 of 110 tests pass in about 3 seconds with 70.8% backend coverage; the load test sent 10,261 requests and the site kept serving.'],
    ['**Evidence**', 'Sections 6.8 and 6.13, Figures ' + F('fig15a-') + ', ' + F('fig15-') + ', ' + F('fig25-')],
  ], [2000, 7026]),
  H3('5.4.8 Kubernetes (K3s) with NGINX Ingress and HPA (orchestration)'),
  ...table(null, [
    ['**Role**', 'Runs the application, spreads the traffic and replaces failed pods.'],
    ['**What we did**', 'A two-node K3s cluster: Deployments for the frontend and backend, a StatefulSet with a persistent volume for the database, NGINX Ingress as the load balancer, an HPA that keeps frontend CPU near 50% with 2 to 16 pods, and a NetworkPolicy so only the backend can reach the database.'],
    ['**Result**', 'Updates roll out with no downtime; a rollback took 23.8 s with 97 of 97 requests answered; the frontend scaled to 16 pods under load.'],
    ['**Evidence**', 'Sections 6.10 and 6.13, Figures ' + F('fig17f-') + ', ' + F('fig29b-') + ', ' + F('fig30-')],
  ], [2000, 7026]),
  H3('5.4.9 Prometheus and Grafana (monitoring)'),
  ...table(null, [
    ['**Role**', 'Show the health of the servers, the cluster and the application.'],
    ['**What we did**', 'Prometheus scrapes 6 jobs (10 targets): node-exporter on all four servers, cAdvisor, kube-state-metrics, the Ingress, the backend and itself. It evaluates 9 alert rules. Grafana dashboards and data sources are provisioned from files in Git.'],
    ['**Result**', 'All targets up; the load test was visible in Grafana, and that data led to the HPA being retuned from 6 to 16 pods.'],
    ['**Evidence**', 'Section 6.11, Figures ' + F('fig19d-') + ', ' + F('fig20-') + ', ' + F('fig28-')],
  ], [2000, 7026]),
  H3('5.4.10 Filebeat and Logstash (logging)'),
  ...table(null, [
    ['**Role**', 'Collect the logs of every pod in one place.'],
    ['**What we did**', 'A Filebeat DaemonSet runs on both Kubernetes nodes, reads every container log and sends it to Logstash on the monitoring server (port 5044, inside the VPC only). The application writes one JSON line per request.'],
    ['**Result**', 'Requests from all frontend and backend pods can be read live in one stream.'],
    ['**Evidence**', 'Section 6.12, Figures ' + F('fig23-') + ', ' + F('fig24-')],
  ], [2000, 7026]),
  H2('5.5 Supporting tools'),
  ...table(['Tool', 'Used for'], [
    ['Amazon Web Services (us-east-1)', 'The cloud platform: 4 EC2 instances, a VPC with public subnet, internet gateway and route table, 3 security groups and encrypted gp3 EBS disks, all created by Terraform'],
    ['WSL 2 (Ubuntu 24.04) on Windows 11', 'The admin workstation: Terraform, Ansible, kubectl and SSH run from Linux, with the repository at ~/blog'],
    ['AWS CLI 2.44', 'Listing the four EC2 instances from the terminal (Section 6.2)'],
    ['kubectl 1.38', 'Inside the Jenkins image: deploys manifests and waits for rollouts'],
    ['GitHub Container Registry (GHCR)', 'Private registry for the three images, tagged with the commit SHA'],
    ['Ubuntu 24.04.5 LTS', 'Operating system of all four EC2 servers'],
    ['Better Auth', 'Admin login library in the backend; its routes are covered by the integration tests'],
    ['VS Code', 'Editing the code, manifests and playbooks'],
    ['GitHub CLI (gh) 2.106', 'Reviewing and merging pull requests from the terminal (gh pr view, gh pr diff, gh pr merge --merge)'],
    ['devops/scripts/allow-my-ip.sh', 'One command that lets the admin\'s current IP through the firewalls when it changes'],
  ], [3200, 5826]));

// 6 Implementation
add(H1('6. Implementation — Step by Step'),
  H2('6.1 Version control (Git & GitHub)'),
  P('All code lives in one private GitHub repository (`leekonjk/devops-blog-website`): the application tiers, Dockerfiles, Kubernetes manifests, Terraform, Ansible, the Jenkinsfile and the Grafana dashboards. Infrastructure changes therefore go through the same history and review as code changes. Every push to `main` is picked up by Jenkins automatically.'),
  H3('Repository layout'),
  ...table(['Path', 'Contents'], [
    ['frontend/', 'Tier 1: Astro SSR site, Dockerfile'],
    ['backend/src, backend/test', 'Tier 2: REST API, Dockerfile, 110 node:test unit and integration tests'],
    ['database/', 'Tier 3: PostgreSQL image with schema and seed data'],
    ['devops/terraform/', 'AWS infrastructure (main.tf, variables.tf, outputs.tf)'],
    ['devops/ansible/', 'Playbook, CI compose file, Jenkins image, Filebeat template'],
    ['devops/k8s/', 'Kubernetes manifests + kustomization.yaml'],
    ['devops/monitoring/', 'Prometheus, Grafana (dashboards as code) and Logstash configuration'],
    ['devops/Jenkinsfile, .github/workflows/', 'The CI/CD pipelines'],
    ['devops/scripts/', 'Operational scripts (allow-my-ip.sh)'],
    ['tests/e2e/, docker-compose*.yml', 'Selenium end-to-end test and the local / test stacks'],
  ], [3300, 5726]),
  H3('Commit history and conventions'),
  P('When the commit chart below was made (19 December 2026), `main` had **37 commits**, including two merge commits (about 35,000 lines added). The later report pull requests #3 and #4 added a few more, which is why Figure ' + F('fig03j-') + ' counts 40. Commits follow the **Conventional Commits** format `type(scope): summary`, so the history reads as a changelog and each commit says which part of the system it changed (scopes used: k8s, jenkins, terraform, ansible, monitoring, security, sonarqube, backend, frontend, docker, auth, ingress, ci, devops).'),
  ...table(['Type', 'Commits', 'Meaning', 'Example from this project'], [
    ['fix', '16', 'A bug or security fix', '`fix(security): close SSRF/rate-limit bypasses, add unit tests and coverage`'],
    ['feat', '9', 'A new capability', '`feat(k8s): HPA scales 2-16 pods with fast scale-up to hold CPU near 50-60%`'],
    ['chore', '2', 'Maintenance, no behaviour change', '`chore: configure leekonjk/devops-blog-website repo, GHCR images & author metadata`'],
    ['test', '1', 'Tests only', '`test(backend): integration tests for the /api/auth routes`'],
    ['docs', '2', 'Documentation only', '`docs(report): add the DevOps project report, diagrams and screenshots`'],
    ['(none)', '7', 'Initial uploads, the Copilot branch commits and the two merge commits', '`first commit`, `Merge pull request #1: fix Trivy action reference in CI`'],
  ], [900, 900, 2300, 4926]),
  ...fig('fig03c-git-traceability.png', 'Git-to-production traceability (top) and the commit history by day and by Conventional Commit type (bottom). Every image tag is a commit SHA.'),
  H3('Branching and merging'),
  P('The project uses **trunk-based development**: most work is committed in small, self-contained commits directly to `main`, and the pipeline acts as the gate. This suits a single developer with a strong CI pipeline, because every commit is built, scanned and tested before it can reach the cluster, and a bad commit is undone with `git revert`.'),
  P('Changes from outside the main line go through a **feature branch and pull request**. The GitHub Copilot coding agent opened branch `copilot/fix-verify-tier-1-2-job` with pull request **#1**, "Fix Trivy action reference in CI", as a draft. It changes one line in the backup GitHub Actions workflow, from `aquasecurity/trivy-action@0.30.0` to `@v0.30.0`. Before merging, the change was reviewed:'),
  B('**Is it correct?** The GitHub API returns 404 for the tag `0.30.0` and finds `v0.30.0`, so the old reference could never run and the new one can.'),
  B('**Does it conflict?** The branch was older than `main`, which had changed the same file since. A local test merge (`git merge-tree`) found no conflicts.'),
  B('**Is it small and isolated?** One file, one line, in a workflow that only runs on manual trigger.'),
  P('The pull request was then marked ready and merged with a **merge commit** (`6c1fa97`, not a squash), so the history keeps the branch\'s own two commits and shows where it joined `main`. The merge was itself a push to `main`, so Jenkins built it automatically (build #25, SUCCESS).'),
  ...code(['git log --oneline --graph -6', '*   6c1fa97 Merge pull request #1: fix Trivy action reference in CI', '|\\', '| * 550c8d4 Fix Trivy action release reference', '| * b7ad0dc Initial plan', '* | d71675c test(backend): integration tests for the /api/auth routes', '* | 3a6db82 fix(backend): resolve SonarQube reliability and maintainability issues']),
  ...code(['gh pr view 1                         # review the description and diff', 'git merge-tree --write-tree origin/main origin/copilot/fix-verify-tier-1-2-job',
    '                                     # ^ conflict check before merging', 'gh pr ready 1 && gh pr merge 1 --merge   # merge commit, keeps branch history']),
  ...fig('fig03d-github-pr-merged.png', 'Pull request #1 after the merge, from the GitHub CLI: state Merged, the branch it came from, the one-line diff, and the merge commit 6c1fa97 joining the branch into main.', 'GitHub → Pull requests → Closed → #1 "Fix Trivy action reference in CI": the purple "Merged" badge, "merged commit 6c1fa97 into main", and the Files changed tab with the one-line diff.'),
  P('The report itself was added the same way, through a second feature branch, `docs/devops-report`. Pull request **#2** carried two commits; GitHub confirmed there were no conflicts with `main`, and it was merged in the GitHub web interface as merge commit **9239354**. That push to `main` started Jenkins build #26 automatically, which passed every stage (SUCCESS, 200 s).'),
  ...fig('fig03e-pr2-open.png', 'Pull request #2 opened from branch docs/devops-report into main, with its description.'),
  ...fig('fig03f-pr2-no-conflicts.png', 'GitHub checks the branch against main: no conflicts, so it can be merged automatically.'),
  ...fig('fig03g-pr2-confirm-merge.png', 'Merging with a merge commit (not a squash), so the branch history is kept.'),
  ...fig('fig03h-pr2-merged.png', 'Pull request #2 merged: both branch commits (ce00e94, b222558) and the merge commit 9239354 into main.'),
  P('Later report updates followed the same workflow: pull request **#3** (branch `docs/report-pr2-cover-logo`, merge commit **913da2c**), and pull request **#4** (branch `docs/report-final-cover-figures`) for the final figures. The history below was printed on the PR #4 branch. Each feature branch leaves `main` and joins it again through a merge commit, and the branch heads and `origin/main` are marked:'),
  ...fig('fig03i-git-log-graph.png', 'git log --oneline --graph on the PR #4 branch: the merge commits of pull requests #1, #2 and #3 (6c1fa97, 9239354, 913da2c), each joining its feature branch into main, with the newest commit d7c7472 on top.'),
  ...fig('fig03j-commit-count-merged-prs.png', 'The repository totals from the same branch: 40 commits in the history, and three pull requests merged through GitHub (#1 Trivy fix, #2 the report, #3 the report update), listed with the GitHub CLI.'),
  H3('Secrets never enter Git'),
  P('`.gitignore` blocks every file that could hold a secret, so a careless `git add .` cannot leak one:'),
  ...code(['.env  .env.*  (!.env.example is allowed)      # application secrets', 'devops/terraform/*.tfstate* *.tfvars *.tfplan     # state, admin IPs, plans', 'devops/k8s/*secrets*.yaml                       # real Kubernetes secrets', 'devops/monitoring/metrics-token  k8s-token      # Prometheus bearer tokens']),
  H3('From commit to running pod'),
  P('Jenkins records which commit each build used, and the image tag is that commit\'s SHA, so every release can be traced in both directions. The last twelve builds:'),
  ...table(['Build', 'Commit', 'Trigger', 'Result', 'Duration'], [
    ['#15', '927fd2b', 'git push (SCM change)', 'SUCCESS', '133 s'],
    ['#16', 'd3b09e2', 'git push (SCM change)', 'SUCCESS', '129 s'],
    ['#17', '0985778', 'git push (SCM change)', 'SUCCESS', '130 s'],
    ['#18', '0985778', 'manual re-run', 'FAILURE', '188 s'],
    ['#19', 'e9fc913', 'git push (SCM change)', 'SUCCESS', '256 s'],
    ['#20', '8ff4105', 'manual', 'SUCCESS', '215 s'],
    ['#21', 'c2aed47', 'git push (SCM change)', 'SUCCESS', '139 s'],
    ['#22', '1aa0389', 'git push (SCM change)', 'SUCCESS', '149 s'],
    ['#23', '3a6db82', 'git push (SCM change)', 'SUCCESS', '163 s'],
    ['#24', 'd71675c', 'git push (SCM change)', 'SUCCESS', '143 s'],
    ['#25', '6c1fa97 (merge of PR #1)', 'merge into main (SCM change)', 'SUCCESS', '151 s'],
    ['#26', '9239354 (merge of PR #2)', 'merge into main (SCM change)', 'SUCCESS', '200 s'],
  ], [900, 1500, 3000, 1800, 1826]),
  H3('Everyday commands'),
  ...code(['git status && git diff                          # review the change', 'git add <files> && git commit -m "fix(k8s): ..."', 'git push origin main                            # Jenkins picks it up within 2 minutes', 'git log --oneline --graph --decorate            # history', 'git show <sha>                                  # what a release contained', 'git revert <sha> && git push                    # roll back through the same pipeline']),
  ...fig('fig03k-git-commands.png', 'Git on the workstation: the GitHub remote, the local and remote branches (one per pull request), the latest commits with the branch and main markers, and the files changed by commit d4ca1b2.'),
  ...fig('fig03-github-repo.png', 'A commit on main in the GitHub repository (Conventional Commit message, author, changed files).', 'GitHub repo main page AND the Commits page showing recent commits (e.g. "feat(k8s): HPA scales 2-16 pods…").'),
  ...fig('fig03b-github-commit-diff.png', 'The same commit\x27s diff: the new "Deploy Monitoring Config" stage added to the Jenkinsfile, so pipeline changes are versioned like application code.'));

add(H2('6.2 Infrastructure as Code (Terraform)'),
  P('Terraform (`devops/terraform/main.tf`) declares the whole AWS footprint: VPC, internet gateway, public subnet and route table, three security groups, and the four EC2 instances (created with one `for_each` over a map of roles). It also writes the **Ansible inventory file** from the instances\' IP addresses, so configuration can start right after provisioning with no copy-pasting of IPs. The configuration requires Terraform `>= 1.6.0` (1.17.3 was used) and pins the providers `hashicorp/aws ~> 5.0` (5.100 installed) and `hashicorp/local ~> 2.5` (2.9 installed).'),
  ...fig('fig04d-iac-workflow.png', 'Infrastructure-as-Code workflow: Terraform creates the AWS resources and generates the Ansible inventory; one idempotent playbook (5 plays, 50 tasks) then configures every server.'),
  H3('The servers'),
  ...table(['Key (for_each)', 'Name', 'Instance type', 'Disk', 'Security group'], [
    ['ci_server', 'devforge-blog-01-ci-security', 'm7i-flex.large (2 vCPU, 8 GiB)', '40 GiB gp3, encrypted', 'ci_security'],
    ['k8s_master', 'devforge-blog-02-k8s-master', 't3.small', '16 GiB gp3, encrypted', 'k8s_nodes'],
    ['k8s_worker', 'devforge-blog-03-k8s-worker', 't3.small', '16 GiB gp3, encrypted', 'k8s_nodes'],
    ['observability', 'devforge-blog-04-monitoring-logs', 't3.small', '20 GiB gp3, encrypted', 'observability'],
  ], [1500, 2800, 2000, 1500, 1226]),
  P('Every instance enforces **IMDSv2** (`http_tokens = "required"`), which blocks the classic SSRF attack on the EC2 metadata service, and every root disk is encrypted. A `user_data` script sets the host name and installs Python, so Ansible can connect straight away.'),
  H3('Variables'),
  ...table(['Variable', 'Default', 'Purpose'], [
    ['aws_region / project_name', 'us-east-1 / devforge-blog', 'Where to build, and the prefix for every resource name'],
    ['vpc_cidr / public_subnet_cidr', '10.20.0.0/16 / 10.20.1.0/24', 'Network ranges that do not collide with K3s'],
    ['ci_instance_type, k8s_*_type, observability_type', 't3.medium / t3.small', 'Instance sizes (CI overridden to m7i-flex.large in terraform.tfvars)'],
    ['admin_cidr_blocks', '0.0.0.0/0 (override!)', 'Fixed admin IPs allowed to SSH and the admin UIs'],
    ['admin_current_ip', '"" (empty)', 'The admin\'s current IP, written by allow-my-ip.sh'],
    ['key_name / ansible_ssh_key_path', '"" / ~/.ssh/id_ed25519', 'EC2 key pair and the key path written into the inventory'],
  ], [3000, 2400, 3626]),
  H3('Operating the infrastructure safely'),
  P('Operating the live environment exposed three operational problems, each solved in code (commit 9e7690f):'),
  B('**A plain apply would have destroyed every server.** The AMI is looked up with `most_recent = true`. When Canonical published a newer Ubuntu image, `terraform plan` suddenly showed **"5 to add, 3 to change, 5 to destroy"**: all four servers, with Jenkins, SonarQube, the cluster and the monitoring data, would have been replaced. The plan was read before applying, and a `lifecycle { ignore_changes = [ami, user_data] }` block now keeps running servers; a server is only rebuilt on purpose with `terraform apply -replace=…`. A plain plan now reports "No changes".'),
  B('**The admin\'s home IP changes.** Security groups only accept IP ranges, not DNS names, so a new home IP locked the admin out of SSH, Jenkins, SonarQube and Grafana. `devops/scripts/allow-my-ip.sh` detects the current public IP, writes it to `admin-ip.auto.tfvars` (git-ignored), shows the plan and applies **only** the three security groups (`-target`), never the instances. A new variable, `admin_current_ip`, is merged with the fixed list in `local.admin_cidrs`, which every admin rule uses.'),
  B('**The CI disk filled up.** At 91% full, SonarQube\'s search engine would refuse to write its indexes. The CI root volume was grown from 24 to 40 GiB by changing one number: the plan was "0 to add, 1 to change, 0 to destroy", AWS resized the disk while the server kept running, and `growpart` + `resize2fs` extended the filesystem (18 GiB free afterwards).'),
  ...code(['./devops/scripts/allow-my-ip.sh     # detect IP, preview, apply 3 SGs', 'terraform plan                      # must say "0 to destroy"', 'terraform apply -replace=\'aws_instance.fleet["ci_server"]\'  # on purpose only']),
  ...table(['Resource', 'Purpose'], [
    ['aws_vpc, aws_subnet, aws_internet_gateway, aws_route_table', 'Isolated network 10.20.0.0/16 with internet access'],
    ['aws_security_group × 3', 'Least-privilege firewall per role (CI, K8s nodes, observability)'],
    ['aws_instance.fleet (for_each × 4)', 'CI server, K3s master, K3s worker, observability server (Ubuntu 24.04)'],
    ['local_file.ansible_inventory', 'Generates the Ansible inventory from the real IPs'],
  ], [4200, 4826]),
  ...code(['cd devops/terraform', 'cp terraform.tfvars.example terraform.tfvars   # key pair, SSH key path, admin IP', 'terraform init', 'terraform validate', 'terraform plan', 'terraform apply            # creates VPC + 4 EC2 servers', 'terraform output']),
  ...fig('fig04-terraform-apply.png', 'Drift check with terraform apply -refresh-only: every AWS resource (VPC, subnet, 3 security groups, 4 instances) still matches the code. 0 added, 0 changed, 0 destroyed.', 'WSL terminal: end of `terraform apply` ("Apply complete! Resources: N added") and the `terraform output` IPs.'),
  ...fig('fig04b-terraform-outputs.png', 'terraform output: the private and public IP of each server and the service URLs (blog load balancer, Jenkins, SonarQube, Grafana, Prometheus).'),
  ...fig('fig04c-terraform-state-list.png', 'terraform state list: every resource Terraform manages, including the generated Ansible inventory file.'),
  ...fig('fig04e-terraform-commands.png', 'Terraform from the workstation: Terraform 1.17.3 with the AWS provider 5.100.0; the configuration validates; and terraform plan finds no differences between the code and the real AWS resources (exit code 0, so there is no drift).'),
  ...fig('fig05-aws-ec2-instances.png', 'The four EC2 instances, listed with the AWS CLI from the WSL workstation: all running in us-east-1a, with their private (10.20.1.x) and public IPs.', 'AWS Console → EC2 → Instances: the 4 devforge-blog instances in "Running" state (names, types, IPs visible).'));

add(H2('6.3 Configuration management (Ansible)'),
  P('One idempotent playbook (`devops/ansible/playbook.yml`, five plays) turns four bare Ubuntu servers into the whole platform. It is safe to re-run: tasks only change what is not already in the desired state.'),
  ...table(['Play', 'Hosts', 'Tasks', 'What it does'], [
    ['1', 'all', '4', 'Core packages, UFW with SSH allowed first, Docker Engine and a swap file on the CI and observability servers (no swap on K3s nodes: the kubelet refuses to start with swap)'],
    ['2', 'k8s_master', '19', 'Firewall; K3s server with Traefik disabled; NGINX Ingress with metrics for IP-only requests; namespace; ConfigMap; random Secrets; SMTP secret; GHCR pull secret; Filebeat DaemonSet; exporters; reads the join token and kubeconfig; copies the manifests'],
    ['3', 'k8s_worker', '2', 'Firewall; installs the K3s agent and joins the master with its token'],
    ['4', 'observability', '9', 'Firewall; monitoring config; backend metrics token and kubelet scraper token; generated Prometheus targets; the sync script Jenkins may run; starts Prometheus, Grafana and Logstash'],
    ['5', 'ci_server', '16', 'vm.max_map_count for SonarQube; firewall; kubeconfig for Jenkins; deploy key for EC2 #4 with a pinned host key; builds and starts Jenkins and SonarQube; prints the Jenkins admin password once'],
  ], [650, 1350, 750, 6276]),
  H3('Techniques that make the playbook safe to re-run'),
  ...table(['Technique', 'Example in playbook.yml', 'Why'], [
    ['Groups from the generated inventory', '`hosts: k8s_master`, `hostvars[groups[\'observability\'][0]].private_ip`', 'Plays find each other\'s IPs without any hard-coded address'],
    ['Run only when needed', '`args: creates: /var/jenkins_home/.ssh/obs_deploy`; `if ! systemctl is-active k3s`', 'Expensive steps (installing K3s, generating keys) run once'],
    ['Honest change reporting', '`changed_when: "\'created\' in swap_result.stdout"`', 'The PLAY RECAP shows "changed" only when something really changed'],
    ['Secrets generated once', '"Generate blog-secrets once with random values (never overwritten)"', 'Re-running never rotates the database password under a running database'],
    ['Data passed between hosts', '`slurp` the K3s token and kubeconfig on the master, use them on the worker and CI server', 'The cluster joins and Jenkins gets API access with no manual copying'],
    ['Least-privilege automation key', 'Jenkins\' SSH key on EC2 #4 is restricted to one forced command (the monitoring sync), and its host key is pinned', 'A stolen Jenkins key cannot open a shell on the monitoring server'],
  ], [2200, 3900, 2926]),
  ...code(['cd devops/ansible', 'ansible-playbook playbook.yml --syntax-check', 'ansible all -m ping', 'ansible-playbook playbook.yml -e ghcr_user=<github-user> -e ghcr_pull_token=<PAT>']),
  P('Secrets are never committed. Ansible generates the database password, JWT secrets and the metrics token at random and stores them only as a Kubernetes Secret (`blog-secrets`) and on the Prometheus server.'),
  ...fig('fig06-ansible-ping.png', 'Ansible reaching all four servers.', 'WSL terminal: `ansible all -m ping` with 4 green "SUCCESS / pong" results.'),
  P('The playbook was re-run on 19 December 2026, days after the first deployment, to prove it is idempotent. The first attempt failed on one task: the Jenkins image rebuild hit a one-off TLS error (curl exit code 35) while downloading a tool. The old Jenkins container kept running, because Docker only replaces a container after its new image builds. Running the same command again succeeded:'),
  ...fig('fig07-ansible-play-recap.png', 'Re-running the playbook against the live platform (19 Dec 2026): failed=0 and unreachable=0 on all four servers, and almost every task reports ok (already in the desired state). The 2 "changed" tasks are the docker compose up commands, which Ansible cannot tell apart from a real change. The secret-generating and password tasks are skipped because the work was already done.', 'WSL terminal: the PLAY RECAP at the end of `ansible-playbook playbook.yml` (ok/changed counts, failed=0 for all 4 hosts).'),
  ...fig('fig07b-ansible-commands.png', 'Ansible ad-hoc commands: the inventory groups (CI, observability, K3s master and worker); all four servers answer ping with pong; their uptime; every server runs Ubuntu 24.04; and the playbook passes the syntax check.'));

add(H2('6.4 Containerization (Docker)'),
  P('Each tier has its own Dockerfile. The frontend and backend use multi-stage builds on `node:22-alpine` (dependencies and build in one stage, a small runtime image in the final stage, running as a non-root user). The database image extends the official PostgreSQL 16 image with the schema and seed data. Locally, `docker compose up` starts the whole 3-tier stack. `docker-compose.test.yml` defines the throw-away test stack plus a Selenium Chrome container, which the pipeline uses.'),
  ...fig('fig08a-frontend-dockerfile.png', 'frontend/Dockerfile in the repository: a two-stage build (builder → runner) that ships only the compiled site and production dependencies, runs as the non-root "node" user and declares a health check.'),
  P('How the frontend Dockerfile is built up (the backend follows the same pattern):'),
  ...table(['Lines', 'Instruction(s)', 'Why'], [
    ['1–6', '`FROM node:22-alpine AS builder`, `npm ci`, `npm run build`, `npm prune --omit=dev`', 'Install exact locked dependencies, compile the Astro site, then drop development packages'],
    ['8–12', '`FROM node:22-alpine AS runner`, `ENV …`', 'A fresh, small runtime image: build tools and source code never reach production'],
    ['16–18', '`apk upgrade`, `rm -rf` npm/npx/yarn', 'Patches Alpine packages and removes package managers the runtime never uses but which carry CVEs (keeps the Trivy image gate green)'],
    ['20–22', '`COPY --from=builder …`', 'Copies only dist/, node_modules and package.json from the builder stage'],
    ['24', '`USER node`', 'The container runs as an unprivileged user (uid 1000), never as root'],
    ['26–27', '`HEALTHCHECK … /healthz`', 'Docker marks the container unhealthy if the server stops answering (Kubernetes uses its own probes in production)'],
    ['29', '`CMD ["node", "./dist/server/entry.mjs"]`', 'Starts Node directly (exec form): signals reach the process for a clean shutdown'],
  ], [900, 3600, 4526]),
  H3('Backend and database images'),
  ...table(['Image', 'Base', 'Stages', 'Key choices', 'Size'], [
    ['frontend', 'node:22-alpine', 'builder → runner', 'Compiled Astro output only; user node; /healthz health check', '695 MB'],
    ['backend', 'node:22-alpine', 'deps → runner', '`npm ci --omit=dev` (no dev packages); npm/yarn removed; user node; `wget /api/health` health check; `CMD ["node", "src/server.mjs"]`', '301 MB'],
    ['database', 'postgres:16-alpine', 'single', 'Copies `init.sql` into `/docker-entrypoint-initdb.d/`, so the schema is created on first start', '435 MB'],
  ], [1200, 1700, 1500, 3526, 1100]),
  P('Image sizes are as stored on the CI server (uncompressed). Both Node images run as the unprivileged `node` user, and both remove npm and yarn from the runtime stage: the application never calls them, but their bundled libraries carried a CRITICAL CVE that made the Trivy gate fail (commit 62d003e).'),
  H3('Compose files'),
  ...table(['File', 'Services', 'Used for'], [
    ['docker-compose.yml', 'database, backend, frontend, nginx, prometheus, grafana (+ volume pgdata)', 'Running the whole stack on one machine during development'],
    ['docker-compose.test.yml', 'database-test, backend-test, frontend-test, selenium', 'The throw-away stack that Jenkins builds for every E2E test (project name devforge-test-<build>), run with the same read-only, non-root restrictions as production'],
    ['devops/ansible/files/ci-stack.compose.yml', 'jenkins, sonarqube, node-exporter', 'The CI server itself (SonarQube pinned to 26.12.0.136340-community)'],
  ], [2800, 3200, 3026]),
  ...code(['docker compose up -d --build     # local 3-tier stack', 'docker compose ps', 'docker images | grep devops-blog-website       # SHA-tagged images on the CI server']),
  P('Images are tagged with the 7-character Git commit SHA (plus `latest`), so every deployment can be traced to the exact commit that produced it, and rolled back to it.'),
  ...fig('fig08-docker-build.png', 'Images built by the pipeline on the CI server (EC2 #1): one image per tier, each tagged with the Git commit (e9fc913, 8ff4105, c2aed47) and latest.', 'Jenkins → latest build → "Build Docker Images" stage log (3 images built), OR `docker images | grep devops-blog-website` on the CI server.'),
  P('The containers can be checked from the command line on each server. On the CI server, Jenkins, SonarQube and node-exporter run as containers, and the three images of the current release carry the commit tag `913da2c`; on the observability server, Docker Compose runs Prometheus, Grafana, Logstash and node-exporter:'),
  ...fig('fig08b-docker-commands.png', 'Docker on the servers: Docker 29.10.2; the CI containers up with their published ports; the three release images tagged 913da2c; live CPU and memory per container; and the four monitoring containers started by Docker Compose.'));

add(H2('6.5 CI/CD pipeline (Jenkins)'),
  P('Jenkins runs on EC2 #1 and uses the declarative pipeline in `devops/Jenkinsfile`, loaded with "Pipeline script from SCM". Jenkins is firewalled to the admin\'s IP, so GitHub webhooks cannot reach it. Instead it **polls GitHub every two minutes** (`pollSCM(\'H/2 * * * *\')`). `disableConcurrentBuilds()` stops two deployments from racing each other. Credentials (the SonarQube token and the GHCR username/PAT; a VirusTotal API key is optional) are stored in the Jenkins credential store and injected only into the steps that need them.'),
  ...table(['#', 'Stage', 'What it does', 'Fails the build when'], [
    ['1', 'Checkout', 'Clones the repo; derives the image tag from the commit SHA', 'Repo unreachable'],
    ['2', 'Verify Tier 1 & Tier 2', '`npm ci`, `node --check`, **110 unit and integration tests with LCOV coverage**, `astro check` + production build', 'Syntax/type error, failing test or build failure'],
    ['3', 'Security: SonarQube SAST', 'Static analysis + coverage import with SonarScanner CLI 8.5 (image 12.5.0.4351_8.5.0) against SonarQube 26.12', 'Scanner error'],
    ['4', 'Security: Trivy FS Scan', 'Dependency CVEs, leaked secrets and Dockerfile/Kubernetes/Terraform misconfigurations (HIGH/CRITICAL)', 'Report-only'],
    ['5', 'Security: VirusTotal', 'SHA-256 manifest of build artifacts; looked up on VirusTotal when an API key is configured', 'Malicious hash found (with API key)'],
    ['6', 'Build Docker Images', 'Builds database, backend and frontend images', 'Build error'],
    ['7', 'Security: Trivy Image Scan', 'Scans the built images', '**Fixable CRITICAL CVE** in backend/frontend'],
    ['8', 'E2E Test: Selenium', 'Starts a temporary 3-tier stack + Selenium Grid and runs browser and HTTP checks', 'Any assertion fails'],
    ['9', 'Push Images to Registry', 'Pushes SHA-tagged and latest images to ghcr.io', 'Auth/push error'],
    ['10', 'Deploy to Kubernetes', 'Renders manifests with the new tag, one `kubectl apply`, waits for rollout', 'Rollout timeout'],
    ['11', 'Deploy Monitoring Config', 'Ships Prometheus/Grafana/Logstash config to EC2 #4 over a restricted SSH key', 'Validation failure'],
  ], [450, 2100, 3976, 2500]),
  ...fig('fig09a-pipeline-flow.png', 'The 11-stage Jenkins pipeline. Shaded boxes with a heavy border are quality or security gates; any stage error also fails the build.'),
  ...fig('fig09-jenkins-stage-view.png', 'Jenkins build #8: every pipeline stage passed (green).'),
  ...fig('fig10-jenkins-latest-build.png', 'Jenkins build #17, "Started by an SCM change": a git push triggered it automatically. All 11 pipeline stages green in 2 min 10 s, including "Deploy Monitoring Config"; the first and last columns ("Checkout SCM", "Post Actions") are steps Jenkins adds itself.', 'Jenkins → latest build (e.g. #15) stage view with ALL stages green incl. "Deploy Monitoring Config", and the header reading "Started by an SCM change". Also capture the Build History list.'),
  ...fig('fig11-jenkins-credentials.png', 'Jenkins credential store: the SonarQube token and the GitHub registry login (registry-creds). Secret values are never displayed.', 'Manage Jenkins → Credentials: shows IDs sonar-token, registry-creds, virustotal-api-key (values are masked, safe to show).', 400),
  P('**GitHub Actions** (`.github/workflows/ci-cd.yml`) is kept as a manually triggered backup pipeline. It runs the same verify, Trivy and image-build steps on GitHub-hosted runners, in case the Jenkins server is down.'));

add(H3('Environments'),
  P('The project has three environments. Each is built from the same Dockerfiles and the same commit, so a change behaves the same way in each one:'),
  ...table(['Environment', 'Where', 'How it starts', 'Purpose'], [
    ['Development', 'Developer laptop', '`docker compose up` with `docker-compose.yml`', 'Write and try changes locally'],
    ['Test (temporary)', 'EC2 #1, inside the pipeline', 'Stage 8 starts the full 3-tier stack with `docker-compose.test.yml` and Selenium, then removes it with `down -v`', 'Browser and HTTP checks before anything is pushed'],
    ['Production', 'K3s cluster (EC2 #2, #3)', 'Stage 10: `kubectl apply` with the image tagged by the commit SHA', 'Serves visitors'],
  ], [1700, 2000, 3326, 2000]),
  P('There is no long-lived staging server. The temporary test stack plays that role: it is a fresh copy of all three tiers for every build, which costs nothing when idle and never drifts from production. The images that pass the gates are pushed once and promoted unchanged to production.'));

add(H2('6.6 Security — DevSecOps'),
  P('Security is enforced at four points in the pipeline, not after release:'),
  H3('SonarQube (SAST — code quality and security)'),
  P('The SonarQube server on EC2 #1 analyses the source code for bugs, vulnerabilities, security hotspots, code smells, duplication and test coverage. The project is configured in `sonar-project.properties`. The scanner runs as the `sonarsource/sonar-scanner-cli` container, authenticated with a token held in Jenkins. What the first scans found, and how each finding was fixed, is described in Section 6.7.'),
  H3('Trivy (dependency, secret and container image scanning)'),
  P('Trivy runs twice. The filesystem scan checks `package-lock.json` dependencies and looks for secrets committed by mistake. The image scan checks the OS packages and libraries in the built images. The image scan is a **hard gate**: a fixable CRITICAL vulnerability in the backend or frontend image fails the build, so it can never be deployed. The PostgreSQL base image is reported but not gated, because its CVEs come from upstream. The filesystem scan (`--exit-code 0`) is report-only: in build #21 it listed 4 dependency issues (1 CRITICAL: Astro 6.4.8, fixed in 7.2.8) plus Kubernetes/Terraform misconfiguration findings, which are tracked as follow-up work rather than blocking the release.'),
  ...fig('fig13-trivy-report.png', 'Jenkins build #21, read from the build log on the CI server: the Trivy image gate (--severity CRITICAL --exit-code 1) finds 0 CRITICAL vulnerabilities in the backend image, so the stage passes. The frontend image gave the same result.', 'Jenkins → latest build → "Security: Trivy Image Scan" (or FS Scan) log showing the Trivy summary table (Total: … CRITICAL: 0).'),
  ...fig('fig13b-ci-security-commands.png', 'The CI server from the command line: Jenkins answers on port 8080; builds #23 to #27 all SUCCESS in 143 to 200 s; SonarQube 26.12 is UP; and Trivy 0.77 scans the three release images. Backend and frontend have no HIGH or CRITICAL findings; the PostgreSQL image has 1 CRITICAL and 33 HIGH from its upstream base, which is reported but not gated.'),
  H3('VirusTotal (artifact integrity)'),
  P('`scripts/virustotal-scan.mjs` computes a SHA-256 manifest of the build artifacts and looks each hash up in the VirusTotal API, a check against known-malicious files in the supply chain. Without an API key it still prints the hash manifest. No VirusTotal key is configured on this Jenkins server, so in build #21 the stage produced the manifest and skipped the online lookup (last line of the next figure); adding a free VirusTotal key as the `virustotal-api-key` credential enables the lookup with no code change.'),
  ...fig('fig14-virustotal-manifest.png', 'Build #21, stage "Security: VirusTotal Hash Verification": SHA-256 hashes of the server, auth, security and frontend entry files. The online lookup was skipped because no API key is configured.', 'Jenkins → latest build → "Security: VirusTotal Hash Verification" log showing the SHA-256 list and the VirusTotal result.'),
  H3('Runtime security'),
  B('Kubernetes **NetworkPolicy**: only the backend pods may connect to the database on port 5432.'),
  B('Secrets live in Kubernetes Secrets generated by Ansible, never in Git. `01-config.example.yaml` contains placeholders only.'),
  B('Admin UIs and SSH are restricted to the admin IP by the security groups. The backend has no public endpoint.'),
  B('The backend `/metrics` endpoint requires a bearer token; Prometheus holds the token.'),
  B('**Pod hardening** (Kubernetes "restricted" profile): backend and frontend pods run as non-root user 1000 with a read-only root filesystem, no privilege escalation, all Linux capabilities dropped, the RuntimeDefault seccomp profile and no service-account token. The Selenium E2E stack runs under the same restrictions, so the pipeline proves the hardened containers work before they are deployed.'));

add(H2('6.7 SonarQube Findings and Remediation'),
  P('The first complete SonarQube analysis failed the Quality Gate. Rather than lowering the bar, every finding was investigated, fixed in the code where it was a real issue, and verified. This section records the before state, the fixes and the after state.'),
  H3('Before: the first analysis'),
  ...fig('fig12a-sonarqube-gate-failed.png', 'First analysis: Quality Gate Failed. Coverage on new code 0.0% (required 80%) and Security Hotspots Reviewed 0.0% (required 100%).'),
  ...fig('fig12b-sonarqube-13-hotspots.png', '13 security hotspots to review: 2 HIGH (Command Injection in scripts/start-3tier.mjs), 8 MEDIUM (Denial of Service through slow regular expressions) and 3 LOW.'),
  ...fig('fig12c-sonarqube-overview-before.png', 'Project overview before remediation: 4 Bugs (C), 0 Vulnerabilities, Hotspots Reviewed 0.0% (E), 27 Code Smells, 0.0% Coverage.'),
  H3('Remediation'),
  ...table(['Finding (rule)', 'Root cause', 'Fix', 'Commit'], [
    ['Command Injection ×2, HIGH (S4721)', 'The local launcher ran `npm` through a shell (`shell: true`), so arguments could be read as shell commands', 'Every child process is started with the absolute Node.js binary and a fixed argument array, never through a shell', 'e9fc913'],
    ['Denial of Service ×8, MEDIUM (S5852 ReDoS)', 'Regular expressions with overlapping quantifiers (front matter, headings, e-mail, RSS/Atom parsing, slash trimming) can backtrack for minutes on crafted input', 'Replaced by linear-time string scanners (`backend/src/text-scan.mjs`, `frontend/src/lib/html.ts`, `paths.ts`). Proven identical to the old regexes on 60,000 random inputs; a 200,000-character attack string now takes under 1 ms', 'e9fc913, a2e27fb'],
    ['Weak hash, LOW (S4790)', 'SHA-1 used to build feed item IDs', 'SHA-256; duplicate feed items are still detected by URL', 'a2e27fb'],
    ['Hardcoded IP, LOW (S1313)', '`169.254.169.254` written literally in the SSRF block list', 'Replaced by a range check that blocks all of 169.254.0.0/16 (and more, see below)', 'a2e27fb'],
    ['Code smells ×27', 'Nested ternaries, nested template literals, an unused variable, overly complex functions', '18 refactored into small named helpers, behaviour verified by 5,000 randomised SEO-audit comparisons. The remaining complexity warnings in the authentication handlers were left until integration tests existed (see the SonarQube upgrade below)', 'a2e27fb'],
    ['Bug (CSS, S4662)', 'Tailwind CSS v4 `@custom-variant` directive is unknown to SonarQube\'s CSS parser', 'Reviewed false positive, excluded for that one rule and file with a documented reason in `sonar-project.properties`', 'a2e27fb'],
    ['Coverage 0.0%', 'The project had no unit tests', '81 unit tests (`node:test`) for security, parsing, SEO, feeds, OTP and cache code, later 110 with the auth integration tests; Jenkins produces an LCOV report that SonarQube imports', 'a2e27fb'],
  ], [2050, 2450, 3576, 950]),
  ...fig('fig12d-sonarqube-3-hotspots.png', 'After the first round of fixes: 13 hotspots reduced to 3 (one remaining regular expression, SHA-1, the hardcoded IP), all fixed in the next commit.'),
  H3('Beyond the scanner: manual security review'),
  P('Reading the security module to write its unit tests uncovered two vulnerabilities that no scanner reported:'),
  B('**SSRF bypass through IPv6.** The URL guard for RSS sources compared host names, but `new URL()` keeps IPv6 literals in brackets (`[::1]`), so the IPv6 checks never ran. `http://[::ffff:169.254.169.254]/`, the AWS metadata service written as an IPv4-mapped IPv6 address, was accepted. The guard now normalises the host and also blocks IPv4-mapped/compatible IPv6, unique-local and link-local ranges, `localhost.`, `*.localhost`, `*.internal` and 100.64.0.0/10. 24 unit tests pin each case.'),
  B('**Rate-limit bypass.** The client IP for login rate limiting was the **first** `X-Forwarded-For` entry, which the client controls. It is now the last entry, the one written by our own ingress proxy.'),
  H3('Unit tests and coverage'),
  ...table(['Module', 'What the tests cover', 'Line coverage'], [
    ['security.mjs', 'SSRF guard, JWT signing/verification (incl. alg "none"), CSRF tokens, cookies, prototype-pollution filter, body size limit, rate limiter', '98%'],
    ['text-scan.mjs', 'Equivalence with the replaced regexes, hostile-input timing, Markdown/HTML helpers', '100%'],
    ['seo.mjs', 'SEO audit scoring, post validation, front-matter parsing', '78%'],
    ['cache.mjs', 'TTL expiry, prefix invalidation, LRU eviction', '100%'],
    ['otp.mjs', 'OTP codes, hashing, e-mail masking and sending (through the test mail server)', '100%'],
    ['auth.mjs', '29 integration tests: real HTTP requests to the real login code and Better Auth on a throw-away SQLite database (setup, two-step sign-in, lockout, rate limits, sessions, CSRF, sign-out)', '91%'],
    ['feeds.mjs, db.mjs', 'RSS/Atom parsing, FAQ generation; database access is exercised through the auth tests', '39% / 42%'],
    ['**All backend code**', '110 tests', '**70.8%**'],
  ], [1700, 5626, 1700]),
  P('SonarQube reports coverage over the whole project, including the frontend, whose pages are tested end to end by Selenium rather than by unit tests. Its project-wide figure (60.3%) is therefore lower than the backend figure above.'),
  H3('Scanner compatibility problem and the SonarQube upgrade'),
  P('After the fixes, one analysis passed the gate but reported only 289 lines of CSS. The analysis warning explained why: the `latest` scanner image had moved to Node.js 22, which the SonarQube 9.9 LTS server cannot use for JavaScript/TypeScript analysis, so those files were silently skipped. A green result was therefore not trusted at face value.'),
  ...fig('fig12e-scanner-node22-warning.png', 'Analysis warning: the scanner\'s Node.js 22 is not supported by this SonarQube version (16 or 18 required).'),
  P('Pinning the older scanner `sonar-scanner-cli:5.0.1` (Node.js 18, commit c2aed47) did **not** solve it. Build #21\'s log showed the JavaScript analyser crashing and the TypeScript analyser rejecting the Astro `tsconfig.json` (`moduleResolution: "bundler"` is unknown to SonarQube 9.9), skipping 19 files. The real cause was the server\'s age, so SonarQube itself was upgraded (commit 1aa0389):'),
  B('Server: SonarQube 9.9 LTS → **Community Build 26.12.0** (`sonarqube:26.12.0.136340-community`), on fresh data volumes because the old embedded database cannot be migrated. The 9.9 volumes were kept on the server for a rollback.'),
  B('Scanner: pinned to `sonarsource/sonar-scanner-cli:12.5.0.4351_8.5.0` (SonarScanner CLI 8.5), upgraded together with the server.'),
  B('The CI disk was grown to 40 GiB first (Section 6.2), because SonarQube\'s search engine stops writing above 90% disk use.'),
  P('Build #22 then analysed the whole code base for the first time: **4,685 lines** (JavaScript 3,374, TypeScript 1,021, CSS 290) in 36 files, with no analyser errors.'),
  H3('What the full analysis found, and how the gate was made green honestly'),
  ...table(['Build', 'Commit', 'Quality gate', 'What happened'], [
    ['#22', '1aa0389', 'Passed', 'First full scan: 0 security issues, but 2 reliability issues (rating C) and 3 maintainability issues; coverage 44.2%'],
    ['#23', '3a6db82', '**Failed**', 'Fixed all 3 issues: `Number.parseInt` instead of `parseInt` (S7773, twice) and `handleAuthRoutes` no longer returns a value nobody reads (S3516). The changed lines were in untested auth code, so **coverage on new code was 5.4%** against the required 80%'],
    ['#24', 'd71675c', '**Passed**', '29 integration tests for the auth routes added. Coverage on new code **89.5%**, overall coverage **60.3%**, 0 open issues'],
  ], [800, 1100, 1300, 5826]),
  P('The failed gate in build #23 was a real finding, not noise: the most security-sensitive part of the backend, the login flow, had no tests. It could have been hidden, because the next unrelated commit would have reset the "new code" window, but it was fixed properly instead. The new tests (`backend/test/auth.test.mjs`) start the real login code and the real Better Auth library behind an HTTP server, on a throw-away SQLite database, with a small in-process mail server that catches the emailed 6-digit codes. They prove that only the owner\'s email can register, that a password alone never yields a session, that codes are single-use and lock after 5 wrong guesses, that both login steps are rate-limited per IP, and that revoking a session needs the CSRF token.'),
  H3('After'),
  ...fig('fig12-sonarqube-after.png', 'SonarQube Community Build 26.12 projects page after the latest pipeline analysis: Quality Gate Passed, 0 security, reliability and maintainability issues (all rated A), hotspots rated A, 60.3% coverage and 0.7% duplication over 4.7k lines of JavaScript and TypeScript.', 'SonarQube → project DevForge 3-Tier Blog → Summary → Overall Code tab (http://184.195.116.92:9000/summary/overall?id=devforge-3tier-blog), full browser width: Passed, A ratings, 0 issues, 60.3% coverage.'));

add(H2('6.8 Testing (unit, integration, end-to-end and load)'),
  P('Three layers of tests were used: 110 unit and integration tests that run in seconds, a Selenium end-to-end test on a temporary full stack, and a load test on the live cluster. The first two run on every build, and any failure stops the pipeline before an image is pushed.'),
  ...table(['Layer', 'Tool', 'Tests', 'What it proves', 'When it runs'], [
    ['Unit', 'node:test', '46 (security.test.mjs)', 'SSRF guard, client IP and rate limiting, JWT tokens, CSRF, hardened cookies, request hygiene (prototype pollution, body size, same-origin) and security headers', 'Every build (stage 2)'],
    ['Unit', 'node:test', '35 (content + text-scan)', 'Markdown, SEO audit, RSS/Atom feeds, OTP codes, cache, text scanning', 'Every build (stage 2)'],
    ['Integration', 'node:test + real Better Auth + SQLite + fake SMTP', '29 (auth.test.mjs)', 'The whole admin login over real HTTP: setup, two-step sign-in, lockout, rate limits, sessions, CSRF', 'Every build (stage 2)'],
    ['End-to-end', 'Selenium Grid (Chrome 131)', '5 checks', 'The three real images work together as a running system', 'Every build (stage 8)'],
    ['Load', 'hey', '3-minute runs', 'The cluster autoscales and keeps serving under traffic (Section 6.13)', 'Manually, on the live cluster'],
  ], [1200, 2100, 1500, 2700, 1526]),
  P('All **110** unit and integration tests pass in about 3 seconds (`npm test` in `backend/`). With `npm run test:coverage` the same run writes an LCOV coverage report (70.8% of backend code), which SonarQube imports (Section 6.7).'),
  ...fig('fig15a-backend-tests.png', 'The backend test suite on the workstation (Node.js 22.20): all 18 suites pass, 110 tests, 0 failures, in about 2.5 seconds.'),
  H3('End-to-end test with Selenium'),
  P('Before any image is pushed, the pipeline starts a **throw-away copy** of the full 3-tier stack plus a Selenium Chrome Grid with Docker Compose (project name `devforge-test-<build>`). It waits for `/healthz?ready=1` (which also confirms database connectivity), then for the Selenium Grid to report ready, and then runs `tests/e2e/selenium-smoke.mjs`:'),
  B('`/healthz?ready=1` returns 200 and the home page renders the "DevForge Notes" heading.'),
  B('Server-side search `/search?q=Unity` returns 200.'),
  B('Hidden admin API paths return **404** on the public tier (stealth check).'),
  B('`/studio` redirects unauthenticated users to `/studio/login`.'),
  B('A real Chrome session opened through WebDriver loads the home page.'),
  P('The test stack is always torn down (`docker compose down -v` in a `post { always }` block), so the CI server does not fill up with leftover containers.'),
  ...fig('fig15-selenium-e2e.png', 'Build #21, stage "E2E Test": a throw-away copy of all three tiers starts and turns healthy, Selenium Grid comes up, the HTTP checks and the headless-Chrome test pass (E2E_SUITE_PASSED), and the stack is removed.', 'Jenkins → latest build → "E2E Test: Selenium & Ephemeral 3-Tier Stack" log showing "Selenium Grid ready." and "[E2E HTTP] … checks PASSED" / the Selenium session lines.'));

add(H2('6.9 Container registry (GHCR)'),
  P('Images that passed every gate are pushed to the **GitHub Container Registry** as `ghcr.io/leekonjk/devops-blog-website-{database,backend,frontend}`, tagged with both the commit SHA and `latest`. The cluster pulls them using an image-pull secret that Ansible created.'),
  ...table(['Design choice', 'Why'], [
    ['Private packages, same account as the repository', 'Images and code share one access control; nothing is public'],
    ['Push only after every gate', 'Only scanned and tested images ever reach the registry'],
    ['Tag = 7-character commit SHA (plus latest)', 'The cluster deploys an exact, immutable tag, never latest, so a rollback is just redeploying an older SHA'],
    ['Pull secret (ghcr-pull) made by Ansible', 'The read-only token lives only in a Kubernetes Secret, never in Git'],
  ], [3600, 5426]),
  ...fig('fig16-ghcr-packages.png', 'The three images in GitHub Packages.', 'GitHub → your profile → Packages: the 3 packages (…-frontend, …-backend, …-database) with recent versions/tags.'),
  ...fig('fig16b-ghcr-image-tags.png', 'Frontend image versions: each tag (0985778, d3b09e2, 927fd2b) is the commit SHA that produced it, plus latest, so every deployment can be traced to its commit and rolled back.'));

add(H2('6.10 Orchestration (Kubernetes / K3s)'),
  P('K3s runs on two nodes: the master (control plane + workloads) and one worker. The manifests in `devops/k8s/` are applied with Kustomize:'),
  ...table(['Manifest', 'Object(s)', 'Purpose'], [
    ['00-namespace.yaml', 'Namespace devforge', 'Isolates all app resources'],
    ['01-config.example.yaml', 'ConfigMap + Secret (placeholders)', 'Documents every setting; the real values are generated by Ansible'],
    ['02-database.yaml', 'StatefulSet + headless Service + PVC', 'PostgreSQL with persistent storage and stable identity'],
    ['03-backend.yaml', 'Deployment + ClusterIP + NodePort (metrics)', 'API pods with liveness/readiness probes'],
    ['04-frontend.yaml', 'Deployment + ClusterIP', 'SSR frontend pods with CPU requests (needed by the HPA)'],
    ['05-ingress.yaml', 'Ingress (class nginx)', 'Layer-7 load balancer on port 80'],
    ['06-networkpolicy.yaml', 'NetworkPolicy', 'Only backend → database on 5432'],
    ['07-hpa.yaml', 'HorizontalPodAutoscaler (autoscaling/v2)', 'Scales frontend pods on CPU'],
  ], [2200, 3100, 3726]),
  P('`kustomization.yaml` lists every manifest except `01-config.example.yaml`, and sets the namespace once for all of them. The example file is deliberately left out: applying it would overwrite the random database password and metrics token that Ansible generated.'),
  ...fig('fig17e-k8s-topology.png', 'Kubernetes objects and how a request travels through them: Ingress → frontend Service → frontend pods (scaled by the HPA) → backend Service → backend → database Service → PostgreSQL StatefulSet with its volume. Side boxes show the policies and configuration that act on each object.'),
  H3('Resources, probes and scaling'),
  ...table(['Workload', 'Replicas', 'CPU request / limit', 'Memory request / limit', 'Health probes'], [
    ['blog-frontend (Deployment)', '2–16 (HPA)', '100m / 500m', '96 Mi / 448 Mi', 'liveness `/healthz`, readiness `/healthz?ready=1` (checks the backend and database too)'],
    ['blog-backend (Deployment)', '1', '100m / 500m', '160 Mi / 320 Mi', 'liveness and readiness `/api/health`'],
    ['blog-database (StatefulSet)', '1', '100m / 500m', '128 Mi / 384 Mi', 'readiness probe; 5 GiB PersistentVolumeClaim'],
  ], [2200, 1100, 1500, 1700, 2526]),
  P('CPU **requests** are what the HPA measures against: "50% CPU" means half of the 100m request on average across the frontend pods. The **limits** stop one busy pod from starving the other pods on a small t3.small node. The Ingress has two rules pointing at the same Service (`/search` and `/`), so that NGINX labels search traffic separately in its metrics and Grafana can show it in its own panel.'),
  P(`**Zero-downtime deployments.** The Deploy stage renders the manifests with the new image tag and applies them **once**, giving a single rolling update per release. Readiness probes stop traffic from reaching a new pod until it is healthy, and \`kubectl rollout status\` makes Jenkins wait for, and verify, the rollout. Figure ${F('fig29-')} (Section 6.13) shows a rolling update completing while the site was under load.`),
  H3('The manifests'),
  ...fig('fig17a-k8s-namespace.png', '00-namespace.yaml: every application resource lives in the devforge namespace.', '', 380),
  ...fig('fig17b-k8s-config-example.png', '01-config.example.yaml: non-secret settings in a ConfigMap, credentials in a Secret. The committed file holds placeholders only; on AWS, Ansible creates blog-config and blog-secrets with random values, so no real secret is ever stored in Git.'),
  ...fig('fig17c-k8s-database-statefulset.png', '02-database.yaml: PostgreSQL as a StatefulSet (stable identity and persistent volume). The password is injected from the blog-secrets Secret with secretKeyRef, never written in the manifest.'),
  ...fig('fig17d-k8s-backend-security-context.png', '03-backend.yaml: the backend Deployment with Prometheus scrape annotations and the pod hardening settings.'),
  P('Every application pod carries the settings of the Kubernetes **restricted** Pod Security Standard:'),
  ...table(['Setting', 'Value', 'Protects against'], [
    ['runAsNonRoot / runAsUser', 'true / 1000', 'A compromised process having root inside the container'],
    ['readOnlyRootFilesystem', 'true (+ in-memory /tmp)', 'An attacker writing or replacing files in the image'],
    ['allowPrivilegeEscalation', 'false', 'Gaining more privileges through setuid binaries'],
    ['capabilities.drop', 'ALL', 'Kernel-level abilities such as raw sockets or changing file ownership'],
    ['seccompProfile', 'RuntimeDefault', 'Dangerous system calls (the kernel attack surface)'],
    ['automountServiceAccountToken', 'false', 'Using a stolen pod token to talk to the Kubernetes API'],
  ], [2700, 2300, 4026]),
  P('The Selenium E2E stage starts the test containers with the same restrictions (read-only, no capabilities, user 1000), so a release that cannot run hardened fails before it reaches the cluster.'),
  H3('The running cluster'),
  ...fig('fig17-kubectl-cluster-overview.png', 'Both nodes Ready; database, backend and two frontend pods spread across master and worker; Services, Ingress and HPA in namespace devforge.'),
  P('These commands run on the K3s master over SSH (kubectl is part of K3s there; the laptop has no kubectl):'),
  ...code(['ssh -i ~/.ssh/devops-key.pem ubuntu@<master-ip>                # from the laptop (WSL)', 'sudo kubectl get nodes -o wide', 'sudo kubectl get pods,svc,ingress,hpa -n devforge -o wide', 'sudo kubectl rollout status deployment/blog-frontend -n devforge', 'sudo kubectl rollout undo deployment/blog-frontend -n devforge   # rollback to the previous ReplicaSet', '# Jenkins runs: kubectl kustomize devops/k8s | kubectl apply -f -  (with the SHA tag)']),
  ...fig('fig17f-kubectl-commands.png', 'kubectl on the K3s master: both nodes Ready on K3s v1.37.4; the backend, frontend and database all ready; the HPA at 2 pods (1% CPU against a 50% target); the Ingress serving port 80; every pod Running with 0 restarts.'),
  ...fig('fig17g-k8s-services-commands.png', 'Services and policies in the cluster: four Services (the database is headless for the StatefulSet), the NetworkPolicy that lets only the backend reach the database, the Filebeat DaemonSet on both nodes, the backend health endpoint, and the public frontend answering HTTP 200.'));

add(H3('Rollback drill'),
  P('Rollback was tested on the live cluster on 19 December 2026 with `kubectl rollout undo`, which reuses the previous ReplicaSet, so nothing is rebuilt. The frontend was rolled back from image `913da2c` (revision 27) to the previous release `9239354`, then rolled forward again, while a probe on the master requested the site every half second:'),
  ...table(['Step', 'Result'], [
    ['Roll back to the previous release', 'Finished in 23.8 s; site returned HTTP 200'],
    ['Roll forward to the current release', 'Finished in 23.8 s; site returned HTTP 200'],
    ['Availability during both rollouts', '97 requests, 97 × HTTP 200, 0 failed'],
  ], [3500, 5526]),
  ...fig('fig29b-rollback-drill.png', 'Rollback drill on the K3s master: kubectl rollout undo to the previous release and back to the current one, each in 23.8 s, with no failed request.'),
  P('kubectl warns that a rollback does not update the last-applied-configuration annotation. That is harmless here, because the next pipeline run applies the full manifests again. It also shows the intended use: `rollout undo` is the fast emergency step, and the lasting fix is a `git revert` that goes through the pipeline like any other change.'));

add(H2('6.11 Monitoring (Prometheus & Grafana)'),
  P('EC2 #4 runs Prometheus and Grafana with Docker Compose. Prometheus scrapes six jobs, 10 targets in total (cAdvisor on both nodes and node-exporter on all four servers):'),
  ...table(['Job', 'Endpoint', 'Gives us'], [
    ['blog-backend', 'NodePort 30432 /metrics (bearer token)', 'HTTP requests by status, DB up/latency, post & subscriber counts, memory'],
    ['ingress-nginx', 'NodePort 30254', 'Requests/sec, status codes, latency percentiles at the load balancer'],
    ['kube-state-metrics', 'NodePort 30808', 'Pod phases, restarts, HPA desired/current replicas'],
    ['kubelet-cadvisor', ':10250/metrics/cadvisor (both nodes)', 'Per-pod CPU and memory'],
    ['node-exporter', ':9100 on all 4 servers', 'CPU, memory, disk, network, load of every server'],
    ['prometheus', 'localhost:9090', 'Self-monitoring'],
  ], [2000, 3100, 3926]),
  ...fig('fig18-prometheus-targets-1.png', 'Prometheus target health: backend, ingress-nginx and kube-state-metrics all UP.'),
  ...fig('fig19-prometheus-targets-2.png', 'Prometheus target health: cAdvisor on both nodes and node-exporter on all four servers UP.'),
  P('The same data can be queried directly in Prometheus with PromQL. The two graphs below cover one hour on 19 December 2026 (times in UTC), one line per server:'),
  ...code(['100 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[2m])) * 100   # CPU % per server', '100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)        # memory % per server']),
  ...fig('fig19a-prometheus-cpu-graph.png', 'CPU use per server. The spike to 59.9% at 14:26 is the CI server running Jenkins build #27, which the merge of pull request #3 started at 14:24 (148 s, SUCCESS). The smaller rise to about 11% on the two Kubernetes nodes between 14:30 and 14:33 is the hey load test shown in the Grafana figures later in this section. Otherwise every server stays between 1% and 6%.'),
  ...fig('fig19b-prometheus-memory-graph.png', 'Memory use per server over the same hour: the K3s master and the observability server at 63–70%, the worker at 41–45%. The CI server rose from 41% to 58% during build #27 and dropped back when the build finished.'),
  ...fig('fig18a-observability-flow.png', 'Observability data flows: Prometheus pulls metrics from five kinds of exporters; logs are pushed from the pods through Filebeat to Logstash.'),
  P('Grafana is provisioned **as code**: the Prometheus data source and the dashboards are YAML/JSON files in `devops/monitoring/grafana-provisioning/`, and the pipeline\'s last stage ships them to the server. The main dashboard, **"DevForge: Full-Stack DevOps Observability"**, has rows for Overview, Traffic & Load Balancing, Kubernetes & Autoscaling, and Servers.'),
  ...fig('fig20-grafana-fullstack-overview.png', 'Overview row: website, backend and database UP; 5 published posts; 4 servers up; 0 pod restarts; 0.00% 5xx error rate.'),
  ...fig('fig21-grafana-3tier-overview.png', 'The earlier "DevForge 3-Tier Blog Overview" dashboard: DB up, published vs. draft articles, DB ping latency, backend memory.'),
  ...fig('fig22-grafana-traffic-under-load.png', 'Full-Stack dashboard during a 3-minute hey load test (50 concurrent clients) on 19 December 2026: frontend CPU rose from about 1% to a peak of 51.3% of requested CPU, just above the 50% HPA target, and the HPA scaled the frontend from 2 to 4 replicas within two minutes.'),
  ...fig('fig22b-grafana-servers-under-load.png', 'The same test on the server panels: network traffic into the k8s master rose to 1.18 MB/s, the 1-minute load average peaked at 0.53 on the worker and 0.41 on the master, and every disk stayed below 55%.'));

add(H3('Alerting rules'),
  P('Prometheus also evaluates **alerting rules** every 15 seconds, kept as code in `devops/monitoring/alert-rules.yml` and shipped by the same pipeline stage as the rest of the monitoring config (the sync script checks them with `promtool` before they go live):'),
  ...table(['Alert', 'Fires when', 'Severity'], [
    ['TargetDown', 'Any scrape target has been unreachable for 2 minutes', 'critical'],
    ['IngressHigh5xxRate', 'More than 1% of requests through the Ingress return 5xx, for 5 minutes', 'critical'],
    ['DeploymentReplicasUnavailable', 'A devforge Deployment has fewer available replicas than desired for 10 minutes', 'warning'],
    ['PodRestartingOften', 'A devforge pod restarted more than 3 times in 15 minutes', 'warning'],
    ['HpaAtMaxReplicas', 'The frontend autoscaler has been at its 16-pod maximum for 15 minutes', 'warning'],
    ['HostHighCpu / HostLowMemory / HostDiskAlmostFull', 'A server above 85% CPU for 10 min, below 10% free memory for 5 min, or a disk over 85% full', 'warning'],
    ['Watchdog', 'Always; it proves that rule evaluation is working', 'none'],
  ], [2900, 4626, 1500]),
  ...fig('fig19c-prometheus-alerts.png', 'Prometheus Alerts page: the alert rules loaded, with only the Watchdog alert firing (by design) and every other alert inactive.', 'Prometheus → Alerts: the three rule groups loaded; Watchdog firing, the others inactive.'),
  ...fig('fig19d-monitoring-commands.png', 'The monitoring server from the command line: Prometheus healthy; promtool validates the 9 alert rules; all 6 scrape jobs (10 targets) up; only the Watchdog test alert firing; and Grafana 11.5.2 with its database ok.'),
  P('This stack has no Alertmanager, so alerts are shown on the Prometheus Alerts page and in Grafana (the `ALERTS` series), but not sent by e-mail or chat. Adding Alertmanager with an e-mail or Slack receiver would deliver them.'));

add(H2('6.12 Logging (Filebeat → Logstash)'),
  P('Each backend request produces one structured JSON log line. A **Filebeat DaemonSet** (namespace `logging`) runs on every Kubernetes node, reads the container logs and ships them to **Logstash** on EC2 #4 (port 5044, VPC only). The Logstash pipeline (`devops/monitoring/logstash.conf`) parses the JSON, adds fields, and writes the events to a file and to stdout. Logs therefore survive pod restarts and can be searched in one place.'),
  ...table(['Stage', 'Where', 'What happens'], [
    ['1. Produce', 'Backend pod', 'One JSON line per request (method, path, status, durationMs) written to stdout'],
    ['2. Collect', 'Filebeat 8.17.3 DaemonSet, one pod per node', 'Reads only devforge container logs and adds pod, namespace and node names'],
    ['3. Ship', 'VPC only, port 5044', 'The security group opens 5044 to the VPC only, so logs never cross the internet'],
    ['4. Process', 'Logstash 8.17.3 on EC2 #4', 'Parses the JSON and adds fields'],
    ['5. Store', 'Daily files devforge-YYYY-MM-DD.jsonl', 'One file per day that jq or grep can search'],
  ], [1500, 3100, 4426]),
  ...code(['sudo kubectl get daemonset,pods -n logging -o wide     # on the K3s master', 'docker logs -f obs-logstash                             # on EC2 #4: live event stream', 'docker exec obs-logstash ls -lh /usr/share/logstash/data/   # daily event files']),
  ...fig('fig23-filebeat-daemonset.png', 'On the K3s master: the Filebeat DaemonSet runs one pod on each node; its config reads only devforge pod logs, adds Kubernetes metadata and ships them to Logstash on EC2 #4 (10.20.1.223:5044).', 'On the master: `kubectl get daemonset,pods -n logging -o wide` showing filebeat pods Running on both nodes.'),
  ...fig('fig24-logstash-live-logs.png', 'On EC2 #4: Logstash writes every event it receives to a daily file. The latest request events show the pod, the node it ran on, method, path, status and response time.', 'On EC2 #4: `docker logs -f obs-logstash` while you browse the site: JSON events with method, path, status, durationMs.'));

add(H2('6.13 Load testing and autoscaling (HPA)'),
  P('To prove horizontal scaling, load was generated from the laptop with **hey**, an HTTP load generator, against the public Ingress. A second terminal, logged in to the K3s master over SSH, used `watch` to display the HPA and pod state:'),
  ...code(['# Terminal 1, laptop (WSL)', 'sudo apt install -y hey', 'hey -z 3m -c 50 http://98.92.151.207/        # 50 concurrent clients for 3 minutes', '', '# Terminal 2, on the K3s master', 'sudo watch -n 3 kubectl get hpa,pods -n devforge -o wide', 'sudo kubectl top pods -n devforge']),
  ...fig('fig25-hey-load-test.png', 'hey summary: 10,261 requests in 181.5 s (56.5 req/s); median 0.72 s, p95 1.88 s.'),
  ...table(['Metric', 'Value'], [
    ['Duration / concurrency', '181.5 s / 50 clients'],
    ['Total requests', '10,261'],
    ['Throughput', '56.5 requests/second'],
    ['Fastest / average / slowest', '0.233 s / 0.879 s / 3.757 s'],
    ['Latency p50 / p90 / p95 / p99', '0.719 s / 1.529 s / 1.878 s / 2.342 s'],
  ], [4500, 4526]),
  H3('Iteration 1 — HPA 2–6 pods, target 60% CPU'),
  P(`With the first HPA settings, load pushed average frontend CPU above the 60% target and the HPA scaled out: 3 pods at 63% CPU (Figure ${F('fig26-')}), then the **maximum of 6 pods** at **161%** CPU (Figure ${F('fig27-')}). With 6 pods still at 161%, the HPA had hit its ceiling: the cluster had spare node capacity, but the HPA was not allowed to use it.`),
  ...fig('fig26-hpa-3-replicas.png', 'Scale-out begins: CPU 63% vs. 60% target → 3 frontend replicas, spread over master and worker.'),
  ...fig('fig27-hpa-6-replicas-maxed.png', 'HPA at its maximum of 6 replicas, CPU still 161% of target: the HPA ceiling became the bottleneck.'),
  ...fig('fig28-grafana-hpa-panels.png', 'Grafana "Kubernetes & Autoscaling" row: desired replicas jump to 6 as CPU crosses the 60% line; pods per node and memory per pod follow.'),
  ...fig('fig29-rolling-update-under-load.png', 'A rolling update during load: the new ReplicaSet\'s pods start (ContainerCreating → Running) while old pods terminate, so the site stays up.'),
  H3('Iteration 2 — retuned HPA 2–16 pods, target 50% CPU, fast scale-up'),
  P('`07-hpa.yaml` was changed to `maxReplicas: 16` and `averageUtilization: 50`, with an explicit scaling `behavior`. On scale-up there is no stabilisation window, and every 15 seconds the HPA may double the pod count or add 4 pods, whichever is more. On scale-down it waits 60 seconds and removes at most 50% of the pods every 30 seconds, so pods are not removed between bursts of traffic. The 50% target leaves headroom, because CPU metrics arrive 15–30 seconds after the load.'),
  P('Under load again, the HPA scaled the frontend to **16 pods** across both nodes and brought average CPU **down to 44%, below the 50% target**, which shows that the bottleneck was resolved.'),
  ...fig('fig30-hpa-16-replicas.png', 'After retuning: 16 frontend replicas, average CPU 44% against a 50% target.'),
  ...fig('fig31-grafana-16-pods.png', 'Grafana shows 16 frontend pods; services UP, 0% 5xx errors, 0 pod restarts.'),
  ...fig('fig32-hpa-scale-down.png', 'After the load stopped, the HPA scaled back down: current and desired replicas are at the minimum of 2, with average CPU about 1–3% against the 50% target.', 'About 2–3 minutes after the load test ends: the `watch kubectl get hpa…` terminal showing REPLICAS back at 2 (low CPU %).'));

add(H2('6.14 Live verification of the deployed application'),
  P('Two requests from the laptop to the public Ingress confirm that the production stack is healthy and that the security design of Section 3 works on the live deployment:'),
  ...code([
    '$ curl -i http://98.92.151.207/healthz?ready=1',
    'HTTP/1.1 200 OK',
    '',
    '$ curl -i http://98.92.151.207/api/posts',
    'HTTP/1.1 404 Not Found',
    'cache-control: no-store, private',
    "content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline'; ...",
    "  frame-src 'none'; object-src 'none'; frame-ancestors 'none'",
    'cross-origin-opener-policy: same-origin',
    'cross-origin-resource-policy: same-origin',
    'permissions-policy: camera=(), microphone=(), geolocation=()',
    'referrer-policy: strict-origin-when-cross-origin',
    'x-content-type-options: nosniff',
    'x-frame-options: DENY',
    'x-robots-tag: noindex, nofollow',
  ]),
  ...table(['Check', 'Result', 'What it proves'], [
    ['`GET /healthz?ready=1`', '**200 OK**', 'The readiness probe passes end to end: the frontend is up and can reach the backend and PostgreSQL through the Kubernetes Services.'],
    ['`GET /api/posts` (no login)', '**404 Not Found**', 'The admin API is hidden from the public (stealth 404), so attackers cannot even confirm it exists.'],
    ['Content-Security-Policy', 'Only same-origin scripts, no frames, no plugins', 'Mitigates cross-site scripting (XSS) and data injection.'],
    ['X-Frame-Options: DENY, frame-ancestors \'none\'', 'Page cannot be embedded', 'Prevents clickjacking.'],
    ['X-Content-Type-Options: nosniff', 'Browser trusts the declared type', 'Prevents MIME-sniffing attacks.'],
    ['Cross-Origin-Opener/Resource-Policy: same-origin', 'Isolated browsing context', 'Defends against cross-origin data leaks (Spectre-class attacks).'],
    ['Permissions-Policy', 'Camera, microphone, geolocation disabled', 'Least privilege for browser features.'],
    ['Cache-Control: no-store, private; X-Robots-Tag: noindex', 'Not cached, not indexed', 'Error and API responses never end up in caches or search engines.'],
  ], [2900, 2400, 3726]),
  ...fig('fig33-curl-security.png', 'Live check from the laptop: readiness probe returns 200, the hidden admin API returns 404 with hardened security headers.', 'WSL terminal showing both curl commands and their full output (the 200 OK and the 404 with security headers).'));

// 7 Results
add(H1('7. Results and Discussion'),
  ...table(['Objective', 'Result', 'Evidence'], [
    ['Automated, repeatable infrastructure', 'VPC + 4 EC2 created by Terraform, configured by one Ansible run', FR('fig04-', 'fig07-')],
    ['Automated, gated delivery', '11-stage Jenkins pipeline, all stages green, triggered by git push', FR('fig09-', 'fig11-')],
    ['Security shifted left', 'SonarQube, Trivy (FS + image gate), VirusTotal run on every build; 13 hotspots and 27 code smells remediated; SonarQube upgraded to scan all 4,685 lines; 110 unit and integration tests, 60.3% coverage, gate green', `${FR('fig13-', 'fig14-')}, ${FR('fig12a-', 'fig12-')}`],
    ['Security verified in production', 'Hidden admin API (404) and hardened HTTP headers (CSP, X-Frame-Options, nosniff…)', `Fig ${F('fig33-')}`],
    ['Tested before release', 'Selenium E2E on an ephemeral 3-tier stack', `Fig ${F('fig15-')}`],
    ['Highly available deployment', 'Pods spread over 2 nodes; rolling update with no downtime', `Figs ${F('fig17-')}, ${F('fig29-')}`],
    ['Observability', '6 Prometheus jobs (10 targets) all UP; alert rules evaluated; Grafana dashboards provisioned as code', FR('fig18-', 'fig22-')],
    ['Centralised logs', 'Filebeat on every node → Logstash', FR('fig23-', 'fig24-')],
    ['Fast and safe delivery', 'DORA metrics: 9 deployments in 22 h, median lead time 4.1 min, 0% change failure, 23.8 s rollback', 'Section 7.1'],
    ['Elastic scaling', '2 → 6 pods (v1), 2 → 16 pods with CPU back under target (v2)', FR('fig25-', 'fig32-')],
  ], [2700, 4426, 1900]),
  P('**Key observation.** The first configuration scaled correctly but stopped at 6 pods while CPU was still 161% of the target. The metrics in Grafana showed this, so the fix was based on data: a higher ceiling, a lower target and faster scale-up.'),
  P('**Throughput note.** The load test client ran on a home internet connection to a single public IP, so the measured latency includes WAN round-trip time and the client\'s own bandwidth. The 0.23 s fastest response is mostly network round-trip time. The server-side cost is visible in Grafana (Ingress latency and pod CPU).'));

add(H2('7.1 Delivery performance (DORA metrics)'),
  P('The four DORA metrics were calculated from the last ten builds Jenkins keeps (#18 to #27), joined with the commit times in Git:'),
  ...table(['Build', 'Started (UTC)', 'Commit', 'Trigger', 'Duration', 'Result', 'Lead time*'], [
    ['#18', '18 Dec 16:14', '0985778', 'manual', '3.1 min', 'Failed at SonarQube; nothing deployed', '–'],
    ['#19', '18 Dec 16:28', 'e9fc913', 'git push', '4.3 min', 'Deployed', '5.3 min'],
    ['#20', '18 Dec 17:00', '8ff4105', 'manual', '3.6 min', 'Deployed', '4.1 min'],
    ['#21', '18 Dec 17:12', 'c2aed47', 'git push', '2.3 min', 'Deployed', '2.5 min'],
    ['#22', '18 Dec 18:50', '1aa0389', 'git push', '2.5 min', 'Deployed', '6.1 min'],
    ['#23', '18 Dec 18:56', '3a6db82', 'git push', '2.7 min', 'Deployed', '4.1 min'],
    ['#24', '18 Dec 19:02', 'd71675c', 'git push', '2.4 min', 'Deployed', '2.6 min'],
    ['#25', '18 Dec 19:28', '6c1fa97', 'git push (PR #1)', '2.5 min', 'Deployed', '3.0 min'],
    ['#26', '18 Dec 20:24', '9239354', 'git push (PR #2)', '3.3 min', 'Deployed', '4.2 min'],
    ['#27', '19 Dec 14:24', '913da2c', 'git push (PR #3)', '2.5 min', 'Deployed', '2.8 min'],
  ], [700, 1350, 1050, 1450, 1000, 2276, 1200]),
  P('*Lead time is measured from the commit time to the end of the build that deployed it, so it includes up to two minutes of waiting for Jenkins to poll GitHub.', { alignment: AlignmentType.LEFT }),
  ...table(['DORA metric', 'Measured value', 'How it was measured'], [
    ['Deployment frequency', '9 production deployments in about 22 hours (18 Dec 16:28 to 19 Dec 14:27 UTC)', 'Successful builds #19–#27; each one ran the deploy stage'],
    ['Lead time for changes', 'Median 4.1 min (range 2.5–6.1 min)', 'Commit time to the end of the deploying build, for the 9 deployments'],
    ['Change failure rate', '0 of 9 deployments (0%)', 'No deployment needed a rollback or a hotfix. Build #18 failed at the SonarQube stage before anything was deployed: the gate stopped it, so it is not a change failure'],
    ['Time to restore service', '23.8 s to roll back (drill)', 'No real incident happened, so this is the rollback drill in Section 6.10, with no failed request'],
  ], [2000, 3226, 3800]),
  P('All four values are in the highest band of the DORA classification: deployment on demand, lead time under an hour, a change failure rate under 15% and restore time under an hour. The sample is small, though: one developer, nine deployments and one drill, over two days of active work. The numbers show that the pipeline makes fast, safe delivery possible; they are not a long-term average.'));

// 8 Challenges
add(H1('8. Challenges and Solutions'),
  ...table(['Challenge', 'Cause', 'Solution'], [
    ['GitHub webhooks could not reach Jenkins', 'Jenkins is firewalled to the admin IP only', 'Switched to SCM polling every 2 minutes (pollSCM)'],
    ['Each release caused two rollouts', 'Applying `:latest` and then `kubectl set image` triggered two rolling updates', 'Render manifests with the commit-SHA tag and apply once (commit a17914c)'],
    ['Ingress traffic panels empty when visiting by IP', 'NGINX Ingress does not record metrics for requests without a host name', 'Pipeline patches the controller with `--metrics-per-undefined-host=true` (commit d3b09e2)'],
    ['Ingress request panels still empty during the final load test', 'Ingress-nginx v1.12 ships with request metrics switched off (`--enable-metrics` defaults to false), so the earlier flag had nothing to act on', 'Playbook and Jenkinsfile now also add `--enable-metrics=true`; Prometheus then counted the test requests by status code'],
    ['HPA stuck at max replicas under load', 'maxReplicas 6 was lower than the load required', 'Raised to 16, target 50%, fast scale-up policy (commit 927fd2b)'],
    ['Selenium E2E failed with ECONNREFUSED', 'The Grid accepts sessions 10–30 s after the container starts', 'Wait for `/wd/hub/status` ready=true before running the tests'],
    ['Pod network clashes', 'A VPC in 10.42/10.43 would overlap K3s networks', 'VPC chosen as 10.20.0.0/16'],
    ['Ansible ignored ansible.cfg in WSL', '/mnt/d is world-writable, so Ansible refuses its config; SSH refuses keys there', 'Run from ~/blog inside WSL (rsync copy)'],
    ['Monitoring config drift', 'Dashboards edited by hand on the server', 'Pipeline stage ships validated config to EC2 #4 over a restricted SSH key'],
    ['SonarQube Quality Gate failed', '0% coverage, 13 unreviewed hotspots incl. command injection and ReDoS', 'Fixed in code and added 81 unit tests with coverage (Section 6.7)'],
    ['Quality gate failed again after a small fix', 'The changed lines were in the untested auth handlers (5.4% coverage on new code)', 'Wrote 29 integration tests for the auth routes: 89.5% on new code, gate green (commit d71675c)'],
    ['SonarQube scanned only CSS', 'The `latest` scanner image switched to Node.js 22, unsupported by SonarQube 9.9 LTS', 'Pinning scanner 5.0.1 was not enough (JS analyser crashed, TS skipped); upgraded the server to SonarQube 26.12 with scanner CLI 8.5 (commit 1aa0389)'],
    ['A routine terraform plan wanted to destroy all 4 servers', 'The Ubuntu AMI lookup (most_recent) found a newer image', 'lifecycle ignore_changes [ami, user_data]; plans now show 0 to destroy (commit 9e7690f)'],
    ['Admin locked out after the home IP changed', 'Security groups accept IPs only, not DNS names', 'allow-my-ip.sh: detects the IP and applies only the 3 security groups (commit 9e7690f)'],
    ['CI disk 91% full', 'Jenkins, SonarQube and Selenium images on a 24 GiB disk', 'Grown in place to 40 GiB (0 destroyed, no reboot) and old test images removed'],
  ], [2700, 3100, 3226]));

// 9 Cost
add(H1('9. Cost Management'),
  P('The four instances are outside the AWS free tier. Approximate on-demand prices in us-east-1:'),
  ...table(['Item', 'Quantity', 'Approx. cost'], [
    ['m7i-flex.large (CI server)', '1 × $0.096 / hour', '$0.096 / hour'],
    ['t3.small (K3s master, worker, observability)', '3 × $0.021 / hour', '$0.062 / hour'],
    ['Public IPv4 addresses', '4 × $0.005 / hour', '$0.020 / hour'],
    ['gp3 EBS disks', '92 GiB × $0.08 / GiB-month', 'about $7.40 / month'],
    ['**Total while running**', '', '**about $0.18 / hour (about $4.30 / day)**'],
  ], [3600, 2800, 2626]),
  P('During the final week of the project the environment was kept running, because Jenkins builds on every push and the cluster had to stay reachable for testing and the demonstration. Since everything is code, the whole environment can be removed with one command once the project is graded, and rebuilt later with one `terraform apply` and one `ansible-playbook` run:'),
  ...code(['cd devops/terraform && terraform destroy']));

// ---------- document ----------
const doc = new Document({
  features: { updateFields: true },
  creator: 'DevForge DevOps Project',
  title: 'DevForge Notes — DevOps Project Report',
  styles: {
    default: { document: { run: { font: FONT, size: 22 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: '1F3A5F' }, paragraph: { spacing: { before: 240, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 28, bold: true, color: '2E5C8A' }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 24, bold: true, color: '333333' }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: {
    config: [
      { reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
      { reference: 'steps', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] },
    ],
  },
  sections: [
    { properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: cover },
    {
      properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 }, pageNumbers: { start: 1 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'DevForge Notes — DevOps Project Report', size: 18, color: '888888' })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES_IN_SECTION], size: 18, color: '666666' })] })] }) },
      children: body.slice(0, 3).concat(body.slice(3)),
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  const out = path.join(__dirname, 'DevOps-Project-Report.docx');
  fs.writeFileSync(out, buf);
  console.log(`Wrote ${out} (${figNo} figures, ${missing.length} still need screenshots)`);
  allFigs.forEach((f, i) => console.log(`#${i + 1} ${f}`));
  for (const m of missing) console.log(`  Fig ${m.fig}: screenshots/${m.file}`);
});
