#!/bin/bash
set -eu

# Docker init reaps descendants. If any required service exits, restart the unit.
children=()
shutdown() {
  trap - TERM INT EXIT
  kill -TERM "${children[@]}" 2>/dev/null || true
  wait || true
}
trap shutdown EXIT
trap 'exit 0' TERM INT

start() {
  local uid=$1
  shift
  setpriv --reuid="$uid" --regid="$uid" --clear-groups --no-new-privs "$@" &
  children+=("$!")
}

cd /tmp
start 1000 env -i PATH="$PATH" clamd --foreground --config-file=/opt/heyum/clamd.conf
start 1000 env -i PATH="$PATH" freshclam --daemon --foreground --config-file=/opt/heyum/freshclam.conf
start 10002 env -i PATH="$PATH" HOME=/tmp mailpit
start 10001 env -i PATH="$PATH" HOME=/tmp RUSTFS_ADDRESS=0.0.0.0:9000 \
  RUSTFS_ACCESS_KEY="$S3_ACCESS_KEY_ID" RUSTFS_SECRET_KEY="$S3_SECRET_ACCESS_KEY" \
  RUSTFS_CONSOLE_ENABLE=false rustfs /data
start 10003 env -i PATH="$PATH" /opt/proxy/loader --library-path /opt/proxy \
  /opt/proxy/nginx -e stderr -c /opt/proxy/nginx.conf -g 'daemon off;'

cd /app
export HOSTNAME=127.0.0.1
start 1001 node server.js
start 1001 node --import tsx src/worker/index.ts
wait -n || true
echo 'A required Heyum process exited' >&2
exit 1
