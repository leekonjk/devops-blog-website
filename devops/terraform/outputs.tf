output "public_ip" {
  description = "Public IPv4 of the DevForge EC2 instance"
  value       = aws_instance.blog_host.public_ip
}

output "blog_url" {
  description = "HTTP entrypoint URL"
  value       = "http://${aws_instance.blog_host.public_ip}"
}
