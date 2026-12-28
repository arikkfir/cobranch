#!/bin/sh
# Writes what the Console serves from npm under assets/vendor/ into directory $1, an absolute path, from the packages
# npm installed: Mermaid's built modules, and MDX, React and DOMPurify bundled, with their licenses. The Console's image
# (Dockerfile) and the local stack (dev/stack.sh) run it.
set -eu
cd "$(dirname "$0")/.."
metafile="$(mktemp)"
mkdir -p "$1/mermaid/chunks/mermaid.esm.min"
cp node_modules/mermaid/dist/mermaid.esm.min.mjs node_modules/mermaid/LICENSE node_modules/mermaid/THIRD_PARTY_NOTICES "$1/mermaid/"
cp node_modules/mermaid/dist/chunks/mermaid.esm.min/*.mjs "$1/mermaid/chunks/mermaid.esm.min/"
node_modules/.bin/esbuild vendor/mdx/*.js --bundle --splitting --format=esm --minify --legal-comments=none \
  --conditions=worker --define:process.env.NODE_ENV='"production"' --metafile="$metafile" --outdir="$1/mdx"
node vendor/licenses.js "$metafile" "$1/mdx/LICENSES.txt"
rm "$metafile"
