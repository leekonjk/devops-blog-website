---
title: "Terraform on AWS: One Security Group per EC2 Role"
description: "Our four-instance AWS setup uses one security group per role: CI, Kubernetes nodes, observability. Admin ports go to listed IPs, internal ports to the VPC."
pubDate: 2026-12-20
category: cloud-devops
tags: ["terraform", "aws", "ec2", "security"]
heroImage: /images/posts/terraform-ec2-security-groups-per-role.png
hasAffiliateLinks: false
draft: false
---

My blog runs on four EC2 instances built by Terraform: one for Jenkins and SonarQube, two K3s nodes, and one for Prometheus, Grafana and Logstash. The tempting shortcut is a single security group with every port the project uses. Then Jenkins is reachable on the K3s nodes' addresses, the Logstash input is open to the internet, and nobody can tell which rule exists for what.

![Flow: internet reaches only 80 and 443 on the nodes, admin IPs reach admin ports, the VPC reaches internal ports](/images/posts/terraform-ec2-security-groups-per-role-flow.svg)

## Three Groups, Three Audiences

Every rule answers *who needs this port?* There are three audiences: **the internet**, **the admins** (a short IP list), and **the VPC** (the other instances).

| Group | Port | From |
|---|---|---|
| `ci_security` | 22, 8080 (Jenkins), 9000 (SonarQube) | admin IPs |
| | 9100 (node exporter) | VPC |
| `k8s_nodes` | 80, 443 | internet |
| | 22, 6443 (Kubernetes API) | admin IPs (6443 from the VPC too) |
| | all ports | VPC, for node-to-node traffic |
| `observability` | 22, 3000 (Grafana), 9090 (Prometheus) | admin IPs |
| | 5000 (Logstash input) | VPC |

Only the web ports on the Kubernetes nodes face the internet.

## Keep the Admin List in One Place

```hcl
locals {
  # Fixed admin ranges plus the current IP a helper script detects
  admin_cidrs = distinct(concat(
    var.admin_cidr_blocks,
    var.admin_current_ip != "" ? ["${var.admin_current_ip}/32"] : []
  ))
}

resource "aws_security_group" "observability" {
  name   = "devforge-observability"
  vpc_id = aws_vpc.main.id

  ingress {
    description = "Grafana"
    from_port   = 3000
    to_port     = 3000
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "Logstash TCP input from the cluster"
    from_port   = 5000
    to_port     = 5000
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }
}
```

Every admin rule uses `local.admin_cidrs`. When your home IP changes, you update one variable and run one `terraform apply`, rather than hunting through rules. That exact situation is covered in [SSH timing out when your home IP changes](/blog/aws-security-group-home-ip-changed-terraform/).

### Write a Description on Every Rule

`description` shows up in the AWS console and in `terraform plan`. Six months later, "Logstash TCP input from the cluster" explains a rule that would otherwise look like a mistake.

## FAQ

### Should each EC2 instance have its own security group?

Group by role, not by instance. Instances doing the same job share a group, and different roles get different groups, so each port is open only where it's needed.

### Is it safe to open port 6443 for Kubernetes?

Only to admin IPs and the VPC. The Kubernetes API server should never be open to the whole internet, even with authentication enabled.
