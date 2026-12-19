import React from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PollVoteBody } from "./poll-vote-body";

// A proposal's decision vote is signed history once voting opens: the
// creator's Delete button must disappear for it (the API also refuses).
jest.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { id: "m1" } } }),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/components/ui/use-toast", () => ({
  toast: jest.fn(),
  useToast: () => ({ toast: jest.fn() }),
}));
jest.mock("@/components/community/use-community", () => ({
  useCommunity: () => ({ data: null }),
}));
jest.mock("@/components/discussion", () => ({ Discussion: () => null }));
jest.mock("@/components/report-button", () => ({ ReportButton: () => null }));
jest.mock("@/components/moderated-content", () => ({ ModeratedContent: ({ children }: any) => children }));
jest.mock("@/components/submissions/suggest-submission-dialog", () => ({ SuggestSubmissionDialog: () => null }));

const basePoll = {
  id: "p1",
  title: "Choose",
  type: "SINGLE_CHOICE",
  status: "PUBLISHED",
  communityId: null,
  createdById: "m1",
  minSelections: 1,
  maxSelections: 1,
  totalVotes: 0,
  options: [
    { id: "a", text: "For" },
    { id: "b", text: "Against" },
  ],
};

function renderPoll(poll: any, ownVote: unknown = []) {
  global.fetch = jest.fn(async (url: RequestInfo | URL) => {
    const u = String(url);
    if (u === `/api/polls/${poll.id}`) {
      return new Response(JSON.stringify(poll), { status: 200 });
    }
    return new Response(JSON.stringify(ownVote), { status: 200 });
  }) as any;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PollVoteBody id={poll.id} />
    </QueryClientProvider>
  );
}

describe("PollVoteBody counted vote copy", () => {
  it.each([0, 2])("does not include a relaying ballot in a count of %i", async totalVotes => {
    renderPoll({ ...basePoll, status: "CLOSED", anonymous: true, totalVotes }, {
      anonymous: true, state: "relaying", tokens: { received: 3, needed: 3 }, receipt: "relay-receipt",
    });
    expect(await screen.findByText("relay-receipt")).toBeTruthy();
    expect(screen.getByText(`${totalVotes} votes counted`)).toBeTruthy();
    expect(screen.queryByText(/including yours/i)).toBeNull();
  });

  it("still includes the voter's attributed vote", async () => {
    renderPoll({ ...basePoll, status: "CLOSED", totalVotes: 1 }, [{ optionId: "a" }]);
    expect(await screen.findByText("1 vote counted, including yours")).toBeTruthy();
  });
});

describe("PollVoteBody delete button", () => {
  it("offers delete to the creator of an ordinary open poll", async () => {
    renderPoll({ ...basePoll });
    expect(await screen.findByRole("button", { name: /Delete poll/i })).toBeTruthy();
  });

  it("hides delete on a proposal's decision vote once voting has opened", async () => {
    renderPoll({ ...basePoll, proposalId: "prop-1" });
    await screen.findByText("Choose");
    expect(screen.queryByRole("button", { name: /Delete poll/i })).toBeNull();
  });

  it("hides delete on a closed decision vote", async () => {
    renderPoll({ ...basePoll, proposalId: "prop-1", status: "CLOSED" });
    await screen.findByText("Choose");
    expect(screen.queryByRole("button", { name: /Delete poll/i })).toBeNull();
  });

  it("still offers delete on a proposal-linked draft that never opened", async () => {
    renderPoll({ ...basePoll, proposalId: "prop-1", status: "DRAFT" });
    expect(await screen.findByRole("button", { name: /Delete poll/i })).toBeTruthy();
  });
});

describe("PollVoteBody rule-change outcome", () => {
  const rulesPoll = {
    ...basePoll,
    communityId: "c1",
    ruleProposal: { quorumPercent: 25 },
    governanceOutcome: {
      ended: true, passed: true, forCount: 3, againstCount: 0,
      ballotsCast: 3, quorumRequired: 0, quorumMet: true,
    },
  };

  it("shows an adopted rule change as adopted, with no apply step", async () => {
    renderPoll({ ...rulesPoll, ruleApplied: true });
    expect(await screen.findByText("Adopted")).toBeTruthy();
    expect(screen.queryByText(/awaiting application/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /apply/i })).toBeNull();
  });

  it("tells voters a passed change is adopted automatically", async () => {
    renderPoll({
      ...rulesPoll,
      governanceOutcome: { ...rulesPoll.governanceOutcome, ended: false, passed: null },
    });
    expect(await screen.findByText(/adopted automatically/i)).toBeTruthy();
    expect(screen.queryByText(/apply/i)).toBeNull();
  });

  it("explains why two of three For did not meet the vote's 67% threshold", async () => {
    renderPoll({
      ...rulesPoll,
      status: "CLOSED",
      eligibleVoterCount: 3,
      totalVotes: 3,
      options: [{ id: "a", text: "For", voteCount: 2 }, { id: "b", text: "Against", voteCount: 1 }],
      governanceOutcome: {
        ...rulesPoll.governanceOutcome,
        approvalThresholdPercent: 67,
        passed: false,
        forCount: 2,
        againstCount: 1,
        quorumRequired: 3,
      },
    });
    expect(await screen.findByText("Not adopted")).toBeTruthy();
    expect(screen.getByText(/2 For · 1 Against · 3 ballots · quorum met/)).toBeTruthy();
    expect(screen.getByText(/at least 67% of valid ballots For/)).toBeTruthy();
    expect(screen.queryByText(/67% · 2 votes/)).toBeNull();
    expect(screen.getByRole("img", { name: "For: 2 votes" })).toBeTruthy();
  });

  it.each([
    { percent: (2 / 3) * 100, label: "two-thirds" },
    { percent: 66.5, label: "66.5%" },
  ])("displays the rule-change threshold as $label", async ({ percent, label }) => {
    renderPoll({
      ...rulesPoll,
      status: "CLOSED",
      governanceOutcome: { ...rulesPoll.governanceOutcome, approvalThresholdPercent: percent },
    });
    expect(await screen.findByText(`No turnout quorum. Adopting this change needs at least ${label} of valid ballots For.`)).toBeTruthy();
  });

  it("shows the snapshot on an open anonymous rule-change vote without showing a tally", async () => {
    renderPoll({
      ...rulesPoll,
      anonymous: true,
      ruleSnapshot: { ruleChangeThresholdPercent: 72.5 },
      governanceOutcome: null,
    });
    expect(await screen.findByText(/at least 72\.5% of valid ballots For/)).toBeTruthy();
    expect(screen.queryByText(/ballots? counted|votes? counted|No turnout quorum/i)).toBeNull();
  });
});
