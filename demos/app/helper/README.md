# Headless demOS helper

This optional service runs the current peer sync, DHT, relay and rendezvous
handlers without a desktop UI or user account. It adds capacity but has no
account authority, and is not an implementation of ADR 048's deferred
planet-scale storage design.

## Run from the offline bundle

Save or share `demos-linux-helper.tar.gz` from **Settings → Network → Updates & sharing**
in a demOS build that includes it, or download it at https://demos.us.com/download/.
Copy it to an x86-64 Linux PC or a Raspberry Pi running 64-bit Raspberry Pi OS.
The runtime requires glibc 2.28 or later. The archive includes Node.js and the
helper's dependencies; no internet, account, system Node.js or npm is needed.
Only run an archive from an official release or exported from a trusted demOS
app. For a web download, compare `sha256sum demos-linux-helper.tar.gz` with
the checksum on the release page before unpacking.

```sh
tar -xzf demos-linux-helper.tar.gz
cd demos-linux-helper
sh run-helper.sh --data-dir "$HOME/.local/share/demos-helper"
```

Run a separate `curl --fail http://127.0.0.1:43281/health`. Expect
`"mode":"helper"`, `"hasAccount":false` and a DID that stays the same across
restarts. Use a directory dedicated to the helper, not an existing desktop or
phone data directory. Protect that directory: it contains the helper's private
network key.

See `sh run-helper.sh --help` for options. Settings can also be provided
in `helper.json` inside the data directory (keys: `port`, `bindHost`,
`publicOrigin`, `rendezvousEnabled`, `lanDiscovery`, `rateLimitMax`). Environment
settings override that file, and CLI flags override both. Omitting
`--bind-host` listens on all IPv4 interfaces; other devices on the same network
can use the helper without internet access. Use `--bind-host 127.0.0.1
--no-lan-discovery` for a machine-local trial, or `--no-rendezvous` to disable
rendezvous.

The helper defaults to open peer sync: peers still need a valid signed
handshake. For closed federation, set `DEMOS_OPEN_PEER_SYNC=0` and configure
`DEMOS_TRUSTED_PEERS` with the allowed node DIDs. To accept a deliberate
peer connection, configure the other node with the helper's origin; to pull
from a specific peer set `DEMOS_PEER_URL`. For public access, put a TLS reverse
proxy in front of the loopback listener, set `--public-origin` to its HTTPS
origin, and configure the proxy to preserve the original `Host` and replace
`X-Forwarded-For` with the client address. Existing discovery policy only
advertises eligible HTTPS contacts. Leave the loopback listener inaccessible to
untrusted clients that could supply their own forwarding headers.

## Run under systemd

Stop the manual process before installing the service. From the unpacked bundle:

```sh
sudo sh install-helper.sh
systemctl status demos-helper
sudo journalctl -u demos-helper -n 30
```

The installer copies the bundle to `/opt/demos-helper`, starts it as an
unprivileged service and enables it at boot. Its independent data directory is
`/var/lib/demos-helper`. Verify the same health endpoint after installation.
To stop it and turn off startup at boot, run `sudo systemctl disable --now demos-helper`.

## Run from source

For development, use Node.js 24 and run `npm ci` in `demos/app`. Then run
`npm run helper:start -- --data-dir "$HOME/.local/share/demos-helper"`.
See [Share kits and release manifests](../desktop/RELEASE-KIT.md) in the
source repository for instructions to build a standalone archive.
