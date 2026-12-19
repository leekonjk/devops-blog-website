"""AWS-style diagrams for the report (Figure 2 system architecture, Figure 3 network).

Follows the AWS Architecture Icons conventions: nested groups (AWS Cloud > Region > VPC >
Availability Zone > public subnet > security group) in the AWS group colours, an orange
EC2 resource icon per server and a purple Internet Gateway icon. The icons are simplified
drawings in that style, not the official icon files. Arial, text >= 19 px on a 1200 px
canvas (printed 6.25 in wide). Render to PNG with headless Edge at 2x."""
import html
import os

OUT = os.path.dirname(os.path.abspath(__file__))
W = 1200

# AWS Architecture Icons palette
SQUID = '#232F3E'      # AWS Cloud group, text
TEAL = '#00A4A6'       # Region, Availability Zone
PURPLE = '#8C4FFF'     # VPC, networking icons
GREEN = '#7AA116'      # public subnet
GREEN_BG = '#F2F6E8'
RED = '#DD344C'        # security group
ORANGE = '#ED7100'     # compute (EC2)
GREY = '#545B64'
LINE = '#232F3E'


class Svg:
    def __init__(self, h):
        self.h = h
        self.p = []

    def add(self, s):
        self.p.append(s)

    def text(self, x, y, t, size=20, bold=False, anchor='start', fill=SQUID, italic=False):
        b = ' font-weight="bold"' if bold else ''
        i = ' font-style="italic"' if italic else ''
        self.add(f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" fill="{fill}"{b}{i}>{html.escape(t)}</text>')

    def rect(self, x, y, w, h, stroke, fill='none', dash=None, sw=2, rx=0):
        d = f' stroke-dasharray="{dash}"' if dash else ''
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')

    # ---- group boxes: icon tab in the top-left corner, label next to it (AWS convention)
    def group(self, x, y, w, h, kind, label, fill='none'):
        stroke, dash, icon_bg = {
            'cloud': (SQUID, None, SQUID), 'region': (TEAL, '8 5', TEAL), 'vpc': (PURPLE, None, PURPLE),
            'az': (TEAL, '8 5', None), 'subnet': (GREEN, None, GREEN), 'sg': (RED, '8 5', None),
        }[kind]
        self.rect(x, y, w, h, stroke, fill, dash)
        if icon_bg:
            self.rect(x, y, 34, 34, icon_bg, icon_bg, sw=0)
            self.group_glyph(x, y, kind)
            self.text(x + 44, y + 24, label, 20, bold=True, fill=stroke if kind != 'cloud' else SQUID)
        else:
            self.text(x + 12, y + 26, label, 20, bold=kind == 'sg', fill=stroke)

    def group_glyph(self, x, y, kind):
        c = '#fff'
        if kind == 'cloud':        # small cloud
            self.add(f'<path d="M{x+9},{y+23} a5,5 0 0 1 1,-10 a7,7 0 0 1 13,-1 a5,5 0 0 1 2,11 z" fill="none" stroke="{c}" stroke-width="2"/>')
        elif kind == 'region':     # flag
            self.add(f'<path d="M{x+11},{y+27} V{y+7} M{x+11},{y+8} H{x+25} L{x+21},{y+13} L{x+25},{y+18} H{x+11}" fill="none" stroke="{c}" stroke-width="2"/>')
        elif kind == 'vpc':        # cloud with a box
            self.add(f'<path d="M{x+8},{y+24} a5,5 0 0 1 1,-10 a7,7 0 0 1 14,-1 a5,5 0 0 1 3,11 z" fill="none" stroke="{c}" stroke-width="2"/>')
            self.rect(x + 13, y + 16, 9, 6, c, sw=1.5)
        elif kind == 'subnet':     # padlock
            self.rect(x + 10, y + 16, 14, 11, c, sw=2, rx=1)
            self.add(f'<path d="M{x+13},{y+16} v-4 a4,4 0 0 1 8,0 v4" fill="none" stroke="{c}" stroke-width="2"/>')

    # ---- resource icons (64 px unless stated)
    def ec2(self, x, y, s=60):
        self.rect(x, y, s, s, ORANGE, ORANGE, sw=0, rx=4)
        m, k = x + s * 0.27, s * 0.46          # processor die
        self.rect(m, y + s * 0.27, k, k, '#fff', sw=2.5)
        self.rect(m + k * 0.28, y + s * 0.27 + k * 0.28, k * 0.44, k * 0.44, '#fff', '#fff', sw=0)
        for i in range(3):                     # pins on all four sides
            o = s * 0.27 + k * (0.2 + 0.3 * i)
            self.add(f'<path d="M{x+o},{y+s*0.14} V{y+s*0.27} M{x+o},{y+s*0.73} V{y+s*0.86} '
                     f'M{x+s*0.14},{y+o} H{x+s*0.27} M{x+s*0.73},{y+o} H{x+s*0.86}" stroke="#fff" stroke-width="2.5"/>')

    def igw(self, cx, cy, s=58):
        x, y = cx - s / 2, cy - s / 2
        self.rect(x, y, s, s, PURPLE, PURPLE, sw=0, rx=4)
        self.add(f'<circle cx="{cx}" cy="{cy}" r="{s*0.3}" fill="none" stroke="#fff" stroke-width="2.5"/>')
        self.add(f'<path d="M{cx-s*0.15},{cy+s*0.1} L{cx},{cy-s*0.12} L{cx+s*0.15},{cy+s*0.1} M{cx},{cy-s*0.12} V{cy+s*0.2}" '
                 f'fill="none" stroke="#fff" stroke-width="2.5"/>')

    def users(self, cx, y):
        for dx, sc in ((-14, 0.85), (14, 0.85), (0, 1)):
            r = 11 * sc
            self.add(f'<circle cx="{cx+dx}" cy="{y+16*sc+(1-sc)*8}" r="{r}" fill="#fff" stroke="{SQUID}" stroke-width="2.5"/>')
            self.add(f'<path d="M{cx+dx-20*sc},{y+56} a{20*sc},{18*sc} 0 0 1 {40*sc},0 z" fill="#fff" stroke="{SQUID}" stroke-width="2.5"/>')

    def laptop(self, cx, y):
        self.rect(cx - 28, y + 6, 56, 36, SQUID, '#fff', sw=2.5, rx=3)
        self.add(f'<path d="M{cx-17},{y+20} l6,5 l-6,5 M{cx-4},{y+31} h12" fill="none" stroke="{SQUID}" stroke-width="2.5"/>')
        self.add(f'<path d="M{cx-38},{y+50} h76 l-6,-6 h-64 z" fill="{SQUID}"/>')

    def git(self, cx, y):                      # code repository / registry (third party)
        self.rect(cx - 28, y + 2, 56, 56, SQUID, SQUID, sw=0, rx=4)
        a, b, c = (cx - 8, y + 16), (cx - 8, y + 44), (cx + 10, y + 24)
        self.add(f'<path d="M{a[0]},{a[1]} V{b[1]} M{c[0]},{c[1]} q0,12 -18,16" fill="none" stroke="#fff" stroke-width="2.5"/>')
        for px, py in (a, b, c):
            self.add(f'<circle cx="{px}" cy="{py}" r="4.5" fill="{SQUID}" stroke="#fff" stroke-width="2.5"/>')

    # ---- an EC2 "card": icon, name, size, then details
    def instance(self, x, y, w, h, title, size, lines):
        self.rect(x, y, w, h, '#C8CDD3', '#fff', sw=1.5, rx=4)
        self.ec2(x + 14, y + 14)
        self.text(x + 88, y + 40, title, 21, bold=True)
        self.text(x + 88, y + 66, size, 19, fill=GREY)
        for i, t in enumerate(lines):
            self.text(x + 16, y + 106 + i * 27, t, 19)

    def arrow(self, pts, both=False, dash=False):
        d = 'M' + ' L'.join(f'{x},{y}' for x, y in pts)
        da = ' stroke-dasharray="8 6"' if dash else ''
        ms = ' marker-start="url(#ah)"' if both else ''
        self.add(f'<path d="{d}" fill="none" stroke="{LINE}" stroke-width="2.5"{da}{ms} marker-end="url(#ah)"/>')

    def num(self, x, y, n):
        self.add(f'<circle cx="{x}" cy="{y}" r="16" fill="{ORANGE}" stroke="#fff" stroke-width="2"/>')
        self.text(x, y + 7, str(n), 19, bold=True, anchor='middle', fill='#fff')

    def save(self, name):
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{self.h}" viewBox="0 0 {W} {self.h}" '
               'font-family="Arial, Helvetica, sans-serif">'
               '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" '
               f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{LINE}"/></marker></defs>'
               f'<rect width="{W}" height="{self.h}" fill="#fff"/>' + ''.join(self.p) + '</svg>')
        with open(os.path.join(OUT, name + '.svg'), 'w', encoding='utf-8') as f:
            f.write(svg)
        print(name, self.h)


def outside_actor(s, cx, kind, title, sub):
    {'laptop': s.laptop, 'users': s.users, 'git': s.git}[kind](cx, 14)
    s.text(cx, 100, title, 21, bold=True, anchor='middle')
    s.text(cx, 126, sub, 19, anchor='middle', fill=GREY)


# =========================================================== Figure 2: system architecture
s = Svg(1290)
outside_actor(s, 185, 'laptop', 'Admin workstation', 'WSL · Terraform · Ansible')
outside_actor(s, 600, 'git', 'GitHub', 'repository · GHCR images')
outside_actor(s, 1015, 'users', 'Internet users', 'web browsers')

s.group(20, 190, 1160, 880, 'cloud', 'AWS Cloud')
s.group(40, 240, 1120, 810, 'region', 'Region: us-east-1')
s.group(60, 290, 1080, 740, 'vpc', 'VPC 10.20.0.0/16')
s.group(80, 345, 1040, 665, 'az', 'Availability Zone us-east-1a')
s.group(100, 390, 1000, 600, 'subnet', 'Public subnet 10.20.1.0/24', fill=GREEN_BG)
s.igw(1015, 290)
s.text(976, 278, 'Internet gateway', 19, anchor='end', fill=PURPLE)

s.group(120, 440, 450, 245, 'sg', 'Security group: ci_security')
s.instance(140, 480, 410, 190, 'EC2 #1 · CI & Security', 'm7i-flex.large · 40 GiB gp3',
           ['Jenkins 2.580 · SonarQube 26.12', 'Trivy 0.77 · Selenium · Docker 29', 'ports 8080, 9000 (admin IP only)'])
s.group(630, 440, 450, 245, 'sg', 'Security group: observability')
s.instance(650, 480, 410, 190, 'EC2 #4 · Observability', 't3.small · 20 GiB gp3',
           ['Prometheus 3.2 · Grafana 11.5', 'Logstash 8.17 (:5044, VPC only)', 'ports 3000, 9090 (admin IP only)'])
s.group(120, 730, 960, 245, 'sg', 'Security group: k8s_nodes  ·  K3s v1.37 cluster')
s.instance(140, 770, 410, 190, 'EC2 #3 · K3s worker', 't3.small · 16 GiB gp3',
           ['K3s agent · frontend pods', 'PostgreSQL 16 (StatefulSet, 5 GiB)', 'Filebeat (DaemonSet)'])
s.instance(650, 770, 410, 190, 'EC2 #2 · K3s master', 't3.small · 16 GiB gp3',
           ['K3s server · NGINX Ingress :80', 'frontend pods (HPA 2–16)', 'backend pod · Filebeat'])
s.arrow([(550, 865), (650, 865)], both=True, dash=True)
s.text(600, 852, 'join', 19, anchor='middle', fill=GREY)

s.arrow([(305, 62), (510, 62)]); s.num(407, 40, 1)                                   # git push
s.arrow([(470, 140), (470, 480)]); s.num(442, 215, 2)                                # Jenkins polls / clones
s.arrow([(520, 480), (520, 140)]); s.num(548, 215, 3)                                # push images
s.arrow([(345, 670), (345, 707), (855, 707), (855, 770)]); s.num(600, 707, 4)        # kubectl apply
s.arrow([(1015, 140), (1015, 261)])                                                  # users -> IGW
s.arrow([(1015, 319), (1015, 410), (1092, 410), (1092, 865), (1060, 865)]); s.num(1092, 600, 5)
s.arrow([(990, 670), (990, 770)], both=True); s.num(1022, 707, 6)                    # logs + metrics
s.arrow([(550, 575), (650, 575)]); s.num(600, 548, 7)                                # monitoring config
s.arrow([(185, 140), (185, 190)]); s.num(150, 165, 8)                                # terraform / ansible

legend = ['1  git push', '2  Jenkins polls GitHub every 2 min and clones the commit',
          '3  push SHA-tagged images to GHCR', '4  kubectl apply via K3s API :6443 (rolling update)',
          '5  HTTP :80 through the IGW to NGINX Ingress', '6  logs to Logstash :5044; Prometheus scrapes',
          '7  ship monitoring config over a restricted SSH key', '8  terraform apply (AWS API), ansible-playbook (SSH)']
for i, t in enumerate(legend):
    s.num(38 + (i % 2) * 585, 1105 + (i // 2) * 46, t.split()[0])
    s.text(64 + (i % 2) * 585, 1112 + (i // 2) * 46, t.split('  ', 1)[1], 20)
s.save('fig02-architecture')

# =========================================================== Figure 3: network and security groups
s = Svg(950)
outside_actor(s, 600, 'users', 'Internet', 'visitors and the admin')
s.group(20, 160, 1160, 705, 'cloud', 'AWS Cloud')
s.group(40, 210, 1120, 635, 'region', 'Region: us-east-1')
s.group(60, 260, 1080, 565, 'vpc', 'VPC 10.20.0.0/16')
s.igw(600, 260)
s.arrow([(600, 140), (600, 229)], both=True)
s.text(640, 252, 'Internet gateway', 19, fill=PURPLE)
s.text(640, 300, 'Route table: 0.0.0.0/0 → internet gateway', 19, fill=GREY)
s.group(80, 320, 1040, 485, 'az', 'Availability Zone us-east-1a')
s.group(100, 365, 1000, 420, 'subnet', 'Public subnet 10.20.1.0/24', fill=GREEN_BG)
s.arrow([(600, 291), (600, 365)])
cols = [
    ('ci_security', ['EC2 #1 CI & Security'],
     ['22 SSH ← admin IP', '8080 Jenkins ← admin IP', '9000 SonarQube ← admin IP', '9100 node-exp. ← VPC']),
    ('k8s_nodes', ['EC2 #2 K3s master', 'EC2 #3 K3s worker'],
     ['80, 443 ← 0.0.0.0/0', '22 SSH ← admin IP', '6443 K3s API ← admin, VPC', 'all ports ← VPC']),
    ('observability', ['EC2 #4 Observability'],
     ['22 SSH ← admin IP, VPC', '3000 Grafana ← admin IP', '9090 Prometheus ← admin', '5000–5044 Logstash ← VPC']),
]
for i, (sg, insts, rules) in enumerate(cols):
    x = 120 + i * 325
    s.group(x, 410, 310, 355, 'sg', 'SG: ' + sg)
    for j, name in enumerate(insts):
        s.ec2(x + 18, 448 + j * 66, 52)
        s.text(x + 82, 482 + j * 66, name, 19, bold=True)
    y0 = 448 + len(insts) * 66 + 22
    s.text(x + 18, y0, 'Inbound rules', 19, bold=True, fill=RED)
    for j, r in enumerate(rules):
        s.text(x + 18, y0 + 34 + j * 32, r, 19)
s.text(40, 900, 'Outbound: all traffic allowed. "admin IP" = the fixed list in terraform.tfvars plus the current IP', 19)
s.text(40, 928, 'written by devops/scripts/allow-my-ip.sh (admin-ip.auto.tfvars, not in Git).', 19)
s.save('fig04a-aws-network')

# =========================================================== DevOps lifecycle (infinity loop)
import math
DEV, OPS = '#2F6FD0', ORANGE
s = Svg(600)
CX, CY, A, SY = 600, 300, 330, 1.45
P = math.pi


def lem(t):
    d = 1 + math.sin(t) ** 2
    return CX + A * math.cos(t) / d, CY + SY * A * math.sin(t) * math.cos(t) / d


def loop(t0, t1, colour):
    pts = 'M' + ' L'.join('%.1f,%.1f' % lem(t0 + (t1 - t0) * i / 160) for i in range(161))
    s.add(f'<path d="{pts}" fill="none" stroke="{colour}" stroke-width="30" stroke-linecap="round" opacity="0.16"/>')
    s.add(f'<path d="{pts}" fill="none" stroke="{colour}" stroke-width="3" stroke-linecap="round"/>')


def head(t, colour):                   # arrowhead pointing along the direction of travel
    (x0, y0), (x1, y1) = lem(t - 0.01), lem(t + 0.01)
    a = math.degrees(math.atan2(y1 - y0, x1 - x0))
    x, y = lem(t)
    s.add(f'<path d="M-11,-10 L11,0 L-11,10 z" fill="{colour}" transform="translate({x:.1f},{y:.1f}) rotate({a:.1f})"/>')


loop(0.5 * P, 1.5 * P, DEV)
loop(1.5 * P, 2.5 * P, OPS)
head(1.0 * P, DEV)
head(2.0 * P, OPS)
s.text(CX - 0.6 * A, CY + 12, 'DEV', 34, bold=True, anchor='middle', fill=DEV)
s.text(CX + 0.6 * A, CY + 12, 'OPS', 34, bold=True, anchor='middle', fill=OPS)

# (t, phase, tools, colour, where the tool text goes)
phases = [
    (0.68, 'Plan', ['feature branches', 'PR descriptions'], DEV, 'up'),
    (0.95, 'Code', ['Git · GitHub PRs', 'Conventional', 'Commits'], DEV, 'left'),
    (1.07, 'Build', ['Jenkins · Docker', 'npm', '11-stage pipeline'], DEV, 'left'),
    (1.32, 'Test', ['110 unit/API tests', 'Selenium · SonarQube · Trivy'], DEV, 'down'),
    (1.68, 'Release', ['GHCR images', 'tagged by commit SHA'], OPS, 'up'),
    (1.93, 'Deploy', ['kubectl rolling', 'update', 'Terraform · Ansible'], OPS, 'right'),
    (2.07, 'Operate', ['K3s · HPA 2–16', 'NGINX Ingress', 'NetworkPolicy'], OPS, 'right'),
    (2.32, 'Monitor', ['Prometheus · Grafana', 'Logstash · alert rules'], OPS, 'down'),
]
for t, name, tools, col, where in phases:
    x, y = lem(t * P)
    w = 22 + 13 * len(name)
    s.rect(x - w / 2, y - 19, w, 38, col, col, sw=0, rx=19)
    s.text(x, y + 7, name, 20, bold=True, anchor='middle', fill='#fff')
    n = len(tools)
    if where in ('up', 'down'):      # inner phases: text leans away from the crossing
        anc = 'end' if x < CX else 'start'
        xs = [x + (w / 2 if x < CX else -w / 2)] * n
        ys = ([y - 62 - 26 * (n - 1 - i) for i in range(n)] if where == 'up'
              else [y + 80 + 26 * i for i in range(n)])
    else:
        dx = -(w / 2 + 22) if where == 'left' else (w / 2 + 22)
        xs = [x + dx] * n
        ys = [y + 7 - 13 * (n - 1) + 26 * i for i in range(n)]
        anc = 'end' if where == 'left' else 'start'
    for xx, yy, line in zip(xs, ys, tools):
        s.text(xx, yy, line, 19, anchor=anc, fill=SQUID)
s.save('fig05a-devops-lifecycle')
