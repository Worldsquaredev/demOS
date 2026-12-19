'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Poll, PollType } from '@/types/polls';
import { usePollContext } from '@/contexts/PollContext';
import { useEventSubscription } from '@/hooks/useEventSubscription';

interface PollVoteProps {
  poll: Poll & {
    options: Array<{
      id: string;
      text: string;
      description?: string | null;
      imageUrl?: string | null;
      _count?: { votes: number };
    }>;
    _count: { votes: number };
    createdBy: {
      id: string;
      name: string | null;
      image: string | null;
    };
  };
  onVoteSuccess?: () => void;
  showResults?: boolean;
}

export function PollVote({ poll, onVoteSuccess, showResults = false }: PollVoteProps) {
  const { data: session } = useSession();
  const { vote, hasVoted, getUserVote, getVotePercentage, getOptionVoteCount } = usePollContext();
  
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [userVote, setUserVote] = useState<{id: string, optionId: string}[]>([]);
  const [hasVotedState, setHasVotedState] = useState(showResults);
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>(
    poll.options.reduce((acc: Record<string, number>, option) => ({
      ...acc,
      [option.id]: option._count?.votes || 0
    }), {})
  );
  
  // User-targeted notifications only; unscoped poll channels are not authorized.
  useEventSubscription(
    `user:${session?.user?.id ?? ''}`, 
    'vote',
    (data) => {
      // Update vote counts when new votes come in
      if (data.pollId === poll.id && data.optionId && data.voteCount !== undefined) {
        setVoteCounts(prev => ({
          ...prev,
          [data.optionId]: data.voteCount
        }));
      }
    },
    { enabled: !!session?.user?.id }
  );

  // Initialize user's vote if they've already voted
  useEffect(() => {
    const loadUserVote = async () => {
      if (session?.user?.id) {
        const userVote = await getUserVote(poll.id);
        if (userVote) {
          setUserVote(userVote);
          setSelectedOptions(userVote.map(v => v.optionId));
          setHasVotedState(true);
        }
      }
    };
    loadUserVote();
  }, [poll.id, session?.user?.id, getUserVote]);

  const handleOptionToggle = (optionId: string) => {
    if (hasVotedState) return;

    setSelectedOptions(prev => {
      if (poll.type === PollType.SINGLE_CHOICE) {
        return [optionId];
      } else {
        // For multiple choice, toggle the option
        return prev.includes(optionId)
          ? prev.filter(id => id !== optionId)
          : [...prev, optionId];
      }
    });
  };

  const handleVote = async () => {
    if (!session?.user?.id) {
      toast.error('You must be logged in to vote');
      return;
    }

    if (selectedOptions.length === 0) {
      toast.error('Please select at least one option');
      return;
    }

    if (isSubmitting) return;

    try {
      setIsSubmitting(true);
      // The vote is only confirmed once the server accepts it —
      // no optimistic counts or success toast before this resolves.
      await vote(poll.id, selectedOptions);
      setHasVotedState(true);
      toast.success('Your vote has been recorded');
      onVoteSuccess?.();
    } catch (error) {
      console.error('Error submitting vote:', error);
      toast.error('Failed to submit vote. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalVotes = Object.values(voteCounts).reduce((sum, count) => sum + count, 0);
  const canVote = !hasVotedState && session?.user?.id;

  return (
    <Card className="w-full">
      <CardContent className="p-6 space-y-6">
        <div className="space-y-4">
          {poll.options.map((option) => {
            const isSelected = selectedOptions.includes(option.id);
            const voteCount = voteCounts[option.id] || 0;
            const percentage = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
            const isWinning = hasVotedState && Math.max(
              ...Object.values(voteCounts).map(count => 
                totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0
              )
            ) === percentage && percentage > 0;

            return (
              <div 
                key={option.id}
                onClick={() => handleOptionToggle(option.id)}
                className={`relative p-4 border rounded-lg transition-colors cursor-pointer
                  ${hasVotedState ? 'cursor-default' : 'hover:bg-accent/50'}
                  ${isSelected ? 'border-primary bg-primary/5' : 'border-border'}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="font-medium">{option.text}</div>
                    {option.description && (
                      <p className="text-sm text-muted-foreground mt-1">
                        {option.description}
                      </p>
                    )}
                  </div>
                  
                  {hasVotedState && (
                    <div className="ml-4 text-sm font-medium">
                      {percentage.toFixed(1)}%
                    </div>
                  )}
                  
                  {isSelected && !hasVotedState && (
                    <div className="ml-4 text-primary">
                      <Check className="h-5 w-5" />
                    </div>
                  )}
                </div>

                {hasVotedState && (
                  <div className="mt-2">
                    <div className="h-2 bg-secondary rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-primary transition-all duration-500"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {voteCount} {voteCount === 1 ? 'vote' : 'votes'}
                      {isWinning && ' · Most votes so far'}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!hasVotedState && canVote && (
          <div className="flex justify-end">
            <Button 
              onClick={handleVote} 
              disabled={isSubmitting || selectedOptions.length === 0}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                'Submit Vote'
              )}
            </Button>
          </div>
        )}

        {hasVotedState && (
          <div className="text-sm text-muted-foreground text-center">
            {totalVotes} {totalVotes === 1 ? 'person has' : 'people have'} voted on this poll
          </div>
        )}
      </CardContent>
    </Card>
  );
}
