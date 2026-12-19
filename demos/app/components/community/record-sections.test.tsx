import React from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RulesSection } from "./record-sections";

// "(adopted rule)" must appear only on rules an adopted rule-change
// vote actually changed — the resolved rulebook always carries every
// key, so it cannot drive the labels (F7).
jest.mock("@/components/rule-amendment", () => ({ RuleAmendment: () => null }));
jest.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "m1" } } }),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/components/ui/use-toast", () => ({
  toast: jest.fn(),
  useToast: () => ({ toast: jest.fn() }),
}));

const resolved = {
  secondsPercent: 2,
  secondsRequired: 1,
  secondsWindowDays: 60,
  discussionPeriodDays: 7,
  votingPeriodDays: 7,
  quorumPercent: 0,
  ruleChangeThresholdPercent: 67,
  votingCooldownDays: 0,
  referendumPercent: 1,
  referendumWindowDays: 30,
  votingDays: null,
};

function renderRules(community: any) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RulesSection community={community} />
    </QueryClientProvider>
  );
}

const baseCommunity = {
  id: "c1",
  memberCount: 5,
  rules: resolved,
  proposals: [],
  polls: [],
  elections: [],
  members: [],
};

describe("RulesSection adopted-rule labels", () => {
  it.each([
    [67, {}, "default"],
    [72.5, { ruleChangeThresholdPercent: 72.5 }, "adopted rule"],
  ])("shows the effective %s%% rule-change threshold for valid ballots", (threshold, ruleOverrides, label) => {
    const { container } = renderRules({
      ...baseCommunity,
      rules: { ...resolved, ruleChangeThresholdPercent: threshold },
      ruleOverrides,
    });
    const thresholdLine = [...container.querySelectorAll("li")].find((li) => li.textContent?.includes("Rule changes need"));
    expect(thresholdLine?.textContent).toBe(
      `Rule changes need at least ${threshold}% of valid ballots For (${label}); ordinary decisions need more For than Against.`,
    );
    expect(container.textContent).not.toContain("two-thirds");
  });

  it("labels every rule as default when nothing was adopted", () => {
    const { container } = renderRules({ ...baseCommunity, ruleOverrides: {} });
    const items = [...container.querySelectorAll("li")].map((li) => li.textContent ?? "");
    expect(items.find((t) => t.includes("second"))).toContain("(default: 2% of members)");
    expect(container.textContent).not.toContain("(adopted rule)");
    expect(container.textContent).toContain("(default: 2% of members)");
    expect(container.textContent).toContain("(default)");
  });

  it("labels only the adopted keys, even when the resolved book carries all", () => {
    const { container } = renderRules({
      ...baseCommunity,
      rules: { ...resolved, quorumPercent: 25, discussionPeriodDays: 1 },
      ruleOverrides: { quorumPercent: 25, discussionPeriodDays: 1 },
    });
    const items = [...container.querySelectorAll("li")].map((li) => li.textContent ?? "");
    const quorum = items.find((t) => t.includes("Quorum"));
    const discussion = items.find((t) => t.includes("discussed"));
    const seconds = items.find((t) => t.includes("second"));
    const voting = items.find((t) => t.includes("Votes stay open"));
    expect(quorum).toContain("(adopted rule)");
    expect(discussion).toContain("(adopted rule)");
    expect(seconds).toContain("(default");
    expect(voting).toContain("(default)");
  });
});
