#!/usr/bin/env bash
# Installed on EC2 #4 as the *forced command* of Jenkins' monitoring deploy key
# (authorized_keys: restrict,command="/usr/local/bin/devforge-monitoring-sync").
# Whatever Jenkins sends, this is the only program that key can run.
#
# Input (stdin): a tar of devops/monitoring with exactly
#   prometheus.cluster.yml  alert-rules.yml  prometheus.yml  logstash.conf  grafana-provisioning/
# It validates the bundle, applies it to /opt/devforge-observability and restarts only
# what changed. An identical bundle (same sha256) is a no-op.
set -euo pipefail

DIR=/opt/devforge-observability
ALLOWED="prometheus.cluster.yml alert-rules.yml prometheus.yml logstash.conf grafana-provisioning"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

head -c 20000000 > "$WORK/bundle.tar"   # 20 MB cap
NEW_HASH="$(sha256sum "$WORK/bundle.tar" | cut -d' ' -f1)"
if [ "$(sudo cat "$DIR/.monitoring-hash" 2>/dev/null || true)" = "$NEW_HASH" ]; then
  echo "Monitoring config unchanged (sha256 ${NEW_HASH:0:12}); nothing to do."
  exit 0
fi

mkdir "$WORK/new"
tar -C "$WORK/new" --no-same-owner --no-same-permissions -xf "$WORK/bundle.tar"

# Accept only the expected top-level entries, and no symlinks anywhere
for p in $ALLOWED; do
  [ -e "$WORK/new/$p" ] || { echo "Bundle is missing $p" >&2; exit 1; }
done
for entry in "$WORK"/new/* "$WORK"/new/.[!.]*; do
  [ -e "$entry" ] || continue
  case " $ALLOWED " in *" $(basename "$entry") "*) ;; *) echo "Unexpected file in bundle: $(basename "$entry")" >&2; exit 1 ;; esac
done
if [ -n "$(find "$WORK/new" -type l)" ]; then echo "Symlinks are not allowed in the bundle" >&2; exit 1; fi

# Validate before touching anything live
echo "Validating Grafana dashboards and datasources..."
find "$WORK/new/grafana-provisioning" -name '*.json' -print0 | xargs -0 -r -n1 python3 -m json.tool >/dev/null
find "$WORK/new/grafana-provisioning" \( -name '*.yml' -o -name '*.yaml' \) -print0 \
  | xargs -0 -r -n1 python3 -c 'import sys,yaml; yaml.safe_load(open(sys.argv[1]))'
echo "Validating Prometheus config and alert rules with promtool..."
sudo docker run --rm --entrypoint promtool \
  -v "$WORK/new/prometheus.cluster.yml:/etc/prometheus/prometheus.yml:ro" \
  -v "$WORK/new/alert-rules.yml:/etc/prometheus/alert-rules.yml:ro" \
  -v "$DIR/targets:/etc/prometheus/targets:ro" \
  -v "$DIR/metrics-token:/etc/prometheus/metrics-token:ro" \
  -v "$DIR/k8s-token:/etc/prometheus/k8s-token:ro" \
  prom/prometheus:v3.2.1 check config /etc/prometheus/prometheus.yml

# Work out what changed, then apply
changed() { ! sudo cmp -s "$WORK/new/$1" "$DIR/$1"; }
RESTART=""
{ changed prometheus.cluster.yml || changed alert-rules.yml; } && RESTART="$RESTART obs-prometheus"
changed logstash.conf && RESTART="$RESTART obs-logstash"
sudo diff -rq "$WORK/new/grafana-provisioning" "$DIR/grafana-provisioning" >/dev/null 2>&1 || RESTART="$RESTART obs-grafana"

sudo cp "$WORK/new/prometheus.cluster.yml" "$WORK/new/alert-rules.yml" "$WORK/new/prometheus.yml" "$WORK/new/logstash.conf" "$DIR/"
sudo cp -rT "$WORK/new/grafana-provisioning" "$DIR/grafana-provisioning"

if [ -n "$RESTART" ]; then
  echo "Restarting:$RESTART"
  # shellcheck disable=SC2086
  sudo docker restart $RESTART >/dev/null
fi

# Wait until Prometheus and Grafana answer again
for i in $(seq 1 30); do
  if curl -sf http://localhost:9090/-/ready >/dev/null && curl -sf http://localhost:3000/api/health >/dev/null; then
    echo "$NEW_HASH" | sudo tee "$DIR/.monitoring-hash" >/dev/null
    echo "Monitoring config deployed (sha256 ${NEW_HASH:0:12}); Prometheus and Grafana are healthy."
    exit 0
  fi
  sleep 2
done
echo "Prometheus or Grafana did not become healthy within 60s" >&2
exit 1
