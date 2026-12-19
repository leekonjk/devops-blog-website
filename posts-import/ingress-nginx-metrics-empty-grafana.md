---
title: "Empty ingress-nginx Request Metrics in Grafana? Two Flags"
description: "Grafana ingress-nginx request panels stayed empty under load. v1.12 ships with metrics off and drops hostless requests. Enable both with one safe patch."
pubDate: 2026-12-19
category: cloud-devops
tags: ["kubernetes", "ingress-nginx", "prometheus", "grafana", "k3s"]
heroImage: /images/posts/ingress-nginx-metrics-empty-grafana.png
hasAffiliateLinks: false
draft: false
---

Our K3s cluster runs the blog behind **ingress-nginx**, and a Grafana dashboard was meant to show requests per second, status codes and latency from the Ingress. During a load test with `hey -z 5m -c 200`, the pods' CPU went up, the HPA added replicas, and the request panels stayed completely empty. Prometheus had no `nginx_ingress_controller_requests` series at all.

It took two separate fixes, and the first one alone changed nothing.

![Diagram: Two flags before any metrics appeared — Grafana panels empty, then No host in the Ingress, then Metrics off entirely, then Add both flags](/images/posts/ingress-nginx-metrics-empty-grafana-flow.svg)

## Problem 1: Requests Without a Hostname Are Dropped

Our Ingress rule has no `host:`. Visitors, and the load test, reach the site by the server's bare IP. Since ingress-nginx 1.9, the controller **does not record metrics for requests to undefined hosts** by default. This protects Prometheus from unbounded label cardinality when bots send random `Host` headers. The side effect: if you serve traffic by IP, none of it is counted.

The flag that turns it back on:

```text
--metrics-per-undefined-host=true
```

We added it, redeployed, and the panels stayed empty.

## Problem 2: Metrics Are Off Entirely

The static `deploy.yaml` for **controller v1.12** that we installed starts the controller **without** `--enable-metrics=true`. With metrics off, there's nothing for `--metrics-per-undefined-host` to act on. The first flag only changes *which* requests are recorded, and nothing was being recorded at all.

You can check what the controller is running with:

```bash
kubectl -n ingress-nginx get deployment ingress-nginx-controller \
  -o jsonpath='{.spec.template.spec.containers[0].args}' | tr ',' '\n'
```

If `--enable-metrics=true` isn't in the list, the controller isn't exporting request metrics.

## The Fix: Add Both Flags, Idempotently

Our Ansible playbook and Jenkins deploy stage both run this. It only patches when a flag is missing, so running it on every deploy is safe and doesn't trigger needless rollouts:

```bash
NS=ingress-nginx
DEP=ingress-nginx-controller
kubectl -n $NS rollout status deployment/$DEP --timeout=180s

for FLAG in --enable-metrics=true --metrics-per-undefined-host=true; do
  NAME=${FLAG%%=*}
  if ! kubectl -n $NS get deployment $DEP \
       -o jsonpath='{.spec.template.spec.containers[0].args}' | grep -q -- "$NAME"; then
    kubectl -n $NS patch deployment $DEP --type=json \
      -p="[{\"op\":\"add\",\"path\":\"/spec/template/spec/containers/0/args/-\",\"value\":\"$FLAG\"}]"
  fi
done
```

The JSON patch appends to the container's `args` list rather than replacing it, so the manifest's other flags stay untouched.

### Make Sure Prometheus Scrapes Port 10254

The controller exposes metrics on port **10254** at `/metrics`. Check that your Prometheus job targets that port on the controller pods, then look for the series:

```promql
sum(rate(nginx_ingress_controller_requests[1m])) by (status)
```

After both flags were in, the next load test filled the request, status-code and latency panels.

## Why Fixing One Flag Wasn't Enough

The lesson is to check a precondition before tuning behaviour. `--metrics-per-undefined-host` is a filter on metrics collection, and a filter on something switched off does nothing. When a metric is missing completely, as opposed to lower than expected, first confirm the exporter is on and being scraped. For scaling on this traffic, see [tuning a Kubernetes HPA to scale up fast](/blog/kubernetes-hpa-fast-scale-up-tuning/).

## FAQ

### Why does ingress-nginx show no metrics for requests by IP address?

Since v1.9, ingress-nginx skips metrics for requests whose host doesn't match an Ingress host rule. If your Ingress has no `host:` and clients use the IP, add `--metrics-per-undefined-host=true`, and make sure `--enable-metrics=true` is also set.

### Is --metrics-per-undefined-host safe in production?

It can raise Prometheus cardinality if bots send many random `Host` headers, since each host becomes a label value. For a single-site cluster reached by IP it's fine. On public multi-tenant clusters, prefer adding real host rules.
