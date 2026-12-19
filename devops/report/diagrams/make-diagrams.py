"""Generates the report's architecture diagrams as SVG (IEEE-style: monochrome, Arial,
uniform 2 px strokes, no gradients, text >= 8 pt when printed 6.25 in wide).
Render to PNG with render-diagrams.ps1 (headless Edge, 2x scale)."""
import html
import os

OUT = os.path.dirname(os.path.abspath(__file__))
W = 1200  # canvas width; printed at 6.25 in -> 22 px ~ 8.3 pt
FS = 22   # body font size
FT = 24   # box title font size


class Svg:
    def __init__(self, h):
        self.h = h
        self.parts = []

    def add(self, s):
        self.parts.append(s)

    def box(self, x, y, w, h, title=None, lines=(), fill='#ffffff', dash=False, bold_title=True,
            title_size=FT, size=FS, align='middle', stroke=2, title_top=False, rx=6):
        d = ' stroke-dasharray="10 6"' if dash else ''
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="#000" stroke-width="{stroke}"{d}/>')
        rows = ([(title, title_size, True)] if title else []) + [(l, size, False) for l in lines]
        lh = [int(s * 1.3) for _, s, _ in rows]
        if title_top:
            cy = y + 10
        else:
            cy = y + (h - sum(lh)) / 2
        tx = x + w / 2 if align == 'middle' else x + 14
        for (t, s, b), l in zip(rows, lh):
            cy += l
            self.text(tx, cy - l * 0.27, t, s, bold=b and bold_title, anchor=align if align == 'middle' else 'start')

    def text(self, x, y, t, size=FS, bold=False, anchor='middle', italic=False, fill='#000'):
        w = ' font-weight="bold"' if bold else ''
        i = ' font-style="italic"' if italic else ''
        self.add(f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" fill="{fill}"{w}{i}>{html.escape(t)}</text>')

    def arrow(self, pts, both=False, dash=False, width=2):
        d = 'M' + ' L'.join(f'{x},{y}' for x, y in pts)
        da = ' stroke-dasharray="8 6"' if dash else ''
        ms = ' marker-start="url(#ah)"' if both else ''
        self.add(f'<path d="{d}" fill="none" stroke="#000" stroke-width="{width}"{da}{ms} marker-end="url(#ah)"/>')

    def num(self, x, y, n, r=17):
        self.add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#000"/>')
        self.text(x, y + 7, str(n), 20, bold=True, fill='#fff')

    def label(self, x, y, t, size=FS, anchor='middle'):
        # text on a white backing so it stays readable on top of lines
        wpx = len(t) * size * 0.52 + 10
        x0 = x - wpx / 2 if anchor == 'middle' else x - 5
        self.add(f'<rect x="{x0}" y="{y - size}" width="{wpx}" height="{size * 1.3}" fill="#fff"/>')
        self.text(x, y, t, size, anchor=anchor)

    def save(self, name):
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{self.h}" viewBox="0 0 {W} {self.h}" '
               f'font-family="Arial, Helvetica, sans-serif">'
               '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" '
               'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>'
               f'<rect width="{W}" height="{self.h}" fill="#fff"/>' + ''.join(self.parts) + '</svg>')
        with open(os.path.join(OUT, name + '.svg'), 'w', encoding='utf-8') as f:
            f.write(svg)
        print(name, self.h)


G1, G2 = '#f2f2f2', '#d9d9d9'

# Figures 2 (system architecture) and 3 (AWS network) are drawn in the AWS
# architecture-diagram style by make-aws-diagrams.py.

# ---------------------------------------------------------------- 3. IaC workflow
s = Svg(700)
s.box(20, 20, 330, 130, 'Inputs (not in Git)', ['terraform.tfvars', 'admin-ip.auto.tfvars'])
s.box(435, 20, 330, 130, 'Terraform 1.17', ['providers aws 5.100,', 'local 2.9', 'init · plan · apply'])
s.box(850, 20, 330, 130, 'AWS resources', ['VPC, subnet, IGW, routes', '3 security groups', '4 EC2 (for_each)'])
s.arrow([(350, 85), (435, 85)]); s.arrow([(765, 85), (850, 85)])
s.box(435, 210, 330, 100, 'inventory.ini', ['generated from real IPs'], fill=G1)
s.arrow([(600, 150), (600, 210)])
s.box(20, 370, 1160, 220, fill=G1, dash=True)
s.text(40, 402, 'ansible-playbook playbook.yml: 5 plays, 50 tasks, idempotent (safe to re-run)', FS, bold=True, anchor='start')
plays = [('Play 1 · all', ['packages, UFW,', 'Docker, swap']), ('Play 2 · master', ['K3s server, Ingress,', 'secrets, Filebeat']),
         ('Play 3 · worker', ['join cluster', 'with token']), ('Play 4 · obs.', ['Prometheus,', 'Grafana, Logstash']),
         ('Play 5 · CI', ['Jenkins, SonarQube,', 'deploy keys'])]
for i, (t, l) in enumerate(plays):
    s.box(40 + i * 226, 420, 210, 150, t, l, title_size=22, size=21)
    if i:
        s.arrow([(40 + i * 226 - 16, 495), (40 + i * 226, 495)])
s.arrow([(600, 310), (600, 370)])
s.text(20, 630, 'Safety: lifecycle { ignore_changes = [ami, user_data] } on the EC2 fleet, so a newer Ubuntu image never', 21, anchor='start')
s.text(20, 665, 'replaces a server; allow-my-ip.sh applies only the 3 security groups (-target), never the instances.', 21, anchor='start')
s.save('fig04d-iac-workflow')

# ---------------------------------------------------------------- 4. CI/CD pipeline
s = Svg(640)
s.box(20, 20, 1160, 80, None, ['git push → GitHub main → Jenkins pollSCM (H/2 * * * *) → one build at a time (disableConcurrentBuilds)'], fill=G1, size=21)
stages = [('1 Checkout', ['image tag =', 'commit SHA'], 0), ('2 Verify', ['110 unit tests,', 'LCOV, astro build'], 1),
          ('3 SonarQube', ['SAST + coverage', '(26.12, CLI 8.5)'], 0), ('4 Trivy FS', ['deps, secrets,', 'IaC (report)'], 0),
          ('5 VirusTotal', ['SHA-256 hash', 'manifest'], 0), ('6 Docker', ['build 3', 'images'], 0),
          ('7 Trivy image', ['fixable CRITICAL', '= fail'], 1), ('8 Selenium E2E', ['ephemeral', '3-tier stack'], 1),
          ('9 Push GHCR', ['SHA + latest', 'tags'], 0), ('10 Deploy K3s', ['one apply,', 'rollout status'], 1),
          ('11 Monitoring', ['ship Grafana /', 'Prometheus config'], 0)]
bw, gap = 176, 20
for i, (t, l, gate) in enumerate(stages):
    row, col = divmod(i, 6)
    x = 20 + col * (bw + gap)
    y = 150 + row * 210
    s.box(x, y, bw, 150, t, l, fill=G2 if gate else '#fff', title_size=21, size=20, stroke=4 if gate else 2)
    if col:
        s.arrow([(x - gap, y + 75), (x, y + 75)])
s.arrow([(600, 100), (600, 150)]) if False else s.arrow([(108, 100), (108, 150)])
s.arrow([(1092, 300), (1092, 330), (108, 330), (108, 360)])
s.box(20, 545, 40, 30, fill=G2, stroke=4, rx=3)
s.text(75, 568, 'quality or security gate: a failure here stops the release before anything reaches production', 21, anchor='start')
s.text(20, 615, 'Any stage error fails the build; the E2E test stack is always removed (post { always }).', 21, anchor='start')
s.save('fig09a-pipeline-flow')

# ---------------------------------------------------------------- 5. Kubernetes topology
s = Svg(1090)
chain = [
    ('NGINX Ingress controller', ['ns ingress-nginx · ServiceLB on :80'], '#fff'),
    ('Ingress devforge-ingress', ['rules: /search and / → blog-frontend'], '#fff'),
    ('Service blog-frontend', ['ClusterIP :80 → pods :4321'], G1),
    ('Deployment blog-frontend', ['2–16 pods on both nodes · Astro SSR'], '#fff'),
    ('Service blog-backend', ['ClusterIP :4322 · NodePort 30432 /metrics'], G1),
    ('Deployment blog-backend', ['1 pod · REST API · probes /api/health'], '#fff'),
    ('Service blog-database', ['headless :5432 (stable DNS name)'], G1),
    ('StatefulSet blog-database', ['PostgreSQL 16 · PVC 5 GiB'], '#fff'),
]
s.box(20, 20, 1160, 1050, fill='#fafafa', dash=True)
s.text(40, 52, 'K3s v1.37 cluster: master + worker (app objects in namespace devforge)', FS, bold=True, anchor='start')
y = 75
ys = []
for t, l, f in chain:
    s.box(40, y, 600, 95, t, l, fill=f, title_size=22, size=21)
    ys.append(y)
    if y > 75:
        s.arrow([(340, y - 30), (340, y)])
    y += 125
side = [
    (3, 'HorizontalPodAutoscaler', ['autoscaling/v2 · min 2, max 16', 'target 50% CPU · scale-up 15 s']),
    (5, 'ConfigMap + Secret', ['blog-config, blog-secrets', '(random values, made by Ansible)']),
    (6, 'NetworkPolicy', ['db-allow-backend-only:', 'only backend → :5432']),
    (7, 'PersistentVolumeClaim', ['5 GiB (K3s local-path)', 'data survives pod restarts']),
]
for idx, t, l in side:
    yy = ys[idx]
    s.box(720, yy - 7, 440, 110, t, l, fill='#fff', title_size=22, size=21)
    s.arrow([(720, yy + 48), (640, yy + 48)], dash=True)
s.box(720, 75, 440, 215, 'Restricted pod security', ['non-root user 1000', 'read-only root filesystem', 'all capabilities dropped', 'seccomp RuntimeDefault'], fill=G1, title_size=22, size=21)
s.box(720, ys[4] - 7, 440, 110, 'DaemonSet filebeat (ns logging)', ['1 pod per node → Logstash :5044'], fill=G1, title_size=21, size=21)
s.save('fig17e-k8s-topology')

# ---------------------------------------------------------------- 6. Observability
s = Svg(820)
s.text(20, 40, 'Metrics (Prometheus pulls)', FT, bold=True, anchor='start')
srcs = [('backend /metrics', 'NodePort 30432, bearer token'), ('ingress-nginx', 'NodePort 30254'),
        ('kube-state-metrics', 'NodePort 30808'), ('kubelet cAdvisor', ':10250, both nodes'),
        ('node-exporter', ':9100 on all 4 servers')]
for i, (t, l) in enumerate(srcs):
    s.box(20, 60 + i * 92, 420, 78, t, [l], title_size=21, size=20)
    s.add(f'<path d="M440,{99 + i * 92} L500,{99 + i * 92}" stroke="#000" stroke-width="2"/>')
s.add('<path d="M500,99 L500,467" stroke="#000" stroke-width="2"/>')
s.arrow([(500, 290), (560, 290)])
s.box(560, 230, 260, 120, 'Prometheus 3.2', ['EC2 #4 :9090'], fill=G1)
s.arrow([(820, 290), (900, 290)])
s.box(900, 200, 280, 180, 'Grafana 11.5', ['EC2 #4 :3000', 'dashboards and', 'data source as code'], fill=G1)
s.text(20, 560, 'Logs (pushed)', FT, bold=True, anchor='start')
logs = [('backend pods', ['one JSON line', 'per request']), ('Filebeat 8.17', ['DaemonSet, reads', '*_devforge_*.log']),
        ('Logstash 8.17', ['EC2 #4 :5044', '(VPC only)']), ('Outputs', ['daily .jsonl file', '+ stdout'])]
for i, (t, l) in enumerate(logs):
    s.box(20 + i * 295, 590, 270, 130, t, l, fill=G1 if i == 2 else '#fff', title_size=22, size=21)
    if i:
        s.arrow([(20 + i * 295 - 25, 655), (20 + i * 295, 655)])
s.text(20, 785, 'Jenkins stage 11 ships the Prometheus targets, Grafana dashboards and Logstash pipeline to EC2 #4.', 21, anchor='start')
s.save('fig18a-observability-flow')

# ---------------------------------------------------------------- 7. Git traceability
s = Svg(700)
flow = [('Commit', ['d71675c', 'Conventional', 'Commit msg']), ('git push', ['origin main']),
        ('GitHub', ['branch main', '(private repo)']), ('Jenkins', ['pollSCM ≤ 2 min', 'build #24']),
        ('GHCR', ['images tagged', ':d71675c']), ('K3s', ['rolling update', 'to :d71675c'])]
for i, (t, l) in enumerate(flow):
    x = 20 + i * 196
    s.box(x, 20, 176, 160, t, l, fill=G1 if i in (2, 4) else '#fff', title_size=22, size=20)
    if i:
        s.arrow([(x - 20, 100), (x, 100)])
s.text(20, 230, 'Commits per day (37 commits, Dec 14–19, 2026)', FT, bold=True, anchor='start')
days = [('Dec 14', 2), ('Dec 17', 13), ('Dec 18', 17), ('Dec 19', 5)]
for i, (d, n) in enumerate(days):
    y = 260 + i * 55
    s.text(20, y + 30, d, 21, anchor='start')
    s.add(f'<rect x="120" y="{y + 8}" width="{n * 26}" height="32" fill="{G2}" stroke="#000" stroke-width="2"/>')
    s.text(130 + n * 26, y + 32, str(n), 21, anchor='start')
s.text(620, 230, 'Commit types (Conventional Commits)', FT, bold=True, anchor='start')
types = [('fix', 16), ('feat', 9), ('chore', 2), ('test', 1), ('docs', 2), ('other*', 7)]
for i, (t, n) in enumerate(types):
    y = 255 + i * 48
    s.text(620, y + 30, t, 21, anchor='start')
    s.add(f'<rect x="720" y="{y + 8}" width="{n * 26}" height="32" fill="{G2}" stroke="#000" stroke-width="2"/>')
    s.text(730 + n * 26, y + 32, str(n), 21, anchor='start')
s.text(620, 580, '* 3 initial pushes, 2 Copilot commits, 2 merges', 20, anchor='start', italic=True)
s.text(20, 630, 'Every image tag is a commit SHA, so any running pod can be traced back to its exact commit', 21, anchor='start')
s.text(20, 662, 'and rolled back to a previous one.', 21, anchor='start')
s.save('fig03c-git-traceability')
