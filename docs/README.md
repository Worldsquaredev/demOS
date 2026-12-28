# Documentation map

Many documents in this repository predate the demOS rebuild (Nov 2026) and describe the
Socra-era design: wallet sign-in, blockchain anchoring, gamification, Electron, mock
backends. Read them as history, not as a description of the current system.

## Layer 0 — Start here

- [AGENTS.md](../AGENTS.md) — rules and approval boundaries for every assignment. Start here
  with any editor, tool or development agent.

## Layer 1 — Project orientation

- [README.md](../README.md) — what demOS is, how to build it, and where the license, governance and
  contribution documents are.
- `GOVERNANCE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `TRADEMARKS.md`,
  `PROVENANCE.md` — how the project is run, how to contribute, how to report a vulnerability,
  and where the code came from.
- [RELEASING.md](../RELEASING.md) — the public release procedure, including license compliance.
- [CHANGELOG.md](../CHANGELOG.md) — what changed in each version; source of the site's `/changelog` and release notes.
- [Feature status](../demos/app/lib/feature-status.ts) — the single source for each feature's readiness.

## Layer 2 — Task references

- [BUILDING.md](../BUILDING.md) — building the desktop and Android apps from source.
- [LAB_ISOLATION.md](LAB_ISOLATION.md) — mandatory isolation, fixture, clock and cleanup rules.
- [DESKTOP.md](DESKTOP.md) — Windows/Tauri runtime, packaging, share kits and update notes.
- [MOBILE.md](MOBILE.md) — Android runtime, builds and parity constraints.
- [SUBSYSTEM_NOTES.md](SUBSYSTEM_NOTES.md) — design, Help and tours, reporting, global polls and known limits.
- [WEBSITE_EDITORIAL_GUIDE.md](WEBSITE_EDITORIAL_GUIDE.md) — changelog, owner review and release copy.
- `docs/legal/DEPENDENCY_LICENSE_AUDIT.md` — third-party license audit.
- `demos/app/desktop/RELEASE-KIT.md` — signed share kits, release manifest, nearby and online
  updates (M7).
- `site/README.md` — the read-only public site (landing with the Charter dialog, download, report, changelog) and its
  Cloudflare Pages deploy.
- `demos/app/api/submissions/COMMUNITY_ROUTES.md` — community submission routes.
- `site/public/images/use-cases/README.md` — homepage photography rules.
- `demos/app/public/NOTICE.txt` — generated third-party notices.

- `docs/global-polls.md` — built-in global polls: catalogue, protocol, crypto review (ADR 046).
- `docs/governance.md` — governance design shipped in 0.1.6: rules, guardrails, records, flows (ADR 066–071).
- `docs/scale-architecture.md` — draft ADR 048, the planet-scale phones-first architecture.
  Deferred by the owner on 2026-12-02; it records the owner's intent for when the work resumes.

- `demos/app/lib/charter.ts` — Charter 1.2 text (shown at `/charter`; mirrored in `packages/mobile/src/charter.ts`).

The alpha plan and go/no-go, project status, owner decisions, approvals, the risk register and
the owner's alpha runbook are kept outside this repository in the steward's private project
documents. Decisions are published in `governance/decisions/` as they are reviewed
(`GOVERNANCE.md`).

## Historical (not current authority)

- [Desktop rendezvous setup](OWNER_DESKTOP_RENDEZVOUS_SETUP.md) is retained for history. Current
  discovery uses Tor starting points and same-LAN discovery, not hosted rendezvous.
- Socra-era material: [2025 README](history/SOCRA_README_2025.md), `DEMOS_MASTER_PLAN.md`, `SOCRA_MASTER_PLAN.md`,
`DEPENDENCY_UPDATE_PLAN.md`, this folder's old backend, testing and technology-comparison guides,
`demos/docs/`, `demos/cplan.md`, `demos/pns.md`, `demos/MIGRATION-GUIDE-P2P.md`,
`demos/DEMOS_IMPLEMENTATION_PLAN.txt`, the READMEs under `demos/lib/` and
`demos/app/{components,docs,lib/gamification}/`, and `packages/mobile/plan.md`. Their alpha
and beta criteria are superseded.

## Proposed documentation checks (not wired into CI)

- Start with a read-only local check: resolve relative Markdown links and anchors against tracked
  files, report pre-existing failures separately, and track explicitly historical or generated
  references without treating them as current instructions.
- Enforce a 12,000-byte UTF-8 budget for Layer 0, report Layer 1 size, and require all Layer 2 entry
  points to be reachable from the map.
- Track where each authorization, lab safety, release approval and migration requirement lives;
  flag missing links or wording drift for human review. Treat historical decisions as evidence,
  not permission. Keep any private coverage manifest private.
- Check changelog structure against the existing parser policy. Compare tags, public release
  records and deployed content separately in an opt-in read-only release check; no network status
  can grant permission or certify an artifact's provenance.
- Review advisory output before proposing any CI gate. Keep publicity, classification, editorial
  judgment and release approvals with the owner; automation does not replace them.
