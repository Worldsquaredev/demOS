import { useState, useCallback, useEffect, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { 
  Poll, 
  PollType, 
  PollStatus, 
  PollOption, 
  PollVote, 
  PollWithResults,
  PollResult,
  CreatePollInput,
  UpdatePollInput,
  VoteInput
} from '@/types/polls';
import { eventService } from '@/lib/events/event-service';

interface UsePollsReturn {
  // State
  polls: Poll[];
  loading: boolean;
  error: Error | null;
  
  // Actions
  fetchPolls: (page?: number, limit?: number, tag?: string | null, mine?: 'created' | 'voted' | null, state?: 'ended' | null) => Promise<Poll[]>;
  fetchPoll: (id: string) => Promise<Poll>;
  createPoll: (pollData: CreatePollInput) => Promise<Poll>;
  updatePoll: (id: string, updateData: UpdatePollInput) => Promise<Poll>;
  deletePoll: (id: string) => Promise<boolean>;
  vote: (pollId: string, optionIds: string[]) => Promise<Poll>;
  getUserVote: (pollId: string) => Promise<PollVote[] | null>;
  removeVote: (pollId: string) => Promise<boolean>;
  
  // Helpers
  hasVoted: (pollId: string) => boolean;
  getPollVoteCount: (pollId: string) => number;
  getOptionVoteCount: (pollId: string, optionId: string) => number;
  getVotePercentage: (pollId: string, optionId: string) => number;
}

// The API stores polls with title/startDate/endDate, statuses
// PUBLISHED/CLOSED, and totalVotes/voteCount; older components read
// question/startsAt/endsAt, ACTIVE/COMPLETED, and _count.votes.
// Normalize once where API data enters so both shapes coexist.
function normalizePoll(p: any): any {
  if (!p) return p;
  return {
    ...p,
    question: p.question ?? p.title,
    startsAt: p.startsAt ?? p.startDate,
    endsAt: p.endsAt ?? p.endDate,
    status:
      p.status === 'PUBLISHED' ? 'ACTIVE'
      : p.status === 'CLOSED' ? 'COMPLETED'
      : p.status,
    _count: p._count ?? { votes: p.totalVotes ?? 0 },
    options: (p.options ?? []).map((o: any) => ({
      ...o,
      _count: o._count ?? { votes: o.voteCount ?? 0 },
    })),
  };
}

export function usePolls(): UsePollsReturn {
  const { data: session } = useSession();
  // Same identity fallback the API uses — some sessions carry email, not id.
  const userId = session?.user?.id ?? session?.user?.email;
  const [polls, setPolls] = useState<Poll[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [userVotes, setUserVotes] = useState<Record<string, PollVote[]>>({});

  // Fetch all polls. `state: 'ended'` asks the server for closed and
  // endDate-expired polls — the default feed drops them, so the Ended
  // tab cannot be served by filtering that feed client-side.
  const fetchPolls = useCallback(async (page = 1, limit = 10, tag: string | null = null, mine: 'created' | 'voted' | null = null, state: 'ended' | null = null) => {
    setLoading(true);
    setError(null);
    try {
      let url = `/api/polls?page=${page}&limit=${limit}`;
      if (tag) {
        url += `&tag=${encodeURIComponent(tag)}`;
      }
      if (mine) {
        url += `&mine=${mine}`;
      }
      if (state) {
        url += `&state=${state}`;
      }
      
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Failed to fetch polls');
      }
      const data = await response.json();
      const normalized = (data.data ?? []).map(normalizePoll);
      setPolls(normalized);
      return normalized as Poll[];
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch a single poll by ID
  const fetchPoll = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${id}`);
      if (!response.ok) {
        throw new Error('Failed to fetch poll');
      }
      const poll = normalizePoll(await response.json());
      
      // Update the polls list with the fetched poll
      setPolls(prevPolls => {
        const existingIndex = prevPolls.findIndex(p => p.id === poll.id);
        if (existingIndex >= 0) {
          const newPolls = [...prevPolls];
          newPolls[existingIndex] = poll;
          return newPolls;
        }
        return [...prevPolls, poll];
      });
      
      return poll;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  // Check if user has voted on a poll
  const hasVoted = useCallback((pollId: string): boolean => {
    return !!userVotes[pollId]?.length;
  }, [userVotes]);

  // Get total votes for a poll
  const getPollVoteCount = useCallback((pollId: string): number => {
    const poll = polls.find(p => p.id === pollId);
    if (!poll) return 0;
    
    return poll.options.reduce((sum, option) => {
      return sum + (option._count?.votes || 0);
    }, 0);
  }, [polls]);

  // Get vote count for a specific option
  const getOptionVoteCount = useCallback((pollId: string, optionId: string): number => {
    const poll = polls.find(p => p.id === pollId);
    if (!poll) return 0;
    
    const option = poll.options.find(o => o.id === optionId);
    return option?._count?.votes || 0;
  }, [polls]);

  // Get vote percentage for an option
  const getVotePercentage = useCallback((pollId: string, optionId: string): number => {
    const totalVotes = getPollVoteCount(pollId);
    if (totalVotes === 0) return 0;
    
    const optionVotes = getOptionVoteCount(pollId, optionId);
    return Math.round((optionVotes / totalVotes) * 100);
  }, [getPollVoteCount, getOptionVoteCount]);

  // Create a new poll
  const createPoll = useCallback(async (pollData: CreatePollInput) => {
    if (!userId) {
      throw new Error('You must be logged in to create a poll');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/polls', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...pollData,
          createdById: userId,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || errorData.message || 'Failed to create poll');
      }

      const newPoll = normalizePoll(await response.json());
      setPolls(prev => [newPoll, ...prev]);
      return newPoll;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  // Update a poll
  const updatePoll = useCallback(async (id: string, updateData: UpdatePollInput) => {
    if (!session) {
      throw new Error('You must be logged in to update a poll');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updateData),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to update poll');
      }

      const updatedPoll = normalizePoll(await response.json());
      setPolls(prev => 
        prev.map(poll => poll.id === id ? { ...poll, ...updatedPoll } : poll)
      );
      return updatedPoll;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  // Delete a poll
  const deletePoll = useCallback(async (id: string) => {
    if (!session) {
      throw new Error('You must be logged in to delete a poll');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to delete poll');
      }

      setPolls(prev => prev.filter(poll => poll.id !== id));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  // Vote on a poll
  const vote = useCallback(async (pollId: string, optionIds: string[]) => {
    if (!session) {
      throw new Error('You must be logged in to vote');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${pollId}/vote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ optionIds }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to submit vote');
      }

      const updatedPoll = normalizePoll(await response.json());
      setPolls(prev => 
        prev.map(poll => poll.id === pollId ? updatedPoll : poll)
      );
      return updatedPoll;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session]);

  // Get the current user's vote on a poll
  const retrieveUserVote = useCallback(async (pollId: string) => {
    if (!session) return null;

    try {
      const response = await fetch(`/api/polls/${pollId}/vote`);
      if (!response.ok) {
        throw new Error('Failed to fetch user vote');
      }
      return await response.json();
    } catch (err) {
      console.error('Failed to fetch user vote:', err);
      return null;
    }
  }, [session]);

  // Remove the current user's vote from a poll
  const withdrawVote = useCallback(async (pollId: string) => {
    if (!session) {
      throw new Error('You must be logged in to remove your vote');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${pollId}/vote`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to remove vote');
      }

      // Refetch the poll to update the UI
      const updatedPoll = await fetchPoll(pollId);
      setPolls(prev => 
        prev.map(poll => poll.id === pollId ? updatedPoll : poll)
      );
      return true;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session, fetchPoll]);

  // Update poll in the polls list
  const updatePollInList = useCallback((updatedPoll: Poll) => {
    setPolls(prevPolls => 
      prevPolls.map(poll => 
        poll.id === updatedPoll.id ? updatedPoll : poll
      )
    );
    return updatedPoll;
  }, []);

  // Handle vote submission
  const submitVote = useCallback(async (pollId: string, optionIds: string[]) => {
    if (!userId) {
      throw new Error('You must be logged in to vote');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${pollId}/vote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ optionIds }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to submit vote');
      }

      const updatedPoll = normalizePoll(await response.json());
      
      // Update the poll in the list
      updatePollInList(updatedPoll);
      
      // Update user's votes
      setUserVotes(prev => ({
        ...prev,
        [pollId]: optionIds.map(optionId => ({
          id: `temp-${Date.now()}-${optionId}`,
          pollId,
          optionId,
          userId: userId!,
          rank: null,
          weight: null,
          createdAt: new Date(),
          option: {
            id: optionId,
            text: updatedPoll.options.find((o: any) => o.id === optionId)?.text || '',
          },
        })),
      }));
      
      return updatedPoll;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session, updatePollInList]);

  // Remove a vote
  const deleteVote = useCallback(async (pollId: string) => {
    if (!userId) {
      throw new Error('You must be logged in to remove a vote');
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/polls/${pollId}/vote`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to remove vote');
      }

      const updatedPoll = normalizePoll(await response.json());
      
      // Update the poll in the list
      updatePollInList(updatedPoll);
      
      // Remove the user's vote
      setUserVotes(prev => {
        const newVotes = { ...prev };
        delete newVotes[pollId];
        return newVotes;
      });
      
      return true;
    } catch (err) {
      setError(err instanceof Error ? err : new Error('An error occurred'));
      throw err;
    } finally {
      setLoading(false);
    }
  }, [session, updatePollInList]);

  // Get user's vote for a poll
  const fetchUserVote = useCallback(async (pollId: string) => {
    if (!userId) {
      return null;
    }

    // Return from local state if available
    if (userVotes[pollId]) {
      return userVotes[pollId];
    }

    // Fetch from server if not in local state
    try {
      const response = await fetch(`/api/polls/${pollId}/my-vote`);

      if (!response.ok) {
        if (response.status === 404) {
          return null;
        }
        throw new Error('Failed to fetch user vote');
      }

      const votes = await response.json();
      
      // Update local state
      if (votes?.length > 0) {
        setUserVotes(prev => ({
          ...prev,
          [pollId]: votes,
        }));
      }
      
      return votes;
    } catch (err) {
      console.error('Error fetching user vote:', err);
      return null;
    }
  }, [session, userVotes]);

  // Initialize user votes on mount
  useEffect(() => {
    if (userId) {
      // Preload votes for all polls
      polls.forEach(poll => {
        retrieveUserVote(poll.id).catch(console.error);
      });
    }
  }, [polls, session, retrieveUserVote]);

  return {
    polls,
    loading,
    error,
    fetchPolls,
    fetchPoll,
    createPoll,
    updatePoll,
    deletePoll,
    vote: submitVote,
    getUserVote: retrieveUserVote,
    removeVote: deleteVote,
    hasVoted,
    getPollVoteCount,
    getOptionVoteCount,
    getVotePercentage,
  };
}
