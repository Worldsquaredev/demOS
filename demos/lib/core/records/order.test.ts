import { ingestRank } from './order';

const r = (type: string) => ingestRank({ data: { type } });

test('each parent ranks before the records that cite it', () => {
  const chains = [
    ['sigchain-link', 'community-key', 'private-envelope'],
    ['community', 'membership', 'proposal', 'poll', 'panel-key', 'token-request', 'token-issue', 'anon-ballot', 'anon-reveal'],
    ['proposal', 'proposalVersion'],
    ['poll', 'ballot', 'decision-close', 'challenge', 'challenge-support'],
    ['election', 'candidacy', 'candidacy-approval'],
    ['anon-ballot', 'tally-share', 'tally-seal'],
    ['membership', 'community-log-entry', 'log-checkpoint'],
  ];
  for (const chain of chains) {
    for (let i = 1; i < chain.length; i++) expect(r(chain[i - 1])).toBeLessThan(r(chain[i]));
  }
});

test('unknown or missing types keep a middle rank', () => {
  expect(r('something-new')).toBe(r('poll'));
  expect(ingestRank(undefined)).toBe(r('poll'));
  expect(ingestRank({ data: { type: 7 } })).toBe(r('poll'));
});
