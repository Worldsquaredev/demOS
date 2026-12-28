# demOS — contributor start here

## Layer 0: rules for every assignment

demOS is free, decentralized governance infrastructure. [Charter 1.2](demos/app/lib/charter.ts)
governs mission and principles. [GOVERNANCE.md](GOVERNANCE.md), [CONTRIBUTING.md](CONTRIBUTING.md)
and [SECURITY.md](SECURITY.md) govern decisions, contributions and vulnerability handling.
The code license is [AGPL-3.0-or-later](LICENSE). Every commit needs the submitting human's DCO
`Signed-off-by`. Verify implementation against code, tests and runtime evidence, not historical notes.

**Before work:** identify the active assignment, applicable instructions, branch, HEAD and
unrelated changes. A settled product decision, ADR, past approval or example command does not
authorize execution. Work under explicit owner plan approval only within its defined scope,
boundaries, completion conditions and expiry or revocation rules, or obtain action-specific
approval. Stop if the next action falls outside that authorization. Preserve governance and
reserved owner actions: pushing, opening PRs, merging, releasing, publishing, deploying, installing
dependencies, granting access and using owner devices require explicit approval. No standing
authorization is inferred.

**Public/private boundary:** The steward keeps private operational records, current state,
approvals, strategy, risks and runbooks elsewhere. Contributors do not need access. Do not copy
private material, owner paths or key locations here, or publish private material or broaden access
without explicit owner approval.

**Release truth:** [CHANGELOG.md](CHANGELOG.md) and Git tags are the sources for version history
and source identity. A tag identifies a commit; build evidence identifies artifacts and their
provenance; publication needs a public release record and files; website deployment needs live
content evidence. Merging proves none of these. Source tag `v0.1.9` points to `2253613`
(2026-12-26). The separate binaries tag
[`v0.1.9-beta.12`](https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.9-beta.12)
lists Windows, Android, helper, source, manifest and checksum assets (built files publicly listed,
not a fresh verification of their contents or provenance). The
[live changelog](https://demos.us.com/changelog/#0.1.9) displays 0.1.9 and its release record
(website deployed; not proof of rollout to devices). Follow [RELEASING.md](RELEASING.md) for
future releases.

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

## Keep these 0.1.9 invariants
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

## Layout and commands
- The Next.js 15 project root is `demos/app/`. Real route sources live in `demos/app/<route>/`;
  `demos/app/app/<route>/` holds two-line re-export stubs. A new route needs both files.
- The app compiles with Babel (`demos/app/babel.config.js`), so `next/font` is unavailable.
  Fonts load from Google Fonts via `<link>` in `layout.tsx` (a CSS `@import` is ignored there).
- Dev server: `cd demos/app && npm run dev`. For isolated storage use
  `DEMOS_DATA_DIR=.data-screens NEXT_DIST_DIR=.next-screens npx next dev -p 3100` in `demos/app`.
  Isolated storage is not network isolation. Restore generated `tsconfig.json` / `next-env.d.ts`
  changes. For stale caches after a move use a fresh `NEXT_DIST_DIR` or clear only the generated
  cache; restart dev after editing `tailwind.config.ts`.
- Typecheck: `cd demos/app && node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit --incremental false --pretty false`.
  Inspect generated `.next*/types` diagnostics before dismissing them. `next build` skips type
  errors in this app; do both if authorized and applicable. Site builds rewrite `site/tsconfig.json`; restore it.
- App tests: `cd demos && node node_modules/jest/bin/jest.js --config jest.config.cjs --runInBand`
  (not from `demos/app/`). Check both `Test Suites:` and `Tests:`; see
  [lab verification](docs/LAB_ISOLATION.md#verification-procedures).
- Mobile tests: `cd packages/mobile && node ../../node_modules/jest/bin/jest.js` (root Jest,
  `@react-native/jest-preset`; only `mock*` variables in `jest.mock` factories). Keep
  `experiments.tsconfigPaths: false` and no `react` path mapping; Metro would break.
- Records (M2): write through `app/lib/records/write.ts` (`writeRecord`), which stamps authorship and
  runs the shared engine (`lib/core/records`) before persisting. Types listed in
  `app/lib/records/enforced.ts` are engine-enforced on local writes and ingest. Older fixture suites
  may call `optOutOfEngine()` (Jest-only); new tests must not.
- Two-node sync: `node scripts/walkthrough-two-node.mjs` from root, on an isolated network
  (ports 3150/3151); restore generated Next config changes.
- Cleanup: stop servers, browsers, emulators and shells you started. Remove your temporary files
  or move useful evidence outside the repo. Restore only your generated changes. After merge,
  remove worktrees you created; see [BUILDING.md](BUILDING.md#worktrees-and-cleanup) for safe
  Windows cleanup. Never delete owner data or someone else's work. Ask if unsure.

## Honesty and neutrality rules (Charter Art. III, VII)
- Feature readiness has one source: `lib/feature-status.ts` (guarded by `feature-status.test.ts`).
  Update a status only after the behavior ships and is verified.
- Public copy is checked by `lib/public-copy.test.ts`; add new public copy files to its list.
- Label any demonstration data as illustrative. Never add fabricated metrics or sample activity.
- Ballots and results style every option identically; a leader is a text label, never a color,
  animation, or celebration. Elections always carry the "Unverified" notice.
- Homepage photography: real photos only (owner direction) — on the public site (`site/`).
- Update shared Help & tips and tours in the same change when a screen, label or answer changes.
  Check both against what shipped before the changelog, packaging and publishing at the end of each
  round. See [Help and site notes](docs/SUBSYSTEM_NOTES.md#help-tours-and-site).
- Follow the [editorial guide](docs/WEBSITE_EDITORIAL_GUIDE.md) for public-site copy and all
  releases, including patches and emergencies. Headline and Summary are required; drafts cannot be
  deployed. Editorial quality, audience relevance, transparency and owner approval matter, not just a
  passing build.

## Lab isolation is mandatory
Read [Lab isolation](docs/LAB_ISOLATION.md) before any lab, test or bot run. Use fixture-only data
and accounts, loopback and lab-only ports, no real peers or devices, and no Tor starting points
or discovery routes to them. Do not use production ports 43179–43183 on a real-device network.
Android unlock can open 43181/43183 even with `DEMOS_LAN_DISCOVERY=0`; use an offline history
overlay or stop at the PIN. Never change the host clock. Test data reaching real users blocks release.

## Definition of done
Leave enough verified documentation for an independent agent with no conversation history to
continue safely: record scope, results, evidence and open limits. Keep the changelog draft current
for user-facing changes. Update [BUILDING.md](BUILDING.md) or [lab rules](docs/LAB_ISOLATION.md)
when commands or gotchas change, Help and tours when the UI changes, and the private
`CURRENT_STATE.md` when authorized work in private docs changes current state. Flag uncertainties
as such. Owner review of both changelog presentations is required before release.

## Documentation map

| Layer | Read when | Entry points |
|---|---|---|
| 0 — Always on | Every assignment | This file; Charter, governance, contribution and security rules above |
| 1 — Orientation | Finding the current source, workflow or evidence | [README](README.md), [documentation map](docs/README.md), [CHANGELOG](CHANGELOG.md) |
| 2 — Task reference | Before the relevant work | [Building](BUILDING.md), [Lab isolation](docs/LAB_ISOLATION.md), [Desktop](docs/DESKTOP.md), [Mobile](docs/MOBILE.md), [Subsystems](docs/SUBSYSTEM_NOTES.md), [Releasing](RELEASING.md), [Editorial policy](docs/WEBSITE_EDITORIAL_GUIDE.md) |
