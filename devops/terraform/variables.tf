variable "aws_region" {
  description = "AWS region for the EC2 host"
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Resource prefix"
  type        = string
  default     = "devforge-blog"
}

variable "instance_type" {
  description = "EC2 instance size (t2.micro / t3.micro fits Free Tier 3-tier memory limits)"
  type        = string
  default     = "t3.micro"
}

variable "key_name" {
  description = "Existing AWS EC2 key pair name for SSH + Ansible"
  type        = string
  default     = ""
}

variable "ssh_cidr_blocks" {
  description = "CIDR allowed for SSH port 22 (replace with your public IP /32)"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}
