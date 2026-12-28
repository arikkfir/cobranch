#!/usr/bin/env bash
# Job test-console: runs the local stack (dev/compose.yaml) from the images job images built, unpacked in /image-files,
# as processes of this container, and opens every page of the Console on it (web/console/tools/shots/check.js). Each
# process listens at the address its service's name has in the pod, and leaves its log in /stack-logs, which the job keeps.
set -euo pipefail
export STACK_PORT=8443 COBRANCH_GIT_DATA_DIR=/tmp/git
set -a
. dev/stack.env
set +a
# Last, since the images' own commands need their images' files.
export PATH="$PATH:/image-files/cobranch/usr/local/bin:/image-files/cobranch-console/usr/bin"

# Until the stack serves, why it doesn't is at the end of a log.
trap 'tail --lines=20 /stack-logs/*' ERR
cobranch migrate >/stack-logs/migrate 2>&1
for server in rest-server graphql-server auth-server git-server push-worker; do
  COBRANCH_HTTP_ADDR=$server:8080 cobranch "$server" >"/stack-logs/$server" 2>&1 &
done
# The Console's server as its image runs it, but for its address: it would take port 8080 of every one.
caddy adapt --config /image-files/cobranch-console/etc/caddy/Caddyfile | sed 's/":8080"/"console:8080"/' >/tmp/console.json
caddy run --config /tmp/console.json >/stack-logs/console 2>&1 &
caddy run --config dev/front.Caddyfile >/stack-logs/front 2>&1 &

for url in http://{rest-server,graphql-server,auth-server,git-server,push-worker}:8080/readyz "$COBRANCH_CONSOLE_URL/healthz"; do
  # The front's certificate is Caddy's own.
  curl --insecure --fail --silent --show-error --output /dev/null --retry 60 --retry-delay 1 --retry-all-errors "$url"
done
bash dev/seed.sh
trap - ERR
node web/console/tools/shots/check.js
