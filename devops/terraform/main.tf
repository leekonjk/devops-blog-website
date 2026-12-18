terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

data "aws_availability_zones" "available" {
  state = "available"
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

# --- Isolated Project VPC ---

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name    = "${var.project_name}-vpc"
    Project = var.project_name
    Managed = "terraform"
  }
}

resource "aws_internet_gateway" "gw" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name    = "${var.project_name}-igw"
    Project = var.project_name
  }
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = var.public_subnet_cidr
  availability_zone       = data.aws_availability_zones.available.names[0]
  map_public_ip_on_launch = true

  tags = {
    Name    = "${var.project_name}-public-subnet"
    Project = var.project_name
  }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.gw.id
  }

  tags = {
    Name    = "${var.project_name}-public-rt"
    Project = var.project_name
  }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

# --- Role-Based Security Groups ---

resource "aws_security_group" "ci_security" {
  name_prefix = "${var.project_name}-ci-sg-"
  description = "EC2 #1: Jenkins, SonarQube, Docker, Trivy, Selenium"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "SSH from admin"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "Jenkins UI & GitHub Webhook"
    from_port   = 8080
    to_port     = 8080
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "SonarQube Web UI"
    from_port   = 9000
    to_port     = 9000
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "node-exporter metrics for Prometheus on EC2 #4 (VPC only)"
    from_port   = 9100
    to_port     = 9100
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name    = "${var.project_name}-ci-sg"
    Project = var.project_name
  }
}

resource "aws_security_group" "k8s_nodes" {
  name_prefix = "${var.project_name}-k8s-sg-"
  description = "EC2 #2 & #3: K3s Master + Worker + NGINX Ingress Load Balancer"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "SSH from admin"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "Public HTTP to K8s Ingress Load Balancer"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "Public HTTPS to K8s Ingress Load Balancer"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "K8s API server from admin & Jenkins CI node"
    from_port   = 6443
    to_port     = 6443
    protocol    = "tcp"
    cidr_blocks = concat(local.admin_cidrs, [var.vpc_cidr])
  }

  ingress {
    description = "All intra-cluster & VPC monitoring traffic between K3s nodes / Prometheus"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = [var.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name    = "${var.project_name}-k8s-sg"
    Project = var.project_name
  }
}

resource "aws_security_group" "observability" {
  name_prefix = "${var.project_name}-obs-sg-"
  description = "EC2 #4: Prometheus, Grafana, Logstash, Datadog"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "SSH from admin"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "SSH from Jenkins (EC2 #1) for automated monitoring config deploys"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  ingress {
    description = "Grafana UI"
    from_port   = 3000
    to_port     = 3000
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "Prometheus UI"
    from_port   = 9090
    to_port     = 9090
    protocol    = "tcp"
    cidr_blocks = local.admin_cidrs
  }

  ingress {
    description = "Logstash Beats (5044) & TCP JSON (5000) from cluster/CI VPC"
    from_port   = 5000
    to_port     = 5044
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name    = "${var.project_name}-obs-sg"
    Project = var.project_name
  }
}

# --- 4-Server Fleet (Uniform Map) ---

locals {
  # Static admin CIDRs from terraform.tfvars plus the IP that allow-my-ip.sh detected.
  admin_cidrs = distinct(concat(
    var.admin_cidr_blocks,
    var.admin_current_ip != "" ? ["${var.admin_current_ip}/32"] : []
  ))

  nodes = {
    ci_server = {
      name          = "${var.project_name}-01-ci-security"
      role          = "ci_server"
      instance_type = var.ci_instance_type
      volume_gb     = 40 # Jenkins + SonarQube Community + Selenium images need room; ES stops writing at 90% disk
      sg_id         = aws_security_group.ci_security.id
    }
    k8s_master = {
      name          = "${var.project_name}-02-k8s-master"
      role          = "k8s_master"
      instance_type = var.k8s_master_type
      volume_gb     = 16
      sg_id         = aws_security_group.k8s_nodes.id
    }
    k8s_worker = {
      name          = "${var.project_name}-03-k8s-worker"
      role          = "k8s_worker"
      instance_type = var.k8s_worker_type
      volume_gb     = 16
      sg_id         = aws_security_group.k8s_nodes.id
    }
    observability = {
      name          = "${var.project_name}-04-monitoring-logs"
      role          = "observability"
      instance_type = var.observability_type
      volume_gb     = 20
      sg_id         = aws_security_group.observability.id
    }
  }
}

resource "aws_instance" "fleet" {
  for_each = local.nodes

  ami                         = data.aws_ami.ubuntu.id
  instance_type               = each.value.instance_type
  key_name                    = var.key_name != "" ? var.key_name : null
  subnet_id                   = aws_subnet.public.id
  vpc_security_group_ids      = [each.value.sg_id]
  associate_public_ip_address = true

  root_block_device {
    volume_size = each.value.volume_gb
    volume_type = "gp3"
    encrypted   = true
  }

  metadata_options {
    http_tokens = "required" # Enforce IMDSv2
  }

  user_data = <<-EOF
    #!/usr/bin/env bash
    set -euo pipefail
    hostnamectl set-hostname "${each.value.name}"
    apt-get update -y
    apt-get install -y python3 ca-certificates curl git
  EOF

  tags = {
    Name    = each.value.name
    Role    = each.value.role
    Project = var.project_name
    Managed = "terraform"
  }

  # data.aws_ami.ubuntu always resolves to the newest Ubuntu image. Without this,
  # every new Ubuntu release would make `terraform apply` destroy and recreate all
  # four servers (wiping Jenkins, SonarQube, K3s and monitoring). Rebuild a server
  # deliberately with: terraform apply -replace='aws_instance.fleet["ci_server"]'
  lifecycle {
    ignore_changes = [ami, user_data]
  }
}

# --- Auto-Generate Ansible Inventory & Private Scrape Targets ---

resource "local_file" "ansible_inventory" {
  filename        = "${path.module}/../ansible/inventory.ini"
  file_permission = "0644"
  content = <<-EOT
    [ci_server]
    ci-node ansible_host=${aws_instance.fleet["ci_server"].public_ip} private_ip=${aws_instance.fleet["ci_server"].private_ip}

    [k8s_master]
    k8s-master ansible_host=${aws_instance.fleet["k8s_master"].public_ip} private_ip=${aws_instance.fleet["k8s_master"].private_ip}

    [k8s_worker]
    k8s-worker-1 ansible_host=${aws_instance.fleet["k8s_worker"].public_ip} private_ip=${aws_instance.fleet["k8s_worker"].private_ip}

    [observability]
    obs-node ansible_host=${aws_instance.fleet["observability"].public_ip} private_ip=${aws_instance.fleet["observability"].private_ip}

    [k8s_cluster:children]
    k8s_master
    k8s_worker

    [all:vars]
    ansible_user=ubuntu
    ansible_ssh_private_key_file=${var.ansible_ssh_key_path}
    ansible_python_interpreter=/usr/bin/python3
    vpc_cidr=${var.vpc_cidr}
  EOT
}
