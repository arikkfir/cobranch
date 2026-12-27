#!/bin/sh
# Fetches one of OpenCode's builds from npm, at the version and checksum pinned here, and keeps its binary. The
# version is the one internal/adapters/opencode names: change both together, with each build's checksum, the SHA-512
# npm's registry gives for its archive, in hex. Check the builds' size against the memory limit of the container that
# copies them into a task's pod (openCodeCopyResources in internal/adapters/jobcluster), which must stay above it.
#
#   fetch.sh <glibc or musl, the C library the build needs> <the binary's file>
set -eu
version=2.6.7
case "$(uname -m)-$1" in
x86_64-glibc)
  package=cli-linux-x64
  sha512=e297e99b4aa662eac53d625edf47affe1c3a053b9bd2681d2e4060aae913b10c703a1fc3205d1eac9b01d2649b4fa5523094bc8bf6721e530e41502f49f6ef44
  ;;
x86_64-musl)
  package=cli-linux-x64-musl
  sha512=cd12483c17cb0ae3ac197d0d2a4dc0ea68aefacfd0d73a4518a534bf964a4128fbd29915e59a3c3895503137cd8508facfd44f420ef241b4e9eccdf16c5c0605
  ;;
*)
  echo "No build of OpenCode is pinned for $(uname -m) with $1" >&2
  exit 1
  ;;
esac
binary=$2
work="$(mktemp -d)"
archive="$work/$package-$version.tgz"
wget -q -O "$archive" "https://registry.npmjs.org/@opencode/$package/-/$package-$version.tgz"
echo "$sha512  $archive" | sha512sum -c -
tar -xzf "$archive" -C "$work" package/bin/opencode
mkdir -p "$(dirname "$binary")"
mv "$work/package/bin/opencode" "$binary"
chmod 0555 "$binary"
rm -r "$work"
