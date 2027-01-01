# Image cobranch-console: Caddy serving the Console's static files. Built from the repository's root:
#
#   docker build -t cobranch-console:v1.2.3 -f web/console/Dockerfile .
FROM docker.io/library/caddy:2.11.7-alpine@sha256:eb4d35b7452d1ab6171fbdbe8d9275b2301dad6dad92115d91e19fb9b24d510f AS caddy
# Caddy's binary carries the capability to bind low ports, and a pod that drops every capability can't run a binary
# that carries one. The Console listens on 8080 and needs none.
RUN setcap -r /usr/bin/caddy

# What the Console takes from npm, at the versions and checksums package-lock.json pins, with their licenses. The
# Console serves them with its own files, so an installation loads nothing from another host. Mermaid, which draws the
# diagrams of rendered Markdown (public/assets/lib/diagrams.js), comes as its built modules. MDX, React and DOMPurify,
# which render MDX pages and issues' MDX descriptions (public/assets/lib/mdx.js), come as modules that esbuild bundles
# from vendor/mdx, one copy of React for them all. They run in a worker, so they take their packages' worker builds.
FROM docker.io/library/node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS vendor
WORKDIR /build
COPY web/console/package.json web/console/package-lock.json ./
# One connection that npm's registry cuts short fails npm ci, so it has three tries.
RUN for delay in 5 15 0; do npm ci --ignore-scripts --no-audit --no-fund && exit 0; sleep "$delay"; done; exit 1
COPY web/console/vendor/ vendor/
RUN sh vendor/build.sh /vendor

FROM docker.io/library/alpine:3.24.3@sha256:be2656061b536c1883c4034790e21d0a09c5aaaf51968b89368a3c0371ea2c9a
LABEL org.opencontainers.image.source="https://github.com/arikkfir/cobranch" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
COPY LICENSE NOTICE /usr/share/doc/cobranch/
RUN apk add --no-cache ca-certificates mailcap
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY web/console/Caddyfile /etc/caddy/Caddyfile
COPY web/console/public/ /srv/
COPY --from=vendor /vendor/ /srv/assets/vendor/
# Caddy writes its instance ID and state here: a temporary directory, so the root filesystem can be read-only.
ENV XDG_CONFIG_HOME=/tmp/caddy/config XDG_DATA_HOME=/tmp/caddy/data
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/bin/caddy"]
CMD ["run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
