'use client';

import React, { createContext, useContext, ReactNode, useCallback, useState, useEffect, useRef, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { usePolls } from '@/hooks/usePolls';
import { eventService } from '@/lib/events/event-service';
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

type PollContextType = {
  // State
  polls: PollWithResults[];
  loading: boolean;
  error: Error | null;
  userVotes: Record<string, PollVote[]>;
  
  // Actions
  fetchPolls: (page?: number, limit?: number, tag?: string | null, mine?: 'created' | 'voted' | null, state?: 'ended' | null) => Promise<PollWithResults[]>;
  fetchPoll: (id: string) => Promise<PollWithResults>;
  createPoll: (pollData: CreatePollInput) => Promise<PollWithResults>;
  updatePoll: (id: string, updateData: UpdatePollInput) => Promise<PollWithResults>;
  deletePoll: (id: string) => Promise<boolean>;
  vote: (pollId: string, optionIds: string[]) => Promise<PollWithResults>;
  getUserVote: (pollId: string) => Promise<PollVote[] | null>;
  removeVote: (pollId: string) => Promise<boolean>;
  
  // Helpers
  hasVoted: (pollId: string) => boolean;
  getPollVoteCount: (pollId: string) => number;
  getOptionVoteCount: (pollId: string, optionId: string) => number;
  getVotePercentage: (pollId: string, optionId: string) => number;
  getPollResults: (poll: Poll) => PollResult[];
  getTotalVotes: (poll: Poll) => number;
  isPollActive: (poll: Poll) => boolean;
};

const PollContext = createContext<PollContextType | undefined>(undefined);

export function PollProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  // Same identity fallback the API uses — some sessions carry email, not id.
  const userId = session?.user?.id ?? session?.user?.email;
  const [userVotes, setUserVotes] = useState<Record<string, PollVote[]>>({});
  const [pollVoteCounts, setPollVoteCounts] = useState<Record<string, Record<string, number>>>({});
  const {
    polls,
    loading,
    error,
    fetchPolls,
    fetchPoll,
    createPoll: createPollHook,
    updatePoll: updatePollHook,
    deletePoll: deletePollHook,
    vote: voteHook,
    getUserVote: getUserVoteHook,
    removeVote: removeVoteHook,
  } = usePolls();
  
  // Track which polls we're subscribed to
  const subscribedPolls = useRef<Set<string>>(new Set());

  // Load user votes when the session changes
  useEffect(() => {
    if (userId) {
      // Preload votes for all polls
      const loadUserVotes = async () => {
        const votes: Record<string, PollVote[]> = {};
        
        // Only load votes for polls that are loaded
        for (const poll of polls) {
          try {
            const userVote = await getUserVoteHook(poll.id);
            if (userVote && userVote.length > 0) {
              votes[poll.id] = userVote;
            }
          } catch (error) {
            console.error(`Failed to load vote for poll ${poll.id}:`, error);
          }
        }
        
        setUserVotes(votes);
      };
      
      loadUserVotes();
    } else {
      setUserVotes({});
    }
  }, [session, polls, getUserVoteHook]);

  // Get the total number of votes for a poll
  const getPollVoteCount = useCallback((pollId: string) => {
    const poll = polls.find(p => p.id === pollId);
    return poll?._count?.votes || 0;
  }, [polls]);

  // Get the number of votes for a specific option
  const getOptionVoteCount = useCallback((pollId: string, optionId: string): number => {
    // First check our real-time counts
    if (pollVoteCounts[pollId]?.[optionId] !== undefined) {
      return pollVoteCounts[pollId][optionId];
    }
    
    // Fall back to the poll data
    const poll = polls.find(p => p.id === pollId);
    if (!poll) return 0;
    
    const option = poll.options.find(o => o.id === optionId);
    return option?._count?.votes || 0;
  }, [polls, pollVoteCounts]);
  
  // Calculate poll results
  const getPollResults = useCallback((poll: Poll): PollResult[] => {
    const totalVotes = getTotalVotes(poll);
    
    // Get all options with their vote counts
    const optionsWithVotes = poll.options.map(option => {
      const voteCount = getOptionVoteCount(poll.id, option.id);
      const percentage = totalVotes > 0 ? (voteCount / totalVotes) * 100 : 0;
      
      return {
        optionId: option.id,
        optionText: option.text,
        voteCount,
        percentage,
        isWinner: false, // Will be set after sorting
      };
    });
    
    // Sort by vote count (descending)
    const sortedResults = [...optionsWithVotes].sort((a, b) => b.voteCount - a.voteCount);
    
    // Mark winners (all options with the highest vote count)
    if (sortedResults.length > 0) {
      const maxVotes = sortedResults[0].voteCount;
      sortedResults.forEach(result => {
        result.isWinner = result.voteCount === maxVotes && maxVotes > 0;
      });
    }
    
    return sortedResults;
  }, [getOptionVoteCount]);
  
  // Get total votes for a poll
  const getTotalVotes = useCallback((poll: Poll): number => {
    return poll.options.reduce((sum, option) => {
      return sum + getOptionVoteCount(poll.id, option.id);
    }, 0);
  }, [getOptionVoteCount]);
  
  // Check if a poll is currently active
  const isPollActive = useCallback((poll: Poll): boolean => {
    const now = new Date();
    const startDate = poll.startsAt ? new Date(poll.startsAt) : null;
    const endDate = poll.endsAt ? new Date(poll.endsAt) : null;
    
    // If poll has no dates, it's always active
    if (!startDate && !endDate) return true;
    
    // Check if current time is within the poll's active period
    const hasStarted = !startDate || now >= startDate;
    const hasNotEnded = !endDate || now <= endDate;
    
    return hasStarted && hasNotEnded;
  }, []);
  
  // Get the percentage of votes for a specific option
  const getVotePercentage = useCallback((pollId: string, optionId: string) => {
    const totalVotes = getPollVoteCount(pollId);
    if (totalVotes === 0) return 0;
    
    const optionVotes = getOptionVoteCount(pollId, optionId);
    return Math.round((optionVotes / totalVotes) * 100);
  }, [getPollVoteCount, getOptionVoteCount]);
  
  // Handle incoming vote events
  const handleVoteEvent = useCallback((data: any) => {
    if (data.pollId && data.optionIds) {
      setPollVoteCounts(prev => {
        const newCounts = { ...prev };
        if (!newCounts[data.pollId]) {
          newCounts[data.pollId] = {};
        }
        
        data.optionIds.forEach((optionId: string) => {
          newCounts[data.pollId][optionId] = (newCounts[data.pollId][optionId] || 0) + 1;
        });
        
        return newCounts;
      });
    }
  }, []);

  // Subscribe to vote events for a specific poll
  const subscribeToPoll = useCallback((pollId: string) => {
    if (subscribedPolls.current.has(pollId)) return;
    
    console.log(`Subscribing to poll: ${pollId}`);
    subscribedPolls.current.add(pollId);
    
    // In a real implementation, this would use our WebSocket or SSE connection
    // For now, we'll use our event service
    const unsubscribe = eventService.subscribe(
      `poll:${pollId}`,
      userId ?? '',
      handleVoteEvent
    );
    
    return () => {
      unsubscribe();
      subscribedPolls.current.delete(pollId);
    };
  }, [handleVoteEvent, userId]);

  // Automatically subscribe to polls when they're fetched
  useEffect(() => {
    polls.forEach(poll => {
      if (!subscribedPolls.current.has(poll.id)) {
        subscribeToPoll(poll.id);
      }
    });
  }, [polls, subscribeToPoll]);

  // Wrapper for vote that updates the userVotes state
  const vote = useCallback(async (pollId: string, optionIds: string[]) => {
    if (!userId) {
      throw new Error('User must be logged in to vote');
    }

    try {
      const updatedPoll = await voteHook(pollId, optionIds);
      
      // Update user's votes in state
      const votes = optionIds.map(optionId => ({
        id: `temp-${Date.now()}-${optionId}`,
        pollId,
        optionId,
        userId: userId!,
        rank: null,
        weight: null,
        createdAt: new Date(),
        option: {
          id: optionId,
          text: updatedPoll.options.find(o => o.id === optionId)?.text || '',
        },
      }));
      
      setUserVotes(prev => ({
        ...prev,
        [pollId]: votes,
      }));
      
      // Publish vote event
      eventService.publish(`poll:${pollId}`, {
        type: 'vote',
        pollId,
        optionIds,
        userId,
        timestamp: new Date().toISOString(),
      });
      
      return {
        ...updatedPoll,
        results: getPollResults(updatedPoll),
        totalVotes: getTotalVotes(updatedPoll),
        userVote: votes,
      };
    } catch (error) {
      console.error('Error voting:', error);
      throw error;
    }
  }, [userId, voteHook, getPollResults, getTotalVotes]);

  // Wrapper for removeVote that updates the userVotes state
  const handleRemoveVote = useCallback(async (pollId: string) => {
    const success = await removeVoteHook(pollId);
    
    if (success) {
      // Remove the vote from userVotes
      setUserVotes(prev => {
        const newVotes = { ...prev };
        delete newVotes[pollId];
        return newVotes;
      });
    }
    
    return success;
  }, [removeVoteHook]);

  // Check if the current user has voted on a poll
  const hasVoted = useCallback((pollId: string) => {
    return !!userVotes[pollId]?.length;
  }, [userVotes]);

  // Get the current user's vote for a poll
  const getUserVote = useCallback(async (pollId: string) => {
    if (userVotes[pollId]) {
      return userVotes[pollId];
    }
    
    if (userId) {
      const vote = await getUserVoteHook(pollId);
      if (vote) {
        setUserVotes(prev => ({
          ...prev,
          [pollId]: vote,
        }));
      }
      return vote;
    }
    
    return null;
  }, [getUserVoteHook, session, userVotes]);

  const value = useMemo(() => ({
    polls: polls.map(poll => ({
      ...poll,
      results: getPollResults(poll),
      totalVotes: getTotalVotes(poll),
      userVote: userVotes[poll.id],
    })),
    loading,
    error,
    userVotes,
    fetchPolls: async (page = 1, limit = 10, tag: string | null = null, mine: 'created' | 'voted' | null = null, state: 'ended' | null = null) => {
      const results = await fetchPolls(page, limit, tag, mine, state);
      return results.map(poll => ({
        ...poll,
        results: getPollResults(poll),
        totalVotes: getTotalVotes(poll),
        userVote: userVotes[poll.id],
      }));
    },
    fetchPoll: async (id: string) => {
      const poll = await fetchPoll(id);
      return {
        ...poll,
        results: getPollResults(poll),
        totalVotes: getTotalVotes(poll),
        userVote: userVotes[poll.id],
      };
    },
    createPoll: async (pollData: CreatePollInput) => {
      const poll = await createPollHook(pollData);
      return {
        ...poll,
        results: getPollResults(poll),
        totalVotes: 0,
        userVote: [],
      };
    },
    updatePoll: async (id: string, updateData: UpdatePollInput) => {
      const poll = await updatePollHook(id, updateData);
      return {
        ...poll,
        results: getPollResults(poll),
        totalVotes: getTotalVotes(poll),
        userVote: userVotes[poll.id] || [],
      };
    },
    deletePoll: handleRemoveVote,
    vote,
    getUserVote,
    removeVote: handleRemoveVote,
    hasVoted,
    getPollVoteCount,
    getOptionVoteCount,
    getVotePercentage,
    getPollResults,
    getTotalVotes,
    isPollActive,
  }), [
    polls,
    loading,
    error,
    userVotes,
    fetchPolls,
    fetchPoll,
    createPollHook,
    updatePollHook,
    handleRemoveVote,
    vote,
    getUserVote,
    hasVoted,
    getPollVoteCount,
    getOptionVoteCount,
    getVotePercentage,
    getPollResults,
    getTotalVotes,
    isPollActive,
  ]);

  return (
    <PollContext.Provider value={value}>
      {children}
    </PollContext.Provider>
  );
}

export function usePollContext() {
  const context = useContext(PollContext);
  if (context === undefined) {
    throw new Error('usePollContext must be used within a PollProvider');
  }
  return context;
}
