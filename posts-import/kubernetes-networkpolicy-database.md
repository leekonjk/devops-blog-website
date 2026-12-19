---
title: "Kubernetes NetworkPolicy: Only the Backend Reaches Postgres"
description: "In a 3-tier K3s app, any pod could open a connection to Postgres. A single NetworkPolicy now lets only backend pods reach port 5432. Here's how to test it."
pubDate: 2026-12-20
category: cloud-devops
tags: ["kubernetes", "k3s", "security", "postgres"]
heroImage: /images/posts/kubernetes-networkpolicy-database.png
hasAffiliateLinks: false
draft: false
---

My blog runs as three tiers on K3s: an Astro frontend, a Node.js backend and PostgreSQL. By default Kubernetes networking is **flat**: every pod can connect to every other pod. So the frontend, which faces the internet, could open a connection straight to the database. If the frontend were ever compromised, the attacker would be one hop from the data.

![Flow: frontend and other pods are blocked, only pods labelled blog-backend reach Postgres on 5432](/images/posts/kubernetes-networkpolicy-database-flow.svg)

## The Policy

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: db-allow-backend-only
  namespace: devforge
spec:
  podSelector:
    matchLabels:
      app: blog-database
  policyTypes: ["Ingress"]
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: blog-backend
      ports:
        - protocol: TCP
          port: 5432
```

How to read it:

- `podSelector` picks the pods this policy **protects**: the database.
- Once any policy selects a pod for `Ingress`, everything not explicitly allowed is **denied**.
- The single rule allows TCP 5432 from pods labelled `app: blog-backend` in the same namespace. Nothing else gets in.

## It Only Works If Your CNI Enforces It

A NetworkPolicy is just an object until a network plugin enforces it. K3s ships an embedded policy controller, so this works out of the box. On clusters whose CNI has no policy support, the object is accepted and **silently ignored**. Always test.

## Test It

From a frontend pod, the connection should time out:

```bash
kubectl -n devforge exec deploy/blog-frontend -- \
  node -e "require('net').connect(5432,'blog-database').on('connect',()=>console.log('OPEN')).on('error',e=>console.log(e.code)).setTimeout(3000,function(){console.log('BLOCKED');this.destroy()})"
```

From a backend pod, the same command should print `OPEN`. If the frontend prints `OPEN` too, the policy isn't enforced.

## Labels Are Now Security

The rule trusts a **label**. Anyone who can create a pod labelled `app: blog-backend` in that namespace gets database access, so limit who can deploy there. Keep the Postgres Service `ClusterIP` so it's never exposed outside the cluster.

The same "only trusted hops" idea applies to client IPs; see [rate limits bypassed via X-Forwarded-For](/blog/x-forwarded-for-rate-limit-bypass/).

## FAQ

### Do Kubernetes NetworkPolicies work on K3s?

Yes. K3s includes an embedded network policy controller that enforces them with the default Flannel setup. Test with a connection from a pod that should be blocked.

### Does a NetworkPolicy block traffic from outside the namespace?

Yes, if the rule's `from` only lists a `podSelector`: that matches pods in the policy's own namespace. Add a `namespaceSelector` to allow other namespaces explicitly.
