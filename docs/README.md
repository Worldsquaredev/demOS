# Documentation map

Many documents in this repository predate the demOS rebuild (Nov 2026) and describe the
Socra-era design: wallet sign-in, blockchain anchoring, gamification, Electron, mock
backends. Read them as history, not as a description of the current system.

## Current (Dec 2026)

- `README.md` — what demOS is, how to build it, and where the license, governance and
  contribution documents are.
- `GOVERNANCE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `TRADEMARKS.md`,
  `PROVENANCE.md` — how the project is run, how to contribute, how to report a vulnerability,
  and where the code came from.
- `RELEASING.md` — the public release procedure, including license compliance.
- `BUILDING.md` — how to build the desktop and Android apps from source.
- `docs/legal/DEPENDENCY_LICENSE_AUDIT.md` — third-party license audit.
- `AGENTS.md` — layout, commands, desktop (Windows, Tauri 2), Android, lab rules, known limitations.
- `CHANGELOG.md` — what changed in each version; source of the site's `/changelog` and release notes.
- `demos/app/lib/feature-status.ts` — the single source for what each feature's readiness is.
- `demos/app/desktop/RELEASE-KIT.md` — signed share kits, release manifest, nearby and online
  updates (M7).
- `site/README.md` — the read-only public site (landing with the Charter dialog, download, report, changelog) and its
  Cloudflare Pages deploy.
- `demos/app/api/submissions/COMMUNITY_ROUTES.md` — community submission routes.
- `site/public/images/use-cases/README.md` — homepage photography rules.
- `demos/app/public/NOTICE.txt` — generated third-party notices.

- `docs/global-polls.md` — built-in global polls: catalogue, protocol, crypto review (ADR 046).
- `docs/governance.md` — governance design shipped in 0.1.6: rules, guardrails, records, flows (ADR 066–071).
- `docs/OWNER_DESKTOP_RENDEZVOUS_SETUP.md` — owner guide for running the desktop as a rendezvous node.
- `docs/scale-architecture.md` — draft ADR 048, the planet-scale phones-first architecture.
  Deferred by the owner on 2026-12-02; it records the owner's intent for when the work resumes.

- `demos/app/lib/charter.ts` — Charter 1.2 text (shown at `/charter`; mirrored in `packages/mobile/src/charter.ts`).

The alpha plan and go/no-go, project status, owner decisions, approvals, the risk register and
the owner's alpha runbook are kept outside this repository in the steward's private project
documents. Decisions are published in `governance/decisions/` as they are reviewed
(`GOVERNANCE.md`).

## Historical (2025, Socra era)

Everything else: `docs/history/SOCRA_README_2025.md` (the 2025 README), `DEMOS_MASTER_PLAN.md`, `SOCRA_MASTER_PLAN.md`,
`DEPENDENCY_UPDATE_PLAN.md`, this folder's
other files (except the four listed above), `demos/docs/`, `demos/cplan.md`, `demos/pns.md`, `demos/MIGRATION-GUIDE-P2P.md`,
`demos/DEMOS_IMPLEMENTATION_PLAN.txt`, the READMEs under `demos/lib/` and
`demos/app/{components,docs,lib/gamification}/`, and `packages/mobile/plan.md`. Their alpha
and beta criteria are superseded.
