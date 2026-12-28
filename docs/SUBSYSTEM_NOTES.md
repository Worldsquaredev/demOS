# Subsystem notes

Read [AGENTS.md](../AGENTS.md) first. Load only the sections relevant to your task.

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

## Help, tours and site

- Help & tips and product tours are shared content (`demos/lib/core/help/content.ts` and
  `demos/lib/core/help/tours.ts`), vendored to mobile. `help.test.ts` fails for missing
  targets (`data-tour` on desktop, `useTourTarget` / `<TourTarget>` on phones), but cannot tell
  whether the words are still true.
- Follow the [editorial guide](WEBSITE_EDITORIAL_GUIDE.md) for public-site copy and releases.
  `DEMOS_SITE_PREVIEW_DRAFTS=1 npm run build` in `site/` produces an owner-review preview that
  `deploy-check` refuses. Wording that depends on outside facts ("open source", team-only testing,
  scanner-free releases) is switched in `site/src/lib/publication.ts` and `site/src/lib/site-facts.ts`,
  not edited in place.
- The site must request nothing from a third party (fonts are in `site/public/fonts`). Don't
  render a dialog inside a `<p>`: the hydration error resets the dark theme.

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
