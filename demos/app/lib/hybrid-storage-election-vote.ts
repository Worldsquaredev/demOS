import hybridStorage from './hybrid-storage';
import { Vote } from '../types/elections';
import { v4 as uuidv4 } from 'uuid';

/**
 * Hybrid storage interface for election votes
 * This provides decentralized, cryptographically signed storage for election votes
 * with verification capabilities
 */
export interface ElectionVoteInput extends Vote {
  candidateIds?: string[];
}

export interface ElectionVoteWithReceipt extends ElectionVoteInput {
  type: 'election-vote';
  authorId: string;
  updatedAt: Date;
  /** M4a: the receipt is the signed ballot version's cid. */
  receipt?: string;
}

export const electionVoteStorage = {
  /**
   * Get all votes for a specific election
   * @param electionId The election ID
   */
  async getAllForElection(electionId: string): Promise<any[]> {
    // One live ballot per voter (heads, withdrawn excluded), in the legacy
    // election-vote shape; `data` mirrors it for SignedObject-style callers.
    const { electionVoteQuery } = await import('./hybrid-storage-election');
    return (await electionVoteQuery.all(electionId)).map((v: any) => ({ ...v, data: v }));
  },

  /** Withdraw a voter's ballot: a new version with withdrawn: true. */
  async withdraw(electionId: string, voterId: string) {
    const { writeRecord } = await import('./records/write');
    const { serverView } = await import('./records/server-view');
    const entryId = `${electionId}|${voterId}`;
    const head = await serverView.head('election-ballot', entryId);
    if (!head || head.data?.withdrawn) return false;
    await writeRecord(
      { type: 'election-ballot', id: entryId, electionId, withdrawn: true },
      { previousCid: head.cid },
    );
    return true;
  },

  /**
   * Get a specific vote by ID
   * @param id Vote ID
   */
  async get(id: string) {
    return hybridStorage.get<ElectionVoteWithReceipt>(id);
  },

  /**
   * Get a user's vote for a specific election
   * @param electionId The election ID
   * @param voterId The voter ID
   */
  async getVoterVote(electionId: string, voterId: string) {
    const all = await this.getAllForElection(electionId);
    return all.find((v: any) => (v.voterId ?? v.accountId) === voterId) ?? null;
  },

  /**
   * Store a vote with cryptographic verification
   * @param vote The vote to store
   * @param identity The voter's identity for signing
   */
  async put(vote: ElectionVoteInput, identity: any) {
    try {
      // ADR 033: one versioned election-ballot entry per voter
      // (`electionId|accountId`). M4a: the receipt is the signed
      // version's cid — no data-level receipt, and the old placeholder
      // hashData/createProof tokens are gone.
      const { writeRecord } = await import('./records/write');
      const { serverView } = await import('./records/server-view');
      const entryId = `${vote.electionId}|${vote.voterId}`;
      const prev = await serverView.head('election-ballot', entryId);
      const ballotData: Record<string, any> = {
        type: 'election-ballot', id: entryId, electionId: vote.electionId,
      };
      // Ranked ballots store candidate ids in preference order; the legacy
      // input carries {candidateId, rank} pairs.
      const ranked = [...(vote.rankedChoices ?? [])]
        .sort((a: any, b: any) => (a.rank ?? 0) - (b.rank ?? 0))
        .map((r: any) => (typeof r === 'string' ? r : r.candidateId))
        .filter(Boolean);
      const isRanked = ranked.length > 1 && !(vote.candidateIds?.length === 1 && ranked.length === 1);
      if (isRanked) ballotData.ranking = ranked;
      else ballotData.selections = vote.candidateIds?.length ? vote.candidateIds : ranked;
      const signed = await writeRecord(ballotData, { previousCid: prev?.cid });
      // M4a: the receipt IS the stored version's cid (envelope cid for
      // private-community envelopes).
      const receipt = signed.cid;
      return {
        id: entryId,
        type: 'election-vote' as const,
        electionId: vote.electionId,
        voterId: vote.voterId,
        authorId: vote.voterId,
        candidateIds: ballotData.selections ?? [],
        rankedChoices: (ballotData.ranking ?? ballotData.selections ?? []).map((candidateId: string, i: number) => ({ candidateId, rank: i + 1 })),
        receipt,
        cid: signed.cid,
      };
    } catch (error) {
      console.error('Failed to store vote:', error);
      throw new Error(`Failed to store vote: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  },

  /**
   * Verify a vote's integrity
   * @param voteId The vote ID or CID
   * @param receipt The vote receipt for verification
   */
  async verify(voteId: string, receipt?: string) {
    try {
      // Get the vote from storage
      const signedVote = await hybridStorage.get<ElectionVoteWithReceipt>(voteId);
      
      if (!signedVote) {
        return { verified: false, reason: 'Vote not found' };
      }
      
      // Verify the signature of the vote
      const signatureValid = await hybridStorage.verifyData(signedVote);
      
      if (!signatureValid) {
        return { verified: false, reason: 'Invalid signature' };
      }
      
      // If receipt is provided, it must be this version's cid — the
      // receipt IS the ballot's log-anchored identity (M4a).
      if (receipt && signedVote.cid !== receipt) {
        return { verified: false, reason: 'Receipt mismatch' };
      }

      return {
        verified: true, 
        vote: signedVote.data,
        timestamp: signedVote.timestamp
      };
    } catch (error) {
      console.error('Failed to verify vote:', error);
      return { 
        verified: false, 
        reason: `Verification error: ${error instanceof Error ? error.message : 'Unknown error'}`
      };
    }
  },

  /**
   * Delete a vote
   * @param id Vote ID or CID
   */
  /**
   * Delete a vote by logical ID — removes ALL versions sharing data.id,
   * else pickHeads can resurrect an older version after the head is gone.
   */
  async delete(id: string) {
    // Ballots are never deleted: "delete" withdraws the voter's entry.
    const [electionId, ...rest] = String(id).split('|');
    if (!rest.length) return false;
    return this.withdraw(electionId, rest.join('|'));
  },
  
  /**
   * Count votes for an election
   * @param electionId The election ID
   */
  async countVotes(electionId: string) {
    const votes = await this.getAllForElection(electionId);
    return votes.length;
  },
  
  /**
   * Get votes grouped by candidate
   * @param electionId The election ID
   */
  /**
   * @deprecated Counts only first-choice votes for ranked ballots — NOT an
   *   IRV tally. The canonical counter is lib/decisions (used by
   *   api/elections/[electionId]/results). Kept only for its test; scoped
   *   to first-choice lookups, never call it for results.
   */
  async getVotesByCandidateId(electionId: string) {
    const votes = await this.getAllForElection(electionId);
    const votesByCandidateId: Record<string, number> = {};
    
    votes.forEach(vote => {
      const voteData = vote.data;
      
      if (voteData.candidateIds && voteData.candidateIds.length > 0) {
        // Handle regular votes
        voteData.candidateIds.forEach((candidateId: string) => {
          votesByCandidateId[candidateId] = (votesByCandidateId[candidateId] || 0) + 1;
        });
      } else if (voteData.rankedChoices && voteData.rankedChoices.length > 0) {
        // Handle ranked choice votes (count first choices for simple tallying)
        const firstChoice = voteData.rankedChoices.sort((a: any, b: any) => a.rank - b.rank)[0];
        if (firstChoice && firstChoice.candidateId) {
          votesByCandidateId[firstChoice.candidateId] = 
            (votesByCandidateId[firstChoice.candidateId] || 0) + 1;
        }
      }
    });
    
    return votesByCandidateId;
  }
};

export default electionVoteStorage;
