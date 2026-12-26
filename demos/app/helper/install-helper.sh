#!/bin/sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
if [ "$(id -u)" -ne 0 ]; then
  echo 'Run this script as root (sudo sh install-helper.sh).' >&2
  exit 1
fi
if ! command -v systemctl >/dev/null || [ ! -d /run/systemd/system ]; then
  echo 'This installer requires systemd. Use sh run-helper.sh to start the helper manually.' >&2
  exit 1
fi
sh "$here/run-helper.sh" --version >/dev/null

dest=/opt/demos-helper
install -d -m 0755 "$dest" "$dest/helper" "$dest/desktop"
systemctl stop demos-helper.service 2>/dev/null || :
install -m 0755 "$here/run-helper.sh" "$dest/"
install -m 0644 "$here"/helper/*.cjs "$dest/helper/"
install -m 0644 "$here"/desktop/*.cjs "$dest/desktop/"
install -m 0644 "$here/package.json" "$here/README.md" "$here/LICENSE" "$here/NOTICE.txt" "$dest/"
for runtime in linux-x64 linux-arm64; do
  install -d -m 0755 "$dest/node/$runtime/bin"
  install -m 0755 "$here/node/$runtime/bin/node" "$dest/node/$runtime/bin/"
  install -m 0644 "$here/node/$runtime/LICENSE" "$dest/node/$runtime/"
done
install -m 0644 "$here/demos-helper.service" /etc/systemd/system/demos-helper.service
systemctl daemon-reload
systemctl enable --now demos-helper.service
