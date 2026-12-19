'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { 
  ArrowLeft, 
  Download, 
  FileText, 
  Edit, 
  Trash2, 
  Send, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  AlertCircle,
  Loader2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/components/ui/use-toast';
import { Submission, SubmissionStatus, SubmissionType } from '@/types/submission';
import { useSubmission } from '@/hooks/use-submission';
import { SubmissionActivity } from './submission-activity';
import { SubmissionComments } from './submission-comments';

const statusIcons: Record<SubmissionStatus, React.ReactNode> = {
  DRAFT: <FileText className="h-4 w-4" />,
  SUBMITTED: <Send className="h-4 w-4" />,
  UNDER_REVIEW: <Loader2 className="h-4 w-4 animate-spin" />,
  APPROVED: <CheckCircle2 className="h-4 w-4" />,
  REJECTED: <XCircle className="h-4 w-4" />,
  REVISION_REQUESTED: <AlertCircle className="h-4 w-4" />,
};

const statusColors: Record<SubmissionStatus, string> = {
  DRAFT: 'bg-gray-100 text-gray-800',
  SUBMITTED: 'bg-blue-100 text-blue-800',
  UNDER_REVIEW: 'bg-yellow-100 text-yellow-800',
  APPROVED: 'bg-green-100 text-green-800',
  REJECTED: 'bg-red-100 text-red-800',
  REVISION_REQUESTED: 'bg-orange-100 text-orange-800',
};

interface SubmissionDetailProps {
  submission: Submission;
  onEdit?: () => void;
  onDelete?: () => void;
  onStatusChange?: (status: SubmissionStatus) => void;
}

export function SubmissionDetail({ 
  submission, 
  onEdit, 
  onDelete,
  onStatusChange 
}: SubmissionDetailProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { updateSubmission, deleteSubmission, exportSubmission } = useSubmission(submission.id);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');

  const handleExport = async (format: 'pdf' | 'docx' | 'html' | 'markdown') => {
    try {
      setIsExporting(true);
      const blob = await exportSubmission(format, true);
      
      // Create a download link
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `submission-${submission.id}.${format === 'markdown' ? 'md' : format}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      
      toast({
        title: 'Export successful',
        description: `Your submission has been exported as ${format.toUpperCase()}.`,
      });
    } catch (err) {
      console.error('Error exporting submission:', err);
      toast({
        title: 'Error',
        description: 'Failed to export submission. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete this submission? This action cannot be undone.')) {
      return;
    }

    try {
      setIsDeleting(true);
      await deleteSubmission();
      toast({
        title: 'Submission deleted',
        description: 'Your submission has been deleted successfully.',
      });
      onDelete?.();
      router.push('/submissions');
    } catch (err) {
      console.error('Error deleting submission:', err);
      toast({
        title: 'Error',
        description: 'Failed to delete submission. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStatusChange = async (newStatus: SubmissionStatus) => {
    try {
      const updated = await updateSubmission({ status: newStatus });
      toast({
        title: 'Status updated',
        description: `Submission status has been updated to ${newStatus}.`,
      });
      onStatusChange?.(updated.status);
    } catch (err) {
      console.error('Error updating status:', err);
      toast({
        title: 'Error',
        description: 'Failed to update status. Please try again.',
        variant: 'destructive',
      });
    }
  };

  const renderStatusBadge = (status: SubmissionStatus) => (
    <div className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${statusColors[status]}`}>
      {statusIcons[status]}
      <span className="ml-1.5">{status.replace(/_/g, ' ')}</span>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center space-x-4">
          <Button variant="outline" size="icon" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {submission.document?.title || 'Untitled Submission'}
            </h1>
            <p className="text-sm text-muted-foreground">
              Created on {submission.createdAt ? format(new Date(submission.createdAt), 'PPpp') : 'N/A'}
            </p>
          </div>
        </div>
        
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => onEdit?.()}
            disabled={isDeleting}
          >
            <Edit className="mr-2 h-4 w-4" />
            Edit
          </Button>
          
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => handleExport('pdf')}
            disabled={isExporting || isDeleting}
          >
            {isExporting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            Export
          </Button>
          
          <Button 
            variant="destructive" 
            size="sm" 
            onClick={handleDelete}
            disabled={isDeleting}
          >
            {isDeleting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Delete
          </Button>
        </div>
      </div>
      
      <Tabs defaultValue="overview" onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-3 lg:grid-cols-4 max-w-md">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="comments">Comments</TabsTrigger>
        </TabsList>
        
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Submission Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <h3 className="text-sm font-medium text-muted-foreground">Description</h3>
                    <p className="mt-1">
                      {submission.reviewNotes || 'No description provided.'}
                    </p>
                  </div>
                  
                  <Separator />
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <h3 className="text-sm font-medium text-muted-foreground">Type</h3>
                      <p className="mt-1">
                        <Badge variant="outline">
                          {submission.type}
                        </Badge>
                      </p>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-muted-foreground">Status</h3>
                      <div className="mt-1">
                        {renderStatusBadge(submission.status)}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-muted-foreground">Created</h3>
                      <p className="mt-1">
                        {submission.createdAt ? format(new Date(submission.createdAt), 'PPpp') : 'N/A'}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-sm font-medium text-muted-foreground">Last Updated</h3>
                      <p className="mt-1">
                        {submission.updatedAt ? format(new Date(submission.updatedAt), 'PPpp') : 'N/A'}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader>
                  <CardTitle>Document Content</CardTitle>
                </CardHeader>
                <CardContent>
                  {submission.document?.content ? (
                    <div className="prose max-w-none">
                      {/* Render your document content here */}
                      <pre className="whitespace-pre-wrap">
                        {JSON.stringify(submission.document.content, null, 2)}
                      </pre>
                    </div>
                  ) : (
                    <p className="text-muted-foreground">No document content available.</p>
                  )}
                </CardContent>
              </Card>
            </div>
            
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Actions</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {submission.status === 'DRAFT' && (
                    <Button 
                      variant="outline" 
                      className="w-full justify-start"
                      onClick={() => handleStatusChange('SUBMITTED')}
                    >
                      <Send className="mr-2 h-4 w-4" />
                      Submit for Review
                    </Button>
                  )}
                  
                  {submission.status === 'REVISION_REQUESTED' && (
                    <Button 
                      variant="outline" 
                      className="w-full justify-start"
                      onClick={() => handleStatusChange('SUBMITTED')}
                    >
                      <Send className="mr-2 h-4 w-4" />
                      Resubmit
                    </Button>
                  )}
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader>
                  <CardTitle>Recipients</CardTitle>
                  <CardDescription>
                    People who will receive notifications about this submission
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {submission.document?.metadata?.recipients?.length ? (
                    <div className="space-y-4">
                      {submission.document.metadata.recipients.map((recipient, index) => (
                        <div key={index} className="flex items-center space-x-3">
                          <Avatar>
                            <AvatarFallback>
                              {recipient.name?.charAt(0) || recipient.email.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">
                              {recipient.name || recipient.email}
                            </p>
                            {recipient.name && (
                              <p className="text-xs text-muted-foreground truncate">
                                {recipient.email}
                              </p>
                            )}
                          </div>
                          <Badge variant="outline">
                            {recipient.institution}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No recipients added yet.</p>
                  )}
                </CardContent>
              </Card>
              
              <Card>
                <CardHeader>
                  <CardTitle>Export Options</CardTitle>
                  <CardDescription>Download this submission in different formats</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2">
                  <Button 
                    variant="outline" 
                    className="w-full justify-start"
                    onClick={() => handleExport('pdf')}
                    disabled={isExporting}
                  >
                    {isExporting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileText className="mr-2 h-4 w-4" />
                    )}
                    Export as PDF
                  </Button>
                  <Button 
                    variant="outline" 
                    className="w-full justify-start"
                    onClick={() => handleExport('docx')}
                    disabled={isExporting}
                  >
                    {isExporting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileText className="mr-2 h-4 w-4" />
                    )}
                    Export as Word
                  </Button>
                  <Button 
                    variant="outline" 
                    className="w-full justify-start"
                    onClick={() => handleExport('html')}
                    disabled={isExporting}
                  >
                    {isExporting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <FileText className="mr-2 h-4 w-4" />
                    )}
                    Export as HTML
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>
        
        <TabsContent value="activity">
          <Card>
            <CardHeader>
              <CardTitle>Activity Log</CardTitle>
              <CardDescription>View all activities related to this submission</CardDescription>
            </CardHeader>
            <CardContent>
              <SubmissionActivity submissionId={submission.id} />
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="comments">
          <Card>
            <CardHeader>
              <CardTitle>Comments</CardTitle>
              <CardDescription>Discuss this submission with your team</CardDescription>
            </CardHeader>
            <CardContent>
              <SubmissionComments submissionId={submission.id} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
