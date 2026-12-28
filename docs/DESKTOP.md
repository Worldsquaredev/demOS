# Desktop (Windows x64, Tauri 2)

Read [AGENTS.md](../AGENTS.md) first. Follow [Lab isolation](LAB_ISOLATION.md) before running a node.

- Sources: `demos/app/src-tauri/`; Node launcher/build/proof tests: `demos/app/desktop/`.
  This is a local Next server, not a static export: SSR and API routes are required.
- Prerequisites: Node/npm, Rust stable MSVC (`rustc` + `cargo`), Visual Studio C++ build tools
  with Windows SDK, and WebView2. Report/obtain approval before installing new prerequisites.
  Known-good versions (2026-11-10): `rustc`/`cargo` 1.99.1, Visual Studio 2022 build tools, WebView2.
- From `demos/app/`: `npm ci`, `npm run desktop:test`, `npm run desktop:dev`.
  Dev launches its own loopback Next server on port 3000; stop any existing `next dev` first.
  The Tauri window starts at `/login`; use `/node` for status. The tray menu has Open demOS
  and Quit. Closing hides the window by default and leaves the node running; Quit fully stops it.
  Settings shows two Tauri-only toggles: close-to-tray and Windows sign-in startup, both default on.
  Preferences persist in app-data `desktop-settings.json`. Only the local main window is granted
  the get/set desktop-settings commands; no filesystem/shell plugin permissions are granted.
  Release Windows builds apply the HKCU Run-key `demOS` entry with `--background` (tray only);
  debug builds never edit the Run key. A second launch while the node is running asks the
  running instance to show its window (token-gated loopback control channel; the token lives
  in app-data `desktop-control.json`) and then exits — it must never look like the shortcut
  is dead. A `--background` launch on an occupied port still exits quietly.
  Tray/autostart verified on the installed release (autostart fired at sign-in; tray Quit
  and stdin-closure shutdown both stop the node). `cargo check` is not runtime proof.
- Build: `npm run tauri build`. The before-build hook runs `desktop:prepare`: Next standalone
  output (`.next-desktop`), public/static assets, the installed Windows x64 `node.exe`, and
  `desktop/server.cjs` are staged into ignored `src-tauri/runtime/`. Build-time storage and
  `.env*` files are removed from the staging tree. Use a clean release environment: public
  `NEXT_PUBLIC_*` variables are compiled into client JS by Next and cannot be scrubbed later.
  Node is bundled, so installed users do not need system Node. Review Node runtime licensing
  and dependencies before distributing. Expected installer: `src-tauri/target/release/bundle/nsis/*.exe`.
  Historical smoke test (2026-11, 0.1.0): a Windows x64 NSIS installer
  (`demOS_0.1.0_x64-setup.exe`, ~42 MB) was smoke-tested on Windows. The app launched,
  `/node` and `/login` returned 200, the durable node DID persisted across restarts, and
  FileAdapter wrote to `%APPDATA%`. This does not verify later releases.
  The Rust build requires `LIB`/`INCLUDE` pointed at the MSVC + Windows 10 SDK x64 dirs
  (see `desktop/` history) when cargo isn't run from a VS developer shell. `server.cjs`
  generates a per-install `NEXTAUTH_SECRET` in the app-data dir when unset.
- Production binds only `127.0.0.1:43179`; launch exits quietly on an occupied port and checks a random
  startup challenge before showing the webview. The Rust parent owns/kills the server process;
  stdin closure also stops it if the parent disappears. Logs: `desktop-server.log` in app data. `desktop/server.cjs` also starts a LAN proxy on `0.0.0.0:43180` (`DEMOS_LAN_PORT` overrides) that forwards only the three `/api/link/*` device-linking endpoints to loopback — it triggers the Windows firewall prompt on first run and is where phone linking enters. `DEMOS_LINK_HOSTS_OVERRIDE` (dev-only) replaces the advertised host list for emulator testing.
- Durable node data: `%APPDATA%/org.demos.desktop/` (Tauri app-data directory), including
  `hybrid-storage.jsonl` and `node-identity.json`. The existing FileAdapter, signed node DID,
  peer-auth challenge, verification, and CRDT ingest are reused unchanged in architecture.
  Never copy these files into a release. The key is plaintext, protected only by OS file access;
  Windows ACL hardening/keychain encryption and backup/recovery remain future work.
- Peer configuration: put an HTTP(S) origin (prefer HTTPS) in app-data `peer-url.txt`, then restart,
  or set `DEMOS_PEER_URL` before launching. Add the desktop DID to the remote server's
  `DEMOS_TRUSTED_PEERS`; to accept remote pushes, launch desktop with the remote DID in that
  variable too. The desktop launcher defaults `DEMOS_OPEN_PEER_SYNC` on (ADR 035) so any
  validly signed peer can sync public content; launching with `DEMOS_OPEN_PEER_SYNC=0`
  restores deny-by-default allowlists. Private-community records stay on the trusted path. This is trusted federation replication of potentially
  sensitive store contents, not open public gossip. Status shows actual pull success/errors;
  a successful pull does not prove every record is valid or that push delivery succeeded.
- `npm run desktop:test` exercises the real facade outside Jest: disk writes, cryptographic
  verification, the same DID and record after process restart, and authenticated peer pull.
  The peer is an isolated local HTTP fixture using the real peer-auth verifier; no live owner
  server was configured. Additional smoke test checks JSON and sidecar entry resolution.
- Share kits (M7a, ADR 044): see `demos/app/desktop/RELEASE-KIT.md`. `scripts/release-kit.mjs`
  gen-key/sign/verify/bundle/notices; `DEMOS_KIT_DIR=<bundle dir>` makes `prepare.cjs` stage a
  verified `runtime/kit/`. A permanent release key exists: its public key is in
  `RELEASE_PUBLIC_KEYS` (`demos/lib/core/release/manifest.ts`) and the private half lives outside
  the repo. The development key (`desktop/dev-release.key` git-ignored, `.pub` committed, exported
  as `DEV_RELEASE_PUBLIC_KEYS` in the release core) is accepted for LAN share kits only, and only by development builds (release builds from 0.1.7 trust the release key alone; lab desktop builds opt in with `DEMOS_ACCEPT_DEV_KITS=1`).
  Releases from 0.1.5 carry kits signed by the permanent key, built in passes (ADR 061,
  `RELEASE-KIT.md`); the phone `stage` script takes `--release-id` and prints the real signer, and
  `kit.cjs` hashes packages asynchronously (`hashFileAsync`) so startup does not block.
  After dependency changes run `notices --write-repo` (a Jest test
  fails when `public/NOTICE.txt` or mobile `notices.generated.ts` is stale).
  M7b adds live kit moving: public `GET /api/kit/{manifest,package}` (LAN-proxy allowlisted),
  session-gated `POST /api/kit/fetch {origin}` (server-side verified receive into
  `<DEMOS_DATA_DIR>/kit/`, fetched manifests land in `kit/incoming/` and only a `prepareKit`
  rescan can mark them servable) and `GET /api/kit/peers` (the owner's session-gated view of
  `listCandidates()` — `/api/storage/peers` stays peer-auth). `desktop/kit-fetch.cjs` is the
  receiver; Settings → "Share & updates" is the UI. Adoption is signature+hash gated, not
  version gated. M7c (ADR 028) adds the confirmed update flow: session-gated
  `GET /api/kit/update-check` (polls each discovered peer's `/api/kit/manifest` with a 4 s
  timeout, verifies, lists only strictly-newer `acceptUpdate` versions; the running version
  comes from `desktop/app-version.cjs`, also exposed as `version` in kit-status) and
  `POST /api/kit/update {origin, platform?, install?}` (`desktop/kit-update.cjs` re-verifies
  the adopted file against the manifest entry, refuses equal/older, then spawns the verified
  installer detached with `/UPDATE`). The NSIS template (`src-tauri/windows/installer.nsi`)
  skips the uninstall-choice page in update mode, but the installer still runs interactively
  as the second confirmation; it does not offer to delete data. The node
  exits after responding; a watcher thread in `src-tauri/src/main.rs` runs `app.exit(0)` on
  node exit, the same quit path as tray Quit. `%APPDATA%` data survives by NSIS default
  (install-dir only). Mobile serves staged `assets/kit/` over a tiny
  native HTTP server (port 43182, while the app is alive, toggle default on) and shares the
  installed APK via ACTION_SEND; `src/node/kit.ts` is the mobile fetchKit/status facade plus
  `checkForUpdates`/`applyUpdate` — the native `installApk` hands the verified APK to the
  system installer via FileProvider ACTION_VIEW (requires REQUEST_INSTALL_PACKAGES and a new
  native build). Same-signature upgrades keep data; release-signed over debug fails honestly
  in the OS. Debug→debug works (shared debug key).
- Online updates (M7d, ADR 052): both apps check the signed `demOS-manifest.json` published on the
  public binaries-only repo `Worldsquaredev/demOS-releases` once per local 09:00 slot, or as soon
  as demOS next runs after a missed slot (ADR 057; default on, Settings toggle "Check for and
  download updates automatically"; "Check for updates" tries GitHub first, then nearby devices). Code:
  `desktop/online-update.cjs`, `desktop/release-manifest.cjs` (`UPDATE_MANIFEST_URL`),
  `demos/lib/core/release/online.ts`. Only manifests signed by the permanent release key are
  accepted online (dev-signed is refused); a download is deleted unless its size and SHA-256 match
  the manifest entry. The Windows side reuses the M7c confirmed install (spawned with `/UPDATE`);
  Android hands the verified APK to the system installer. Build the manifest with
  `node scripts/release-kit.mjs online-manifest --dir <staging> --release <tag> --version <x.y.z>
  --key <keyfile> --out <file>` from `demos/app`.
  Scheduling (ADR 057): the rule is `demos/lib/core/release/schedule.ts` (vendored; CommonJS twin
  `desktop/update-schedule.cjs`): one check per 09:00 slot, 30 min retry after a transport error,
  1 h after a failed download. Windows: `desktop/update-scheduler.cjs`, started by the packaged
  `server.cjs` (first tick after 60 s, then every minute, also while only in the tray), downloads
  the verified installer into `<data>/kit/online/` (temp `.part-*` then rename) and keeps
  `kit/online/state.json`; the auto preference lives in `<data>/update-settings.json`. Route
  handlers are bundled separately from `server.cjs`, so the two share state only through these
  files: `GET /api/updates/state`, `POST /api/updates/settings`, `GET /api/updates/check` (sets
  `wantDownload`), `POST /api/updates/install` (re-checks the manifest, re-hashes a staged file).
  The Home banner reads `/api/updates/state`. Android: `maybeAutoUpdate()` in
  `src/node/online-update.ts` runs at start, on foreground, every minute while open and on the
  service tick (`onServiceTick` in `node.ts`); it honours "Use mobile data", stages the APK in
  the cache dir, keeps `demos.updates.autoState` in AsyncStorage and posts one "ready to
  install" notification per version (`showUpdateNotification`, channel `demos-updates`).
  An install outlives the screen that started it: `applyOnlineUpdate` joins a running install for
  the same package and `downloadVerifiedApk` shares one download (after 0.1.5; `onlineInstallStatus`
  lets the Home banner show the busy state and the last failure again after it is reopened).
  In 0.1.4 a second Install press while the first was downloading ended in "no-file".
  Historical rehearsal: `DEMOS_APP_VERSION=0.1.3` made a newer update eligible.
  Rehearse updates only against isolated fixtures, not live services or owner devices;
  see [Lab isolation](LAB_ISOLATION.md) for Android version inputs.
- Icons regenerate with `npm run tauri -- icon public/logo-color.png --output src-tauri/icons`.
- Next may modify `tsconfig.json` / `next-env.d.ts` for `.next-desktop/types`; revert only those
  generated changes after building. Existing generated `.next/types/validator.ts` route errors
  may still make the repository type check fail.
- Release gaps: installs are never silent; the scheduled background download (ADR 057) still
  ends in a user-confirmed install. In-app updates ran on real devices 0.1.2→0.1.3 on both
  platforms with data kept (Windows asked "uninstall first?" because that build predates
  `/UPDATE`); later updates on owner devices are recorded in the steward's private project status. No signing certificate (expect SmartScreen/unsigned binary warnings), no macOS/Linux
  desktop app (Linux has only the headless helper), and no external peer integration test. WebView2 installation is deliberately skipped by
  the installer; machines without it need an administrator to install the runtime separately.
  Existing app-level auth/email/wallet services retain their deployment requirements. The
  loopback server is not a hardened multi-user security boundary; audit before broad distribution.
- Release artifacts: never link or publish a binary unless it was built from the tagged commit
  in a clean environment and its SHA-256 matches the file actually verified. Build releases in the
  main checkout, which has real `node_modules` (not junctions): a worktree whose
  `node_modules` are junction links produced a wrong Android bundle (stale RN/React copies, much
  smaller JS bundle; the correct release bundle is ~3.3 MB) and failed the Tauri bundle when the
  `runtime/**/*` resource walk crossed the symlinked dirs. The binaries in
  `public/downloads/` (git-ignored) are stale development builds not linked from anywhere.
