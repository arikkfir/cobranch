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
# The Console's server as its image runs it, but for its address, since it would take port 8080 of every one, and for its
# modules and stylesheets, which the browser keeps between pages without asking for them again.
sed '/handle \/assets\//,/file_server/s/no-cache/max-age=3600/' /image-files/cobranch-console/etc/caddy/Caddyfile >/tmp/Caddyfile
if [[ $(</tmp/Caddyfile) == "$(</image-files/cobranch-console/etc/caddy/Caddyfile)" ]]; then
  echo "The browser would load the Console's files again for every page, which takes minutes: ci/test-console.sh finds no" \
    "no-cache in the /assets/ handler of web/console/Caddyfile. Make its sed match the handler as it is now." >&2
  exit 1
fi
caddy adapt --config /tmp/Caddyfile --adapter caddyfile | sed 's/":8080"/"console:8080"/' >/tmp/console.json
caddy run --config /tmp/console.json >/stack-logs/console 2>&1 &
caddy run --config dev/front.Caddyfile >/stack-logs/front 2>&1 &

for url in http://{rest-server,graphql-server,auth-server,git-server,push-worker}:8080/readyz "$COBRANCH_CONSOLE_URL/healthz"; do
  # The front's certificate is Caddy's own.
  curl --insecure --fail --silent --show-error --output /dev/null --retry 60 --retry-delay 1 --retry-all-errors "$url"
done
bash dev/seed.sh
trap - ERR
node web/console/tools/shots/check.js
