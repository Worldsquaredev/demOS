'use client';

import { useState, useRef, useEffect } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { 
  Send, 
  Edit, 
  Trash2, 
  MoreVertical, 
  User, 
  Reply, 
  Check, 
  X,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/use-toast';
import { SubmissionComment, SubmissionUser } from '@/types/submission';

interface SubmissionCommentsProps {
  submissionId: string;
  currentUser?: SubmissionUser;
}

export function SubmissionComments({ submissionId, currentUser }: SubmissionCommentsProps) {
  const { toast } = useToast();
  const [comments, setComments] = useState<SubmissionComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editCommentContent, setEditCommentContent] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const commentsEndRef = useRef<HTMLDivElement>(null);

  // Fetch comments on component mount
  useEffect(() => {
    const fetchComments = async () => {
      try {
        setIsLoading(true);
        // In a real app, you would fetch comments from your API
        // const response = await fetch(`/api/submissions/${submissionId}/comments`);
        // const data = await response.json();
        
        // Mock data for now
        const mockComments: SubmissionComment[] = [
          {
            id: 'comment-1',
            content: 'This looks good, but can you add more details to section 3?',
            createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
            updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
            user: {
              id: 'user-2',
              name: 'Jane Smith',
              email: 'jane@example.com',
              avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Jane'
            },
            replies: [
              {
                id: 'reply-1',
                content: 'I\'ve added more details to section 3. Please review.',
                createdAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
                updatedAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
                user: {
                  id: 'user-1',
                  name: 'John Doe',
                  email: 'john@example.com',
                  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=John'
                },
                parentId: 'comment-1',
                replies: []
              }
            ],
            parentId: null
          },
          {
            id: 'comment-2',
            content: 'The budget section needs to be updated with the latest figures.',
            createdAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
            updatedAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
            user: {
              id: 'user-3',
              name: 'Alex Johnson',
              email: 'alex@example.com',
              avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=Alex'
            },
            replies: [],
            parentId: null
          }
        ];

        setComments(mockComments);
        setError(null);
      } catch (err) {
        console.error('Error fetching comments:', err);
        setError('Failed to load comments. Please try again later.');
      } finally {
        setIsLoading(false);
      }
    };

    fetchComments();
  }, [submissionId]);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, [newComment, editCommentContent]);

  // Scroll to bottom when comments change
  useEffect(() => {
    commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [comments, replyingTo]);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!newComment.trim()) return;
    
    try {
      setIsSubmitting(true);
      
      // In a real app, you would post the comment to your API
      // const response = await fetch(`/api/submissions/${submissionId}/comments`, {
      //   method: 'POST',
      //   headers: { 'Content-Type': 'application/json' },
      //   body: JSON.stringify({ 
      //     content: newComment,
      //     parentId: replyingTo 
      //   })
      // });
      // const data = await response.json();
      
      // Mock response
      const newCommentObj: SubmissionComment = {
        id: `comment-${Date.now()}`,
        content: newComment,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        user: currentUser || {
          id: 'current-user',
          name: 'Current User',
          email: 'current@example.com'
        },
        replies: [],
        parentId: replyingTo || null
      };
      
      if (replyingTo) {
        // Add as a reply
        setComments(prevComments => 
          prevComments.map(comment => {
            if (comment.id === replyingTo) {
              return {
                ...comment,
                replies: [...(comment.replies || []), newCommentObj]
              };
            }
            return comment;
          })
        );
      } else {
        // Add as a new top-level comment
        setComments(prev => [newCommentObj, ...prev]);
      }
      
      // Reset form
      setNewComment('');
      setReplyingTo(null);
      
      toast({
        title: 'Comment added',
        description: 'Your comment has been posted successfully.'
      });
    } catch (err) {
      console.error('Error posting comment:', err);
      toast({
        title: 'Error',
        description: 'Failed to post comment. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateComment = async (commentId: string) => {
    if (!editCommentContent.trim()) return;
    
    try {
      setIsSubmitting(true);
      
      // In a real app, you would update the comment via your API
      // await fetch(`/api/submissions/${submissionId}/comments/${commentId}`, {
      //   method: 'PUT',
      //   headers: { 'Content-Type': 'application/json' },
      //   body: JSON.stringify({ content: editCommentContent })
      // });
      
      // Update local state
      setComments(prevComments => 
        prevComments.map(comment => {
          // Check main comments
          if (comment.id === commentId) {
            return {
              ...comment,
              content: editCommentContent,
              updatedAt: new Date().toISOString()
            };
          }
          
          // Check replies
          if (comment.replies?.some(reply => reply.id === commentId)) {
            return {
              ...comment,
              replies: comment.replies.map(reply => 
                reply.id === commentId 
                  ? { 
                      ...reply, 
                      content: editCommentContent,
                      updatedAt: new Date().toISOString()
                    } 
                  : reply
              )
            };
          }
          
          return comment;
        })
      );
      
      // Reset edit state
      setEditingCommentId(null);
      setEditCommentContent('');
      
      toast({
        title: 'Comment updated',
        description: 'Your comment has been updated.'
      });
    } catch (err) {
      console.error('Error updating comment:', err);
      toast({
        title: 'Error',
        description: 'Failed to update comment. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!confirm('Are you sure you want to delete this comment? This action cannot be undone.')) {
      return;
    }
    
    try {
      setIsSubmitting(true);
      
      // In a real app, you would delete the comment via your API
      // await fetch(`/api/submissions/${submissionId}/comments/${commentId}`, {
      //   method: 'DELETE'
      // });
      
      // Update local state
      setComments(prevComments => 
        prevComments.filter(comment => {
          // Remove the main comment
          if (comment.id === commentId) return false;
          
          // Filter out the reply if it's a reply
          if (comment.replies?.some(reply => reply.id === commentId)) {
            comment.replies = comment.replies.filter(reply => reply.id !== commentId);
          }
          
          return true;
        })
      );
      
      toast({
        title: 'Comment deleted',
        description: 'The comment has been deleted.'
      });
    } catch (err) {
      console.error('Error deleting comment:', err);
      toast({
        title: 'Error',
        description: 'Failed to delete comment. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditing = (comment: SubmissionComment) => {
    setEditingCommentId(comment.id);
    setEditCommentContent(comment.content);
  };

  const cancelEditing = () => {
    setEditingCommentId(null);
    setEditCommentContent('');
  };

  const isCurrentUser = (userId: string) => {
    return currentUser?.id === userId;
  };

  const renderComment = (comment: SubmissionComment, isReply = false) => (
    <div key={comment.id} className={`mb-4 ${isReply ? 'ml-10 mt-3' : ''}`}>
      <div className="flex items-start gap-3">
        <Avatar className="h-8 w-8">
          <AvatarImage 
            src={comment.user.avatar && !comment.user.avatar.startsWith('ipfs://') ? comment.user.avatar : undefined} 
            alt={comment.user.name} 
            onError={(e) => {
              // Hide the image on error
              e.currentTarget.style.display = 'none';
            }}
          />
          <AvatarFallback>
            {(comment.user.name || 'U').charAt(0) || <User className="h-4 w-4" />}
          </AvatarFallback>
        </Avatar>
        
        <div className="flex-1">
          <div className="bg-muted rounded-lg p-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm font-medium">{comment.user.name}</span>
                <span className="text-xs text-muted-foreground ml-2">
                  {formatDistanceToNow(new Date(comment.createdAt), { addSuffix: true })}
                </span>
                {comment.createdAt !== comment.updatedAt && (
                  <span className="text-xs text-muted-foreground ml-1">(edited)</span>
                )}
              </div>
              
              {isCurrentUser(comment.user.id) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-6 w-6">
                      <MoreVertical className="h-3.5 w-3.5" />
                      <span className="sr-only">More options</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => startEditing(comment)}>
                      <Edit className="h-4 w-4 mr-2" />
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem 
                      className="text-destructive"
                      onClick={() => handleDeleteComment(comment.id)}
                      disabled={isSubmitting}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            
            {editingCommentId === comment.id ? (
              <div className="mt-2 space-y-2">
                <Textarea
                  value={editCommentContent}
                  onChange={(e) => setEditCommentContent(e.target.value)}
                  className="min-h-[80px]"
                  autoFocus
                />
                <div className="flex justify-end space-x-2">
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={cancelEditing}
                    disabled={isSubmitting}
                  >
                    <X className="h-4 w-4 mr-1" />
                    Cancel
                  </Button>
                  <Button 
                    size="sm"
                    onClick={() => handleUpdateComment(comment.id)}
                    disabled={isSubmitting || !editCommentContent.trim()}
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4 mr-1" />
                    )}
                    Save Changes
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-1 text-sm whitespace-pre-wrap">{comment.content}</p>
            )}
            
            {!isReply && (
              <div className="mt-2 flex items-center space-x-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-muted-foreground"
                  onClick={() => setReplyingTo(replyingTo === comment.id ? null : comment.id)}
                >
                  <Reply className="h-3.5 w-3.5 mr-1" />
                  {replyingTo === comment.id ? 'Cancel' : 'Reply'}
                </Button>
              </div>
            )}
          </div>
          
          {/* Reply form */}
          {replyingTo === comment.id && (
            <form onSubmit={handleSubmitComment} className="mt-3 ml-2">
              <Textarea
                ref={textareaRef}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={`Reply to ${comment.user.name}...`}
                className="min-h-[80px]"
              />
              <div className="flex justify-end space-x-2 mt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReplyingTo(null)}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
                <Button 
                  type="submit" 
                  size="sm"
                  disabled={isSubmitting || !newComment.trim()}
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4 mr-1" />
                  )}
                  Reply
                </Button>
              </div>
            </form>
          )}
          
          {/* Render replies */}
          {comment.replies && comment.replies.length > 0 && (
            <div className="mt-3">
              {comment.replies.map(reply => renderComment(reply, true))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-32">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <span className="sr-only">Loading comments...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center p-6 text-center">
        <AlertCircle className="h-8 w-8 text-destructive mb-2" />
        <p className="text-destructive">{error}</p>
        <Button 
          variant="ghost" 
          size="sm" 
          className="mt-2"
          onClick={() => window.location.reload()}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-medium mb-4">Comments ({comments.length})</h3>
        
        {/* Add comment form */}
        <form onSubmit={handleSubmitComment} className="mb-6">
          <div className="flex items-start gap-3">
            <Avatar className="h-8 w-8 mt-1">
              <AvatarImage 
                src={currentUser?.avatar && !currentUser.avatar?.startsWith('ipfs://') ? currentUser.avatar : undefined} 
                alt={currentUser?.name} 
                onError={(e) => {
                  // Hide the image on error
                  e.currentTarget.style.display = 'none';
                }}
              />
              <AvatarFallback>
                {currentUser?.name?.charAt(0) || <User className="h-4 w-4" />}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 space-y-2">
              <Textarea
                ref={textareaRef}
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Add a comment..."
                className="min-h-[100px]"
                disabled={isSubmitting}
              />
              <div className="flex justify-end">
                <Button 
                  type="submit" 
                  disabled={isSubmitting || !newComment.trim()}
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4 mr-2" />
                  )}
                  Post Comment
                </Button>
              </div>
            </div>
          </div>
        </form>
        
        {/* Comments list */}
        <div className="space-y-6">
          {comments.length > 0 ? (
            comments.map(comment => renderComment(comment))
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No comments yet. Be the first to comment!
            </div>
          )}
          <div ref={commentsEndRef} />
        </div>
      </div>
    </div>
  );
}
