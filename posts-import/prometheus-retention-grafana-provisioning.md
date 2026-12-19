---
title: "Prometheus Retention and Grafana Provisioning in Docker"
description: "A monitoring box can lose dashboards on rebuild and slowly fill its disk. We capped Prometheus at 30 days and 5 GB and provisioned Grafana from files."
pubDate: 2026-12-20
category: cloud-devops
tags: ["prometheus", "grafana", "monitoring", "docker"]
heroImage: /images/posts/prometheus-retention-grafana-provisioning.png
hasAffiliateLinks: false
draft: false
---

My blog has a separate EC2 instance for observability: Prometheus, Grafana and Logstash in Docker Compose. A setup like this has two quiet failure modes. Dashboards built by clicking in Grafana **vanish** whenever the container is recreated without a volume. And Prometheus's disk usage only goes up unless you tell it when to delete old data.

![Flow: Prometheus keeps 30 days or 5 GB, Grafana loads datasources and dashboards from files on start](/images/posts/prometheus-retention-grafana-provisioning-flow.svg)

## Cap Prometheus Storage Two Ways

```yaml
prometheus:
  image: prom/prometheus
  command:
    - --config.file=/etc/prometheus/prometheus.yml
    - --storage.tsdb.retention.time=30d
    - --storage.tsdb.retention.size=5GB
  volumes:
    - prometheus_data:/prometheus
```

Prometheus deletes old blocks when **either** limit is hit. The time limit says how much history you want. The size limit is the safety net that stops a disk-full outage when a new exporter suddenly adds thousands of series. Set the size limit below the volume size, since the write-ahead log needs room too.

## Provision Grafana From Files

Grafana reads YAML from `/etc/grafana/provisioning` on start. A datasource file:

```yaml
# grafana-provisioning/datasources/prometheus.yml
apiVersion: 1
datasources:
  - name: Prometheus
    type: prometheus
    url: http://prometheus:9090
    isDefault: true
```

And a dashboard provider that loads every JSON file in a folder:

```yaml
# grafana-provisioning/dashboards/provider.yml
apiVersion: 1
providers:
  - name: devforge
    folder: DevForge
    type: file
    options:
      path: /etc/grafana/provisioning/dashboards
```

Mount the folder read-only into the container. Now the overview dashboard lives in git as `devforge-overview.json`, and a fresh Grafana comes up with it already there.

### Editing a Provisioned Dashboard

Change it in the UI, then use **Share → Export → Save to file** and commit the JSON over the old one. Edits made only in the UI are lost on the next rebuild, which is the point: git is the source of truth.

## Keep Grafana Private

Grafana (3000) and Prometheus (9090) are only reachable from the admin IP list in the security group; see [Terraform security groups per role](/blog/terraform-ec2-security-groups-per-role/).

## FAQ

### What is the default Prometheus retention?

15 days, with no size limit. Set `--storage.tsdb.retention.time` and `--storage.tsdb.retention.size` explicitly; Prometheus deletes data when either is exceeded.

### Why do my Grafana dashboards disappear after restarting Docker?

Grafana stores UI-created dashboards in its database inside the container. Without a volume for `/var/lib/grafana`, or file provisioning, they're gone when the container is recreated.
