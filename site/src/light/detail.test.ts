/**
 * M8b detail-projection tests. The honesty invariants are the point:
 * open votes never expose counts, anonymous results are the numbers
 * anonTally itself produces, the ledger never carries a reporter id,
 * and every election view is Unverified.
 */
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { CryptoUtilsViem } from '../../../demos/lib/hybrid/crypto';
import type { SignedObject } from '../../../demos/lib/hybrid/storage/types';
import {
  sealChoice, anonTally, votePanel, newBallotKey,
} from '../../../demos/lib/core/voting/anon';
import { memoryView } from './memory-view';
import {
  proposalDetail, pollDetail, electionDetail, electionsList, publicLedger, electionEndLabel,
} from './detail';
import { mkAccount, sign, publicCommunityFixture, type TestAccount } from './fixtures';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const past = new Date(NOW - DAY).toISOString();
const future = new Date(NOW + DAY).toISOString();

/** Sign with a one-time ballot key — data carries no authorId. */
async function signAnon(data: Record<string, unknown>, privateKey: string, ballotKey: string) {
  return CryptoUtilsViem.createSignedObject(data, privateKey, ballotKey, {}) as Promise<SignedObject<any>>;
}

const devPubKey = (a: TestAccount) =>
  bytesToHex(secp256k1.getPublicKey(hexToBytes(a.device.privateKey.replace(/^0x/, '')), false));

/* --------------------------- proposal detail --------------------------- */

describe('proposalDetail', () => {
  it('projects sections, revision history, seconds and the discussion thread', async () => {
    const owner = await mkAccount('owner');
    const seconder = await mkAccount('seconder');
    const records = await publicCommunityFixture(owner, 'town', 'Townsville');
    records.push(seconder.genesis, await sign(seconder, {
      type: 'membership', id: `town|${seconder.accountId}`,
      communityId: 'town', accountId: seconder.accountId, status: 'joined',
    }));
    records.push(await sign(owner, {
      type: 'proposal', id: 'p1', communityId: 'town', ownerId: owner.accountId,
      title: 'Park benches', status: 'published', description: 'More benches.',
      sections: [{ title: 'Why', content: 'Comfort.', order: 1 }, { title: 'Where', content: 'The square.', order: 2 }],
    }));
    records.push(await sign(owner, {
      type: 'proposalVersion', id: 'p1|v1', proposalId: 'p1', version: 1,
      title: 'Park benches (v1)', createdAt: past,
    }));
    records.push(await sign(owner, {
      type: 'proposalVersion', id: 'p1|v2', proposalId: 'p1', version: 2,
      title: 'Park benches (v2)', createdAt: new Date(NOW - 1000).toISOString(),
    }));
    records.push(await sign(seconder, {
      type: 'second', id: `p1|${seconder.accountId}`, proposalId: 'p1', active: true,
    }));
    records.push(await sign(seconder, {
      type: 'comment', id: `p1|${seconder.accountId}`, targetType: 'proposal', targetId: 'p1',
      body: 'Love it.',
    }));
    records.push(await sign(owner, {
      type: 'comment', id: `reply|${owner.accountId}`, targetType: 'proposal', targetId: 'p1',
      parentId: `p1|${seconder.accountId}`, body: 'Thanks!',
    }));
    records.push(await sign(owner, {
      type: 'comment', id: `gone|${owner.accountId}`, targetType: 'proposal', targetId: 'p1',
      deleted: true,
    }));

    const p = await proposalDetail(records, 'p1', NOW);
    expect(p?.title).toBe('Park benches');
    expect(p?.sections.map((s) => s.title)).toEqual(['Why', 'Where']);
    expect(p?.revisions.map((r) => r.version)).toEqual([1, 2]);
    expect(p?.seconds.map((s) => s.id)).toEqual([seconder.accountId]);
    const top = p!.discussion.find((c) => c.body === 'Love it.');
    expect(top?.replies[0]?.body).toBe('Thanks!');
    expect(p!.discussion.some((c) => c.deleted)).toBe(true);
    // No invented names: the seconder label is a truncated id.
    expect(p!.seconds[0].label).toContain('…');
    expect(p!.nonBinding).toBe(false);
  });

  it('uses a real profile display name when one is public', async () => {
    const owner = await mkAccount('owner');
    const records = await publicCommunityFixture(owner, 'town');
    records.push(await sign(owner, { type: 'profile', id: owner.accountId, name: 'Ada Parks' }));
    records.push(await sign(owner, {
      type: 'proposal', id: 'p1', communityId: 'town', ownerId: owner.accountId,
      title: 'x', status: 'published',
    }));
    const p = await proposalDetail(records, 'p1', NOW);
    expect(p?.author).toBe('Ada Parks');
  });

  it('flags a global-community proposal as non-binding', async () => {
    const owner = await mkAccount('owner');
    const records = [owner.genesis, await sign(owner, {
      type: 'proposal', id: 'pg', communityId: 'global', ownerId: owner.accountId,
      title: 'g', status: 'published',
    })];
    const p = await proposalDetail(records, 'pg', NOW);
    expect(p?.nonBinding).toBe(true);
  });

  it('never projects a proposal from a private community', async () => {
    const owner = await mkAccount();
    const records = [
      owner.genesis,
      await sign(owner, { type: 'community', id: 'secret', name: 'S', visibility: 'private', ownerId: owner.accountId }),
      await sign(owner, { type: 'membership', id: `secret|${owner.accountId}`, communityId: 'secret', accountId: owner.accountId, status: 'joined' }),
      await sign(owner, { type: 'proposal', id: 'px', communityId: 'secret', ownerId: owner.accountId, title: 'hidden', status: 'published' }),
    ];
    expect(await proposalDetail(records, 'px', NOW)).toBeUndefined();
  });
});

/* ------------------------------ open votes ------------------------------ */

describe('open votes show no counts', () => {
  it('an open attributed poll carries null counts and no totals', async () => {
    const owner = await mkAccount();
    const records = await publicCommunityFixture(owner, 'town');
    records.push(await sign(owner, {
      type: 'poll', id: 'poll1', communityId: 'town', ownerId: owner.accountId,
      title: 'Picnic?', status: 'PUBLISHED', options: [{ id: 'y', text: 'Yes' }, { id: 'n', text: 'No' }],
      startDate: past, endDate: future, eligibleVoterIds: [owner.accountId],
    }));
    records.push(await sign(owner, {
      type: 'ballot', id: `poll1|${owner.accountId}`, pollId: 'poll1', selections: ['y'],
    }));
    const d = await pollDetail(records, 'poll1', NOW);
    expect(d?.open).toBe(true);
    // Invariant: nothing countable leaks while open.
    expect(d?.ballotsCast).toBeUndefined();
    expect(d?.governance).toBeUndefined();
    expect(d?.options.every((o) => o.count === null)).toBe(true);
    expect(JSON.stringify(d)).not.toContain('"count":1');
  });

  it('an open election carries no tally', async () => {
    const owner = await mkAccount();
    const records = await publicCommunityFixture(owner, 'town');
    records.push(await sign(owner, {
      type: 'election', id: 'e-open', communityId: 'town', ownerId: owner.accountId,
      title: 'Board', status: 'IN_PROGRESS', electionType: 'MAJORITY',
      startDate: past, endDate: future, eligibleVoterIds: [owner.accountId],
    }));
    const d = await electionDetail(records, 'e-open', NOW);
    expect(d?.open).toBe(true);
    expect(d?.ballotsCast).toBeUndefined();
    expect(d?.tally).toBeUndefined();
  });
});

/* ------------------------- attributed results -------------------------- */

describe('closed attributed votes', () => {
  it('a moderation review poll counts For/Against like the app', async () => {
    const a = await mkAccount('a');
    const b = await mkAccount('b');
    const c = await mkAccount('c');
    const records = await publicCommunityFixture(a, 'town');
    for (const x of [b, c]) {
      records.push(x.genesis, await sign(x, {
        type: 'membership', id: `town|${x.accountId}`, communityId: 'town', accountId: x.accountId, status: 'joined',
      }));
    }
    records.push(await sign(a, {
      type: 'poll', id: 'moderation|comment|c1', communityId: 'town', ownerId: a.accountId,
      title: 'Remove flagged content?', status: 'PUBLISHED', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'g', text: 'Against' }],
      endDate: past, eligibleVoterIds: [a, b, c].map((x) => x.accountId),
      ruleSnapshot: { quorumPercent: 0 },
    }));
    for (const [voter, sel] of [[a, 'f'], [b, 'f'], [c, 'g']] as const) {
      records.push(await sign(voter, {
        type: 'ballot', id: `moderation|comment|c1|${voter.accountId}`,
        pollId: 'moderation|comment|c1', selections: [sel],
      }));
    }
    const d = await pollDetail(records, 'moderation|comment|c1', NOW);
    expect(d?.open).toBe(false);
    expect(d?.moderation).toBe(true);
    expect(d?.governance).toMatchObject({ forCount: 2, againstCount: 1, passed: true });
    expect(d?.ballotsCast).toBe(3);
    expect(d?.options.find((o) => o.id === 'f')?.count).toBe(2);
  });

  it('an attributed election tallies with the shared decision engine', async () => {
    const owner = await mkAccount('o');
    const v1 = await mkAccount('v1');
    const records = await publicCommunityFixture(owner, 'town');
    records.push(v1.genesis, await sign(v1, {
      type: 'membership', id: `town|${v1.accountId}`, communityId: 'town', accountId: v1.accountId, status: 'joined',
    }));
    records.push(await sign(owner, { type: 'profile', id: owner.accountId, name: 'Olga' }));
    records.push(await sign(owner, {
      type: 'election', id: 'e1', communityId: 'town', ownerId: owner.accountId,
      title: 'Mayor', status: 'COMPLETED', electionType: 'FIRST_PAST_THE_POST',
      startDate: past, endDate: past,
      eligibleVoterIds: [owner.accountId, v1.accountId],
      candidateSnapshotIds: [owner.accountId, v1.accountId],
    }));
    records.push(await sign(owner, {
      type: 'candidacy', id: `e1|${owner.accountId}`, electionId: 'e1',
      accountId: owner.accountId, name: 'Olga', status: 'nominated', statement: 'Hi',
    }));
    records.push(await sign(v1, {
      type: 'candidacy', id: `e1|${v1.accountId}`, electionId: 'e1',
      accountId: v1.accountId, status: 'nominated',
    }));
    records.push(await sign(owner, {
      type: 'election-ballot', id: `e1|${owner.accountId}`, electionId: 'e1', selections: [owner.accountId],
    }));
    records.push(await sign(v1, {
      type: 'election-ballot', id: `e1|${v1.accountId}`, electionId: 'e1', selections: [v1.accountId],
    }));
    const d = await electionDetail(records, 'e1', NOW);
    expect(d?.closed).toBe(true);
    expect(d?.ballotsCast).toBe(2);
    expect(d?.tally?.tied).toBe(true); // 1-1 tie is reported honestly
    // Candidate labels: real profile name or truncated id — never invented.
    expect(d?.candidates.find((c) => c.id === owner.accountId)?.label).toBe('Olga');
    expect(d?.candidates.find((c) => c.id === v1.accountId)?.label).toContain('…');
  });
});

/* -------------------------- anonymous results --------------------------- */

describe('closed anonymous polls', () => {
  it('tallies through anonTally — the same path the apps use', async () => {
    const accts = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map(mkAccount));
    const owner = accts[0];
    const records: SignedObject<any>[] = accts.map((a) => a.genesis);
    const draft = await sign(owner, {
      type: 'poll', id: 'poll-anon', title: 'q', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'o1', text: 'For' }, { id: 'o2', text: 'Against' }],
      status: 'DRAFT', ownerId: owner.accountId,
      startDate: new Date(NOW - 2 * DAY).toISOString(), endDate: new Date(NOW - DAY).toISOString(),
    });
    records.push(draft);
    // Chain the published version to the draft like real writes do
    // (previousCid) — otherwise both are concurrent tips and head
    // resolution falls back to the (timestamp, cid) coin flip.
    records.push(await sign(owner, {
      ...draft.data, status: 'PUBLISHED', anonymous: true,
      eligibleVoterIds: accts.map((a) => a.accountId),
    }, draft.cid));
    const view = memoryView(records);
    const panel = (await votePanel(view, 'poll', 'poll-anon'))!;
    const holders = panel.shareholders.map((id) => ({
      accountId: id,
      devicePubKeys: [devPubKey(accts.find((a) => a.accountId === id)!)],
    }));

    // Three voters: two For, one Against — sealed exactly like a real client.
    for (const [voter, sel] of [[accts[0], 'o1'], [accts[1], 'o1'], [accts[2], 'o2']] as const) {
      for (const issuer of panel.pool.slice(0, panel.t)) {
        const issuerAcct = accts.find((a) => a.accountId === issuer)!;
        records.push(await sign(issuerAcct, {
          type: 'token-issue',
          id: `poll:poll-anon|${voter.accountId}|${issuer}`,
          voteKind: 'poll', voteId: 'poll-anon', voterId: voter.accountId,
          blindSig: 'x'.repeat(96),
        }));
      }
      const key = newBallotKey();
      const seal = sealChoice({
        voteKind: 'poll', voteId: 'poll-anon', ballotKey: key.ballotKey,
        choice: { selections: [sel] }, holders, t: panel.t,
      });
      const ballot = await signAnon({
        type: 'anon-ballot', id: `poll:poll-anon|${key.ballotKey}`,
        voteKind: 'poll', voteId: 'poll-anon', ballotKey: key.ballotKey,
        signers: panel.pool.slice(0, panel.t), aggSig: 'x',
        ...seal.fields,
      }, key.privateKey, key.ballotKey);
      records.push(ballot);
      // Public-community reveals publish the key in plaintext after close.
      records.push(await signAnon({
        type: 'anon-reveal', id: `poll:poll-anon|${ballot.cid}`,
        voteKind: 'poll', voteId: 'poll-anon', ballotKey: key.ballotKey,
        ballotCid: ballot.cid, key: seal.key,
      }, key.privateKey, key.ballotKey));
    }

    // Ground truth: the tally the apps' recount route computes.
    const truth = await anonTally(memoryView(records), 'poll', 'poll-anon', NOW);
    const d = await pollDetail(records, 'poll-anon', NOW);
    expect(d?.open).toBe(false);
    expect(d?.ballotsCast).toBe(truth.ballots);
    expect(d?.anon).toMatchObject({
      issued: truth.issued, unlocked: truth.unlocked,
      locked: truth.locked, disputed: false,
    });
    expect(d?.options.find((o) => o.id === 'o1')?.count).toBe(2);
    expect(d?.options.find((o) => o.id === 'o2')?.count).toBe(1);
    expect(d?.governance).toMatchObject({ forCount: 2, againstCount: 1, passed: true });
  });

  it('an anonymous poll still open yields no counts at all', async () => {
    const owner = await mkAccount();
    const records = await publicCommunityFixture(owner, 'town');
    records.push(await sign(owner, {
      type: 'poll', id: 'pa', communityId: 'town', ownerId: owner.accountId,
      title: 'q', status: 'PUBLISHED', anonymous: true, endDate: future,
      options: [{ id: 'o1', text: 'A' }], eligibleVoterIds: [owner.accountId],
    }));
    const d = await pollDetail(records, 'pa', NOW);
    expect(d?.open).toBe(true);
    expect(d?.ballotsCast).toBeUndefined();
    expect(d?.options.every((o) => o.count === null)).toBe(true);
  });
});

/* ------------------------------ elections ------------------------------ */

describe('electionsList', () => {
  it('lists public elections with status, skips private ones', async () => {
    const owner = await mkAccount();
    const records = await publicCommunityFixture(owner, 'town');
    records.push(
      await sign(owner, { type: 'community', id: 'secret', name: 'S', visibility: 'private', ownerId: owner.accountId }),
      await sign(owner, {
        type: 'election', id: 'e-open', communityId: 'town', ownerId: owner.accountId,
        title: 'Board', status: 'IN_PROGRESS', electionType: 'MAJORITY',
        startDate: past, endDate: future,
      }),
      await sign(owner, {
        type: 'election', id: 'e-priv', communityId: 'secret', ownerId: owner.accountId,
        title: 'Hidden', status: 'IN_PROGRESS', electionType: 'MAJORITY',
        startDate: past, endDate: future,
      }),
    );
    const list = await electionsList(records, NOW);
    expect(list.map((e) => e.id)).toEqual(['e-open']);
    expect(list[0].open).toBe(true);
    expect(list[0].communityName).toBe('Testville');
  });
});

/* ------------------------------- ledger -------------------------------- */

describe('publicLedger', () => {
  it('shows reports without reporter ids and purge fingerprints without content', async () => {
    const reporter = await mkAccount('rep');
    const owner = await mkAccount('own');
    const records = await publicCommunityFixture(owner, 'town');
    records.push(reporter.genesis);
    records.push(await sign(owner, {
      type: 'proposal', id: 'p1', communityId: 'town', ownerId: owner.accountId,
      title: 'Idea', status: 'published',
    }));
    records.push(await sign(reporter, {
      type: 'report', id: `proposal|p1|${reporter.accountId}`,
      targetType: 'proposal', targetId: 'p1', category: 'spam', reason: 'junk',
    }));
    records.push(await sign(reporter, {
      type: 'content-purge', id: `content-purge|bafyxyz|${reporter.accountId}`,
      targetCid: 'bafyxyz', targetType: 'proposal', targetId: 'p1',
      category: 'illegal', sealed: false,
    }));
    const ledger = await publicLedger(records, NOW);
    const report = ledger.reports[0];
    expect(report.href).toBe('/proposals/p1');
    expect(report.category).toBe('spam');
    // Invariant: no reporter id anywhere in the report row.
    expect(JSON.stringify(report)).not.toContain(reporter.accountId);
    const purge = ledger.purges[0];
    expect(purge.targetCid).toBe('bafyxyz');
    expect(JSON.stringify(purge)).not.toContain('junk');
    // Purge rows ARE attributed by design — "purged by <label>".
    expect(purge.by).toContain('…');
  });

  it('surfaces review-poll and account-review states', async () => {
    const a = await mkAccount('a');
    const target = await mkAccount('t');
    const records = [a.genesis, target.genesis];
    records.push(await sign(a, {
      type: 'report', id: `account|${target.accountId}|${a.accountId}`,
      targetType: 'account', targetId: target.accountId, category: 'harassment', reason: 'private detail',
    }));
    const reviewId = `account-review|${target.accountId}|1`;
    records.push(await sign(a, {
      type: 'account-review', id: reviewId, targetId: target.accountId,
      evidenceIds: [records[records.length - 1].cid],
      createdAt: new Date(NOW - DAY).toISOString(),
      challengeEndsAt: new Date(NOW - DAY / 2).toISOString(),
      voteEndsAt: new Date(NOW + DAY).toISOString(),
    }));
    const ledger = await publicLedger(records, NOW);
    const review = ledger.accountReviews[0];
    expect(review.state).toBe('pending');
    expect(review.target).toContain('…');
  });

  it('a decided review poll reports its outcome honestly', async () => {
    const a = await mkAccount('a');
    const records = await publicCommunityFixture(a, 'town');
    records.push(await sign(a, {
      type: 'proposal', id: 'p1', communityId: 'town', ownerId: a.accountId,
      title: 'x', status: 'published',
    }));
    records.push(await sign(a, {
      type: 'report', id: `proposal|p1|${a.accountId}`,
      targetType: 'proposal', targetId: 'p1', category: 'spam',
    }));
    records.push(await sign(a, {
      type: 'poll', id: 'moderation|proposal|p1', communityId: 'town', ownerId: a.accountId,
      title: 'Remove flagged content?', status: 'PUBLISHED', pollType: 'SINGLE_CHOICE',
      options: [{ id: 'f', text: 'For' }, { id: 'g', text: 'Against' }],
      endDate: past, eligibleVoterIds: [a.accountId], ruleSnapshot: { quorumPercent: 0 },
    }));
    records.push(await sign(a, {
      type: 'ballot', id: `moderation|proposal|p1|${a.accountId}`,
      pollId: 'moderation|proposal|p1', selections: ['g'],
    }));
    const ledger = await publicLedger(records, NOW);
    const poll = ledger.reviewPolls[0];
    expect(poll.state).toBe('failed'); // Against won — the content stays
    expect(poll.forCount).toBe(0);
    expect(poll.againstCount).toBe(1);
  });
});

describe('electionEndLabel', () => {
  const future = new Date(NOW + 86_400_000).toISOString();
  const past = new Date(NOW - 86_400_000).toISOString();
  it.each(['DRAFT', 'SCHEDULED', 'IN_PROGRESS'])('%s with a future end date closes', (status) => {
    expect(electionEndLabel(status, future, NOW)).toBe('closes');
    expect(electionEndLabel(status, past, NOW)).toBe('closed');
  });
  it.each(['CANCELLED', 'REJECTED', 'COMPLETED'])('%s never "closes", even with a future end date', (status) => {
    expect(electionEndLabel(status, future, NOW)).toBe('was scheduled to close');
    expect(electionEndLabel(status, past, NOW)).toBe('closed');
  });
});
