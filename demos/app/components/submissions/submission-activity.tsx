'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { 
  CheckCircle2, 
  XCircle, 
  Clock, 
  FileText, 
  Send, 
  Edit, 
  Trash2,
  Loader2,
  AlertCircle,
  User,
  FileCheck,
  FileX,
  RefreshCw
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SubmissionActivity as SubmissionActivityType } from '@/types/submission';

const activityIcons = {
  CREATED: <FileText className="h-4 w-4" />,
  UPDATED: <Edit className="h-4 w-4" />,
  SUBMITTED: <Send className="h-4 w-4" />,
  APPROVED: <CheckCircle2 className="h-4 w-4" />,
  REJECTED: <XCircle className="h-4 w-4" />,
  CHANGES_REQUESTED: <AlertCircle className="h-4 w-4" />,
  WITHDRAWN: <FileX className="h-4 w-4" />,
  DELETED: <Trash2 className="h-4 w-4" />,
  STATUS_CHANGED: <RefreshCw className="h-4 w-4" />,
  COMMENT_ADDED: <FileText className="h-4 w-4" />,
  COMMENT_UPDATED: <Edit className="h-4 w-4" />,
  COMMENT_DELETED: <Trash2 className="h-4 w-4" />,
  FILE_UPLOADED: <FileText className="h-4 w-4" />,
  FILE_DELETED: <Trash2 className="h-4 w-4" />,
  REVIEW_STARTED: <Clock className="h-4 w-4" />,
  REVIEW_COMPLETED: <FileCheck className="h-4 w-4" />,
};

const activityColors = {
  CREATED: 'bg-blue-100 text-blue-800',
  UPDATED: 'bg-yellow-100 text-yellow-800',
  SUBMITTED: 'bg-green-100 text-green-800',
  APPROVED: 'bg-purple-100 text-purple-800',
  REJECTED: 'bg-red-100 text-red-800',
  CHANGES_REQUESTED: 'bg-orange-100 text-orange-800',
  WITHDRAWN: 'bg-gray-100 text-gray-800',
  DELETED: 'bg-gray-100 text-gray-800',
  STATUS_CHANGED: 'bg-indigo-100 text-indigo-800',
  COMMENT_ADDED: 'bg-teal-100 text-teal-800',
  COMMENT_UPDATED: 'bg-amber-100 text-amber-800',
  COMMENT_DELETED: 'bg-rose-100 text-rose-800',
  FILE_UPLOADED: 'bg-emerald-100 text-emerald-800',
  FILE_DELETED: 'bg-rose-100 text-rose-800',
  REVIEW_STARTED: 'bg-cyan-100 text-cyan-800',
  REVIEW_COMPLETED: 'bg-violet-100 text-violet-800',
};

interface SubmissionActivityProps {
  submissionId: string;
  limit?: number;
}

export function SubmissionActivity({ submissionId, limit }: SubmissionActivityProps) {
  const [activities, setActivities] = useState<SubmissionActivityType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchActivities = async () => {
      try {
        setIsLoading(true);
        // In a real app, you would fetch activities from your API
        // const response = await fetch(`/api/submissions/${submissionId}/activity`);
        // const data = await response.json();
        
        // Mock data for now
        const mockActivities: SubmissionActivityType[] = [
          {
            id: '1',
            type: 'CREATED',
            timestamp: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
            user: {
              id: 'user-1',
              name: 'John Doe',
              email: 'john@example.com',
              avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=John'
            },
            details: 'Created the submission',
            metadata: {}
          },
          {
            id: '2',
            type: 'STATUS_CHANGED',
            timestamp: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
            user: {
              id: 'user-1',
              name: 'John Doe',
              email: 'john@example.com',
              avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=John'
            },
            details: 'Status changed from DRAFT to SUBMITTED',
            metadata: {
              from: 'DRAFT',
              to: 'SUBMITTED'
            }
          },
          {
            id: '3',
            type: 'COMMENT_ADDED',
            timestamp: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
            user: {
              id: 'user-2',
              name: 'Jane Smith',
              email: 'jane@example.com',
              avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Jane'
            },
            details: 'Added a comment',
            metadata: {
              commentId: 'comment-1',
              content: 'This looks good, but can you add more details to section 3?'
            }
          },
          {
            id: '4',
            type: 'FILE_UPLOADED',
            timestamp: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
            user: {
              id: 'user-1',
              name: 'John Doe',
              email: 'john@example.com',
              avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=John'
            },
            details: 'Uploaded a new file',
            metadata: {
              fileName: 'additional-resources.pdf',
              fileSize: '2.4 MB'
            }
          },
          {
            id: '5',
            type: 'STATUS_CHANGED',
            timestamp: new Date(Date.now() - 1000 * 60 * 5).toISOString(),
            user: {
              id: 'user-3',
              name: 'Review Board',
              email: 'review@example.com',
              avatar: 'https://api.dicebear.com/7.x/shapes/svg?seed=Review'
            },
            details: 'Status changed from SUBMITTED to UNDER_REVIEW',
            metadata: {
              from: 'SUBMITTED',
              to: 'UNDER_REVIEW'
            }
          }
        ];

        setActivities(limit ? mockActivities.slice(0, limit) : mockActivities);
        setError(null);
      } catch (err) {
        console.error('Error fetching activities:', err);
        setError('Failed to load activity log. Please try again later.');
      } finally {
        setIsLoading(false);
      }
    };

    fetchActivities();
  }, [submissionId, limit]);

  const getActivityMessage = (activity: SubmissionActivityType) => {
    switch (activity.type) {
      case 'CREATED':
        return 'created this submission';
      case 'UPDATED':
        return 'updated the submission';
      case 'SUBMITTED':
        return 'submitted for review';
      case 'APPROVED':
        return 'approved this submission';
      case 'REJECTED':
        return 'rejected this submission';
      case 'CHANGES_REQUESTED':
        return 'requested changes';
      case 'WITHDRAWN':
        return 'withdrew this submission';
      case 'DELETED':
        return 'deleted this submission';
      case 'STATUS_CHANGED':
        return `changed status from ${activity.metadata.from} to ${activity.metadata.to}`;
      case 'COMMENT_ADDED':
        return 'added a comment';
      case 'COMMENT_UPDATED':
        return 'updated a comment';
      case 'COMMENT_DELETED':
        return 'deleted a comment';
      case 'FILE_UPLOADED':
        return `uploaded file: ${activity.metadata.fileName}`;
      case 'FILE_DELETED':
        return `deleted file: ${activity.metadata.fileName}`;
      case 'REVIEW_STARTED':
        return 'started reviewing';
      case 'REVIEW_COMPLETED':
        return 'completed the review';
      default:
        return activity.details || 'performed an action';
    }
  };

  const getActivityIcon = (type: string) => {
    return activityIcons[type as keyof typeof activityIcons] || <FileText className="h-4 w-4" />;
  };

  const getActivityColor = (type: string) => {
    return activityColors[type as keyof typeof activityColors] || 'bg-gray-100 text-gray-800';
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-32">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <span className="sr-only">Loading activity...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-32 text-center p-4">
        <AlertCircle className="h-6 w-6 text-destructive mb-2" />
        <p className="text-sm text-destructive">{error}</p>
      </div>
    );
  }

  if (activities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-32 text-center p-4">
        <FileText className="h-6 w-6 text-muted-foreground mb-2" />
        <p className="text-sm text-muted-foreground">No activity yet</p>
      </div>
    );
  }

  return (
    <ScrollArea className="h-[calc(100vh-220px)] pr-4">
      <div className="space-y-6">
        {activities.map((activity) => (
          <div key={activity.id} className="flex gap-3">
            <div className="flex flex-col items-center">
              <div className={`p-2 rounded-full ${getActivityColor(activity.type)}`}>
                {getActivityIcon(activity.type)}
              </div>
              <div className="w-px h-full bg-border my-1" />
            </div>
            <div className="flex-1 pb-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Avatar className="h-8 w-8">
                    <AvatarImage 
                      src={activity.user?.avatar && !activity.user.avatar.startsWith('ipfs://') ? activity.user.avatar : undefined} 
                      alt={activity.user?.name} 
                      onError={(e) => {
                        // Hide the image on error
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                    <AvatarFallback>
                      {activity.user?.name?.charAt(0) || <User className="h-4 w-4" />}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <p className="text-sm font-medium">
                      {activity.user?.name || 'Unknown User'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(activity.timestamp), 'MMM d, yyyy h:mm a')}
                    </p>
                  </div>
                </div>
                <span className={`text-xs px-2 py-1 rounded-full ${getActivityColor(activity.type)}`}>
                  {activity.type.replace(/_/g, ' ')}
                </span>
              </div>
              <div className="mt-2 pl-11">
                <p className="text-sm">
                  {getActivityMessage(activity)}
                </p>
                {activity.metadata?.content && (
                  <div className="mt-2 p-3 bg-muted rounded-md">
                    <p className="text-sm whitespace-pre-wrap">{activity.metadata.content}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </ScrollArea>
  );
}
