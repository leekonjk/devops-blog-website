#!/usr/bin/env bash
# Allow your current public IP through the admin firewall (SSH, Jenkins, SonarQube,
# Grafana, Prometheus, K3s API) after your home/mobile IP changes.
#
#   ./devops/scripts/allow-my-ip.sh          # detect IP, preview, ask, apply
#   ./devops/scripts/allow-my-ip.sh --yes    # no prompt
#
# Only the three security groups are touched (-target), never the EC2 instances.
set -euo pipefail

TF_DIR="$(cd "$(dirname "$0")/../terraform" && pwd)"
AUTO_VARS="$TF_DIR/admin-ip.auto.tfvars"   # git-ignored (*.tfvars)
TARGETS=(-target=aws_security_group.ci_security
         -target=aws_security_group.k8s_nodes
         -target=aws_security_group.observability)

IP="$(curl -fsS --max-time 10 https://checkip.amazonaws.com | tr -d '[:space:]')"
if ! [[ "$IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "Could not detect a valid public IPv4 (got: '$IP')." >&2
  exit 1
fi

CURRENT="$(sed -n 's/^admin_current_ip *= *"\(.*\)"/\1/p' "$AUTO_VARS" 2>/dev/null || true)"
echo "Your public IP : $IP"
echo "Last allowed IP: ${CURRENT:-none}"

printf 'admin_current_ip = "%s"\n' "$IP" > "$AUTO_VARS"

cd "$TF_DIR"
terraform plan -input=false "${TARGETS[@]}" -out=admin-ip.tfplan

if [[ "${1:-}" != "--yes" ]]; then
  read -r -p "Apply this firewall change? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] || { echo "Not applied."; rm -f admin-ip.tfplan; exit 0; }
fi

terraform apply -input=false admin-ip.tfplan
rm -f admin-ip.tfplan
echo "Done: $IP/32 can now reach the admin ports."
