---
title: "Kubernetes HPA Too Slow to Scale? Tune behavior and Requests"
description: "Our HPA reacted after traffic had already hit. A 50% CPU target, scale-up policies and smaller memory requests let 2 to 16 pods keep up on 2 nodes."
pubDate: 2026-12-19
category: cloud-devops
tags: ["kubernetes", "hpa", "autoscaling", "k3s", "load-testing"]
heroImage: /images/posts/kubernetes-hpa-fast-scale-up-tuning.png
hasAffiliateLinks: false
draft: false
---

Our blog frontend runs on a two-node K3s cluster with a HorizontalPodAutoscaler. Under a 200-connection load test, CPU on the existing pods climbed well past target before new pods appeared. When they did, they arrived a few at a time. We wanted average CPU to stay around 50–60% of the request, not spike and then catch up.

Three settings fixed it: a lower target, an explicit `behavior` block, and a smaller memory request so the extra pods could actually be scheduled.

![Diagram: Making the HPA react in time — Metrics are 15-30 s old, then Lower CPU target, then behavior: fast scale-up, then Smaller memory requests](/images/posts/kubernetes-hpa-fast-scale-up-tuning-flow.svg)

## Why the Default HPA Feels Slow

- **Metrics lag.** The HPA acts on metrics-server data that's 15–30 seconds old. By the time it sees 60% CPU, real CPU is higher.
- **Conservative scale-up.** Without a `behavior` block, the HPA limits how fast it can add pods each period.
- **Scheduling limits.** A pod the HPA wants but no node can fit sits in `Pending` and serves nothing.

## The HPA We Ended Up With

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: blog-frontend-hpa
  namespace: devforge
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: blog-frontend
  minReplicas: 2
  maxReplicas: 16
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 50
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 0
      selectPolicy: Max
      policies:
        - type: Percent
          value: 100        # can double the pod count...
          periodSeconds: 15
        - type: Pods
          value: 4          # ...or add 4 pods, whichever is more, every 15s
          periodSeconds: 15
    scaleDown:
      stabilizationWindowSeconds: 60
      selectPolicy: Max
      policies:
        - type: Percent
          value: 50
          periodSeconds: 30
```

### Target 50%, Not 60%

We wanted to hold CPU *at or below* about 60%. Because the HPA always reacts late, setting the target to 60% means real usage overshoots it. A 50% target leaves headroom for the lag.

### Scale Up Immediately, Scale Down Patiently

- `stabilizationWindowSeconds: 0` on scale-up means no waiting for the recommendation to settle.
- Two policies with `selectPolicy: Max`: every 15 seconds the HPA may **double** the pods or add **4**, whichever is more. At 2 pods, +4 wins (2 → 6). At 6 pods, doubling wins (6 → 12). It gets from minimum to maximum in about 45 seconds.
- Scale-down waits **60 seconds** and removes at most half the pods per 30 seconds, so pods aren't removed in the gap between two bursts of traffic.

## The Hidden Limit: Memory Requests

Raising `maxReplicas` to 16 does nothing if 16 pods don't fit on your nodes. The scheduler places pods by their **requests**, not their real usage. Our frontend requested `192Mi` of memory per pod while actually using about **35Mi**. On two small nodes, that request stopped the cluster well short of 16 replicas. The extra pods sat in `Pending`.

```yaml
resources:
  requests:
    cpu: 100m
    memory: 96Mi     # was 192Mi; pods use ~35Mi
```

Halving the request, still nearly 3× real usage, let all 16 fit across the two nodes. Measure real usage under load with `kubectl top pods` before you change requests.

### CPU Requests Change What 50% Means

`averageUtilization` is a percentage of the pod's **CPU request**. Lower the CPU request and the same load shows as a higher percentage, so the HPA scales earlier. Set the request to what one pod really needs at a comfortable load, then tune the target.

## Watching It Work

```bash
kubectl get hpa -n devforge -w
```

If the `TARGETS` column shows `<unknown>/50%`, metrics-server isn't reporting and the HPA can't scale at all. Fix that first. To see request rates next to the replica count in Grafana, you may also need to [enable ingress-nginx request metrics](/blog/ingress-nginx-metrics-empty-grafana/).

## FAQ

### How do I make a Kubernetes HPA scale up faster?

Add a `behavior.scaleUp` block with `stabilizationWindowSeconds: 0` and policies that allow a large step every 15 seconds, such as 100% or 4 pods with `selectPolicy: Max`. Set the utilization target below the level you actually want, because metrics lag behind real load.

### Why are my HPA pods stuck in Pending?

The nodes don't have enough unrequested CPU or memory for another pod. The scheduler uses resource **requests**, not actual usage. Lower over-sized requests to match measured usage, add nodes, or lower `maxReplicas`.
