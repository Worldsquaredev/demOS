import { readFileSync } from "fs";
import { join } from "path";

/**
 * Claims-hygiene guard (Charter Art. III: trust must be earned, not
 * asserted). These phrases claimed capabilities demOS does not have.
 * A banned phrase may only appear in public copy when explicitly negated
 * on the same line (e.g. "No blockchain." in the honest-limits sections).
 */
const PUBLIC_FILES = [
  "page.tsx",
  "node/page.tsx",
  "layout.tsx",
  "dashboard/page.tsx",
  "login/page.tsx",
  "welcome/page.tsx",
  "proposals/page.tsx",
  "proposals/new/page.tsx",
  "polls/page.tsx",
  "polls/[id]/page.tsx",
  "polls/create/page.tsx",
  "elections/page.tsx",
  "components/elections/create-election-dialog.tsx",
  "communities/page.tsx",
  "communities/[id]/page.tsx",
  "components/marketing/page-hero.tsx",
  "components/shell/footers.tsx",
  "components/community/invite-section.tsx",
  "components/community/community-links.tsx",
  "components/shell/create-options.tsx",
  "components/shell/nav-config.ts",
  "components/update-banner.tsx",
  "components/whats-new-pill.tsx",
  "../../CHANGELOG.md",
  "../../site/app/changelog/page.tsx",
  "../../site/src/components/home.tsx",
  "../../site/src/components/try-it.tsx",
  "../../site/src/components/introduce.tsx",
  "../../site/src/components/whats-new.tsx",
  "../../site/src/lib/introduce-content.ts",
  "../../site/src/lib/demo.ts",
  "../../site/src/lib/site-facts.ts",
  "../../site/src/lib/publication.ts",
  "../../site/app/technology/page.tsx",
  "../../site/app/download/page.tsx",
  "../../site/print/introduction.html",
  "../../packages/mobile/src/screens/whats-new-pill.tsx",
  "lib/ui/online-update.ts",
  "lib/ui/update-check.ts",
  "lib/feature-status.ts",
  "charter/page.tsx",
  "lib/charter.ts",
  "source/page.tsx",
  "components/community/place-status.tsx",
  "../lib/core/source.ts",
  "components/shell/charter-gate.tsx",
  "components/shell/opening-gate.tsx",
  "help/page.tsx",
  "components/help/report-problem.tsx",
  "activity/page.tsx",
  "moderation/page.tsx",
  "profile/page.tsx",
  "components/community/decision-sections.tsx",
  "components/community/record-sections.tsx",
  "components/settings/settings-sections.tsx",
  "components/settings/share-section.tsx",
  "../../packages/mobile/src/screens/home.tsx",
  "../../packages/mobile/src/screens/vote.tsx",
  "../../packages/mobile/src/screens/elections.tsx",
  "../../packages/mobile/src/screens/settings.tsx",
  "../../packages/mobile/src/screens/workspace.tsx",
  "../../packages/mobile/src/screens/delivery.tsx",
  "../../packages/mobile/src/screens/date-time.tsx",
  "../../packages/mobile/src/screens/poll-controls.tsx",
  "../../packages/mobile/src/screens/proposal-tags.tsx",
  "../../packages/mobile/src/screens/proposal-compose.tsx",
  "../../packages/mobile/src/screens/proposal-versions.tsx",
  "../../packages/mobile/src/screens/proposal.tsx",
  "../../packages/mobile/src/screens/community-links.tsx",
  "components/submissions/community-submission-detail.tsx",
];

const BANNED_PHRASES = [
  /blockchain/i,
  /ethereum/i,
  /immutable/i,
  /tamper-?proof/i,
  /end-to-end/i,
  /thousands of/i,
  /secure election/i,
  /verify voter eligibility/i,
  /habit-forming/i,
  /operating system for democratic cooperation/i,
  /results don'?t count/i,
  // "open source" and "decentralized" are allowed: demOS is licensed under
  // AGPL-3.0-or-later with its source published (LICENSE, /source), and the
  // storage/sync architecture is decentralized by design (signed,
  // content-addressed records synced between peers). Publish the source
  // before shipping copy that says "open source".
  // Usage claims need evidence; the homepage describes what groups *can* do.
  /people are already using/i,
  /nobody can vote twice/i,
];

// A line may use a banned phrase only while explicitly negating it.
const NEGATION =
  /\b(no|not|n't|without|isn't|aren't|doesn't|don't|do not|does not|none|nothing|lacks|removed)\b/i;

describe("public copy claims hygiene", () => {
  for (const file of PUBLIC_FILES) {
    it(`${file} makes no unnegated unsupported claims`, () => {
      const source = readFileSync(join(__dirname, "..", file), "utf8");
      const violations: string[] = [];

      source.split("\n").forEach((line, index) => {
        if (NEGATION.test(line)) return;
        for (const phrase of BANNED_PHRASES) {
          if (phrase.test(line)) {
            violations.push(`line ${index + 1}: ${line.trim()}`);
          }
        }
      });

      expect(violations).toEqual([]);
    });
  }
});
