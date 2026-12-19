'use client';

import React from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Election, ElectionStatus } from '@/types/elections';
import {
  Users,
  Award,
  FileText,
} from 'lucide-react';

/**
 * Every election action leads to the single election page, which decides
 * what the viewer can do (nominate, review, vote, or read results).
 * Status styling is deliberately neutral — a colored card would imply
 * one election matters more than another.
 */
const statusLabelMap: Record<ElectionStatus, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending approval',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'Voting open',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Rejected',
};

const actionLabel = (status: ElectionStatus): string => {
  if (status === 'IN_PROGRESS') return 'Open election';
  if (status === 'COMPLETED') return 'View results';
  return 'View election';
};

interface ElectionCardProps {
  election: Election & {
    subtitle?: string;
    tags?: string[];
  };
}

export function ElectionCard({ election }: ElectionCardProps) {
  const status = (election.status ?? 'DRAFT') as ElectionStatus;
  const candidateCount = election._count?.candidates ?? election.candidates?.length ?? 0;
  const voteCount = election._count?.votes ?? 0;

  return (
    <Card className="h-full flex flex-col hover:shadow-md transition-shadow overflow-hidden">
      <CardHeader className="pb-2">
        <div className="flex justify-between items-start gap-2">
          <CardTitle className="text-lg font-semibold line-clamp-2 leading-tight">
            {election.title}
          </CardTitle>
          <Badge
            variant="neutral"
            className="whitespace-nowrap text-xs flex items-center gap-1"
          >
            <FileText className="h-3 w-3" aria-hidden="true" />
            <span>{statusLabelMap[status] ?? status}</span>
          </Badge>
        </div>
        {election.subtitle && (
          <p className="text-sm text-muted-foreground mt-1">
            {election.subtitle}
          </p>
        )}
      </CardHeader>

      <CardContent className="flex-1">
        <p className="text-sm text-muted-foreground line-clamp-3 mb-4">
          {election.description}
        </p>

        {(election.tags?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {election.tags?.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-xs">
                {tag}
              </Badge>
            ))}
          </div>
        )}

        <div className="space-y-2 mt-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Starts</span>
            <span className="font-medium">
              {election.startDate ? format(new Date(election.startDate), 'MMM d, yyyy') : 'TBD'}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Ends</span>
            <span className="font-medium">
              {election.endDate ? format(new Date(election.endDate), 'MMM d, yyyy') : 'TBD'}
            </span>
          </div>

          <div className="pt-2 mt-2 border-t">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 text-sm">
                <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="text-muted-foreground">Candidates</span>
              </div>
              <span className="font-medium">{candidateCount}</span>
            </div>
            <div className="flex items-center justify-between mt-1">
              <div className="flex items-center gap-1 text-sm">
                <Award className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="text-muted-foreground">Votes</span>
              </div>
              <span className="font-medium">{voteCount}</span>
            </div>
          </div>
        </div>
      </CardContent>

      <CardFooter className="pt-0 pb-4 px-4">
        <Button variant="outline" className="w-full" asChild>
          <Link href={`/elections/${election.id}`}>{actionLabel(status)}</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}

export function ElectionCardSkeleton() {
  return (
    <Card className="h-full flex flex-col overflow-hidden">
      <Skeleton className="h-2 w-full" />
      <CardHeader className="pb-2">
        <div className="flex justify-between items-start gap-2">
          <div className="space-y-2 flex-1">
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
          <Skeleton className="h-5 w-20" />
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        <div className="space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>

        <div className="flex flex-wrap gap-2 my-4">
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-5 w-12 rounded-full" />
          <Skeleton className="h-5 w-14 rounded-full" />
        </div>

        <div className="space-y-3 mt-6">
          <div className="flex justify-between">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="flex justify-between">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
          </div>
          <div className="flex justify-between pt-2 mt-2 border-t">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-6" />
          </div>
          <div className="flex justify-between">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-6" />
          </div>
        </div>
      </CardContent>
      <CardFooter className="pt-0">
        <Skeleton className="h-10 w-full rounded-md" />
      </CardFooter>
    </Card>
  );
}
