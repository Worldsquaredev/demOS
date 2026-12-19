import { verifyRecords } from './verify';
import { mkAccount, sign, publicCommunityFixture } from './fixtures';

describe('light-client verification', () => {
  it('accepts genuinely signed, rule-valid records', async () => {
    const account = await mkAccount();
    const records = await publicCommunityFixture(account);
    const result = await verifyRecords(records);
    expect(result.dropped).toEqual([]);
    expect(result.accepted).toHaveLength(records.length);
  });

  it('drops a record whose data was forged after signing', async () => {
    const account = await mkAccount();
    const records = await publicCommunityFixture(account);
    const community = records.find((r) => r.data.type === 'community')!;
    // Peer-side tampering: change the name, keep the original signature.
    const forged = { ...community, data: { ...community.data, name: 'Forged Name' } };
    const result = await verifyRecords(records.map((r) => (r === community ? forged : r)));
    expect(result.dropped.some((d) => d.cid === forged.cid)).toBe(true);
    expect(result.accepted.some((r) => r.cid === forged.cid)).toBe(false);
  });

  it('drops a record with a replaced signature', async () => {
    const account = await mkAccount();
    const other = await mkAccount('other');
    const records = await publicCommunityFixture(account);
    const community = records.find((r) => r.data.type === 'community')!;
    const wrongSig = (await sign(other, { type: 'community', id: 'x', name: 'X', visibility: 'public', ownerId: other.accountId })).signature;
    const forged = { ...community, signature: wrongSig };
    const result = await verifyRecords(records.map((r) => (r === community ? forged : r)));
    // The tampered community must go — and so must the join that depends
    // on it (its evidence can never verify).
    expect(result.accepted.some((r) => r.data.type === 'community')).toBe(false);
    expect(result.accepted.some((r) => r.data.type === 'membership')).toBe(false);
  });

  it('drops records authored by an account with no sigchain', async () => {
    const account = await mkAccount();
    const ghost = await mkAccount('ghost');
    // A community signed by an account whose sigchain never arrived.
    const record = await sign(ghost, {
      type: 'community', id: 'ghost-c', name: 'Nowhere', visibility: 'public', ownerId: ghost.accountId,
    });
    const result = await verifyRecords([account.genesis, record]);
    expect(result.accepted).toHaveLength(1);
    expect(result.dropped.some((d) => d.cid === record.cid)).toBe(true);
  });

  it('drops malformed and unsigned records', async () => {
    const result = await verifyRecords([
      { data: { type: 'community', id: 'a' } } as any,
      { cid: 'x', data: { type: 'community', id: 'a', authorId: 'did:demos:z' }, signature: '', publicKey: 'k', timestamp: 1 } as any,
    ]);
    expect(result.accepted).toHaveLength(0);
    expect(result.dropped).toHaveLength(2);
  });

  it('accepts poll-key and gpoll-answer records (ADR 046)', async () => {
    const { newPollSecret, pollPublicKey, ringSign } =
      await import('../../../demos/lib/core/voting/ring');
    const { newBallotKey } = await import('../../../demos/lib/core/voting/anon');
    const { CryptoUtilsViem } = await import('../../../demos/lib/hybrid/crypto');
    const a = await mkAccount('gp-a');
    const b = await mkAccount('gp-b');
    const wrap = (accountId: string) => ({
      accountId, ephPub: 'aa'.repeat(33),
      wrapNonce: 'bb'.repeat(24), wrappedKey: 'cc'.repeat(32),
    });
    const secA = newPollSecret();
    const secB = newPollSecret();
    const keyA = await sign(a, {
      type: 'poll-key', id: `poll-key|${a.accountId}`,
      pubKey: pollPublicKey(secA), wraps: [wrap(a.accountId)],
    });
    const keyB = await sign(b, {
      type: 'poll-key', id: `poll-key|${b.accountId}`,
      pubKey: pollPublicKey(secB), wraps: [wrap(b.accountId)],
    });
    const ring = [pollPublicKey(secA), pollPublicKey(secB)].sort();
    const { privateKey, ballotKey } = newBallotKey();
    const sig = ringSign({
      pollId: 'gpoll-01', choice: 0, ring, ballotKey, secretHex: secA,
    });
    const data = {
      type: 'gpoll-answer',
      id: `gpoll-answer|gpoll-01|${sig.tag}|${ballotKey}`,
      pollId: 'gpoll-01', choice: 0, seq: 1, ring, tag: sig.tag,
      ringSig: sig.ringSig, ballotKey,
    };
    const toSign = { data, publicKey: ballotKey, timestamp: Date.now(), vectorClock: {} };
    const cid = await CryptoUtilsViem.generateCID(toSign);
    const withCid = { ...toSign, cid };
    const signature = await CryptoUtilsViem.signData(withCid, privateKey);
    const answer = { ...withCid, signature };
    // The answer may arrive BEFORE the poll-keys it rings — the retry
    // passes must resolve it once the keys verify.
    const result = await verifyRecords([answer, a.genesis, keyA, b.genesis, keyB]);
    expect(result.dropped).toEqual([]);
    expect(result.accepted).toHaveLength(5);
  });

  it('the tally follows seq — a lower-seq answer never displaces a higher one', async () => {
    const { newPollSecret, pollPublicKey, ringSign } =
      await import('../../../demos/lib/core/voting/ring');
    const { newBallotKey } = await import('../../../demos/lib/core/voting/anon');
    const { CryptoUtilsViem } = await import('../../../demos/lib/hybrid/crypto');
    const { gpollResults } = await import('../../../demos/lib/core/gpolls');
    const a = await mkAccount('gp-sa');
    const b = await mkAccount('gp-sb');
    const wrap = (accountId: string) => ({
      accountId, ephPub: 'aa'.repeat(33),
      wrapNonce: 'bb'.repeat(24), wrappedKey: 'cc'.repeat(32),
    });
    const secA = newPollSecret();
    const secB = newPollSecret();
    const keyA = await sign(a, {
      type: 'poll-key', id: `poll-key|${a.accountId}`,
      pubKey: pollPublicKey(secA), wraps: [wrap(a.accountId)],
    });
    const keyB = await sign(b, {
      type: 'poll-key', id: `poll-key|${b.accountId}`,
      pubKey: pollPublicKey(secB), wraps: [wrap(b.accountId)],
    });
    const ring = [pollPublicKey(secA), pollPublicKey(secB)].sort();
    const mkAns = async (seq: number, choice: number) => {
      const { privateKey, ballotKey } = newBallotKey();
      const sig = ringSign({ pollId: 'gpoll-01', choice, ring, ballotKey, secretHex: secA });
      const data = {
        type: 'gpoll-answer',
        id: `gpoll-answer|gpoll-01|${sig.tag}|${ballotKey}`,
        pollId: 'gpoll-01', choice, seq, ring, tag: sig.tag,
        ringSig: sig.ringSig, ballotKey,
      };
      const toSign = { data, publicKey: ballotKey, timestamp: 1_800_000_000_000, vectorClock: {} };
      const cid = await CryptoUtilsViem.generateCID(toSign);
      const withCid = { ...toSign, cid };
      const signature = await CryptoUtilsViem.signData(withCid, privateKey);
      return { ...withCid, signature };
    };
    const ans2 = await mkAns(2, 4); // newer seq, choice 4
    const ans1 = await mkAns(1, 0); // older seq, choice 0
    const dup2 = await mkAns(2, 1); // same seq as ans2, different ballot key
    const result = await verifyRecords([ans2, ans1, dup2, a.genesis, keyA, b.genesis, keyB]);
    // verifyRecords validates in seq order, so ans1 lands first and is
    // held — a read-only client keeps both; the tally dedupes by seq.
    // The equal-seq replay (same tag, fresh ballotKey) is superseded on
    // sight and dropped without a ring verify.
    expect(result.dropped.some((d) => d.cid === dup2.cid)).toBe(true);
    const acceptedAnswers = result.accepted.filter((r) => r.data.type === 'gpoll-answer');
    const tally = gpollResults(acceptedAnswers as any, 'gpoll-01')!;
    expect(tally.respondents).toBe(1);
    expect(tally.counts?.[4]).toBe(1);
    expect(tally.counts?.[0]).toBe(0);
  });
});
