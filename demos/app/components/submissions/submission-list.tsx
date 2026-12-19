'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { FileText, Search, Loader2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Submission, SubmissionStatus, SubmissionType } from '@/types/submission';
import { useSubmissions } from '@/contexts/submission-context';

const statusVariant: Record<SubmissionStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  DRAFT: 'outline',
  SUBMITTED: 'secondary',
  UNDER_REVIEW: 'default',
  APPROVED: 'default',
  REJECTED: 'destructive',
  REVISION_REQUESTED: 'destructive',
};

interface SubmissionListProps {
  initialSubmissions?: Submission[];
  showCreateButton?: boolean;
  onSubmissionSelect?: (submission: Submission) => void;
}

export function SubmissionList({
  initialSubmissions = [],
  showCreateButton = true,
  onSubmissionSelect,
}: SubmissionListProps) {
  const router = useRouter();
  const { submissions, loading, error, fetchSubmissions } = useSubmissions();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | 'ALL'>('ALL');
  const [typeFilter, setTypeFilter] = useState<SubmissionType | 'ALL'>('ALL');
  const [filteredSubmissions, setFilteredSubmissions] = useState<Submission[]>(initialSubmissions);

  // Load submissions if not provided via props
  useEffect(() => {
    if (initialSubmissions.length === 0) {
      fetchSubmissions();
    }
  }, [fetchSubmissions, initialSubmissions.length]);

  // Apply filters
  useEffect(() => {
    let result = submissions.length > 0 ? [...submissions] : [...initialSubmissions];
    
    // Apply search term filter
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(submission => 
        submission.document?.title?.toLowerCase().includes(term) ||
        submission.id.toLowerCase().includes(term)
      );
    }
    
    // Apply status filter
    if (statusFilter !== 'ALL') {
      result = result.filter(submission => submission.status === statusFilter);
    }
    
    // Apply type filter
    if (typeFilter !== 'ALL') {
      result = result.filter(submission => submission.type === typeFilter);
    }
    
    setFilteredSubmissions(result);
  }, [searchTerm, statusFilter, typeFilter, submissions, initialSubmissions]);

  const handleRowClick = (submission: Submission) => {
    if (onSubmissionSelect) {
      onSubmissionSelect(submission);
    } else {
      router.push(`/submissions/${submission.id}`);
    }
  };

  if (loading && submissions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground mb-4" />
        <p className="text-muted-foreground">Loading submissions...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md bg-destructive/10 p-4">
        <div className="flex">
          <AlertCircle className="h-5 w-5 text-destructive" />
          <div className="ml-3">
            <h3 className="text-sm font-medium text-destructive">
              Error loading submissions
            </h3>
            <div className="mt-2 text-sm text-destructive">
              <p>{error}</p>
            </div>
            <div className="mt-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchSubmissions()}
              >
                <Loader2 className="mr-2 h-4 w-4" />
                Retry
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Search submissions..."
            className="pl-8 w-full"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        
        <div className="flex gap-2">
          <Select value={typeFilter} onValueChange={(value) => setTypeFilter(value as SubmissionType | 'ALL')}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Filter by type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Types</SelectItem>
              {(['PROPOSAL', 'INITIATIVE', 'REPORT'] as const).map((type) => (
                <SelectItem key={type} value={type}>
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          
          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as SubmissionStatus | 'ALL')}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Statuses</SelectItem>
              {(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED'] as const).map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          
          {/* No submission-creation route exists; keep the control hidden until
              the create flow ships. */}
        </div>
      </div>
      
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last Updated</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredSubmissions.length > 0 ? (
              filteredSubmissions.map((submission) => (
                <TableRow 
                  key={submission.id} 
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => handleRowClick(submission)}
                >
                  <TableCell className="font-medium">
                    <div className="flex items-center">
                      <FileText className="h-4 w-4 mr-2 text-muted-foreground" />
                      {submission.document?.title || 'Untitled Submission'}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {submission.type}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusVariant[submission.status]}>
                      {submission.status.replace(/_/g, ' ')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {submission.updatedAt ? format(new Date(submission.updatedAt), 'PPpp') : 'N/A'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      asChild
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link href={`/submissions/${submission.id}`}>
                        View
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center">
                  <div className="flex flex-col items-center justify-center py-6">
                    <FileText className="h-10 w-10 text-muted-foreground mb-2" />
                    <p className="text-muted-foreground">
                      {searchTerm || statusFilter !== 'ALL' || typeFilter !== 'ALL'
                        ? 'No submissions match your filters.'
                        : 'No submissions found.'}
                    </p>
                    {(searchTerm || statusFilter !== 'ALL' || typeFilter !== 'ALL') && (
                      <Button
                        variant="ghost"
                        className="mt-2"
                        onClick={() => {
                          setSearchTerm('');
                          setStatusFilter('ALL');
                          setTypeFilter('ALL');
                        }}
                      >
                        Clear filters
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
