/**
 * Handler functions for the election votes API
 */

import { NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import electionVoteStorage from '@/lib/hybrid-storage-election-vote';
import { electionStorage, electionVoteQuery } from '@/lib/hybrid-storage-election';
import {
  CastVoteInput,
  ElectionOpError,
  validateElection,
  assertEligible,
  getUserVote,
} from './utils';
import { validateElectionBallot, ElectionBallotError } from '@/lib/community-election';

const typedError = (e: unknown) => {
  if (e instanceof ElectionOpError || e instanceof ElectionBallotError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  return null;
};

const serverError = (e: unknown) =>
  (e as Error)?.message === 'secrets-unreadable'
    ? NextResponse.json({ error: 'secrets-unreadable' }, { status: 503 })
    : NextResponse.json(
        { error: 'Internal server error', details: e instanceof Error ? e.message : 'Unknown error' },
        { status: 500 }
      );

/**
 * Handle GET request to retrieve a user's vote.
 * No voting-window check: a voter can always read back their own receipt,
 * including after the election has closed.
 */
export async function handleGetVote(electionId: string, userId: string) {
  try {
    const election = await electionStorage.get(electionId);
    if (!election) {
      return NextResponse.json({ error: 'Election not found' }, { status: 404 });
    }
    // M4b: anonymous elections keep the voter's state in local secrets.
    if (election.anonymous === true) {
      const { getVoteSecrets } = await import('@/lib/voting/secrets');
      const { votePanel } = await import('../../../../../lib/core/voting/anon');
      const { serverView } = await import('@/lib/records/server-view');
      const v = (await getVoteSecrets('election', electionId))?.voter;
      const panel = await votePanel(serverView, 'election', electionId).catch(() => undefined);
      let state = 'none';
      let relayingSince: number | undefined;
      if (v?.revealedCid) state = 'revealed';
      else if (v?.ballotCids.length) {
        // M4b-4: `submitted` only once the relayed ballot is held
        // locally again; `relaying` while travelling, `waiting-for-relays`
        // when fewer than two hops are reachable.
        const latest = v.ballotCids[v.ballotCids.length - 1];
        const held = await serverView.getByCid(latest).catch(() => undefined);
        if (held) state = 'submitted';
        else {
          const ob = (v.outbox ?? []).find((o) => o.cid === latest);
          state = ob?.lastSentAt ? 'relaying' : 'waiting-for-relays';
          relayingSince = ob?.firstSentAt ?? ob?.lastSentAt;
        }
      }
      else if (v?.token) state = 'queued';
      else if (v && (v.requests.length > 0 || v.pending)) state = 'awaiting-token';
      // 5b/E: a sealed vote that closed before the ballot arrived can
      // never count.
      if (v?.notCounted === true && state !== 'submitted' && state !== 'revealed') {
        state = 'not-counted';
      }
      return NextResponse.json({
        anonymous: true,
        state,
        tokens: { received: v?.issued.length ?? 0, needed: panel?.t ?? 3 },
        ...(relayingSince ? { relayingSince } : {}),
        ...(v?.ballotCids.length ? { receipt: v.ballotCids[v.ballotCids.length - 1] } : {}),
        ...(v?.choice ? { choice: v.choice } : {}),
      });
    }
    const vote = await getUserVote(electionId, userId);
    if (!vote) {
      return NextResponse.json({ error: 'No vote found' }, { status: 404 });
    }
    // M4a: receipt = the ballot head's cid; `verification` is the same
    // shape GET /api/votes/verify returns.
    const receipt = (vote as any).receipt ?? (vote as any).cid;
    const { verifyReceipt } = await import('@/lib/vote-verification');
    const verification = receipt
      ? await verifyReceipt(receipt, userId)
      : { found: false, verified: false, reason: 'Ballot head not found' };
    return NextResponse.json({ ...vote, receipt, verification });
  } catch (error) {
    console.error('Failed to fetch vote:', error);
    const mapped = typedError(error);
    if (mapped) return mapped;
    return serverError(error);
  }
}

/**
 * Handle POST request to cast a vote
 */
export async function handleCastVote(electionId: string, userId: string, voteData: CastVoteInput) {
  try {
    const election = await validateElection(electionId);
    await assertEligible(election, userId);

    const existingVote = await getUserVote(electionId, userId);
    if (existingVote) {
      return NextResponse.json(
        { error: 'You have already voted in this election' },
        { status: 400 }
      );
    }

    const ballot = validateElectionBallot(election, voteData);

    // M4b (ADR 037): anonymous election — queue through local secrets +
    // the duty loop instead of an attributed election-ballot record.
    if (election.anonymous === true) {
      const { updateVoteSecrets } = await import('@/lib/voting/secrets');
      const { runVotingDuty } = await import('@/lib/voting/duty');
      const { newBallotKey, votePanel } = await import('../../../../../lib/core/voting/anon');
      const { serverView } = await import('@/lib/records/server-view');
      const choice = ballot.rankedChoices.length
        ? {
            ranking: ballot.rankedChoices
              .slice()
              .sort((a: any, b: any) => a.rank - b.rank)
              .map((c: any) => c.candidateId),
          }
        : { selections: ballot.candidateIds };
      {
        // The double-vote guard forbids re-requesting a token: when the
        // published token-requests no longer pair with this device's
        // secrets, the voting key is lost — refuse plainly instead of
        // queueing a vote that can never be sent.
        const { getVoteSecrets } = await import('@/lib/voting/secrets');
        const { votingKeyLost } = await import('../../../../../lib/core/voting/anon');
        const prior = (await getVoteSecrets('election', electionId))?.voter;
        if (prior?.keyLost === true ||
            await votingKeyLost(serverView, 'election', electionId, userId, prior?.requests)) {
          return NextResponse.json(
            { anonymous: true, state: 'key-lost' }, { status: 409 });
        }
      }
      const secrets = await updateVoteSecrets('election', electionId, (cur) => {
        const v: import('@/lib/voting/secrets').VoterSecrets =
          cur.voter ?? (() => {
            const bk = newBallotKey();
            return {
              ballotPrivKey: bk.privateKey, ballotKey: bk.ballotKey,
              requests: [], issued: [], pending: true,
              ballotCids: [], keyByCid: {},
            };
          })();
        v.choice = choice;
        v.withdraw = false;
        v.pending = true;
        v.choiceRev = (v.choiceRev ?? 0) + 1;
        // A fresh ballot may still count — the not-counted flag belonged
        // to the previous, now superseded ballot.
        delete v.notCounted;
        delete v.submitAfter;
        cur.voter = v;
        return cur;
      });
      const panel = await votePanel(serverView, 'election', electionId).catch(() => undefined);
      // ADR 076: seal the choice NOW so a locked tick can submit it.
      const { ensureSealedBallot } = await import('@/lib/voting/duty');
      await ensureSealedBallot('election', electionId).catch(() => {});
      void runVotingDuty().catch(() => {});
      return NextResponse.json({
        anonymous: true,
        state: (secrets.voter?.issued.length ?? 0) > 0 || secrets.voter?.token ? 'queued' : 'awaiting-token',
        tokens: { received: secrets.voter?.issued.length ?? 0, needed: panel?.t ?? 3 },
      }, { status: 202 });
    }

    const { candidateIds, isAnonymous } = { candidateIds: ballot.candidateIds, isAnonymous: (voteData as any).isAnonymous };
    const storedRanked = ballot.rankedChoices.length
      ? ballot.rankedChoices
      : candidateIds.map((candidateId, index) => ({ candidateId, rank: index + 1 }));

    const stored = await electionVoteStorage.put({
      id: uuidv4(),
      electionId,
      voterId: userId,
      isAnonymous: election.isAnonymous || isAnonymous,
      candidateIds,
      rankedChoices: storedRanked,
      createdAt: new Date(),
      // updatedAt is stamped by electionVoteStorage.put (ElectionVoteInput has no such field)
    }, {
      did: userId,
      publicKey: userId,
    });

    return NextResponse.json(
      { ...stored, receipt: stored.receipt, receipts: [stored.receipt] },
      { status: 201 }
    );
  } catch (error) {
    console.error('Failed to cast vote:', error);
    const mapped = typedError(error);
    if (mapped) return mapped;
    return serverError(error);
  }
}

/**
 * Handle DELETE request to withdraw a vote — only while the window is
 * open (validateElection enforces) and only by an eligible voter.
 */
export async function handleDeleteVote(electionId: string, userId: string) {
  try {
    const election = await validateElection(electionId);
    await assertEligible(election, userId);

    // M4b: anonymous withdrawal queues a ballot-key-signed version.
    if (election.anonymous === true) {
      const { updateVoteSecrets, getVoteSecrets } = await import('@/lib/voting/secrets');
      const { runVotingDuty } = await import('@/lib/voting/duty');
      const v = (await getVoteSecrets('election', electionId))?.voter;
      if (!v?.ballotCids.length && !v?.pending) {
        return NextResponse.json({ error: 'No vote found to withdraw' }, { status: 404 });
      }
      await updateVoteSecrets('election', electionId, (c) => {
        if (c.voter) {
          c.voter.withdraw = true; c.voter.pending = true;
          c.voter.choiceRev = (c.voter.choiceRev ?? 0) + 1;
          delete c.voter.submitAfter;
        }
        return c;
      });
      void runVotingDuty().catch(() => {});
      return NextResponse.json({ anonymous: true, state: 'queued' }, { status: 202 });
    }

    const existingVote = await getUserVote(electionId, userId);
    if (!existingVote) {
      return NextResponse.json({ error: 'No vote found to withdraw' }, { status: 404 });
    }

    // ADR 033: withdrawal is a new ballot version with withdrawn: true —
    // signed history is never deleted.
    await electionVoteStorage.withdraw(electionId, userId);

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('Failed to withdraw vote:', error);
    const mapped = typedError(error);
    if (mapped) return mapped;
    return serverError(error);
  }
}
