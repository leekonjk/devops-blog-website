// Builds DevOps-Project-Report.docx from the text below and the PNGs in ./screenshots.
// Missing screenshots become yellow "SCREENSHOT NEEDED" boxes. Save the PNG under the
// exact name shown in the box, then run:  node build-report.cjs
const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun, Table, TableRow,
  TableCell, WidthType, ShadingType, BorderStyle, Footer, Header, PageNumber, PageBreak,
  TableOfContents, LevelFormat, ExternalHyperlink, TableLayoutType,
} = require('docx');

const SHOTS = path.join(__dirname, 'screenshots');
const FONT = 'Calibri';
const CONTENT_W = 9026; // A4 width minus 1" margins, in DXA
const IMG_MAX_W = 600;  // px
const IMG_MAX_H = 500;  // px: about half the text area, so figures fit lower on a page
// Per-figure height limits (px) chosen so a figure fits the space left at the bottom of a page
const FIG_H = fs.existsSync(path.join(__dirname, 'figure-heights.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, 'figure-heights.json'), 'utf8')) : {};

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
const H1 = (t) => (listInst++, new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)], pageBreakBefore: t.startsWith('1. ') }));
const H2 = (t) => (listInst++, new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] }));
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const B = (t, level = 0) => new Paragraph({ children: runs(t), numbering: { reference: 'bullets', level }, spacing: { after: 60 } });
let listInst = 0;
const N = (t) => new Paragraph({ children: runs(t), numbering: { reference: 'steps', level: 0, instance: listInst }, spacing: { after: 60 } });

function code(lines) {
  return lines.map((l, i) => new Paragraph({
    children: [new TextRun({ text: l || ' ', font: 'Consolas', size: 18 })],
    keepNext: i < lines.length - 1,
    shading: { type: ShadingType.CLEAR, fill: 'F2F4F7', color: 'auto' },
    spacing: { after: 0, before: i === 0 ? 80 : 0, line: 260 },
    indent: { left: 144, right: 144 },
    ...(i === lines.length - 1 ? { spacing: { after: 160, line: 260 } } : {}),
  }));
}

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFC5CE' };
const borders = { top: border, bottom: border, left: border, right: border };
function table(headers, rows, widths, opts = {}) {
  const total = widths.reduce((a, b) => a + b, 0);
  const cell = (text, i, head) => new TableCell({
    width: { size: widths[i], type: WidthType.DXA },
    borders,
    shading: head ? { type: ShadingType.CLEAR, fill: '1F3A5F', color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: text.url ? [new ExternalHyperlink({ link: text.url, children: [new TextRun({ text: text.url, size: 20, color: '0563C1', underline: {} })] })] : runs(String(text), head ? { bold: true, color: 'FFFFFF', size: 20 } : { size: 20 }) })],
  });
  return [new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: widths,
    ...opts,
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
    const scale = Math.min(1, maxW / w, (FIG_H[file] || IMG_MAX_H) / h);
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
    ['Source code (GitHub)', { url: 'https://github.com/leekonjk/devops-blog-website' }],
    ['Project files (Google Drive)', { url: 'https://drive.google.com/drive/folders/1iI6cPbSdlx6NzMKXpVwhyk3y1a1GoCN2?usp=sharing' }],
  ], [2800, 6226], { layout: TableLayoutType.FIXED }), // fixed: the long URL must not squeeze the labels
];

const body = [];
const add = (...x) => body.push(...x.flat());

// Table of contents
add(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun('Table of Contents')] }),
  new TableOfContents('Table of Contents', { hyperlink: true, headingStyleRange: '1-2' }));

// 1 Abstract
add(H1('1. Abstract'),
  P('This project takes a 3-tier web application, **DevForge Notes** (Astro frontend, Node.js API, PostgreSQL database), and delivers it with a complete DevOps toolchain on AWS. **Terraform** creates four servers, **Ansible** configures them, and **Jenkins** builds, tests, scans and deploys every change to a two-node **Kubernetes (K3s)** cluster. **Prometheus**, **Grafana**, **Filebeat** and **Logstash** monitor it. Under load, the frontend scaled automatically from 2 to 16 pods.'));

// 2 Application and architecture
add(H1('2. Application and Architecture'),
  ...table(['Tier', 'Technology', 'Container'], [
    ['Presentation', 'Astro on Node.js 22', 'blog-frontend'],
    ['Application', 'Node.js REST API', 'blog-backend'],
    ['Data', 'PostgreSQL 16', 'blog-database'],
  ], [2600, 3626, 2800]),
  ...fig('fig01-live-blog.png', 'The deployed blog, served from the Kubernetes cluster.'),
  P('The system runs on four EC2 servers in one AWS VPC: CI and security, the K3s master, the K3s worker, and monitoring.'),
  ...fig('fig02-architecture.png', 'System architecture on AWS.'));

// 3 Lifecycle and tools
add(H1('3. DevOps Lifecycle and Tools'),
  ...fig('fig05a-devops-lifecycle.png', 'The DevOps lifecycle with the tools used in each phase.'),
  ...table(['Category', 'Tool', 'Used for'], [
    ['Version control', 'Git, GitHub', 'Storing all code; branches and pull requests'],
    ['Infrastructure as Code', 'Terraform', 'Creating the AWS network and servers'],
    ['Configuration management', 'Ansible', 'Installing and configuring software on the servers'],
    ['Containerization', 'Docker, Docker Compose', 'Packaging each tier as an image'],
    ['CI/CD', 'Jenkins', 'Running the 11-stage pipeline'],
    ['Security', 'SonarQube, Trivy', 'Checking code, packages and images'],
    ['Testing', 'node:test, Selenium, hey', 'Unit, integration, browser and load tests'],
    ['Orchestration', 'Kubernetes (K3s), NGINX Ingress, HPA', 'Running, balancing and scaling the application'],
    ['Monitoring', 'Prometheus, Grafana', 'Metrics, alerts and dashboards'],
    ['Logging', 'Filebeat, Logstash', 'Collecting all logs in one place'],
  ], [2500, 3000, 3526]));

// 4 Implementation
add(H1('4. Implementation: Tools and Steps'),
  H2('4.1 Git and GitHub (version control)'),
  P('**Purpose:** keep the application, infrastructure and pipeline code in one repository.'),
  N('Create a feature branch and commit the change.'),
  N('Push the branch and open a pull request.'),
  N('Review and merge it into `main`, which starts the Jenkins pipeline.'),
  ...code(['git checkout -b <branch>', 'git add <files> && git commit -m "feat: ..."', 'git push -u origin <branch>', 'gh pr create && gh pr merge --merge']),
  ...fig('fig03h-pr2-merged.png', 'Pull request #2 merged into main.'),
  ...fig('fig03i-git-log-graph.png', 'Commit history showing feature branches merged into main.'));

add(H2('4.2 Terraform (infrastructure as code)'),
  P('**Purpose:** create the VPC, subnet, three security groups and four EC2 servers from code.'),
  N('Set the key pair and admin IP in `terraform.tfvars`.'),
  N('Initialise, validate and preview the plan.'),
  N('Apply it. Terraform also writes the server list that Ansible uses.'),
  ...code(['cd devops/terraform', 'terraform init', 'terraform validate', 'terraform plan', 'terraform apply']),
  ...fig('fig04e-terraform-commands.png', 'Terraform validates the code and finds no difference from the real AWS resources.'),
  ...fig('fig04b-terraform-outputs.png', 'Terraform outputs: server IP addresses and service URLs.'),
  ...fig('fig05-aws-ec2-instances.png', 'The four EC2 servers running on AWS.'));

add(H2('4.3 Ansible (configuration management)'),
  P('**Purpose:** configure all four servers with one playbook.'),
  N('Check that Ansible can reach every server.'),
  N('Run the playbook. It installs Docker, K3s, Jenkins, SonarQube and the monitoring tools.'),
  N('Run it again to confirm that nothing fails and the servers keep their configuration.'),
  ...code(['cd devops/ansible', 'ansible all -m ping', 'ansible-playbook playbook.yml']),
  ...fig('fig06-ansible-ping.png', 'All four servers answer the Ansible ping.'),
  ...fig('fig07-ansible-play-recap.png', 'Playbook result: failed=0 and unreachable=0 on every server.'));

add(H2('4.4 Docker (containerization)'),
  P('**Purpose:** package each tier as an image that runs the same way everywhere.'),
  N('Write one Dockerfile per tier. The frontend and backend run as a non-root user.'),
  N('Run the full stack locally with Docker Compose.'),
  N('Let Jenkins build the images and tag them with the Git commit SHA.'),
  ...code(['docker compose up -d --build', 'docker compose ps', 'docker images']),
  ...fig('fig08a-frontend-dockerfile.png', 'The two-stage frontend Dockerfile.'),
  ...fig('fig08b-docker-commands.png', 'Containers and release images on the servers.'));

add(H2('4.5 Jenkins (CI/CD pipeline)'),
  P('**Purpose:** build, test, scan and deploy every change to `main` automatically.'),
  N('Create a pipeline job that loads `devops/Jenkinsfile` from GitHub.'),
  N('Add the SonarQube token and registry login to the Jenkins credential store.'),
  N('Push to `main`. Jenkins checks GitHub every two minutes and runs these stages:'),
  ...table(['#', 'Stage', 'What it does'], [
    ['1', 'Checkout', 'Clones the repository'],
    ['2', 'Verify', 'Runs 110 tests and builds the frontend'],
    ['3', 'SonarQube', 'Analyses code quality and security'],
    ['4', 'Trivy file scan', 'Checks dependencies and looks for leaked secrets'],
    ['5', 'File hashes', 'Creates SHA-256 hashes of the build files'],
    ['6', 'Build images', 'Builds the three Docker images'],
    ['7', 'Trivy image scan', 'Stops the build on a fixable CRITICAL issue in the frontend or backend'],
    ['8', 'Selenium', 'Tests a temporary copy of the full stack'],
    ['9', 'Push images', 'Uploads the images to GHCR'],
    ['10', 'Deploy', 'Updates the Kubernetes cluster'],
    ['11', 'Monitoring config', 'Updates Prometheus, Grafana and Logstash'],
  ], [600, 2600, 5826]),
  ...fig('fig10-jenkins-latest-build.png', 'Jenkins build #17: all 11 stages passed after a git push.'));

add(H2('4.6 SonarQube and Trivy (security)'),
  P('**Purpose:** find insecure code and packages before release.'),
  N('**SonarQube:** scan the code, fix the findings and scan again until the quality gate passes.'),
  N('**Trivy:** scan the dependencies and the built Docker images.'),
  N('The pipeline stops if Trivy finds a fixable CRITICAL issue in the frontend or backend image.'),
  ...fig('fig12a-sonarqube-gate-failed.png', 'Before: the first SonarQube scan failed the quality gate.'),
  ...fig('fig12-sonarqube-after.png', 'After the fixes: the quality gate passed with 0 open issues.'),
  ...fig('fig13-trivy-report.png', 'Trivy finds 0 CRITICAL vulnerabilities in the backend image.'));

add(H2('4.7 node:test and Selenium (testing)'),
  P('**Purpose:** prove that the application works before it is deployed.'),
  N('Run the 110 unit and integration tests.'),
  N('Start a temporary copy of all three tiers with Docker Compose.'),
  N('Test it in a real Chrome browser with Selenium, then remove it.'),
  ...code(['cd backend && npm test']),
  ...fig('fig15a-backend-tests.png', 'All 110 backend tests pass.'),
  ...fig('fig15-selenium-e2e.png', 'The Selenium end-to-end test passes in the pipeline.'));

add(H2('4.8 GitHub Container Registry (image storage)'),
  P('**Purpose:** store the tested images so that Kubernetes can pull them.'),
  N('Jenkins pushes the images only after every check has passed.'),
  N('Each image is tagged with its commit SHA, so any release can be traced or restored.'),
  ...fig('fig16b-ghcr-image-tags.png', 'Frontend image versions tagged by commit SHA.'));

add(H2('4.9 Kubernetes (orchestration)'),
  P('**Purpose:** run the application on two nodes, balance traffic and update it without downtime.'),
  N('Write the manifests in `devops/k8s/` for the database, backend, frontend, Ingress, network policy and autoscaler.'),
  N('Let the pipeline apply them with the new image tag.'),
  N('Check the nodes, pods and services.'),
  N('Test a rollback to the previous release.'),
  ...code(['kubectl apply -k devops/k8s', 'kubectl get nodes', 'kubectl get pods,svc,ingress,hpa -n devforge', 'kubectl rollout undo deployment/blog-frontend -n devforge']),
  ...fig('fig17f-kubectl-commands.png', 'Both nodes are Ready and every pod is Running.'),
  ...fig('fig29b-rollback-drill.png', 'Rollback test: completed in 23.8 seconds with no failed request.'));

add(H2('4.10 Prometheus and Grafana (monitoring)'),
  P('**Purpose:** show the health of the servers, the cluster and the application.'),
  N('Prometheus collects metrics from 10 targets.'),
  N('Alert rules watch for problems such as a server going down or high CPU.'),
  N('Grafana shows the metrics on dashboards that are stored in Git.'),
  ...fig('fig18-prometheus-targets-1.png', 'Prometheus targets are UP.'),
  ...fig('fig19c-prometheus-alerts.png', 'Alert rules loaded. Only the Watchdog test alert is firing, as intended.'),
  ...fig('fig20-grafana-fullstack-overview.png', 'Grafana overview: all services UP.'));

add(H2('4.11 Filebeat and Logstash (logging)'),
  P('**Purpose:** collect the logs of every application pod in one place.'),
  N('Filebeat runs on both Kubernetes nodes and reads the pod logs.'),
  N('It sends them to Logstash on the monitoring server.'),
  N('Logstash processes the logs and saves them in daily files.'),
  ...code(['kubectl get daemonset,pods -n logging', 'docker logs -f obs-logstash']),
  ...fig('fig23-filebeat-daemonset.png', 'Filebeat running on both nodes.'),
  ...fig('fig24-logstash-live-logs.png', 'Application logs arriving in Logstash.'));

add(H2('4.12 Load testing and autoscaling (hey and HPA)'),
  P('**Purpose:** prove that the application scales when traffic increases.'),
  N('Send traffic from 50 clients for 3 minutes with `hey`.'),
  N('Watch the autoscaler (HPA) add pods. The first setup stopped at its limit of 6 pods with CPU still too high.'),
  N('Raise the limit to 16 pods and test again. CPU dropped to 44%, below the 50% target.'),
  N('Stop the traffic and confirm that the pods scale back down to 2.'),
  ...code(['hey -z 3m -c 50 http://<master-ip>/', 'kubectl get hpa,pods -n devforge -w']),
  ...fig('fig25-hey-load-test.png', 'Load test: 10,261 requests in 181.5 seconds.'),
  ...fig('fig27-hpa-6-replicas-maxed.png', 'First setup: 6 pods, the maximum, with CPU still above target.'),
  ...fig('fig30-hpa-16-replicas.png', 'After the change: 16 pods with CPU at 44%.'),
  ...fig('fig32-hpa-scale-down.png', 'After the test: back to 2 pods.'));

// 5 Results
add(H1('5. Results'),
  ...table(['Goal', 'Result'], [
    ['Infrastructure from code', 'Network and four servers created by Terraform and configured by one Ansible playbook'],
    ['Automated delivery', '11-stage pipeline; median time from commit to production was 4.1 minutes'],
    ['Security', 'SonarQube quality gate passed; no HIGH or CRITICAL issues in the frontend and backend images. The PostgreSQL base image still has upstream issues, which are reported but do not stop the build'],
    ['Testing', '110 of 110 tests passed, plus a browser test on every build'],
    ['Availability', 'Updates with no downtime; rollback in 23.8 seconds'],
    ['Scaling', 'Frontend scaled from 2 to 16 pods under load and back to 2'],
    ['Monitoring and logging', '10 Prometheus targets, Grafana dashboards and central logs'],
  ], [2700, 6326]));

// 6 Problems
add(H1('6. Problems and Solutions'),
  ...table(['Problem', 'Solution'], [
    ['GitHub could not reach Jenkins behind the firewall', 'Jenkins checks GitHub every two minutes instead'],
    ['SonarQube quality gate failed', 'Fixed the findings and added unit and integration tests'],
    ['Autoscaler stopped at 6 pods under load', 'Raised the limit to 16 pods and lowered the CPU target to 50%'],
    ['Selenium test started too early', 'The pipeline now waits until Selenium is ready'],
    ['Terraform wanted to replace all servers after an Ubuntu image update', 'Told Terraform to ignore image changes on running servers'],
  ], [4000, 5026]));

// ---------- document ----------
const doc = new Document({
  features: { updateFields: true },
  creator: 'DevForge DevOps Project',
  title: 'DevForge Notes — DevOps Project Report',
  styles: {
    default: { document: { run: { font: FONT, size: 22 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: '1F3A5F' }, paragraph: { spacing: { before: 480, after: 160 }, keepNext: true, outlineLevel: 0 } },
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
