'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Users, Clock, Tag } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { Poll as PollType, PollType as PollTypeEnum } from '@/types/polls';
import { PollVote } from './PollVote';
import { usePollContext } from '@/contexts/PollContext';

interface PollProps {
  poll: PollType & {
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
    tags?: string[];
  };
  showResults?: boolean;
  onVote?: () => void;
  className?: string;
}

export function Poll({ poll, showResults = true, onVote, className = '' }: PollProps) {
  const [isVoted, setIsVoted] = useState(showResults);
  const { getPollVoteCount } = usePollContext();

  const handleVoteSuccess = () => {
    setIsVoted(true);
    onVote?.();
  };

  const totalVotes = getPollVoteCount(poll.id);
  const hasEnded = poll.endsAt && new Date(poll.endsAt) < new Date();

  return (
    <Card className={`overflow-hidden ${className}`}>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span className="text-sm font-medium text-muted-foreground">
              {poll.type === PollTypeEnum.SINGLE_CHOICE ? 'Single Choice' :
               poll.type === PollTypeEnum.MULTIPLE_CHOICE ? 'Multiple Choice' :
               poll.type === PollTypeEnum.RANKED_CHOICE ? 'Ranked Choice' : 'Poll'}
            </span>
          </div>
          <div className="flex items-center space-x-2 text-sm text-muted-foreground">
            <Users className="h-4 w-4" />
            <span>{totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}</span>
            {poll.endsAt && (
              <>
                <span>•</span>
                <Clock className="h-4 w-4" />
                <span>
                  {hasEnded 
                    ? 'Ended' 
                    : `Ends in ${formatDistanceToNow(new Date(poll.endsAt))}`}
                </span>
              </>
            )}
          </div>
        </div>

        <CardTitle className="mt-2 text-xl font-bold">
          <Link href={`/polls/${poll.id}`} className="hover:underline">
            {poll.question}
          </Link>
        </CardTitle>
        {poll.description && (
          <CardDescription>{poll.description}</CardDescription>
        )}
      </CardHeader>

      <CardContent>
        <PollVote
          poll={poll}
          onVoteSuccess={handleVoteSuccess}
          showResults={isVoted}
        />
        <div className="mt-4 text-right">
          <Link
            href={`/polls/${poll.id}`}
            className="text-sm font-medium text-primary hover:underline"
          >
            Open poll to vote or change your vote →
          </Link>
        </div>
      </CardContent>

      {poll.tags && poll.tags.length > 0 && (
        <CardFooter className="pt-0">
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-muted-foreground" />
            <div className="flex flex-wrap gap-1">
              {poll.tags.map((tag, index) => (
                <Badge key={index} variant="secondary" className="text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>
        </CardFooter>
      )}
    </Card>
  );
}
