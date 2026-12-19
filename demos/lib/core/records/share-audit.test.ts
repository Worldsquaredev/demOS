/** @jest-environment node */
// The D31 share audit must use the production hold rule: records every
// node keeps (exempt spine, duty/poll keys, member-community scope via
// voteKind/voteId) are never violations; a foreign off-share record is.
// The walkthrough must not carry its own copy of the rule.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from '@jest/globals';
import { auditShare } from './share-audit';
import { shouldHold, SHARE_EXEMPT_TYPES } from './share';
import { groupShare, inShare, shareIndex } from './sealed';

const SELF = { did: 'did:ethr:0x1111111111111111111111111111111111111111', accountId: 'did:demos:me' };
const IDX = shareIndex(SELF.did);
let n = 0;
/** A cid that is on (or off) this node's share. */
function cid(on: boolean): string {
  for (;;) { const c = `bafkreiaudit${(n++).toString(36)}`; if (inShare(c, IDX) === on) return c; }
}
/** ADR 085: a group's records share one share. Group ids on and off this node's share. */
const groupId = (on: boolean) => { for (let i = 0; ; i++) { const g = `c-other-${i}`; if ((groupShare(g) === IDX) === on) return g; } };
const C_ON = groupId(true);
const C_OFF = groupId(false);
const rec = (data: Record<string, unknown>, on = false, ts = 1) =>
  ({ cid: cid(on), data, publicKey: '0x', timestamp: ts, vectorClock: {}, signature: '' }) as any;

const member = rec({ type: 'membership', id: 'c-mine|did:demos:me', communityId: 'c-mine', accountId: 'did:demos:me', status: 'joined', authorId: 'did:demos:me' });
const community = rec({ type: 'community', id: 'c-mine', name: 'Mine', visibility: 'public', authorId: 'did:demos:other' });
const memberPoll = rec({ type: 'poll', id: 'p-mine', communityId: 'c-mine', authorId: 'did:demos:other' });

describe('share audit (production rule)', () => {
  it('positive: exempt, own, member-scoped and on-share records are not violations', async () => {
    const store = [
      member, community, memberPoll,
      rec({ type: 'duty-key', id: 'dk1', authorId: 'did:demos:other' }),
      rec({ type: 'poll-key', id: 'pk1', authorId: 'did:demos:other' }),
      // The stale walkthrough copy flagged these: member scope via voteKind/voteId.
      rec({ type: 'panel-key', id: 'pn1', voteKind: 'poll', voteId: 'p-mine', authorId: 'did:demos:other' }),
      rec({ type: 'proposal', id: 'own', communityId: 'c-other', authorId: 'did:demos:me' }),
      rec({ type: 'proposal', id: 'foreign-on', communityId: C_ON, authorId: 'did:demos:other' }),
      rec({ type: 'report', id: 'r1', targetType: 'account', targetId: 'did:demos:x', authorId: 'did:demos:other' }),
    ];
    const r = await auditShare(store, SELF);
    expect(r.violations).toEqual([]);
    expect(r.undetermined).toEqual([]);
    expect(r.held).toBe(store.length);
  });

  it('negative: a foreign off-share record is a violation', async () => {
    const bad = rec({ type: 'proposal', id: 'foreign-off', communityId: C_OFF, authorId: 'did:demos:other' }, true);
    const r = await auditShare([member, community, bad], SELF);
    expect(r.violations).toEqual([{ cid: bad.cid, type: 'proposal' }]);
  });

  it('negative: a member-scoped record stops counting once membership is gone', async () => {
    const pk = rec({ type: 'panel-key', id: 'pn2', voteKind: 'poll', voteId: 'p-mine', authorId: 'did:demos:other' });
    const left = { ...member, cid: cid(false), previousCid: member.cid, timestamp: 2, data: { ...member.data, status: 'left' } };
    const r = await auditShare([member, left, community, memberPoll, pk], SELF);
    expect(r.violations.map((v) => v.type).sort()).toEqual(['panel-key', 'poll']);
  });

  it('role records scope through their adopting proposal (roleId = <proposalId>|<slug>)', async () => {
    // Lab: a phone's draw answer (draw-response carries only roleId) was
    // skipped as foreign on a member desktop whose share slot missed it,
    // so that desktop never saw the vacancy filled.
    const adopting = rec({ type: 'proposal', id: 'prop-mine', communityId: 'c-mine', authorId: 'did:demos:other' }, true);
    const roleRecs = [
      rec({ type: 'draw-response', id: 'prop-mine|council|t1|s1|did:demos:other', roleId: 'prop-mine|council', term: 1, seat: 1, accepted: true, authorId: 'did:demos:other' }),
      rec({ type: 'role-volunteer', id: 'prop-mine|council|vol|did:demos:other', roleId: 'prop-mine|council', authorId: 'did:demos:other' }),
      rec({ type: 'resignation', id: 'prop-mine|council|1|did:demos:other', roleId: 'prop-mine|council', term: 1, authorId: 'did:demos:other' }),
    ];
    const r = await auditShare([member, community, adopting, ...roleRecs], SELF);
    expect(r.violations).toEqual([]);
    expect(r.undetermined).toEqual([]);
    // Without the adopting proposal the scope cannot be told yet: retry, never skip.
    const r2 = await auditShare([member, community, ...roleRecs], SELF);
    expect(r2.violations).toEqual([]);
    expect(r2.undetermined.map((u) => u.type).sort()).toEqual(['draw-response', 'resignation', 'role-volunteer']);
  });

  it('a record whose scope parent is not in the store is undetermined, not a violation', async () => {
    const orphan = rec({ type: 'ballot', id: 'b1', pollId: 'p-sealed', authorId: 'did:demos:other' });
    const r = await auditShare([member, community, orphan], SELF);
    expect(r.violations).toEqual([]);
    expect(r.undetermined).toEqual([{ cid: orphan.cid, type: 'ballot' }]);
  });

  it('drift: every exempt type is held off-share, exactly as shouldHold decides', async () => {
    for (const type of SHARE_EXEMPT_TYPES) {
      const o = rec({ type, id: `x-${type}`, authorId: 'did:demos:other' });
      const r = await auditShare([o], SELF);
      expect({ type, violations: r.violations.length }).toEqual({ type, violations: 0 });
      const { storeView } = await import('./share-audit');
      expect(await shouldHold(o, storeView([o]), SELF)).toBe(true);
    }
  });

  it('drift: the walkthrough uses this audit and carries no copy of the rule', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../../../scripts/walkthrough-two-node.mjs'), 'utf8');
    expect(src).toMatch(/share-audit/);
    expect(src).not.toMatch(/SHARE_EXEMPT\s*=/);
    expect(src).not.toMatch(/'sigchain-link',\s*'community-log-entry'/);
  });
});
