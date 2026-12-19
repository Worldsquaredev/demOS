# demOS governance

Status: founding period (Phase 1). Adopted by the Founding Steward on 2026-12-17.

demOS is held in stewardship, not possession (Charter 1.2, Article VI). This document explains
who decides what today, the limits on those powers, and the measurable conditions under which
control passes to the community. Charter 1.2 governs everything here. If this document conflicts
with the Charter, the Charter wins.

## 1. Roles

| Role | Who | What they do |
|---|---|---|
| **Founding Steward** | Josef Sellers | Holds the reserved powers in section 2. Appoints and removes Maintainers until Phase 3 |
| **Maintainers** | Appointed by the Steward on merit, after at least 3 months of sustained, constructive contribution. Listed in `MAINTAINERS.md` | Review and merge in their areas (`.github/CODEOWNERS`), triage issues, prepare release candidates, handle conduct reports |
| **Contributors** | Anyone whose contribution carries a DCO sign-off (`CONTRIBUTING.md`) | Propose changes, review, comment on RFCs, take part in advisory polls |
| **Security Response Team** | The Steward plus at least one trusted Maintainer once one exists | Handles private vulnerability reports (`SECURITY.md`) |

Removing a Maintainer requires a written reason recorded in the decision log, except where the
reason would expose a conduct reporter.

## 2. Reserved powers of the Founding Steward

This list is exhaustive. Any power not listed belongs to the normal process in section 4.

1. Final approval of merges to `main` and of every release, including a veto.
2. Administration of the official repository and its settings, rulesets, integrations and secrets.
3. Custody and use of the release-manifest signing key and the Android release key, and their rotation.
4. Decisions about the demOS name and logo (`TRADEMARKS.md`), the official website and the
   official update channel.
5. Proposing amendments to the Charter. Adopting one follows section 4.3.

The license protects everyone's freedom to fork. These powers cover only the **official** demOS
project: its repository, releases, signing keys and name. They give no control over forks.

## 3. Duties that bind the Steward

These follow from Charter Articles III (Trust), IV (Independence) and VII (Transparency):

- **Reasons in public.** Every veto, every rejection of a Maintainer's recommendation and every
  use of a reserved power that affects contributors is recorded with written reasons in
  `governance/decisions/`. A reason is withheld only where publishing it would harm someone's
  privacy or safety, or disclose an unfixed vulnerability. In that case it is published once that
  risk has passed.
- **No capture by interests.** demOS is not monetized. It carries no advertising and sells no data.
  No funder, employer or other project of the Steward may steer its design, its governance
  defaults or what users see.
- **No growth of power.** The reserved powers can't be enlarged except through the Charter
  amendment process in section 4.3.
- **Yearly report.** Once a year the Steward publishes a stewardship report. It covers the
  decisions taken, how far the transition conditions in section 5 have been met, the state of key
  custody (never the key locations), and the continuity arrangements.
- **Continuity.** The Steward keeps a sealed continuity instruction with a trusted person. If the
  Steward becomes unable to act, it gives the Maintainers the means to keep the project and its
  update channel safe, and to start Phase 2. The trusted person's identity and the instruction's
  contents are private. Whether the instruction exists is reported each year.

## 4. How decisions are made in the founding period

### 4.1 Routine changes
Bug fixes, tests, documentation and contained features are decided by **lazy consensus** on the
pull request. One Maintainer approves, a code owner reviews, checks pass, and no unresolved
objection remains after 72 hours (or sooner, if every relevant code owner has approved).

### 4.2 Significant changes
These go through an RFC in `governance/rfcs/`:
- the sync or record protocol, cryptography, identity or voting
- the governance engine and its guardrails
- licensing, and any dependency under a license type not already in use
- the update and release path
- public claims about security or privacy

The RFC gets at least **14 days** of public comment, then a decision by the Steward with written
reasons, recorded in the decision log.

### 4.3 Charter amendments
1. An RFC with the exact text.
2. At least **30 days** of public comment.
3. An advisory poll of the community, run on demOS itself, with the result published.
4. Adoption by the Steward with written reasons. From Phase 3, adoption passes to the Steward
   Council and the Steward's veto ends.

The Charter's principles can be made clearer or stronger. An amendment that weakens a principle
must say so plainly in its title.

## 5. Transition to community governance

Each phase starts when **all** of its conditions are met. Within **90 days** of the conditions
being verifiably met, the Steward starts the next phase by RFC. If the Steward does not, the reason
is published. Each transition is recorded in the decision log.

| Phase | Entry conditions | What changes |
|---|---|---|
| **1. Founding** (now) | Public release of the source | Sections 1 to 4 as written |
| **2. Shared maintenance** | At least 3 active Maintainers other than the Steward, at least 2 of them unaffiliated with each other or with the Steward, and at least 6 months of their activity | Maintainers merge in their areas without the Steward's approval. A second person joins the Security Response Team. Releases move to **multi-party signing** (a threshold or co-signing scheme), so no single key can push an update. The repository may move to a GitHub organization with finer roles |
| **3. Steward Council** | At least 5 Maintainers from at least 3 independent affiliations, 12 months in Phase 2, and a written Council charter adopted by RFC | An elected **Steward Council** of 5 to 7 seats with staggered terms. The counting method comes from demOS's own governance catalogue (for example, single transferable vote). The Founding Steward holds one seat with no veto. The reserved powers pass to the Council. Signing keys are reissued under Council custody |
| **4. Community governance** | A legal home (a fiscal sponsor, foundation or cooperative), and the trademark assigned to it | The community of users and contributors elects the Council using demOS. Charter amendments are adopted by the community through the process the Council charter sets |

**Anti-capture.** In every phase, no single organization (an employer, funder or affiliated
group) may hold a majority of Maintainers or Council seats. The Charter binds every phase.

## 6. Records

- `governance/decisions/`: numbered decision records (what was decided, by whom, why, and which
  alternatives were considered).
- `governance/rfcs/`: proposals for significant changes and Charter amendments.
- Decisions made before the public release live in the Steward's private project records. They
  are published here once they have been reviewed for privacy and security.
