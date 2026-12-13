#!/usr/bin/env bash
# Root-owned host files. Only immutable image identity comes from SSM.
set -euo pipefail
digest=${1:?image digest}
sha=${2:?source SHA}
valid() { [[ $1 =~ ^sha256:[0-9a-f]{64}$ && $2 =~ ^[0-9a-f]{40}$ ]]; }
valid "$digest" "$sha"
cd "${ERP_DEPLOY_DIR:-/etc/mb-erp}"
if [[ -e hold ]]; then
  echo 'ERP deployment blocked: operator hold' >&2
  exit 1
fi
set -a
source limits.env
set +a
export ERP_CPUS=0.3 ERP_MEMORY=256m ERP_WORKER_CPUS=0.1 ERP_WORKER_MEMORY=128m
export ERP_PORT=4101 ERP_IMAGE="$ERP_REPOSITORY@$digest" ERP_SHA="$sha"
exec 9>release.lock
flock -w 120 9
# Check the dedicated metadata block before starting any ERP container.
nft -f metadata.nft
mkdir -p control
compose=(docker compose -f compose.yml -p mb-erp)
base=http://127.0.0.1:$ERP_PORT
public=https://erp.mightyblessing.com/api/health
previous='' old_digest=''
ids=()
route=()
if [[ -s current ]]; then
  read -r old_digest previous < current
  valid "$old_digest" "$previous"
else
  if [[ -n ${ERP_ALB_DNS:-} ]]; then
    [[ $ERP_ALB_DNS =~ ^[A-Za-z0-9-]+\.ap-northeast-2\.elb\.amazonaws\.com$ ]]
    # Keep the ERP hostname for certificate validation, SNI and the HTTP Host.
    route=(--connect-to "erp.mightyblessing.com:443:$ERP_ALB_DNS:443")
  else
    route=(--resolve erp.mightyblessing.com:443:127.0.0.1)
  fi
fi
check_image() {
  [[ $(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$1") == "$2" ]]
}
health() {
  curl -fsS --max-time 2 "$@" | jq -e --arg sha "$ERP_SHA" '.release==$sha' >/dev/null
}
start() {
  "${compose[@]}" up -d --no-deps web || return 1
  local ready=false
  for i in {1..15}; do
    if curl -fsS --max-time 2 "$base/api/health" | jq -e --arg sha "$ERP_SHA" '.release==$sha and .paused' >/dev/null; then ready=true; break; fi
    sleep 1
  done
  [[ $ready == true ]] || return 1
  for path in / /old/ /erp-client.js /old/jspdf.umd.min.js; do
    curl --fail --silent --max-time 3 -o /dev/null "$base$path" || return 1
  done
  "${compose[@]}" up -d --wait --wait-timeout 30 --no-deps worker || return 1
  health "${route[@]+"${route[@]}"}" "$public" || return 1
}
stop_erp() {
  "${compose[@]}" stop -t 30 worker web || return 1
  local live
  live=$("${compose[@]}" ps -q) || return 1
  [[ -z $live ]]
}
resume() {
  if [[ ! -e bootstrap ]]; then
    rm -f control/paused
    local opened=false
    for i in {1..5}; do
      if curl -fsS --max-time 2 "$base/api/health" | jq -e --arg sha "$ERP_SHA" '.release==$sha and .paused==false' >/dev/null; then opened=true; break; fi
      sleep 1
    done
    [[ $opened == true ]] || { echo 'Verify live ERP state before retry' >&2; return 1; }
  fi
  rm -f switching
}
recover() {
  trap - EXIT INT TERM
  echo 'ERP cutover failed; checking recovery' >&2
  if ! stop_erp || [[ -z $previous ]] || ! python3 capacity.py restore; then
    echo 'ERP remains paused; operator recovery required' >&2
    exit 1
  fi
  export ERP_IMAGE="$ERP_REPOSITORY@$old_digest" ERP_SHA="$previous"
  check_image "$ERP_IMAGE" "$previous"
  start
  resume
  echo "Restored $previous" >&2
  exit 1
}
if [[ -e switching ]]; then recover; fi
if [[ -n $previous ]]; then
  check_image "$ERP_REPOSITORY@$old_digest" "$previous"
  for service in web worker; do
    id=$("${compose[@]}" ps -q "$service")
    [[ $id =~ ^[0-9a-f]{64}$ ]]
    [[ $(docker inspect --format '{{.Config.Image}}' "$id") == "$ERP_REPOSITORY@$old_digest" ]]
    ids+=("$id")
  done
  [[ ! -e control/paused && ! -e bootstrap ]]
else
  live=$("${compose[@]}" ps -q)
  [[ -z $live ]]
fi
python3 capacity.py before "${ids[@]+"${ids[@]}"}"
# Do not replace a shared Docker login or retain the registry token.
registry_config=$(mktemp -d)
trap 'rm -rf -- "$registry_config"' EXIT
aws ecr get-login-password --region "$AWS_REGION" | docker --config "$registry_config" login --username AWS --password-stdin "${ERP_REPOSITORY%%/*}"
docker --config "$registry_config" pull "$ERP_IMAGE"
rm -rf -- "$registry_config"
trap - EXIT
check_image "$ERP_IMAGE" "$sha"
python3 capacity.py after "${ids[@]+"${ids[@]}"}"
if [[ -z $previous ]]; then touch bootstrap; fi
trap 'if [[ ! -e bootstrap ]]; then rm -f control/paused; fi' EXIT
trap 'exit 1' INT TERM
touch control/paused
if [[ -n $previous ]]; then
  drained=false
  deadline=$((SECONDS + 30))
  while ((SECONDS < deadline)); do
    if curl -fsS --max-time 2 "$base/api/health" | jq -e --arg sha "$previous" '.release==$sha and .paused and .pending==0' >/dev/null &&
       docker exec "${ids[1]}" test ! -e /tmp/erp-worker-busy; then drained=true; break; fi
    sleep 1
  done
  [[ $drained == true ]] || { echo "ERP drain timeout" >&2; exit 1; }
fi
touch switching
trap recover EXIT
stop_erp
python3 capacity.py start
"${compose[@]}" run --rm --no-deps migrate
python3 capacity.py start
start
printf '%s %s\n' "$digest" "$sha" > current.next
mv current.next current
trap - EXIT
resume
printf '%s %s\n' "$sha" "$digest" >> releases.log
