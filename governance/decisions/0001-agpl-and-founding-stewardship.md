# 0001. License demOS under AGPL-3.0-or-later with a founding stewardship

- **Status:** accepted
- **Date:** 2026-12-17
- **Decided by:** Josef Sellers, the sole copyright holder at the time, as Founding Steward

## Context

Charter 1.2 describes demOS as open-source (Preamble, Article III) and held in stewardship rather
than possession (Article VI). Until this decision the code had no license and its repository was
private. The project distributes its apps peer to peer (share kits and nearby updates) as well as
through GitHub Releases, so every user who passes a kit on is distributing the software.

## Decision

1. **Code:** AGPL-3.0-or-later. **Documentation:** CC BY-SA 4.0. **The Charter text:**
   CC BY-ND 4.0. **The demOS name and logo:** trademarks under `TRADEMARKS.md`.
2. **Contributions:** the Developer Certificate of Origin 1.1, inbound = outbound. There is no
   contributor license agreement and no copyright assignment.
3. **History:** the public repository starts from a single commit. The earlier history stays in a
   private archive (`PROVENANCE.md`).
4. **Governance:** a time-limited founding stewardship with an exhaustive list of reserved powers,
   public reasons for their use, and measurable conditions for handing control to the community
   (`GOVERNANCE.md`).

## Reasons

- **AGPL, not GPL or a permissive license.** demOS runs as networked nodes. The AGPL's
  network clause (section 13) keeps modified versions that people use over a network open to
  those people. Comparable civic platforms use it: Decidim (Barcelona), CONSUL Democracy (Madrid)
  and Loomio.
- **"Or later".** Lets the project adopt a future FSF version without contacting every
  contributor.
- **DCO, not a CLA.** Contributors keep their rights, in keeping with stewardship rather than
  possession (Article VI) and independence (Article IV). The cost is that the project can't
  relicense other people's contributions.
- **Single-commit start.** Keeps the owner's personal details and private operational notes out
  of public history (Article VII balances transparency with privacy and security).
  `PROVENANCE.md` records what was left out and why.
- **Founding stewardship.** A young project needs one accountable person to keep releases and the
  signing keys safe. Article VI requires that this be temporary and lead to community governance.

## Alternatives considered

- **AGPL-3.0-only.** A future version would need every contributor's consent.
- **AGPL with a CLA.** The steward keeps relicensing power, but this conflicts with Articles IV
  and VI.
- **Publishing the full history.** Keeps every commit hash, but exposes personal details and key
  custody notes.
- **A permissive license.** A closed fork could run the network without returning its changes.

## Consequences

- Every release must carry the license and tell recipients where the exact source is, including
  copies passed on peer to peer (AGPLv3 section 6(e)). See `RELEASING.md`.
- The proprietary Google libraries found in the Android app were removed rather than given an
  AGPL exception (decision 0002).
