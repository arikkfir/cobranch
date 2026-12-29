#!/bin/sh
# Fails when api/openapi.yaml breaks a client of main's, naming each break: /v1 only grows, and a change that breaks a
# client ships as a new version beside it (docs/cobranch/designs/architecture.mdx). It compares with the commit the
# branch left main at, so what main gained since isn't missing from a branch that is behind.
set -eu
# A repository of its own, as the checkout is shallow and other steps read it.
export GIT_DIR=/tmp/history.git GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.extraHeader \
  GIT_CONFIG_VALUE_0="Authorization: Bearer ${COBRANCH_TOKEN}"
git init --quiet --bare
git fetch --quiet --no-tags "$COBRANCH_GIT_URL" "$COBRANCH_SHA" main:refs/heads/main
base=$(git merge-base "$COBRANCH_SHA" main)
# A value added to an answer's enum breaks nobody: a client of /v1 passes over a value it doesn't know.
echo "response-property-enum-value-added info" >/tmp/severity-levels
echo "api/openapi.yaml, compared with commit $base of main:"
oasdiff breaking --fail-on ERR --severity-levels /tmp/severity-levels "$base:api/openapi.yaml" api/openapi.yaml
