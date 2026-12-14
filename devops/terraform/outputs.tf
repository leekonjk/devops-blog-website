output "cluster_ips" {
  description = "Public and private IPv4 addresses of all 4 EC2 nodes"
  value = {
    for k, inst in aws_instance.fleet : k => {
      public_ip  = inst.public_ip
      private_ip = inst.private_ip
    }
  }
}

output "service_urls" {
  description = "Primary DevOps endpoints after running Ansible playbook"
  value = {
    blog_load_balancer = "http://${aws_instance.fleet["k8s_master"].public_ip}"
    jenkins_ui         = "http://${aws_instance.fleet["ci_server"].public_ip}:8080"
    sonarqube_ui       = "http://${aws_instance.fleet["ci_server"].public_ip}:9000"
    grafana_ui         = "http://${aws_instance.fleet["observability"].public_ip}:3000"
    prometheus_ui      = "http://${aws_instance.fleet["observability"].public_ip}:9090"
  }
}
