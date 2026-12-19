---
title: "Jenkins Deploys to Kubernetes: One Image Tag, One Rollout"
description: "kubectl apply followed by set image restarted our pods twice per deploy. Rendering the manifests with kustomize and swapping the tag first makes it one."
pubDate: 2026-12-20
category: cloud-devops
tags: ["jenkins", "kubernetes", "kustomize", "ci-cd"]
heroImage: /images/posts/jenkins-kustomize-image-tag-single-rollout.png
hasAffiliateLinks: false
draft: false
---

My blog's Jenkins pipeline builds images tagged with the build number, pushes them to GHCR and deploys to K3s. The first version of the deploy stage did two things: `kubectl apply -k` with the manifests (which say `:latest`), then `kubectl set image` to the new tag. Every deploy triggered **two rollouts**: one to `latest`, then one to the real tag. That's twice the pod churn, and for a moment the cluster ran whatever `latest` happened to be.

![Flow: render manifests with kustomize, replace the image tag, apply once, wait for one rollout](/images/posts/jenkins-kustomize-image-tag-single-rollout-flow.svg)

## The Fix: Change the Tag Before Applying

Render the manifests, replace the tag in the rendered YAML, and apply once:

```bash
TAG="build-${BUILD_NUMBER}"
kubectl kustomize devops/k8s \
  | sed -e "s#ghcr.io/OWNER/blog-backend:latest#ghcr.io/OWNER/blog-backend:${TAG}#" \
        -e "s#ghcr.io/OWNER/blog-frontend:latest#ghcr.io/OWNER/blog-frontend:${TAG}#" \
  | kubectl apply -f -

kubectl -n devforge rollout status deploy/blog-backend --timeout=180s
kubectl -n devforge rollout status deploy/blog-frontend --timeout=180s
```

Now the Deployment's pod template changes exactly once, so Kubernetes does exactly one rolling update per deploy.

### Why Not `kustomize edit set image`?

That's the cleaner tool: `kustomize edit set image blog-backend=…:${TAG}` rewrites `kustomization.yaml`. It needs the `kustomize` binary on the agent and changes a tracked file in the workspace. `sed` on the rendered output needs nothing beyond `kubectl` and leaves the repo untouched. Make the `sed` pattern match the full image name, so it can't hit anything else.

## Fail the Build if the Rollout Fails

`rollout status` with a timeout makes Jenkins wait for the new pods to become ready and **fail the stage** if they don't. Without it the pipeline goes green the moment the API server accepts the YAML, even if every new pod crash-loops.

## Never Deploy `latest`

Immutable tags (`build-42`) tell you exactly what's running and make rollback simple: apply the previous tag, or `kubectl rollout undo`. With `latest`, two nodes can pull different images under the same name.

Secrets used by these pods are created by Ansible; see [idempotent Ansible kubectl tasks](/blog/ansible-idempotent-kubectl-tasks/).

## FAQ

### Why did my Kubernetes deployment roll out twice?

Two changes to the pod template: usually `kubectl apply` with one image followed by `kubectl set image` with another. Set the final image before applying, so there's one change.

### How do I make Jenkins wait for a Kubernetes deploy to finish?

Run `kubectl rollout status deployment/<name> --timeout=…` after applying. It exits non-zero if the rollout doesn't complete, which fails the stage.
