/**
 * T-018: the fast paths give the same answers as the slow ones.
 * - historicalView.heads over versionsByType vs one versions() per id;
 * - isMember's single-account path vs membersOf;
 * - membersOf with removals read once.
 * Views never check signatures, so plain objects stand in for records.
 */
import type { SignedObject } from '../../hybrid/storage/types';
import type { ReplicaView } from './types';
import { resolveHead } from './heads';
import { historicalView, membersOf, isMember } from './views';

let n = 0;
const rec = (data: Record<string, any>, timestamp: number, previousCid?: string): SignedObject<any> => ({
  cid: `c${++n}`, data, timestamp, previousCid, vectorClock: {}, publicKey: '0x', signature: '0x',
} as any);

function mkView(records: SignedObject<any>[], withByType: boolean): ReplicaView {
  const byType = (type: string) => {
    const m = new Map<string, SignedObject<any>[]>();
    for (const r of records) {
      if (r.data.type !== type) continue;
      const g = m.get(r.data.id);
      if (g) g.push(r); else m.set(r.data.id, [r]);
    }
    return m;
  };
  const view: ReplicaView = {
    async getByCid(cid) { return records.find((r) => r.cid === cid); },
    async versions(type, id) { return [...(byType(type).get(id) ?? [])]; },
    async head(type, id) { return resolveHead(byType(type).get(id) ?? []).head; },
    async heads(type, filter) {
      const out: SignedObject<any>[] = [];
      for (const g of byType(type).values()) {
        const h = resolveHead(g).head;
        if (h && (!filter || filter(h.data))) out.push(h);
      }
      return out;
    },
    async sigchain() { throw new Error('no-genesis'); },
  };
  if (withByType) view.versionsByType = async (type) => byType(type);
  return view;
}

const C = 'comm-1';
const T0 = 1_000_000;
const join = (acct: string, t: number, status = 'joined', prev?: SignedObject<any>) =>
  rec({ type: 'membership', id: `${C}|${acct}`, communityId: C, accountId: acct, status, authorId: acct }, t, prev?.cid);

function fixture() {
  const a1 = join('a', T0);
  const b1 = join('b', T0 + 10);
  const b2 = join('b', T0 + 20, 'left', b1);
  const c1 = join('c', T0 + 30);
  const d1 = join('d', T0 + 40);
  const removal = rec({ type: 'account-removal', id: 'account-removal|d', targetId: 'd' }, T0 + 50);
  const e1 = join('e', T0 + 60);
  const p1 = rec({ type: 'poll', id: 'p', title: 'v1', authorId: 'a' }, T0 + 5);
  const p2 = rec({ type: 'poll', id: 'p', title: 'v2', authorId: 'a' }, T0 + 45, p1.cid);
  return [a1, b1, b2, c1, d1, removal, e1, p1, p2];
}

describe('T-018 fast paths', () => {
  it('historicalView.heads is the same with and without versionsByType, at every time', async () => {
    const records = fixture();
    for (const at of [T0 - 1, T0, T0 + 15, T0 + 25, T0 + 45, T0 + 55, T0 + 1000]) {
      for (const type of ['membership', 'poll', 'account-removal']) {
        const slow = await historicalView(mkView(records, false), at).heads(type);
        const fast = await historicalView(mkView(records, true), at).heads(type);
        expect(fast.map((r) => r.cid).sort()).toEqual(slow.map((r) => r.cid).sort());
      }
      const filter = (d: any) => d.status === 'joined';
      const slow = await historicalView(mkView(records, false), at).heads('membership', filter);
      const fast = await historicalView(mkView(records, true), at).heads('membership', filter);
      expect(fast.map((r) => r.cid).sort()).toEqual(slow.map((r) => r.cid).sort());
    }
  });

  it('a nested historical view narrows to the earlier time', async () => {
    const records = fixture();
    const outer = historicalView(mkView(records, true), T0 + 1000);
    const inner = historicalView(outer, T0 + 15);
    expect((await inner.heads('poll')).map((r) => r.data.title)).toEqual(['v1']);
  });

  it('membersOf honours leaving, removal and time', async () => {
    const view = mkView(fixture(), true);
    expect([...(await membersOf(view, C)).keys()].sort()).toEqual(['a', 'c', 'e']);
    expect([...(await membersOf(view, C, T0 + 15)).keys()].sort()).toEqual(['a', 'b']);
    expect([...(await membersOf(view, C, T0 + 45)).keys()].sort()).toEqual(['a', 'c', 'd']);
  });

  it('isMember agrees with membersOf for every account and time', async () => {
    for (const withByType of [false, true]) {
      const view = mkView(fixture(), withByType);
      for (const at of [undefined, T0 - 1, T0 + 15, T0 + 25, T0 + 45, T0 + 55]) {
        const members = await membersOf(view, C, at);
        for (const acct of ['a', 'b', 'c', 'd', 'e', 'zz']) {
          expect([acct, at, await isMember(view, C, acct, at)]).toEqual([acct, at, members.has(acct)]);
        }
      }
    }
  });
});
