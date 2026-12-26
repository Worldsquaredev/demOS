#!/bin/sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
case "$(uname -m)" in
  x86_64) runtime=linux-x64 ;;
  aarch64|arm64) runtime=linux-arm64 ;;
  *) echo 'demOS Helper requires x86-64 or 64-bit ARM Linux.' >&2; exit 1 ;;
esac
if [ "$(uname -s)" != Linux ]; then
  echo 'demOS Helper requires Linux.' >&2
  exit 1
fi

exec "$here/node/$runtime/bin/node" "$here/helper/cli.cjs" "$@"
