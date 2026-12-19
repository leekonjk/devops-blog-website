---
title: "Idempotent Ansible kubectl Tasks: Create Secrets Only Once"
description: "Re-running our Ansible playbook regenerated Kubernetes secrets and showed every task as changed. Patterns that make kubectl shell tasks safe to run again."
pubDate: 2026-12-20
category: cloud-devops
tags: ["ansible", "kubernetes", "devops", "secrets"]
heroImage: /images/posts/ansible-idempotent-kubectl-tasks.png
hasAffiliateLinks: false
draft: false
---

My blog's cluster is set up by one Ansible playbook: install K3s, create the namespace, create secrets, apply manifests. Ansible's promise is that you can run a playbook again safely. With `shell: kubectl …` tasks that isn't automatic. A careless secret task **regenerates the database password** on every run, and the app then can't log in to a database created with the old one.

![Flow: check whether it exists, create only if missing, report changed only when something changed](/images/posts/ansible-idempotent-kubectl-tasks-flow.svg)

## Pattern 1: Create Only If Missing

```yaml
- name: Create blog-secrets once (never rotate on re-run)
  ansible.builtin.shell: |
    if kubectl -n devforge get secret blog-secrets >/dev/null 2>&1; then
      echo "exists"
    else
      kubectl -n devforge create secret generic blog-secrets \
        --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
        --from-literal=JWT_SECRET="$(openssl rand -hex 32)"
      echo "created"
    fi
  register: secret_result
  changed_when: "'created' in secret_result.stdout"
  no_log: true
```

`changed_when` makes the report honest: **changed** only when the secret was actually created. `no_log` keeps generated values out of the output.

## Pattern 2: Add One Key to an Existing Secret

When a new secret key appears later (we added an import token), patching must not touch the other keys:

```yaml
- name: Add POSTS_IMPORT_TOKEN to blog-secrets if missing
  ansible.builtin.shell: |
    if kubectl -n devforge get secret blog-secrets -o jsonpath='{.data.POSTS_IMPORT_TOKEN}' | grep -q .; then
      echo "present"
    else
      kubectl -n devforge patch secret blog-secrets --type merge \
        -p "{\"stringData\":{\"POSTS_IMPORT_TOKEN\":\"$(openssl rand -hex 32)\"}}"
      echo "added"
    fi
  register: import_token_result
  changed_when: "'added' in import_token_result.stdout"
  no_log: true
```

Pods read secrets at start, so restart the deployment only when the task reports a change.

## Pattern 3: Declarative Objects via Dry Run

For objects you want to **update**, such as a ConfigMap built from files, generate YAML and apply it:

```bash
kubectl -n devforge create configmap grafana-dash --from-file=dash.json \
  --dry-run=client -o yaml | kubectl apply -f -
```

`create` fails if the object exists; `create --dry-run=client -o yaml | apply` creates or updates it.

## Pattern 4: Read-Only Checks Never Change

Tasks that only check state (`kubectl get`, `k3s --version`) get `changed_when: false`. Then the recap's **changed** count means something: on a second run it should be close to zero.

Applying manifests from CI works differently; see [Jenkins deploys with kustomize and one rollout](/blog/jenkins-kustomize-image-tag-single-rollout/).

## FAQ

### Why does Ansible show my shell task as changed every time?

Ansible can't know what a shell command did, so it reports `changed` by default. Print a marker word and use `changed_when` to report a change only when one happened.

### How do I hide secrets in Ansible output?

Add `no_log: true` to tasks that handle secret values. Ansible then hides their arguments and results, even with `-v`.
