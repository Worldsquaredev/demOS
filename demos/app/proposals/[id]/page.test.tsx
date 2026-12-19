import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { evaluateBinaryDecision } from '@/lib/community-governance';
import ProposalDetailPage from './page';

jest.mock('react', () => ({ ...jest.requireActual('react'), use: () => ({ id: 'p1' }) }));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'm1' } }, status: 'authenticated' }),
}));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/components/community/use-community', () => ({
  useCommunity: () => ({ data: { memberIds: ['m1', 'm2', 'm3'], memberCount: 3, rules: { ruleChangeThresholdPercent: 80 } } }),
}));
jest.mock('@/components/discussion', () => ({ Discussion: () => null }));
jest.mock('@/components/report-button', () => ({ ReportButton: () => null }));
jest.mock('@/components/guidance/guide-hint', () => ({ GuideHint: () => null }));
jest.mock('@/components/proposals/proposal-revision-history', () => ({ ProposalRevisionHistory: () => null }));
jest.mock('@/components/submissions/suggest-submission-dialog', () => ({ SuggestSubmissionDialog: () => null }));
jest.mock('@/components/ui/rich-text-view', () => ({ RichTextView: ({ content }: { content: string }) => <p>{content}</p> }));

const storedText = 'The final vote adopts it only if at least two-thirds of valid ballots are For.';
const originalFetch = global.fetch;

function renderProposal(polls: Array<{ id: string; status: string; ruleSnapshot?: { ruleChangeThresholdPercent: number } }> = []) {
  global.fetch = jest.fn(async (url: RequestInfo | URL) =>
    new Response(JSON.stringify(String(url).startsWith('/api/polls?') ? { data: polls } : {
      id: 'p1', title: 'Amend community rules', communityId: 'c1', authorId: 'm1',
      ruleProposal: { quorumPercent: 100 },
      sections: [{ id: 'proposed-change', title: 'Proposed change', content: storedText }],
    })),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ProposalDetailPage params={Promise.resolve({ id: 'p1' })} />
    </QueryClientProvider>,
  );
}

afterEach(() => { global.fetch = originalFetch; });

it('does not promise a threshold for a future vote and leaves stored text unchanged', async () => {
  renderProposal();
  expect(await screen.findByText(/community’s rules in effect when voting opens/)).toBeTruthy();
  expect(screen.queryByText(/80%/)).toBeNull();
  expect(screen.getByText(/original proposal text below is unchanged/i)).toBeTruthy();
  expect(within(screen.getByRole('article', { name: 'Proposal text' })).getByText(storedText)).toBeTruthy();
});

it.each([
  { threshold: 67, status: 'CLOSED', passed: false },
  { threshold: 66.5, status: 'PUBLISHED', passed: true },
])(
  'displays the recorded $threshold% threshold of a $status vote rather than the current rule',
  async ({ threshold, status, passed }) => {
    renderProposal([{ id: 'v1', status, ruleSnapshot: { ruleChangeThresholdPercent: threshold } }]);
    expect(await screen.findByText((text) => text.includes(`recorded threshold is ${threshold}%`))).toBeTruthy();
    expect(screen.queryByText(/80%|community’s rules in effect when voting opens/)).toBeNull();
    expect(evaluateBinaryDecision({
      forCount: 2, againstCount: 1, ballotsCast: 3, eligibleCount: 3,
      quorumPercent: 100, approvalThreshold: threshold / 100,
    })).toMatchObject({ quorumMet: true, passed });
  },
);

it('does not invent a threshold for an existing vote without a snapshot', async () => {
  renderProposal([{ id: 'v1', status: 'CLOSED' }]);
  expect(await screen.findByText(/no recorded approval threshold/)).toBeTruthy();
});

it('describes a linked draft as a future vote', async () => {
  renderProposal([{ id: 'v1', status: 'DRAFT' }]);
  expect(await screen.findByText(/community’s rules in effect when voting opens/)).toBeTruthy();
  expect(screen.queryByText(/recorded approval threshold/)).toBeNull();
});
