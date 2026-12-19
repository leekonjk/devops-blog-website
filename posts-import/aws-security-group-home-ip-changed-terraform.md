---
title: "Jenkins and Grafana on EC2 Stopped Loading? Check Your IP"
description: "EC2 servers up but Jenkins, Grafana and SSH time out? Your home IP changed and the security group blocks it. Update the allowed IP safely with Terraform."
pubDate: 2026-12-19
category: cloud-devops
tags: ["aws", "ec2", "terraform", "security-groups", "devops"]
heroImage: /images/posts/aws-security-group-home-ip-changed-terraform.png
hasAffiliateLinks: false
draft: false
---

My DevOps project runs on four EC2 instances created with Terraform: a K3s cluster, Jenkins with SonarQube, and an observability server with Prometheus and Grafana. One morning Jenkins (`:8080`), Grafana (`:3000`) and SSH all **timed out**. The AWS console said all four instances were running, with the same public IPs as the day before. Nothing had been deployed overnight.

![Diagram: Why everything timed out at once — Router restart or VPN, then Security group allows old IP, then Packets silently dropped, then Update the IP, terraform apply](/images/posts/aws-security-group-home-ip-changed-terraform-flow.svg)

## Root Cause: Your Public IP Changed, the Security Group Didn't

Admin ports should never be open to the whole internet, so the Terraform security groups only allow my own IP:

```hcl
# terraform.tfvars
admin_cidr_blocks = ["203.0.113.10/32"]
```

Home internet IPs aren't fixed. Restarting the router, switching between Wi-Fi and a phone hotspot, or turning a VPN on or off can all give you a new public IP. Mine had changed to a different address, so AWS silently dropped every packet to the admin ports.

A **timeout** rather than "connection refused" is the clue. Refused means you reached the server and nothing was listening. A timeout means something in between, here the security group, dropped the traffic.

## Step 1: Check Your Current IP

```bash
curl -s ifconfig.me; echo
```

If it doesn't match what's in `terraform.tfvars`, that's the problem.

## Step 2: Update the Allowed IP With Terraform

Change the variable rather than editing the security group in the AWS console. A console edit is overwritten, or flagged as drift, the next time Terraform runs.

```bash
cd ~/blog/devops/terraform
NEW_IP=$(curl -s ifconfig.me)
sed -i "s#admin_cidr_blocks *= *\[.*\]#admin_cidr_blocks    = [\"${NEW_IP}/32\"]#" terraform.tfvars
grep admin_cidr terraform.tfvars
terraform apply
```

**Read the plan before typing `yes`.** It should say something like:

```text
Plan: 0 to add, 3 to change, 0 to destroy.
```

Only the security groups should change, updated in place. If the plan wants to **destroy or replace** an instance, stop. Something else has drifted, and replacing an instance gives it a new IP and wipes what's on it.

About 10 seconds after the apply finishes, the ports open again. The instance IPs don't change, so your bookmarks and inventory stay valid.

## If Your IP Keeps Flipping Between Two Addresses

If `ifconfig.me` alternates between two addresses, for example home broadband and a phone hotspot, allow both:

```hcl
admin_cidr_blocks = ["203.0.113.10/32", "198.51.100.24/32"]
```

## If Your IP Matches and It Still Times Out

Then the firewall isn't the problem. Check the services themselves:

```bash
ssh -i ~/.ssh/devops-key.pem ubuntu@<jenkins-ip> "docker ps --format '{{.Names}}: {{.Status}}'"
```

A container showing `Exited`, or missing from the list, is the next thing to fix.

## Before a Demo

University or office Wi-Fi gives you a different public IP from home. Run `curl -s ifconfig.me` when you arrive, and if it's new, update the variable and `terraform apply` before you present. It takes about a minute. If CI on the same servers also breaks, see [fixing Selenium ECONNREFUSED in a Jenkins E2E stage](/blog/jenkins-selenium-grid-econnrefused/).

## FAQ

### Why does my EC2 instance time out instead of refusing the connection?

A timeout means the packets are dropped before reaching the server, usually by a security group or network ACL that doesn't allow your source IP. "Connection refused" means you reached the instance but nothing is listening on that port.

### Should I open admin ports to 0.0.0.0/0 to avoid this?

No. Jenkins, Grafana, Prometheus and SSH exposed to the whole internet get scanned and brute-forced within hours. Keep a `/32` allow-list and update it when your IP changes, or put the admin tools behind a VPN or AWS Systems Manager Session Manager.
