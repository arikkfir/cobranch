#!/usr/bin/env bash
# Adds organization Orchard to the local stack (dev/compose.yaml) and pushes the demo history of acme/website to it, as
# the chart's seed Job does.
set -euo pipefail
cobranch seed
rest=http://rest-server:8080 auth=http://auth-server:8080 gitserver=http://git-server:8080
cookie="$(curl -fsS -o /dev/null -D - "$auth/sign-in?user=owner" | tr -d '\r' \
  | sed -n 's/^Set-Cookie: \(__[A-Za-z-]*cobranch-session=[^;]*\);.*/\1/p')"
[ -n "$cookie" ] || { echo "The Auth server signed no demo owner in" >&2; exit 1; }
# shellcheck source-path=SCRIPTDIR source=../chart/cobranch/files/push-website.sh
. "$(dirname "$0")/../chart/cobranch/files/push-website.sh"
