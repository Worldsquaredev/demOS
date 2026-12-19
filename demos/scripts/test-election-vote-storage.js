// Simple test script for election vote storage
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Mock dependencies for testing
const mockCryptoUtils = {
  generateHash: (data) => `hash-${JSON.stringify(data)}`,
  sign: (data) => `signature-${JSON.stringify(data)}`,
  verify: () => true,
  generateProof: (data) => `proof-${JSON.stringify(data)}`,
  verifyProof: () => true
};

const mockStorage = {
  data: {},
  put: function(key, value) {
    this.data[key] = value;
    return Promise.resolve(key);
  },
  get: function(key) {
    return Promise.resolve(this.data[key] || null);
  },
  delete: function(key) {
    if (this.data[key]) {
      delete this.data[key];
      return Promise.resolve(true);
    }
    return Promise.resolve(false);
  },
  getAll: function() {
    return Promise.resolve(Object.entries(this.data).map(([key, value]) => ({ 
      id: key, 
      ...value 
    })));
  }
};

// Create a simplified version of the hybrid storage module for testing
const electionVoteStorage = {
  _storage: mockStorage,
  _crypto: mockCryptoUtils,
  
  // Initialize election in storage
  initializeElection: async function(electionId, metadata = {}) {
    const electionKey = `election:${electionId}:meta`;
    await this._storage.put(electionKey, { 
      id: electionId,
      metadata,
      createdAt: Date.now()
    });
    console.log(`✅ Election ${electionId} initialized`);
    return true;
  },
  
  // Store a vote
  put: async function(electionId, voterId, voteData) {
    // Generate a unique ID for this vote
    const voteId = `vote:${electionId}:${voterId}`;
    
    // Check if voter already voted
    const existingVote = await this.getVoterVote(electionId, voterId);
    if (existingVote) {
      console.log(`❌ Voter ${voterId} already voted in election ${electionId}`);
      return null;
    }
    
    // Add timestamp
    const timestamp = Date.now();
    const voteWithTimestamp = { ...voteData, timestamp };
    
    // Generate hash and signature for verification
    const verificationHash = this._crypto.generateHash(voteWithTimestamp);
    const signature = this._crypto.sign(verificationHash);
    
    // Generate receipt with proof
    const receipt = this._crypto.generateProof({
      electionId,
      voterId,
      verificationHash,
      timestamp
    });
    
    // Store the vote with verification data
    await this._storage.put(voteId, {
      data: voteWithTimestamp,
      verificationHash,
      signature,
      receipt,
      timestamp
    });
    
    console.log(`✅ Vote stored for voter ${voterId} in election ${electionId}`);
    return {
      id: voteId,
      receipt,
      verificationHash
    };
  },
  
  // Get a voter's vote
  getVoterVote: async function(electionId, voterId) {
    const voteId = `vote:${electionId}:${voterId}`;
    const vote = await this._storage.get(voteId);
    
    if (!vote) {
      console.log(`ℹ️ No vote found for voter ${voterId} in election ${electionId}`);
      return null;
    }
    
    console.log(`✅ Retrieved vote for voter ${voterId} in election ${electionId}`);
    return {
      id: voteId,
      ...vote
    };
  },
  
  // Delete a vote
  delete: async function(voteId) {
    const deleted = await this._storage.delete(voteId);
    
    if (deleted) {
      console.log(`✅ Vote ${voteId} deleted`);
    } else {
      console.log(`❌ Failed to delete vote ${voteId}`);
    }
    
    return deleted;
  },
  
  // Verify a vote
  verifyVote: async function(voteId) {
    const vote = await this._storage.get(voteId);
    
    if (!vote) {
      console.log(`❌ Vote ${voteId} not found`);
      return { verified: false, error: 'Vote not found' };
    }
    
    const { verificationHash, data, signature } = vote;
    
    // Verify signature
    const isSignatureValid = this._crypto.verify(verificationHash, signature);
    
    // Verify data hash
    const calculatedHash = this._crypto.generateHash(data);
    const isHashValid = calculatedHash === verificationHash;
    
    // Verify receipt/proof
    const isProofValid = this._crypto.verifyProof(vote.receipt);
    
    const verified = isSignatureValid && isHashValid && isProofValid;
    
    if (verified) {
      console.log(`✅ Vote ${voteId} verification successful`);
    } else {
      console.log(`❌ Vote ${voteId} verification failed`);
    }
    
    return {
      verified,
      checks: {
        signature: isSignatureValid,
        hash: isHashValid,
        proof: isProofValid
      }
    };
  },
  
  // Get all votes for an election
  getAllForElection: async function(electionId) {
    const allVotes = await this._storage.getAll();
    const electionVotes = allVotes.filter(vote => 
      vote.id.startsWith(`vote:${electionId}:`)
    );
    
    console.log(`✅ Retrieved ${electionVotes.length} votes for election ${electionId}`);
    return electionVotes;
  },
  
  // Count votes by candidate
  getVotesByCandidateId: async function(electionId) {
    const votes = await this.getAllForElection(electionId);
    
    const candidateVoteCounts = {};
    
    for (const vote of votes) {
      if (!vote.data) continue;
      
      // Handle different vote data formats
      if (vote.data.candidateIds) {
        // First past the post / majority voting
        for (const candidateId of vote.data.candidateIds) {
          candidateVoteCounts[candidateId] = (candidateVoteCounts[candidateId] || 0) + 1;
        }
      } else if (vote.data.rankedChoices) {
        // Ranked choice voting - count first choices
        const firstChoice = vote.data.rankedChoices.find(choice => choice.rank === 1);
        if (firstChoice) {
          const candidateId = firstChoice.candidateId;
          candidateVoteCounts[candidateId] = (candidateVoteCounts[candidateId] || 0) + 1;
        }
      }
    }
    
    console.log(`✅ Vote counts by candidate for election ${electionId}:`, candidateVoteCounts);
    return candidateVoteCounts;
  }
};

// Run tests
async function runTests() {
  console.log('🧪 Starting election vote storage tests...');
  
  const electionId = 'test-election-123';
  const voter1 = 'voter-1@example.com';
  const voter2 = 'voter-2@example.com';
  
  // Test 1: Initialize election
  console.log('\n📋 Test 1: Initialize election');
  await electionVoteStorage.initializeElection(electionId, { 
    name: 'Test Election',
    type: 'RANKED_CHOICE'
  });
  
  // Test 2: Cast votes
  console.log('\n📋 Test 2: Cast votes');
  const vote1Receipt = await electionVoteStorage.put(electionId, voter1, {
    candidateIds: ['candidate-1', 'candidate-2']
  });
  console.log('Vote 1 receipt:', vote1Receipt);
  
  const vote2Receipt = await electionVoteStorage.put(electionId, voter2, {
    rankedChoices: [
      { candidateId: 'candidate-2', rank: 1 },
      { candidateId: 'candidate-1', rank: 2 }
    ]
  });
  console.log('Vote 2 receipt:', vote2Receipt);
  
  // Test 3: Try to vote again (should fail)
  console.log('\n📋 Test 3: Try to vote again (should fail)');
  const duplicateVote = await electionVoteStorage.put(electionId, voter1, {
    candidateIds: ['candidate-3']
  });
  console.log('Duplicate vote result:', duplicateVote);
  
  // Test 4: Retrieve votes
  console.log('\n📋 Test 4: Retrieve votes');
  const voter1Vote = await electionVoteStorage.getVoterVote(electionId, voter1);
  console.log('Voter 1 vote:', voter1Vote);
  
  // Test 5: Verify votes
  console.log('\n📋 Test 5: Verify votes');
  const verificationResult = await electionVoteStorage.verifyVote(voter1Vote.id);
  console.log('Verification result:', verificationResult);
  
  // Test 6: Get all votes for election
  console.log('\n📋 Test 6: Get all votes for election');
  const allVotes = await electionVoteStorage.getAllForElection(electionId);
  console.log(`Found ${allVotes.length} votes`);
  
  // Test 7: Count votes by candidate
  console.log('\n📋 Test 7: Count votes by candidate');
  const voteCounts = await electionVoteStorage.getVotesByCandidateId(electionId);
  
  // Test 8: Delete a vote
  console.log('\n📋 Test 8: Delete a vote');
  const deleteResult = await electionVoteStorage.delete(voter1Vote.id);
  console.log('Delete result:', deleteResult);
  
  // Test 9: Verify votes are gone
  console.log('\n📋 Test 9: Verify votes are gone');
  const remainingVotes = await electionVoteStorage.getAllForElection(electionId);
  console.log(`Found ${remainingVotes.length} votes after deletion`);
  
  console.log('\n✅ All tests completed!');
}

// Run the tests
runTests().catch(error => {
  console.error('❌ Test error:', error);
});
