# Mobile (Android, Expo SDK 58 / React Native 0.88)

Read [AGENTS.md](../AGENTS.md) first. Follow [Lab isolation](LAB_ISOLATION.md) before running a node.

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
  removed before release). Shares are by group (`groupShare`, index from the network DID). Settings → Network: Support the network (off = Tor client only, not listed), Also on mobile data, Your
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
  has not, is listed per journey in the steward's private project status (2026-11-20/21 lab entries); that evidence is
  one emulator against two synthetic desktop fixtures, not real hardware.
- Background duty: local Expo module `modules/background-sync/` adds a dataSync foreground
  service and native SharedPreferences (default enabled). Android requires the service's notification and
  shows it even on a hidden channel (Android 15), so it is on the lowest-priority channel
  `demos-sync-quiet`, dismissible, and Settings → Network → Background sync → "Hide the background-sync notice"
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
  (`npx expo prebuild -p android --clean`) and git-ignored. The `with-entry-file.js` config plugin sets
  `entryFile = file("${projectRoot}/index.js")` in `android/app/build.gradle`.
  On Windows the Gradle task passes the entry as a path relative to the app root and the
  Expo CLI resolves it against the workspace root (`packages/`): `index.js` lands on the
  `packages/index.js` shim, which forwards to `./mobile/index.js`. Metro can only read it
  because `metro.config.js` adds `packages/` to `watchFolders` — do not remove that line.
- Dependencies hoist into `packages/node_modules` from `packages/package-lock.json`;
  `metro.config.js` no longer pins copies. If a second React or React Native copy appears (the
  release app then crashes at startup), fix the lockfile.
- Builds run directly in `packages/mobile` (use a short checkout path on Windows).
  Prerequisites: `npm ci -w mobile --ignore-scripts` in `packages/` first (hoisted deps
  resolve only within that tree), then `android/gradlew.bat assembleRelease` with
  `JAVA_HOME` (JDK 17) and `ANDROID_HOME`/`ANDROID_SDK_ROOT` set. SDK lives at
  `%LOCALAPPDATA%\Android\Sdk` (cmdline-tools `latest` + platform 37 + build-tools 37.0.0; Node versions in `BUILDING.md`).
- The output is `android/app/build/outputs/apk/release/app-release.apk`;
  check its timestamp and SHA-256 before copying it anywhere (a stale copy was once shipped to
  `public/downloads/`).
- Official release APKs are signed with the **permanent release key**
  (ADR 030/052): `plugins/with-release-signing.js` applies `demos-release.jks` (alias
  `demos-release`) whenever `DEMOS_UPLOAD_STORE_FILE` is set in `~/.gradle/gradle.properties`
  (falls back to the debug key when unset — never ship that build; a differently-signed update is
  refused by Android and an uninstall deletes the device's data and node key). `versionCode` in
  `app.json` must rise with every release; updates signed with the same key keep data.
  The official APK's share kit carries the same-release Windows bootstrap installer (W0), the
  helper package and the manifest; see the [release kit guide](../demos/app/desktop/RELEASE-KIT.md).
  The launcher icon is an adaptive icon (`packages/mobile/assets/launcher-foreground.png`,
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
- Background sync UI, including startup failures, belongs under Settings → Network (ADR 099),
  not on Home.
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
