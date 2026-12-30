# Image cobranch-opencode: OpenCode, the program that works an agent's task in its pod, at the one version Cobranch
# drives, with the policy that allows it Cobranch's model provider alone. A task's pod copies /opencode beside the
# cobranch binary, so an agent's image needs none of it. Built from the repository's root:
#
#   docker build -t cobranch-opencode:v1.2.3 -f opencode/Dockerfile .
FROM docker.io/library/alpine:3.24.3@sha256:be2656061b536c1883c4034790e21d0a09c5aaaf51968b89368a3c0371ea2c9a AS builds
# OpenCode's builds as its maker publishes them to npm, MIT licensed, at the version and checksums fetch.sh pins: one
# for glibc and one for musl, since an agent's image has either.
COPY opencode/fetch.sh /build/
RUN sh /build/fetch.sh glibc /opencode/opencode-glibc && sh /build/fetch.sh musl /opencode/opencode-musl
COPY opencode/OPENCODE-LICENSE /opencode/LICENSE
COPY opencode/policy.json /opencode/policy/opencode.json

FROM docker.io/library/alpine:3.24.3@sha256:be2656061b536c1883c4034790e21d0a09c5aaaf51968b89368a3c0371ea2c9a
LABEL org.opencontainers.image.source="https://github.com/arikkfir/cobranch" \
      org.opencontainers.image.licenses="MIT AND AGPL-3.0-only"
COPY LICENSE NOTICE /usr/share/doc/cobranch/
COPY --from=builds /opencode/ /opencode/
# Not root: a task's pod runs as this user and refuses root.
USER 65532:65532
