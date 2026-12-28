# Website editorial guide

How demOS writes about its releases and keeps demos.us.com true. Consult this during every
release. The website was last restructured in December 2026 from an owner-approved brief; settled
design decisions from that brief are not reopened here.

## Scope: every published release

This guide is the authoritative changelog policy. The framework set in the December 2026 website
revision is a permanent project standard. It applies to 0.1.8 and every later release: major and
minor releases, patches, maintenance releases and emergency fixes alike. Anyone preparing or
changing a release announcement reads this guide first and follows it; no release is published
until the checks under "Before publication" are done and the owner has approved the wording.
Other documents (`RELEASING.md`, `site/README.md`, `AGENTS.md`) point here rather than repeat it.

## Who we write for

Write equally for existing users and community organizers, then for prospective users, technically
curious readers and developers. For each change, ask what difference it makes to someone using
demOS. Use conversational, practical language. Be brief about ordinary fixes. Explain in a personal
voice when acknowledging a mistake or an important decision.

## Audience priority

1. **People who already use demOS and the organizers who run groups with it.** They come first:
   what changes for them, what they must do, and what they can now do.
2. **Prospective users** deciding whether demOS suits their group.
3. **Technically curious readers and developers**, who get the technical detail separately (the
   full announcement's later sections, the release record and the source).

Consider both primary audiences, members and organizers, for every entry. A change that matters
only to one of them is still described in terms that the other can follow.

## Editorial voice

- Conversational, practical and plain. Short sentences, everyday words, no jargon without an
  explanation. Many readers are not technically confident.
- "We" when the project takes responsibility: for a mistake, a removal, a decision or a known
  limitation. Say what happened and what we did about it.
- Questions to introduce unfamiliar ideas ("Why does this need two other devices?").
- No hype, no superlatives, no claims the evidence does not support (Charter Art. III and VII).
  Calm about problems, specific about fixes.

## Information hierarchy

Order every announcement by what a reader most needs to know:

1. Required actions, compatibility, data changes, privacy effects and important limitations
   (the notices). These come first and are never only in a later section.
2. The headline and the summary: what this release means for people, in a sentence or two.
3. What is new, what is improved, what we fixed, the most consequential first.
4. Technical detail, offered separately for those who want it.

## Content selection

Include what changes someone's experience, safety, privacy, data or trust: features, fixes that
people noticed or could have been affected by, behaviour changes, removals and limitations. Leave
out internal work (tests, refactoring, routine dependency updates, build changes) unless it has a
consequence for users, and then describe the consequence. Never pad an entry to look bigger, and
never leave out a change people need to know about to keep it short.

## Transparency

- Disclose consequences plainly: who is affected, what happens, and what to do.
- Name the limitations and known problems that apply to the release, including carried-over ones.
- When something went wrong (a bug that lost or exposed data, a broken update, a mistaken claim),
  say so in the entry for the release that fixes it.
- Only claim what has been verified; say "early" or "in testing" where that is the truth.

## Proportional coverage

Coverage follows significance, not a template. A major release gets a meaningful headline, a short
overview and full sections. A small fix may be two sentences. An emergency fix leads with the
problem, who is affected and what to do, even if that is all it says. No word counts, no required
number of highlights, no empty or invented sections.

## What goes in a release announcement

- Lead with what people must do, compatibility, changes to their data and significant limitations.
  Say what the consequence is, who is affected and what to do.
- Include meaningful features, fixes, privacy and reliability changes, and removals. Group small
  visual changes together.
- Leave routine dependency updates, tests and internal restructuring to the technical record,
  unless their consequences matter to users.
- No roadmap padding, no hype, no automatic thank-you paragraphs.
- Give a major release a useful headline. Write by topic where that is clearer. Otherwise use the
  parts that apply: Before you update, What's new, What's improved, What we've fixed, Known
  limitations. Leave out empty sections. A small fix may need only two sentences.

## One record per version

`CHANGELOG.md` at the repository root is the single source. From it the build produces:

- the hero's "What's new in x.y.z" panel on the homepage (short version, then the full
  announcement in the same panel);
- the `/changelog/` history page, with an anchor per version (`/changelog/#0.1.6`) that the apps
  link to;
- the GitHub release notes (`node scripts/release-kit.mjs notes` in `demos/app`).

Never keep a second, hand-written announcement anywhere.

Standard changelog schema: **Headline · Summary · 3 Highlights · Notices · Record · Limits to know**, in plain language; scale highlights and sections to significance, never padding a patch.

Format of an entry:

```markdown
## 0.1.6 (16 December 2026)

> Headline: More ways to govern together
> Summary: The visible lead. One or two sentences.
> Also: Optional closing sentence of the short version.
> Highlight: **Decide on your own terms.** Shown only in the short version. Repeat as needed.
> Notice: Before you update | A required notice. Repeat as needed.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.6-beta.9
> Provenance: Optional historical note about where these notes came from.

**Topic heading**

Paragraphs, or

- bullets, with **bold** where it helps.
```

- `Headline` and `Summary` are required. The build fails without them (`validateChangelog` in
  `site/src/lib/changelog.ts`).
- A date in the heading (`16 December 2026`) means published. `draft, not released` means draft.
  That note is the one published flag: a draft is left out of every public build, and
  `npm run deploy-check` fails if any part of it reaches the export.
- The full sections replace the highlights when a reader chooses "Explore everything that's
  changed". Put required notices in the full sections too, so they are never lost.
- `Record` may point only to a verified public page for that exact version. Until the source
  repository is public this is the release page with its files and checksums, and the site labels
  it that way. Never link a private repository, never invent a commit, and never call a partial
  archive complete.
- Keep historical truth: original dates stay, and old instructions are dated guidance, not
  directions to install an obsolete build today. Versions 0.1.0 to 0.1.2 carry a `Provenance` note
  because their original release notes are no longer on GitHub. Keep it.
- The original wording of every entry through 0.1.6 is kept in
  `docs/history/CHANGELOG-original-through-0.1.6.md`.

A short example, for a small release:

```markdown
## 0.1.8 (3 February 2027)

> Headline: Fixes for linking a phone
> Summary: Linking a phone no longer fails when the computer has two network connections.

- If linking failed for you before, try again after updating both devices.
```

The 0.1.6 entry in `CHANGELOG.md` is the model for a major release.

## Facts the wording depends on

Some sentences are true only once something outside this repository is true. They are switched in
one place each:

| Fact | Where | Effect |
|---|---|---|
| The official source repository is public | `sourcePublic` in `site/src/lib/publication.ts` | "Open source" in the hero, footer, Looking ahead, the introduction messages and FAQ 11; the footer's copyright, license, source and name-and-logo links; Source code and Technical documentation on `/technology/` |
| The Beta is tested by the development team only | `TEAM_ONLY_TESTING` in `site/src/lib/site-facts.ts` | The testing notice at downloads; FAQs 4 and 13 and the Conversational and Formal messages use the cautious wording |
| First version without Google's ML Kit link scanner | `scannerFreeFrom` in `site/src/lib/publication.ts` | "demOS operates without advertising, tracking or data mining." is used only when the latest published release is at least that version. Before it, the card says "demOS has no advertising." and the scanner is disclosed under "Who can see what I share?" |

Change a switch only after checking the fact while logged out (source, license and name policy
pages load; the versions match). `site/src/publication.test.ts` and `site/src/home.test.tsx` check
both states.

Other standing rules:

- Public Beta branding stays. While team-only testing applies, do not invite outside pilots or
  promise real-world readiness. Examples are illustrative.
- No claims of verified public elections, guaranteed anonymity, guaranteed delivery, universal
  availability or proven operation at national scale. Independent security audit status stays out
  of the trust section.
- Global polls stay out of the homepage pitch. Required Global release notices stay.
- The site contacts no third party: fonts, images and the QR code are local, and nothing a visitor
  types is sent anywhere. `deploy-check` and the interaction checks guard this.
- The Charter text and the Report a problem page are not edited as part of website copy work.

## At each release

1. Review the website against what shipped in both apps, the release files and the current setup
   and upgrade guidance. Assess every page, even for an app-only change.
2. Write the entry in `CHANGELOG.md` as a draft. Prepare the short version (headline, summary,
   highlights, notices) and the full announcement from that one entry.
3. Obtain owner review and explicit approval of the final wording of both the short and full
   changelog presentations **before release**, including patches and emergency fixes. To see a
   draft on the site, build a preview:
   `DEMOS_SITE_PREVIEW_DRAFTS=1 npm run build` in `site/`. A preview build is marked and
   `deploy-check` refuses it. Never deploy one.
4. After owner approval and with the release, replace `draft, not released` with the date, add the
   `Record` link once the public page exists, and flip any publication fact that has become true.
5. From `site/`: `npm run build`, `npm run typecheck`, `npm test`, `npm run deploy-check`. If the
   printable introduction's wording changed, run `node scripts/render-intro.mjs` and proof the PDF
   in grayscale.
6. Deploy only with owner authorization (see `site/README.md`). Afterwards verify on the live site:
   the hero panel and `/changelog/` show the new version, old anchors still open their release,
   downloads resolve, and no draft is visible.
7. Record the checks and any outstanding differences in the session handoff.

## Before publication

A release is editorially ready only when all of these hold. A person checks them; the automated
checks below cover structure, not judgment.

- The announcement reflects the actual release contents: the draft was kept current during
  development and reconciled against every change since the previous release tag
  (`git log v<previous>..HEAD`), with nothing important missing and nothing unshipped claimed.
- Both primary audiences, members and organizers, have been considered.
- Important user consequences (actions, compatibility, data, privacy, limitations) are disclosed,
  up front and in the full sections.
- The short version (hero panel) and the full announcement have both been reviewed in a draft
  preview build.
- The owner has approved the final wording of both.
- Structural validation has passed: `npm test` and `npm run deploy-check` in `site/`, and
  `node scripts/release-kit.mjs notes --version <x.y.z>` in `demos/app`.

Publishing a new changelog entry is a website content change, even when nothing else on the site
changed: it needs the site build, the checks above and an authorized deploy.

**Automated safeguards (structure only).** The site build refuses an entry without a Headline or
Summary, entries out of order, a second draft, a published entry without a date, a duplicate
version, a Notice without a title and text, and a Record that is not the public page for its own
version (`validateChangelog`). Site tests require every app version to have an entry and refuse a
published entry newer than the apps. `deploy-check` refuses a build that leaks a draft, lacks a
`/changelog/` anchor for a published version, does not show the newest version in the hero, or
whose newest entry has no Record. `release-kit notes` refuses a draft, or a released entry without
a Headline or Summary. CI runs the site checks on every pull request.

## After publication

After the owner-authorized deploy, run `npm run live-check` in `site/`. It compares the live hero
and `/changelog/` with `CHANGELOG.md` (headline, summary, Record, anchors, no draft). Then open
`/changelog/#x.y.z` yourself and compare it with the approved text, the download links and any
homepage announcement. Record the editorial review, the owner's approval, the local checks and the
live checks as four separate lines in the session handoff, with any discrepancy still open.
