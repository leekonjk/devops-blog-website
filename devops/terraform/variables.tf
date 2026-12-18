variable "aws_region" {
  description = "AWS region for the 4-node DevOps cluster"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Resource name prefix"
  type        = string
  default     = "devforge-blog"
}

variable "vpc_cidr" {
  description = "Isolated VPC CIDR"
  type        = string
  default     = "10.20.0.0/16" # must NOT overlap K3s pod CIDR 10.42.0.0/16 or service CIDR 10.43.0.0/16
}

variable "public_subnet_cidr" {
  description = "Public subnet CIDR"
  type        = string
  default     = "10.20.1.0/24"
}

variable "key_name" {
  description = "AWS EC2 key pair name for SSH & Ansible"
  type        = string
  default     = ""
}

variable "ansible_ssh_key_path" {
  description = "Local SSH private key path written into generated Ansible inventory.ini"
  type        = string
  default     = "~/.ssh/id_ed25519"
}

variable "admin_cidr_blocks" {
  description = "CIDRs allowed for SSH/Jenkins/SonarQube/Grafana (restrict to YOUR_IP/32 in production)"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "admin_current_ip" {
  description = "Your current public IPv4, added to admin_cidr_blocks as /32. Set automatically by devops/scripts/allow-my-ip.sh (admin-ip.auto.tfvars)."
  type        = string
  default     = ""

  validation {
    condition     = var.admin_current_ip == "" || can(cidrhost("${var.admin_current_ip}/32", 0))
    error_message = "admin_current_ip must be a plain IPv4 address such as 203.0.113.7."
  }
}

variable "ci_instance_type" {
  description = "EC2 #1 (Jenkins + SonarQube + Docker + Trivy + Selenium needs ~4GB RAM)"
  type        = string
  default     = "t3.medium"
}

variable "k8s_master_type" {
  description = "EC2 #2 (K3s Master + NGINX Ingress Load Balancer)"
  type        = string
  default     = "t3.small"
}

variable "k8s_worker_type" {
  description = "EC2 #3 (K3s Worker Pod replica node)"
  type        = string
  default     = "t3.small"
}

variable "observability_type" {
  description = "EC2 #4 (Prometheus + Grafana + Logstash + optional Datadog)"
  type        = string
  default     = "t3.small"
}
