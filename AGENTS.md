# demOS — working notes for contributors and agents

Last reviewed 2026-12-26 (0.1.9 prepared, not released). Governing text: Charter 1.2 (`/charter`,
`demos/app/lib/charter.ts`). License: AGPL-3.0-or-later (`LICENSE`); how the project is run and how
to contribute: `GOVERNANCE.md`, `CONTRIBUTING.md`, `SECURITY.md`. Every commit needs a DCO
`Signed-off-by` line from the human who submits it.

The steward keeps private owner documents (alpha runbook, project status, decisions, approvals,
risk register) outside this repository. Owner sessions start from the alpha runbook there; other
contributors do not need them. Never copy their contents, key locations or personal paths into
this repository. The alpha replaces email sign-in, the node allowlist and manual
peer setup (ADR 006, 011, 012). The team alpha is live at 0.1.8 (`v0.1.8-beta.11`, 2026-12-22); 0.1.7 (2026-12-19) was the first open-source release. Development happens in this repository (https://github.com/Worldsquaredev/demOS): changes reach `main` through pull requests that pass CI; the history before 0.1.7 is kept privately (`PROVENANCE.md`). What changed per version is in `CHANGELOG.md`. Entries dated in the text below are
historical evidence, not necessarily current state.

## 0.1.9 (prepared, not released)
The `CHANGELOG.md` entry stays `draft` and 0.1.8 stays the live release until the owner approves
tagging and publishing (`RELEASING.md`). Merging is not releasing.
- **Outside communication links** ("Where we talk"): groups list external spaces (Slack, Teams,
  Discord and so on). `lib/core/records/links.ts` accepts plain `https` without embedded
  credentials; `lib/core/governance/links.ts` makes a change a proposal, decided by consent unless
  the community chose another method, and a link shows only once passed. Members only
  (`api/communities/[id]/links`). **The Global community never has external links**; keep that
  exception in core, API, both apps and help.
- **Helper node** (`demos/app/helper/`, `README.md` there): optional, account-free, headless, for
  x86-64 Linux and 64-bit Raspberry Pi OS (glibc 2.28+). It adds capacity and has no account
  authority. `npm run helper:start | helper:test | helper:bundle` from `demos/app`. Every desktop
  and Android app bundles the self-contained package (kit platform `linux-helper`) so it can be
  copied, shared and started with no internet; a release build that omits it is incomplete
  (multi-pass build, `demos/app/desktop/RELEASE-KIT.md`). Keep it out of the online app-update
  manifest so older apps can still verify that.
- **Stack:** Expo SDK 58, React Native 0.88, React 19.3 on the phone; Node 24 in CI. Install from
  the committed lockfiles: `npm ci --ignore-scripts` at the repo root (not `npm install`, which
  can pick a newer React Native), then as `.github/workflows/ci.yml` does for `demos`,
  `demos/app`, `packages` and `site`.
- **Red-team and validation hardening, keep it:** bound request bodies before buffering them
  (`demos/app/lib/bounded-body.ts`, `desktop/lan-proxy.cjs`); cap peer-controlled maps and
  connections; a peer-authentication envelope is accepted once (`lib/peer-auth.ts`), so sign each
  request afresh; validate links and records at every ingest; serialise storage writes so a failed
  write does not block later ones (`lib/hybrid/storage/FileAdapter.ts`).

## Owner product requirements (current direction, not all built)
- Every running device, including locked or in the background, should find several peers and carry
  all public and encrypted traffic; justify peer and copy counts mathematically.
- Participation gives no authority to act as an account. The account lock guards only actions that
  need the owner's authority, against fraud.
- Unknown peers are discoverable: a fresh install finds and connects to new peers by itself, even
  when no starting point is online. Known addresses are never an allowlist, and "Connected" needs
  a real peer.
- First contact uses Tor starting points and same-LAN discovery, not hosted rendezvous servers
  (the shipped rendezvous list is empty and Settings does not offer it).
- "Allow paired discovery" is only a manual home Wi-Fi presence check between linked devices, not a
  network opt-in or a pairing rule.
- "Retry on next sync": away from Wi-Fi, Android keeps the known PC and retries at the next sync;
  there is no network-change listener.
- An anonymous answer is handed to the same person's more-online device. Without two independent
  relays, keep it on the device, retry and show "Not submitted".
- Older versions keep public sync but must update for newly protected private records.
- No paid services, ever. No vote delegation (demOS is not for public office).
- First run, desktop and phone, goes straight to quick account setup, then Home with an optional,
  dismissible tour banner.
- Private join requests stay on the issuing device. A flagged mislabelled place group goes to a
  random review panel. Member vouching is optional per community and off by default for public ones.
- Every app carries what is needed to copy, share and start a helper node offline, alongside the
  Windows and Android installers.

## Layout
- The Next.js 15 project root is `demos/app/`. Real route sources live in `demos/app/<route>/`;
  `demos/app/app/<route>/` holds two-line re-export stubs. A new route needs both files.
- The app compiles with Babel (`demos/app/babel.config.js`), so `next/font` is unavailable.
  Fonts load from Google Fonts via `<link>` in `layout.tsx` (a CSS `@import` is ignored there).

## Commands
- End of session: clean up after yourself. Delete temporary files and scripts you created (or
  move evidence worth keeping out of the repo), stop the servers, browsers and emulators you
  started, revert generated `tsconfig.json`/`next-env.d.ts` edits, and remove any git worktree you
  created once its branch is merged (`git worktree remove <path>`, `git worktree prune`; on
  Windows a "Filename too long" leftover goes with PowerShell
  `Remove-Item -LiteralPath "\\?\<full path>" -Recurse -Force` after first deleting any
  `node_modules` junctions into another checkout with
  `[System.IO.Directory]::Delete("<junction>", $false)`; a recursive delete follows them). Never delete the owner's data or
  someone else's uncommitted work; ask when unsure. The alpha runbook's step D has the full list.
- Dev server: `cd demos/app && npm run dev`
- Isolated dev server that never touches real data:
  `DEMOS_DATA_DIR=.data-screens NEXT_DIST_DIR=.next-screens npx next dev -p 3100`
  (Next then adds `.next-screens/types/**/*.ts` to `tsconfig.json` and edits `next-env.d.ts`;
  revert those before committing.)
- Type check: `cd demos/app && node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit --incremental false --pretty false`
  Diagnostics in generated `.next*/types` files can appear; check each one before calling it noise.
- `packages/mobile/app.json` sets `experiments.tsconfigPaths: false`: Metro must not follow
  `tsconfig.json` paths (in 0.1.8 a `react` type mapping broke the release bundle). Keep it, and
  don't map `react` there.
- `next build` in `site/` rewrites `site/tsconfig.json`; revert it before committing (0.1.8 nearly
  shipped that rewrite).
- Mobile tests: `cd packages/mobile && node ../../node_modules/jest/bin/jest.js` (the repo-root
  Jest with `@react-native/jest-preset`; babel-jest enforces that `jest.mock` factories only use
  variables named `mock*`).
- Slow-machine check: to reproduce CI-only timing failures, add a setup file that wraps
  `CryptoUtilsViem.verifySignedObject` with a 40 ms delay (2026-12-17); tests must wait for
  state, never count duty passes (m4b4.test.ts `until`).
- T-018 benchmark: `demos/app/lib/governance/roles-catchup.bench.ts` replays a lab node's
  records and times the Roles derivations; it is skipped unless `T018_LAB_DIR`,
  `T018_COMMUNITY`, `T018_PIN` (and `T018_OFFSET_MS` for lab time) are set, and runs with
  `--testMatch '**/roles-catchup.bench.ts'`. `T018_COUNT=1` counts view reads by type.
- Tests: `cd demos && node node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand`
  Run from `demos/`, not `demos/app/`. Current counts are recorded in `PROJECT_STATUS.md`.
  Read the `Test Suites:` line as well as `Tests:`: a suite that fails to load is missing from
  `Tests:`. When proving a test is red on the old code, swap the old file contents in and back
  (`git show <rev>:<path>`); never `git stash` / `stash pop` in a checkout that has an existing
  stash (a pop after an empty push applied an old stash on 2026-12-16).
  `jest.setup.js` gives each worker its own temp `DEMOS_DATA_DIR`; device-account setup runs scrypt,
  so `testTimeout` is 30 s. Tests that need real accounts use `app/test-utils/accounts.ts`.
- Records (M2): write through `app/lib/records/write.ts` (`writeRecord`), which stamps authorship and
  runs the shared engine (`lib/core/records`) before persisting. Types listed in
  `app/lib/records/enforced.ts` are engine-enforced on local writes and ingest. Older fixture suites
  may call `optOutOfEngine()` (Jest-only); new tests must not.
- Two-node sync check: `node scripts/walkthrough-two-node.mjs` from the repo root (isolated data dirs,
  ports 3150/3151; revert Next's tsconfig/next-env edits afterwards).
- `next.config.js` sets `typescript.ignoreBuildErrors`, so `next build` passing does not mean the
  type check passes; run both.
- After changing `tailwind.config.ts`, restart the dev server; it can keep a stale Tailwind context.
- If generated `.next*/` caches misbehave after a project move or on a synced folder, use a
  fresh `NEXT_DIST_DIR` or clear the cache.

## Design system
- Tokens (light "Open clarity", dark "Immersive depth"): HSL variables in `demos/app/globals.css`,
  mapped in `tailwind.config.ts`. `lib/design-contrast.test.ts` enforces WCAG AA text contrast and
  3:1 for focus rings and input borders in both themes; keep it green when changing tokens.
- Tailwind is 3.3.3: the config adds `size-*`, `min-h-10/11/12/14` and `dvh` shims used by components.
- `components/ui` — shadcn primitives restyled (APIs unchanged; Button adds `brand`, `inverse`,
  `outline-inverse` variants and `shape="pill"`; Card adds `elevated`, `spotlight`, `flat`, `glass`).
- `components/brand` — pillar mark rendered as a CSS mask over `public/logo-color.png` (swap in the
  SVG master when supplied) and SVG ribbons (decorative, static under reduced motion).
- `components/ds` — neutral building blocks: page/section headers, list rows,
  avatars (no photos), stage tracker, ballot option + result bar, callout.
- `components/shell` — the app chrome. `nav-config.ts` is the single source of navigation and chrome
  mode (app / auth). Phones and tablets get bottom tabs; desktop gets the sidebar.
- `components/marketing` — the shared public page hero used by /charter.
- Motion: CSS keyframes in the Tailwind config; `template.tsx` eases page content in. Everything
  honors `prefers-reduced-motion` (CSS and framer `MotionConfig`). Never convey meaning by motion alone.

## Honesty and neutrality rules (Charter Art. III, VII)
- Feature readiness has one source: `lib/feature-status.ts` (guarded by `feature-status.test.ts`).
  Update a status only after the behavior ships and is verified.
- Public copy is checked by `lib/public-copy.test.ts`; add new public copy files to its list.
- Label any demonstration data as illustrative. Never add fabricated metrics or sample activity.
- Ballots and results style every option identically; a leader is a text label, never a color,
  animation, or celebration. Elections always carry the "Unverified" notice.
- Homepage photography: real photos only (owner direction) — on the public site (`site/`).
- Help & tips and the product tours are shared content (`demos/lib/core/help/content.ts`,
  `tours.ts`, vendored to mobile). When a change alters a screen, a name on it, or what an answer
  describes, update the help answer and the tour steps in the same change; at the end of every round,
  before the changelog, packaging and publishing, read both against what shipped.
  `help.test.ts` fails when a tour step's target (`data-tour` on the desktop, `useTourTarget` /
  `<TourTarget>` on the phone) no longer exists; it cannot tell whether the words are still true.
- Release announcements: anyone preparing or changing one (a `CHANGELOG.md` entry, release notes,
  the hero's "What's new" panel) must read and follow `docs/WEBSITE_EDITORIAL_GUIDE.md`, the
  authoritative editorial policy for every release, patches and emergency fixes included.
  Compliance means editorial quality, audience relevance and transparency (the guide's "Before
  publication" checks and the owner's approval), not only a passing build.
- Public site copy and releases follow `docs/WEBSITE_EDITORIAL_GUIDE.md`. `CHANGELOG.md` entries need
  `> Headline:` and `> Summary:` lines (the site build fails without them); a `draft` entry never reaches
  a public build (`DEMOS_SITE_PREVIEW_DRAFTS=1 npm run build` in `site/` makes a review build that
  `deploy-check` refuses). Wording that depends on outside facts ("open source", team-only testing, the
  scanner-free release) is switched in `site/src/lib/publication.ts` and `site-facts.ts`, not edited in place.
  The site must request nothing from a third party (fonts are in `site/public/fonts`). A dialog must not be
  rendered inside a `<p>`: the hydration error it causes resets the dark theme.

## Desktop (Windows x64, Tauri 2)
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
  A Windows x64 NSIS installer (`demOS_0.1.0_x64-setup.exe`, ~42 MB; historical, 2026-11) was produced and
  smoke-tested on this machine: the app launches, `/node` and `/login` return 200, the
  durable node DID persists across restarts, and FileAdapter writes to `%APPDATA%`.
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
  Lab trick: `DEMOS_APP_VERSION=0.1.3` makes the packaged desktop runtime download the live
  release; on Android set `versionName` in the prebuilt `android/app/build.gradle`.
- Icons regenerate with `npm run tauri -- icon public/logo-color.png --output src-tauri/icons`.
- Next may modify `tsconfig.json` / `next-env.d.ts` for `.next-desktop/types`; revert only those
  generated changes after building. Existing generated `.next/types/validator.ts` route errors
  may still make the repository type check fail.
- Release gaps: installs are never silent; the scheduled background download (ADR 057) still
  ends in a user-confirmed install. In-app updates ran on real devices 0.1.2→0.1.3 on both
  platforms with data kept (Windows asked "uninstall first?" because that build predates
  `/UPDATE`); later updates on owner devices are recorded in `PROJECT_STATUS.md`. No signing certificate (expect SmartScreen/unsigned binary warnings), no macOS/Linux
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

## Mobile (Android, Expo SDK 58 / React Native 0.88)
- ADR 084 (2026-12-18): phones form the network from anywhere. Every phone runs Tor (always on):
  `modules/background-sync/.../TorNode.kt` runs tor-android's `libtor.so` as a child process
  (the AAR's Java classes need a newer compile SDK and Java than this build, so `build.gradle`
  fetches the pinned AAR from Maven Central, checks its SHA-256 and uses only `jni/`;
  `plugins/with-extracted-native-libs.js` keeps native libs unpacked so the binary can run).
  The phone's native server (`RelayServer`, 43183) also answers `GET/POST /api/storage/sync` and
  `GET /api/storage/peers` (peer-authenticated in `node/relay-server.ts`, served by
  `serveSyncPage`/`receiveSyncPush`/`servePeers` in `node/node.ts`) and is published as the
  device's onion service; `.onion` requests go through Tor (`node/tor.ts`, `node/deadlines.ts`).
  ADR 085: everything over Tor is signed with an account-free network key (`networkSigner`, phone
  AsyncStorage / desktop `network-key.json`), never the device key; addresses spread by peer exchange
  under that key, and no record links an account to an onion address (the `device-route` type was
  removed before release). Shares are by group (`groupShare`, index from the network DID). Settings
  bottom: Support the network (off = Tor client only, not listed), Also on mobile data, Your
  connection link. Built-in starting points: `lib/core/records/entry-nodes.json`, written at release
  by `release-kit.mjs entry-nodes`. The sync loop always runs, peer or not.
  Group invites (`lib/core/records/invite-link.ts`): `demos-invite:` links carry the group and the
  inviting device's onion address; private links hold a one-time token, the join request goes to
  that device (`POST /api/invite/request`, peer auth) and approval writes the ordinary invite record. Native modules are
  loaded with deferred `require`, never `import()` (Jest fails on it). Phones sign sync answers when
  a puller sends `x-demos-response-challenge` (desktops always ask).
- Desktop Tor (ADR 084): `desktop/stage-tor.cjs` stages tor.exe from the pinned Tor Expert Bundle
  into `runtime/tor/` at `desktop:prepare`; `desktop/tor-node.cjs` runs it (SOCKS 127.0.0.1:43185,
  onion service → the LAN proxy) and sets `DEMOS_TOR_DIR`; `desktop/onion-fetch.cjs` diverts global
  `fetch` to `.onion` hosts through SOCKS5 (aborts wait at least 45 s). `lib/network/tor-routes.ts`
  publishes and learns device routes from the pull loop. A lab desktop with Tor:
  `DEMOS_DESKTOP_DEV=1 DEMOS_TOR_BIN=<tor.exe> PORT=3102 DEMOS_LAN_PORT=3103 DEMOS_DATA_DIR=<temp>`
  and keep stdin open (`sleep 999999 | node desktop/server.cjs`), since stdin closing stops the node.
- Sources: `packages/mobile/src/` — a real node client: `node/` (AsyncStorageAdapter,
  persisted node DID, peer-auth signing, sync pull/push, CRDT ingest) on the same core as
  the server, vendored under `src/vendor/` so Metro needs no cross-package resolution.
  `src/App.tsx` is the M5a product shell: the gate flow (Welcome → Charter → backup; Unlock on
  reopen), then Home / Communities / Settings tabs; screens live in `src/screens/`.
- M4b-6: `node/voting-duty.ts` runs the full anonymous-voting duty (panel keys, token
  issue, voter outbox over ≥2 relay hops — `pickRoute` never makes a relay-only node
  the final hop, since it has no sync surface to publish the delivered record;
  reveals, tally shares, batched logging of other
  nodes' anon records) under the app's timer while the app is alive and the device is
  unlocked; a locked device skips the tick silently. Vote secrets live only in the
  encrypted AsyncStorage doc (`node/secrets.ts`) — never in records or on the wire.
  M5 exposes it to screens via `requestAnonVote` / `withdrawAnonVote` / `getAnonVoteStatus`
  in `node/node.ts`; M5c's `src/screens/vote.tsx` casts anonymous poll and election ballots.
  Android also creates polls and community election drafts; both are anonymous-only (ADR 037).
  Attributed ballots exist only for moderation: content review polls (`castAccountVote`, ADR 041)
  and account-review panel ballots (ADR 042). What has been clicked through behind unlock, and what
  has not, is listed per journey in `PROJECT_STATUS.md` (2026-11-20/21 lab entries); that evidence is
  one emulator against two synthetic desktop fixtures, not real hardware.
- Background duty: local Expo module `modules/background-sync/` adds a dataSync foreground
  service and native SharedPreferences (default enabled). Android requires the service's notification and
  shows it even on a hidden channel (Android 15), so it is on the lowest-priority channel
  `demos-sync-quiet`, dismissible, and Settings → Background sync → "Hide the background-sync notice"
  opens Android's switch for that channel (sync continues when it is off). Background sync does not
  need notification permission (owner, 2026-12-17); a native build is required (not Expo Go).
  Existing JS pull timing is unchanged; the service does not create a headless JS runtime and a
  restarted service alone cannot restore JS duties after process death. Open demOS after reboot or
  process termination. No boot receiver/WorkManager restart is shipped: Android 15 forbids boot-started
  dataSync services and a worker starting one is not a reliable exemption. Android 15+ limits dataSync
  to about 6 hours per 24 hours; opening the app resets the allowance. OEM battery killers can still
  interrupt it. Release APK builds and emulator launch have passed; this is not proof of background
  timing. Packaged-app and real-device timing, permission-denial, timeout, and battery-policy checks
  remain alpha gates.
- The legacy Socra-era app was removed. `packages/mobile/android/` is generated
  (`npx expo prebuild -p android --clean`) and git-ignored; after prebuild, set
  `entryFile = file("${projectRoot}/index.js")` in `android/app/build.gradle`.
  On Windows the Gradle task passes the entry as a path relative to the app root and the
  Expo CLI resolves it against the workspace root (`packages/`): `index.js` lands on the
  `packages/index.js` shim, which forwards to `./mobile/index.js`. Metro can only read it
  because `metro.config.js` adds `packages/` to `watchFolders` — do not remove that line.
- Dependencies hoist into `packages/node_modules` from `packages/package-lock.json`;
  `metro.config.js` no longer pins copies. If a second React or React Native copy appears (the
  release app then crashes at startup), fix the lockfile.
- Builds run directly in `packages/mobile` (repo is at the short path `C:\dev\demOS`).
  Prerequisites: `npm ci -w mobile --ignore-scripts` in `packages/` first (hoisted deps
  resolve only within that tree), then `android/gradlew.bat assembleRelease` with
  `JAVA_HOME` (JDK 17) and `ANDROID_HOME`/`ANDROID_SDK_ROOT` set. SDK lives at
  `%LOCALAPPDATA%\Android\Sdk` (cmdline-tools `latest` + platform 37 + build-tools 37.0.0; Node versions in `BUILDING.md`).
- The output is `android/app/build/outputs/apk/release/app-release.apk`;
  check its timestamp and SHA-256 before copying it anywhere (a stale copy was once shipped to
  `public/downloads/`).
- Produced artifact: `app-release.apk` (~141 MB) signed with the **permanent release key**
  (ADR 030/052): `plugins/with-release-signing.js` applies `demos-release.jks` (alias
  `demos-release`) whenever `DEMOS_UPLOAD_STORE_FILE` is set in `~/.gradle/gradle.properties`
  (falls back to the debug key when unset — never ship that build; a differently-signed update is
  refused by Android and an uninstall deletes the device's data and node key). `versionCode` in
  `app.json` must rise with every release; updates signed with the same key keep data.
  The APK still bundles an old 0.1.0 development Windows installer (~44 MB) from the git-ignored
  `packages/mobile/assets/kit/` for nearby sharing; refreshing or dropping it is an open owner
  decision. The launcher icon is an adaptive icon (`packages/mobile/assets/launcher-foreground.png`,
  white background). Verified on an Android 35 x86_64 emulator:
  DID generation, durable records, authenticated pull (3 objects), signature
  verification, and signed write + push to a trusted peer all work end-to-end.
  iOS needs a Mac + Apple Developer account.
- Runtime fixes learned on-device: `usesCleartextTraffic` is required for `http://`
  peers in release builds (set in app.json); Hermes lacks `TextEncoder` (explicit
  `text-encoding` polyfill assigned to `globalThis` in index.js) and `crypto.subtle`
  (vendored `crypto.ts` uses `@noble/hashes/sha256` + `multiformats/hashes/digest`,
  never `multiformats/hashes/sha2`, which maps to WebCrypto under Metro's browser
  condition). Emulator reaches the host at `10.0.2.2`.
- `src/vendor/` copies of `demos/lib/hybrid` and `demos/app/lib/crdt-merge` must be
  re-synced manually if the upstream core changes — treat them as snapshots, not imports.

## Android functional parity work
- Reuse the existing `packages/mobile/src/node/api/` facades and signed `writeRecord` path;
  archived Socra-era screens predate the current account/record engine and must not be restored wholesale.
- `node/api/home.ts` aggregates joined-community proposals and votes through existing visibility gates;
  muted communities are excluded. Home and browse screens refresh on node-status changes (debounced).
- Background sync UI, including startup failures, belongs only at the bottom of Settings; no Home row.
  Enabled is a saved preference, not proof of a running service or a headless JS runtime.
- Poll create/publish and attributed voting (`castAccountVote`, moderation review polls only; it rejects
  anonymous votes) live in `node/api/votes.ts`; anonymous ballots use the separate token/relay path. `node/api/elections.ts` handles draft creation, self-nomination,
  owner approval, voting-window edits, scheduling snapshots and cancellation. Every write is engine-validated.
- Closed results use the vendored shared decision engine, including ranked rounds. Keep its implementation
  and the default alpha cooldown (0, unless explicitly overridden) synchronized with `demos/lib/core/`.
- Minimal share (`lib/core/records/share.ts`, vendored to mobile): the account-review family and
  account-targeted reports are always held (ADR 047); other community-less foreign records are still
  kept only on a share match, so "synced without error" does not mean a node stored a given record.
- An `anon-ballot` is checked against the voting window by its own signed timestamp only; a ballot sealed
  before close and relayed after close is stored and counted. Arrival is not bounded (open review item).
- Parity API tests use separate accounts from older fixtures: sharing accounts across all creation tests
  hits the genuine creation rate limit. Do not disable production limits to make tests pass.
- Changing a collaborator's role revokes the old grant and issues a fresh invitation. Only the invitee
  may accept, and the signed acceptance must preserve the offered role. Android can revoke/reinvite;
  desktop PATCH performs that sequence after UI confirmation. Never forge renewed acceptance.
- `cd demos && node scripts/restart-persistence-check.mjs` runs real FileAdapter write/read phases in
  separate processes and an isolated temporary data directory. It uses real fixture sigchains with a
  mocked unlocked signer; LAN discovery/bootstrap are disabled and no owner account is unlocked.
- `node/api/workspace.ts` and `screens/workspace.tsx` cover signed public profiles, community details,
  account invitations/leaving, rule-change proposals, documents and meetings. Rule changes never directly
  overwrite the effective rulebook. Device click-through and multi-device journeys remain unverified.
- Community delivery uses `demos/lib/core/community-delivery.ts` on both platforms. New institutions,
  packages and per-account approvals use canonical engine-enforced records; the desktop service bridge
  retains legacy submissions read-only rather than manufacturing member signatures.
- Canonical package payloads (including destination, electorate and rule snapshots) are frozen at creation.
  Manual delivery audit writes require approval after the deadline and the package creator's signature.
  Automatic packages must match the completed passing proposal. Historical reads use `historicalView`;
  clock skew, late-arriving records and multi-node convergence still need device/integration verification.
- Tag IDs equal their normalized slug, as required by the shared validator. Validate tag plans before
  writing and roll back newly-created catalog entries when proposal storage fails.
- Native proposal details include signed revision restoration, draft controls, decision handoff and local
  file picking/sharing. Attachment bytes are bounded to 10 MB, hash-checked and scoped to account/proposal;
  ordinary record sync transfers metadata, not file bytes. Opening/sharing hands files to another app.
- `rich-text.ts` is shared for plain-text previews; preserve the stored rich-text source during editing.
  Run vendor drift tests after any shared change; `node packages/mobile/scripts/sync-vendor.cjs` is the
  resync tool, but it deletes stale vendor files first, so review local changes before using it.
- The public site's header imports the approved pillar PNG from `demos/app/public/logo-color.png` as a
  static asset. Its mask uses solid `currentColor`, not a gradient. Site Jest includes `next-env.d.ts`
  for Next's static-image types. Keep source, automated, built and device-clicked claims separate.

## Bug reports
- There is no central demOS server, so every surface builds a JSON bundle the user previews and
  then delivers by hand. Bundle shape: `{kind:'demos-bug-report', version:1, surface, description,
  contact, system?, logTail?, screenshot?}` — keep the three surfaces' fields compatible.
  All surfaces offer "Open email draft" (`mailto:demos.beta.team@gmail.com`). Windows and the site
  prefill recipient and subject only; Android also puts the previewed JSON in the body (ADR 059).
  Nothing is ever sent automatically. The Contact placeholder is "Email if you want a follow-up".
- Web/desktop: Help → "Report a problem" (`components/help/report-problem.tsx`) opens a dialog —
  description, optional contact, tickable sysinfo (version/platform/`/api/device/status` +
  `/api/desktop/node` when present), session log tail, and a user-picked screenshot file (embedded
  as data URL up to 1.5 MB). Users download or copy the bundle into an email draft;
  `report-log.ts` installs an in-memory ring buffer of
  console.error/warn + window error/unhandledrejection at module load — nothing persisted, nothing
  sent without preview.
- Mobile: Settings → Transparency → "Report a problem" (route `bug-report`,
  `src/screens/bug-report.tsx`) — same bundle plus `surface:'android-app'`; one "Open email
  draft" button opens the mailto built by `src/node/report-email.ts` (`fitReportForEmail`:
  body = the previewed JSON, oldest log lines dropped with a note above 100,000 encoded chars). `src/node/report-log.ts` is the
  same ring buffer plus an `ErrorUtils` global-handler chain for uncaught JS errors.
- Public site: `/report` (`site/app/report/page.tsx` + `site/src/components/report.tsx`) —
  same bundle plus `surface:'public-site'`; download or copy the bundle to include in the email.

## Built-in global polls (ADR 046)
- Spec, benchmark and internal review notes: `docs/global-polls.md`. The polls are synthesized from
  `lib/core/gpolls.ts` (ids `gpoll-01`…`gpoll-20`, never renamed); they are not records.
  19 are shown: `gpoll-05` (eye color) is retired (ADR 064). To withdraw a poll, mark it `retired`
  in the catalogue; never delete or renumber. `GPOLLS` and `gpollById` cover current polls only and
  are what every screen and API uses; the `gpoll-answer` validator uses `gpollInCatalogue`, so
  answers from older versions to a retired poll still validate and relay.
- LSAG ring signatures in `lib/core/voting/ring.ts` (secp256k1, per-poll tag base). Ring entries, tags
  and poll-key pubKeys must be lowercase compressed SEC1 (`isCanonicalPointHex`). Any other encoding
  would let one person count twice.
- Records: `poll-key` (account-authored, versioned for re-wrap only) and `gpoll-answer` (signed by a
  one-time ballot key; in `ANON_TYPES`; share-exempt; also in `ENGINE_ENFORCED_TYPES` on desktop).
  The tally takes the highest signed `data.seq` (1..`GPOLL_CHANGE_MAX` = 200 — the first
  answer plus 199 changes) per tag, then cid.
- Results restarted in 0.1.6 (ADR 077): `GPOLL_RESET_AT` in `lib/core/gpolls.ts` (16 Dec 2026
  15:00 UTC). Answers stamped before it are refused on ingest, ignored by the tally and purged
  once at startup; a ring holding a removed account's key is refused. Test fixtures stamp answers
  as offsets after `GPOLL_RESET_AT`. Don't move it without an owner decision (it would drop or
  revive real answers).
  Never order or limit answers by timestamp: it is signer-chosen and nothing checks it. A seq not
  above the held one is `superseded` (terminal, before the ring check); stores delete non-winning
  answers via `nonWinningAnswerCids` under a per-(pollId, tag) keyed lock.
- Custody: desktop `app/lib/gpolls/`, Android `src/node/gpoll-*.ts`. A device creates the poll key
  without a prior pull only if it is the account's sole live device; backups carry `pollSecret`.
- Answers leave through the 2-hop relay outbox with strict-wait and are never stored by the sender.
  `GPOLL_RING_N = 16` is an owner decision; don't change it without one.
- `gpoll-answer` ingest carries a failure budget (`lib/core/records/verify-budget.ts`): 20 failed ring
  checks per source per hour, plus 500 per hour across all desktop push/relay sources. Pass
  `{ source }` (and `inbound: true` for push/relay) to `ingest`. Answer timestamps use
  `gpollTimestamp` (10-minute buckets); the gpoll outbox backs off 5→10 min, then the 20-min
  `relayRetryMs` ceiling (the first retry waits past worst-case two-hop relay delivery).
- Android defers ring-verify of `gpoll-answer` while the app is not in the foreground (owner
  2026-12-02): the pull parks them in a persisted queue (`demos.node.v2.gpollDeferred`, cap 2,000,
  dedupe by cid; a full queue floors the pull cursor so the record is re-served, never lost) and
  `pullOnce` drains up to 5 through normal `ingest` once foregrounded, plus one drain on the
  AppState→active transition. Superseded entries are removed without a verify; retryable refusals
  drop after 40 attempts. `getStatus().gpollCatchingUp` feeds a "catching up" line on the polls
  screens. The same change gave the mobile pull cursor the desktop's hold-back for retryable
  records ('unauthorized', 'peer-budget'; 40-refusal drop) — before it, a refused record was never
  re-served.
- The public site no longer carries `/global-polls` (or any browsing/explorer route): they were
  removed on 2026-12-06 and return 404 (owner decision; site scope is landing, Charter, download
  and report).
- `scripts/walkthrough-two-node.mjs` is only isolated if no other demOS node is running on the LAN
  (LAN discovery pulls in fixture stores). Its log goes to `walkthrough.txt` in the run's
  temporary evidence folder (printed at the end), or to `WALKTHROUGH_OUT` when set.

## Lab and test data (ADR 077, risk T-016)
Lab and bot runs once synced test accounts, global poll answers and a QA proposal onto the owner's
real PC. Real users must never see data that a genuine person did not create. Every lab, test or
bot run follows these rules:
- Use isolated data directories (for example a `demos-lab` folder in your home directory, or a temp dir).
  Never point a lab node, emulator or script at `%APPDATA%\org.demos.desktop\`, a real phone's
  app data or any data directory a genuine person uses.
- Keep lab nodes off the owner's network: bind to loopback, set `DEMOS_LAN_DISCOVERY=0`, and use
  lab-only ports. Never use the production ports (desktop 43179, LAN proxy 43180, discovery UDP
  43181, phone kit 43182) for lab nodes while a real device is on the same network.
- Never install a lab build on, or link a lab account to, a genuine person's device. With Tor (ADR
  084) a lab emulator is reachable from anywhere: never paste a lab device's connection link into a
  real device or the reverse, and build lab APKs with `EXPO_PUBLIC_DEMOS_STARTER_PEERS=` (empty) so
  they never contact built-in relay nodes. From 0.1.7 the built-in list (`entry-nodes.json`) holds the
  steward's devices (0.1.8: the steward's phone first, then the desktop): lab desktop servers need `NEXT_PUBLIC_DEMOS_STARTER_PEERS=` at build time, and
  running a packaged runtime for release checks needs `DEMOS_TOR_BIN=none` (no Tor, so it cannot
  reach the list). Never create
  accounts, communities, proposals, polls, elections or votes on a real device or real account for
  testing, and never answer a global poll from a test account on a device that can reach real peers.
- Name test accounts and content so they are recognisable (Fixture, Lab, Synthetic, `[QA]`), and add
  any test account that does reach a real device to the removal list (ADR 077) before the next release.
- Check for test data before every release: the go/no-go list has an item for it, and test or bot
  data visible to real users is a release blocker.
- Stop lab nodes, emulators and background shells when a run ends, and ask the owner before
  deleting lab data from the owner's PC.
- **Never change the Windows clock.** Lab time is a per-process offset (`NODE_OPTIONS=--require
  clock.cjs`, see `round2-evidence/labdata-5d13/`) and the emulator's own clock. Moving the host
  clock future-dated 41 commits and silenced the real app's update check (2026-12-15).
- The removal list is `lib/core/records/removed.ts` (vendored to mobile): refused on every ingest
  path and purged once at startup (`removal-purge.ts`). `removed-release.test.ts` fails if a listed
  account or record appears in any shipped file.

## Known limitations (not yet addressed)
- **Scale (deferred, ADR 048 draft in `docs/scale-architecture.md`).**
  - **Today:** every node pulls and holds all public data and verifies every global-poll answer.
    That's fine for the team alpha, not beyond.
  - **Owner direction (2026-12-02):** whole-population scale; sharding; phones-only must work;
    desktop and Raspberry Pi helpers optional; iOS in scope; all shared data.
  - **Now:** only the optional Linux/Raspberry Pi helper node is in scope (0.1.9). It is not the
    ADR 048 storage design. Phones-first sharded placement, routed sync and repair, global-poll
    totals and iOS are deferred until after 0.1.9.
  - **Until that work resumes,** don't build parts of it piecemeal, and don't make changes that
    would make it harder later (for example, assumptions that every node holds everything, beyond
    what already exists).
- Vote receipts (M4a, ADR 036) are the ballot version's CID, checked against the community log and
  counted set (`lib/vote-verification.ts`, `lib/core/records/inclusion.ts`). They prove inclusion,
  not secrecy for attributed ballots, which stay linked to accounts; anonymous poll and election
  ballots (M4b) are not. Never publish a commitment's nonce, and never
  log a sealed record's inner CID in the open log (it is a guessable hash of plaintext).
  Unused placeholder hash/proof APIs were removed from `app/lib/hybrid/crypto-utils(.viem).ts`;
  use the canonical CID/signature utilities in `demos/lib/hybrid/crypto.ts` for record integrity.
- Decrypted envelopes project only after inner signature/CID, signer binding and engine validation
  (`checkInner` in `app/lib/records/envelopes.ts` and `packages/mobile/src/node/envelopes.ts`); keep both in step.
  Expensive projections are paced (35aa856: ~25% duty cycle, a deferral of at most 5 s), so on a
  slow device (or CI) one read can omit a record that a read a few seconds later shows. A member's
  own write is never paced. Tests that read right after ingest must allow for this (see
  `seesWithinPacing` in `m4b.test.ts`). The desktop type check also scans staged build copies under
  `src-tauri/`; errors there after a release build are not source errors.
- No blockchain is used; `demos/contracts/` is an unused prototype.
- Moderation removal (`api/reports/route.ts`, M6b / ADR 041) passes only once the review poll has
  closed with For > Against and the community's own quorum; review votes are attributed.
- Legacy PGP generation and private-key upload/download are disabled (410). Public-key upload
  (`/api/user/keys`) has no key-format validation and has not been security-reviewed.
