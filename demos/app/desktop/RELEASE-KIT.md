# Share kits and release manifests (M7a, ADR 027 / 028 / 044)

## Keys

- The **permanent release key** (ed25519) exists since 0.1.2. Its public key is in
  `RELEASE_PUBLIC_KEYS` (`demos/lib/core/release/manifest.ts`); the private half lives outside
  the repo, in the steward's custody with an offline backup (`GOVERNANCE.md`, reserved power 3;
  key compromise: `SECURITY.md`). Online update checks accept only manifests signed by this key.
- `dev-release.pub` (committed) is a **development** ed25519 public key. Its private half,
  `dev-release.key`, is git-ignored and exists only on the machine that ran
  `node scripts/release-kit.mjs gen-key --out desktop/dev-release.key`. It is accepted for
  **LAN share kits only, and only by development builds**: dev-signed manifests are refused by
  the online check, and release builds (0.1.7+) don't trust the key at all. `prepare.cjs` stages
  only `release*.pub` unless the build sets `DEMOS_ACCEPT_DEV_KITS=1` (lab builds); the desktop
  server also ignores `dev-release.pub` when `NODE_ENV=production`, and Android trusts it only
  when `__DEV__` is set (`defaultTrustedKitKeys`).
  The Windows installer does not delete files an older version left, so a PC updated from 0.1.6
  still has 0.1.6's `runtime/release-keys/dev-release.pub`; 0.1.7's `kit.cjs` trusted it. From the
  release after 0.1.7, `loadTrustedKeys` reads only `release*.pub` in a production server
  (found 2026-12-19). Check upgraded installs, not only fresh ones.
- The permanent Android signing key also exists (`demos-release.jks`, alias `demos-release`,
  outside the repo; applied by `packages/mobile/plugins/with-release-signing.js` when
  `DEMOS_UPLOAD_STORE_FILE` is set). It is a different key from the ed25519 manifest key.

## Manifest

`manifest.json` = `{ manifestVersion: 1, releaseId, builtAt, packages[], signature }`, each
package `{ platform: 'windows-x64' | 'android-apk' | 'linux-helper', version (strict x.y.z), file (bare name),
sha256, size }`; `signature = { alg: 'ed25519', publicKey, sig }` (hex) over the canonical JSON
of everything except `signature`. TS core: `demos/lib/core/release/manifest.ts` (vendored to
mobile). Node twin: `desktop/release-manifest.cjs` (cross-checked by `manifest.test.ts`).
Updates are accepted only if strictly newer (`acceptUpdate`); equal or older is refused.

## Building kits

Build the helper archive first. Download the official Node.js 24.22.2
`node-v24.22.2-linux-x64.tar.xz` and `node-v24.22.2-linux-arm64.tar.xz`
from [nodejs.org](https://nodejs.org/dist/v24.22.2/) into one directory.
The bundler checks their pinned SHA-256 hashes. With the app's dependencies
installed and `tar` available, run from `demos/app`:

```
npm run helper:bundle -- --node-dir <node-archives> --out <demos-linux-helper.tar.gz>
```

Only the release builder needs to obtain these Node.js archives. The helper
bundle contains both runtimes and compiled dependencies for offline use.

```
node scripts/release-kit.mjs bundle --helper <demos-linux-helper.tar.gz> \
  --out <helper-kit-dir> --key <manifest-release.key>    # Windows bootstrap kit
node scripts/release-kit.mjs bundle --windows <setup.exe> --apk <app-release.apk> \
  --helper <demos-linux-helper.tar.gz> --out <kit-dir> --key <manifest-release.key>
node scripts/release-kit.mjs verify --manifest <kit-dir>/manifest.json \
  --trusted desktop/dev-release.pub --files <kit-dir>
node ../../packages/mobile/scripts/release-kit.mjs stage --windows <setup.exe> \
  --helper <demos-linux-helper.tar.gz> --key <manifest-release.key> [--android-assets]
node scripts/release-kit.mjs notices --write-repo       # public/NOTICE.txt + mobile notices
```

Mixed kits also write `manifest-full.json`. Verify both files before staging:
`manifest.json` is signed for 0.1.8 (Windows and Android only), and
`manifest-full.json` is separately signed and also lists the helper. A
helper-only bootstrap kit uses `manifest.json` and has no full sidecar.

A package cannot contain its own final bytes, so a release is built in passes:
(1) `DEMOS_KIT_DIR=<helper-kit-dir> npm run tauri build` → Windows installer W0;
(2) APK with the APK kit (W0 + helper + manifest);
(3) `DEMOS_KIT_DIR=<kit with W0 + APK + helper> npm run tauri build` → installer W1.
Both Windows installers and the APK can therefore export the helper without
network access, including the copy of W0 shared from another device.
`desktop/stage-kit.cjs` (called by
`prepare.cjs`) refuses to stage a kit whose manifest or files do not verify.

From 0.1.5 (ADR 061) both kits are signed with the permanent release key
(`--key <manifest-release.key>`), and the phone `stage` command takes
`--release-id <tag>` (plus `--built-at`) and prints the real signer ("Release signature",
"Development signature (LAN kits only)" or "Unknown key", which exits 1). The published
Windows installer is W1; the W0 it carries is the bootstrap installer that an
installed app serves to nearby devices. `kit.cjs` hashes kit files
asynchronously, so the larger installer does not block the local server at startup.
`desktop/release.pub` (committed, tested equal to `RELEASE_PUBLIC_KEYS`) is what lets stage-kit and
installed apps trust a release-signed kit; never hand-copy key files into a release build. Delete
`src-tauri/runtime` and `src-tauri/target/release/runtime` before W0: a stale runtime with a kit in
it gets traced into the Next standalone payload (a 0.1.5 W0 came out at 82 MiB that way).
0.1.5 sizes: W0 42.9 MB, APK 139.9 MB, W1 162.8 MB (NSIS compresses the payload).

## At install and startup

- NSIS hook `src-tauri/windows/kit-hooks.nsh`: the installer copies itself to
  `$INSTDIR\kit-adopt\demos-windows-setup.exe` and adopts an adjacent `demos*.apk` and
  `demos-manifest.json`. Compiled and exercised with a stand-alone makensis script; not yet
  checked inside a full `tauri build`.
- `desktop/kit.cjs` (run by `server.cjs` after start) assembles `<app data>/kit/` from the
  bundled kit, `kit-adopt/` and `demos*.apk` beside the install dir, and writes
  `kit-status.json`. A file is **servable only if its SHA-256 and size match an entry of a
  manifest that verifies against a trusted key**; anything else is held, never served. The
  manifest is never rewritten on adoption. Consequence: the self-copied installer W1 is
  servable only if a signed final manifest that lists W1 (`demos-manifest.json`, built after
  pass 3) sat beside the setup.exe at install time; otherwise the bundled W0 is the servable
  Windows package.

## Serving and receiving (M7b)

- `desktop/kit-http.cjs` backs the public routes `GET /api/kit/{manifest,package,status}`
  (status is loopback-only; manifest+package are also allowlisted in `desktop/lan-proxy.cjs`
  on port 43180). Only status-authorized entries are streamed; paths are hard-mapped from
  `KIT_FILES`, never taken from the request.
  Both desktop and Android serve the compatibility manifest by default and
  serve the full manifest on `GET /api/kit/manifest?full=1`, falling back to
  `manifest.json` when there is no full sidecar.
- `desktop/kit-fetch.cjs` is the verified receiver behind the session-gated
  `POST /api/kit/fetch {origin, platforms?}`: manifest → `verifyManifest` against the runtime
  `release-keys/` plus the committed dev key (`DEMOS_RELEASE_KEYS_DIR` overrides the dir) →
  stream each package to `kit/.fetch-*.tmp` → `verifyPackageFile` → move into `kit/` and drop
  the verified manifest into `kit/incoming/`, which `prepareKit` re-verifies on rescan before
  the file becomes servable. `DEMOS_RUNTIME_DIR` (set by `server.cjs`) locates the install
  runtime for the rescan and key dir. Adoption is signature+hash gated, not version gated —
  applying an update is M7c.
- `GET /api/kit/peers` gives the signed-in owner's browser the discovered peer origins for the
  Settings "Share & updates" picker (`/api/storage/peers` itself stays peer-auth only).
- Updates (M7c, ADR 028): `desktop/kit-update.cjs` backs session-gated
  `GET /api/kit/update-check` (verified peer manifests, `acceptUpdate` gate vs
  `app-version.cjs`'s `currentVersion()`, also published as `version` in kit-status) and
  `POST /api/kit/update {origin, platform?, install?}` (kit-fetch + re-verify +
  newer-check, then spawn the verified installer detached with `/UPDATE` — NSIS update mode, no
  uninstall question, never offers to delete data; still no `/S`). The node exits after
  responding; `main.rs` watches the child and runs `app.exit(0)` — the tray Quit path — so
  the installer can replace files. `%APPDATA%` survives by NSIS default. Mobile:
  `checkForUpdates`/`applyUpdate` in `src/node/kit.ts`, native `installApk` → FileProvider
  ACTION_VIEW on the verified APK (system installer = second confirmation;
  `REQUEST_INSTALL_PACKAGES` added). Same-signature upgrade keeps data; debug-over-release
  fails honestly in the OS. Observed on the owner's devices: 0.1.2→0.1.3 on Windows (the
  installer asked "uninstall first?" — that build predates `/UPDATE`) and on a Pixel 10 Pro,
  both with data kept; 0.1.3→0.1.4 not yet observed.
- Mobile: `modules/background-sync` runs `KitServer` (port 43182, while the app is alive)
  serving staged `assets/kit/` files extracted to `filesDir/demos-kit/` — manifest + the two
  hard-mapped package names only — behind a default-on Settings toggle; `shareApk()` hands the
  installed APK to a nearby phone via ACTION_SEND/FileProvider. `src/node/kit.ts` is the
  fetchKit + status facade; it trusts `RELEASE_PUBLIC_KEYS + DEV_RELEASE_PUBLIC_KEYS`.

## Online updates (M7d, ADR 052)

- Each published GitHub release on the public binaries-only repo
  `Worldsquaredev/demOS-releases` carries a signed `demOS-manifest.json` plus
  `SHA256SUMS.txt` and the two packages. Build the manifest from `demos/app` with
  `node scripts/release-kit.mjs online-manifest --dir <staging> --release <tag>
  --version <x.y.z> --key <keyfile> --out <file>`.
- Both apps check `UPDATE_MANIFEST_URL` (`desktop/release-manifest.cjs`,
  `desktop/online-update.cjs`, `demos/lib/core/release/online.ts`) once per local 09:00 slot,
  or at the next run after a missed slot (ADR 057; `release/schedule.ts`, twin
  `desktop/update-schedule.cjs`), and download a newer verified package in the background
  (Windows: `desktop/update-scheduler.cjs` in the node process, state in
  `<data>/kit/online/state.json`; Android: `maybeAutoUpdate`, APK staged in the cache dir and a
  "ready to install" notification). Default on, Settings toggle "Check for and download
  updates automatically"; "Check for updates" tries GitHub first, then nearby devices.
  Only manifests signed by the permanent release key are accepted online; a dev-signed manifest
  is refused. A downloaded package is pinned to the manifest entry and deleted unless its size
  and SHA-256 match.
- Install stays user-confirmed and re-hashes a staged file before using it: Windows spawns the verified installer with `/UPDATE` (never
  `/S`; the installer UI is the second confirmation), Android hands the verified APK to the
  system installer.
- Release notes come from the repo's `CHANGELOG.md`, the same file the site's `/changelog` page is
  built from: `node scripts/release-kit.mjs notes --version <x.y.z> --out notes.md`. It refuses a
  version with no entry, one that is not the newest entry, or an entry still marked draft
  (`DEMOS_ALLOW_DRAFT_CHANGELOG=1` allows a draft for test builds only), and a released entry
  without a Headline or Summary. What the notes say, and the owner's approval of them, follow
  `docs/WEBSITE_EDITORIAL_GUIDE.md`.
- The full release procedure (build, stage, sign, publish, verify) is `RELEASING.md`.
