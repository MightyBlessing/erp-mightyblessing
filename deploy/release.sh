#!/usr/bin/env bash
# Installed with the compose file by the host administrator, owned by root.
set -euo pipefail
digest=${1:?image digest}
sha=${2:?source SHA}
[[ $digest =~ ^sha256:[0-9a-f]{64}$ && $sha =~ ^[0-9a-f]{40}$ ]]
cd "${ERP_DEPLOY_DIR:-/etc/mb-erp}"
set -a
source limits.env
set +a
exec 9>release.lock
flock -w 120 9
export ERP_IMAGE="$ERP_REPOSITORY@$digest" ERP_SHA="$sha"
free_mb=$(df -Pm "${ERP_DOCKER_ROOT:-/var/lib/docker}" | awk 'NR==2{print $4}')
if [[ ! $free_mb =~ ^[0-9]+$ ]] || ((free_mb < ERP_MIN_FREE_MB)); then echo "Insufficient Docker disk space" >&2; exit 1; fi
aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "${ERP_REPOSITORY%%/*}"
docker pull "$ERP_IMAGE"
running_sha=$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$ERP_IMAGE")
[[ $running_sha == "$sha" ]]
previous=none
if [[ -e upstream.conf ]]; then
  case "$(cat upstream.conf)" in
    "server 127.0.0.1:$ERP_BLUE_PORT;") previous=blue ;;
    "server 127.0.0.1:$ERP_GREEN_PORT;") previous=green ;;
    "server 127.0.0.1:1 down;") previous=none ;;
    *) echo 'Unknown ERP upstream' >&2; exit 1 ;;
  esac
fi
next=blue
export ERP_PORT="$ERP_BLUE_PORT"
if [[ $previous == blue ]]; then next=green; export ERP_PORT="$ERP_GREEN_PORT"; fi
compose=(docker compose -f compose.yml -p "mb-erp-$next")
"${compose[@]}" run --rm --no-deps migrate
"${compose[@]}" up -d --no-deps web
ready=false
for i in {1..30}; do
  if curl -fsS --max-time 2 "http://127.0.0.1:$ERP_PORT/api/health" | jq -e --arg sha "$sha" '.release==$sha' >/dev/null; then ready=true; break; fi
  sleep 2
done
if [[ $ready != true ]]; then "${compose[@]}" stop web; exit 1; fi
if [[ -e upstream.conf ]]; then cp upstream.conf upstream.previous; else printf '%s\n' 'server 127.0.0.1:1 down;' > upstream.previous; fi
rollback() {
  cp upstream.previous upstream.next && mv upstream.next upstream.conf
  if nginx -t && systemctl reload nginx; then
    "${compose[@]}" stop worker web
  else
    echo 'ERP proxy rollback requires operator attention' >&2
  fi
}
printf 'server 127.0.0.1:%s;\n' "$ERP_PORT" > upstream.next
mv upstream.next upstream.conf
if ! nginx -t || ! systemctl reload nginx; then rollback; exit 1; fi
# During bootstrap DNS may still point at the old service. Verify the
# local TLS virtual host with the real certificate and host name.
route=()
if [[ $previous == none ]]; then
  route=(--resolve erp.mightyblessing.com:443:127.0.0.1)
fi
public_ready=false
for i in {1..10}; do
  if curl -fsS --max-time 4 ${route[@]+"${route[@]}"} https://erp.mightyblessing.com/api/health | jq -e --arg sha "$sha" '.release==$sha' >/dev/null; then public_ready=true; break; fi
  sleep 1
done
if [[ $public_ready != true ]]; then rollback; exit 1; fi
if ! "${compose[@]}" up -d --wait --wait-timeout 60 --no-deps worker; then rollback; exit 1; fi
if [[ $previous != none ]]; then docker compose -f compose.yml -p "mb-erp-$previous" stop worker web; fi
printf '%s %s\n' "$sha" "$digest" >> releases.log
