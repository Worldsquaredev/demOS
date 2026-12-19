import { purgeRemoved, removalPurgeDue, shouldPurge } from './removal-purge';
import { REMOVAL_LIST_VERSION } from './removed';
import { GPOLL_RESET_AT, gpollResults } from '../gpolls';

const FIXTURE_B = 'did:demos:b978cbe56636be648f090ac1a688a247e1851e36698ac13121549bf746ad77ad';
const JOE = 'did:demos:57453334aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const answer = (cid: string, tag: string, seq: number, choice: number, timestamp: number) =>
  ({ cid, timestamp, data: { type: 'gpoll-answer', pollId: 'gpoll-01', tag, seq, choice } }) as any;

describe('one-time removal purge', () => {
  const store = () => new Map<string, any>([
    ['a', { cid: 'a', data: { type: 'profile', id: FIXTURE_B, authorId: FIXTURE_B } }],
    ['b', { cid: 'b', data: { type: 'community', id: 'geo:country:kenya' } }],
    ['c', { cid: 'c', data: { type: 'profile', id: JOE, authorId: JOE, name: 'Joe' } }],
    ['d', answer('d', 't1', 1, 0, GPOLL_RESET_AT - 1)],
    ['e', answer('e', 't1', 2, 1, GPOLL_RESET_AT + 60_000)],
  ]);

  it('drops listed, retired-group and pre-restart records; keeps real people; is idempotent', async () => {
    const s = store();
    const run = () => purgeRemoved(async () => [...s.values()], async (cid) => s.delete(cid), 5);
    expect(await run()).toEqual({ list: REMOVAL_LIST_VERSION, resetAt: GPOLL_RESET_AT, count: 3, at: 5 });
    expect([...s.keys()].sort()).toEqual(['c', 'e']);
    expect((await run()).count).toBe(0);
  });

  it('runs again only when the list or the cutoff changes', () => {
    expect(removalPurgeDue(null)).toBe(true);
    expect(removalPurgeDue({ list: REMOVAL_LIST_VERSION, resetAt: GPOLL_RESET_AT })).toBe(false);
    expect(removalPurgeDue({ list: REMOVAL_LIST_VERSION - 1, resetAt: GPOLL_RESET_AT })).toBe(true);
    expect(removalPurgeDue({ list: REMOVAL_LIST_VERSION, resetAt: GPOLL_RESET_AT - 1 })).toBe(true);
  });

  it('a pre-restart answer and a later one with the same tag count once, as the later answer', () => {
    const r = gpollResults([answer('d', 't1', 5, 0, GPOLL_RESET_AT - 1), answer('e', 't1', 1, 1, GPOLL_RESET_AT)], 'gpoll-01');
    expect(r).toMatchObject({ respondents: 1, kind: 'single' });
    expect((r as any).counts[1]).toBe(1);
    expect((r as any).counts[0]).toBe(0);
    expect(shouldPurge(answer('x', 't2', 1, 0, GPOLL_RESET_AT))).toBe(false);
  });
});
