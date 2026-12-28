# Lab isolation

Read [AGENTS.md](../AGENTS.md) first. These rules cover every lab, test and bot run.

## Lab and test data (ADR 077, risk T-016)
Lab and bot runs once synced test accounts, global poll answers and a QA proposal onto the owner's
real PC. Real users must never see data that a genuine person did not create. Every lab, test or
bot run follows these rules:
- Use isolated data directories (for example a `demos-lab` folder in your home directory, or a temp dir).
  Never point a lab node, emulator or script at `%APPDATA%\org.demos.desktop\`, a real phone's
  app data or any data directory a genuine person uses.
- Keep lab nodes off the owner's network: bind to loopback, set `DEMOS_LAN_DISCOVERY=0`, and use
  lab-only ports. Never expose production ports 43179–43183 (desktop, LAN proxy, discovery UDP,
  phone share kit, phone relay) to a network reachable by any real device. A lab emulator which
  cannot avoid a fixed port must be isolated at the network boundary.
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
  clock.cjs`) and the emulator's own clock. Moving the host
  clock future-dated 41 commits and silenced the real app's update check (2026-12-15).
- The removal list is `lib/core/records/removed.ts` (vendored to mobile): refused on every ingest
  path and purged once at startup (`removal-purge.ts`). `removed-release.test.ts` fails if a listed
  account or record appears in any shipped file.

## Verification procedures

- Slow-machine check: to reproduce CI-only timing failures, add a setup file that wraps
  `CryptoUtilsViem.verifySignedObject` with a 40 ms delay (2026-12-17); tests must wait for
  state, never count duty passes (m4b4.test.ts `until`).
- T-018 benchmark: `demos/app/lib/governance/roles-catchup.bench.ts` replays a lab node's
  records and times the Roles derivations; it is skipped unless `T018_LAB_DIR`,
  `T018_COMMUNITY`, `T018_PIN` (and `T018_OFFSET_MS` for lab time) are set, and runs with
  `--testMatch '**/roles-catchup.bench.ts'`. `T018_COUNT=1` counts view reads by type.
- Tests: `cd demos && node node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand`
  Run from `demos/`, not `demos/app/`. Historical counts are recorded in the steward's private project status.
  Read the `Test Suites:` line as well as `Tests:`: a suite that fails to load is missing from
  `Tests:`. When proving a test is red on the old code, swap the old file contents in and back
  (`git show <rev>:<path>`); never `git stash` / `stash pop` in a checkout that has an existing
  stash (a pop after an empty push applied an old stash on 2026-12-16).
  `jest.setup.js` gives each worker its own temp `DEMOS_DATA_DIR`; device-account setup runs scrypt,
  so `testTimeout` is 30 s. Tests that need real accounts use `app/test-utils/accounts.ts`.
- The two-node walkthrough uses fixture data and ports 3150/3151, but LAN discovery can find
  other nodes; run only on an isolated network with no other demOS nodes. Its log is
  `walkthrough.txt` in the printed temporary evidence folder, or the path set by `WALKTHROUGH_OUT`.

## Android lab observations

**Applicability:** Android emulator testing and local update rehearsals, not production builds or
owner devices. **Verification status:** observed in prior lab sessions on 2026-12-11; not
re-verified in the documentation pass.

- Use an API 35 x86_64 AVD with KVM and SwiftShader, a loopback-only network namespace, and its own
  ADB server. Offline Debug builds need the React Native `react-android` and `hermes-android` Debug
  AARs from Maven Central cached ahead of time; do not open network access for the running emulator.
- Unlock can open 43181 and 43183 even with `DEMOS_LAN_DISCOVERY=0`. Use a lab-only offline history
  overlay that keeps those network paths disabled, or stop at the PIN. The env var alone is not
  evidence of isolation.
- For isolated update rehearsals, drop `android:testOnly` from the test artifact and set both release
  version inputs in `packages/mobile/app.json` (`expo.version` and `expo.android.versionCode`, which
  generate Android `versionName` and `versionCode`). Use matching test signing keys.
