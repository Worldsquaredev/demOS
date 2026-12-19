'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MessageSquare } from 'lucide-react';
import { toast } from '@/components/ui/use-toast';
import { ModeratedContent } from '@/components/moderated-content';
import { ReportButton } from '@/components/report-button';

interface Reply {
  id: string;
  content: string;
  createdAt?: string;
  userId?: string;
  user?: { name?: string | null; email?: string | null };
}

interface Comment {
  id: string;
  content: string;
  createdAt?: string | number;
  userId?: string;
  user?: { name?: string | null; email?: string | null };
  replies?: Reply[];
}

// Discussion thread for any target (proposal, poll, election).
// Deliberation is part of the decision loop, not a separate feature.
export function Discussion({ targetId }: { targetId: string }) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const userId = (session?.user as any)?.id ?? session?.user?.email;

  const { data: comments } = useQuery<Comment[]>({
    queryKey: ['comments', targetId],
    queryFn: async () => {
      const res = await fetch(`/api/comments?targetId=${targetId}`);
      if (!res.ok) throw new Error('Failed to load comments');
      return res.json();
    },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['comments', targetId] });

  const postMutation = useMutation({
    mutationFn: async (content: string) => {
      const res = await fetch('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId, content }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to post');
      return res.json();
    },
    onSuccess: () => { setDraft(''); invalidate(); },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const replyMutation = useMutation({
    mutationFn: async ({ commentId, content }: { commentId: string; content: string }) => {
      const res = await fetch(`/api/comments/${commentId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to reply');
      return res.json();
    },
    onSuccess: invalidate,
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const editMutation = useMutation({
    mutationFn: async ({ commentId, content }: { commentId: string; content: string }) => {
      const res = await fetch(`/api/comments/${commentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to edit');
      return res.json();
    },
    onSuccess: invalidate,
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (commentId: string) => {
      const res = await fetch(`/api/comments/${commentId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to delete');
    },
    onSuccess: invalidate,
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <MessageSquare className="h-5 w-5" /> Discussion
          {(comments?.length ?? 0) > 0 && (
            <span className="text-sm font-normal text-muted-foreground">
              {comments!.length} comment{comments!.length !== 1 ? 's' : ''}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {(comments?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">No discussion yet — say what you think.</p>
        ) : (
          <ul className="space-y-5">
            {comments!.map((c) => (
              <CommentItem
                key={c.id}
                comment={c}
                userId={userId}
                signedIn={!!session?.user}
                onReply={(content) => replyMutation.mutate({ commentId: c.id, content })}
                onEdit={(content) => editMutation.mutate({ commentId: c.id, content })}
                onDelete={() => {
                  if (window.confirm('Delete this comment?')) deleteMutation.mutate(c.id);
                }}
                busy={replyMutation.isPending || editMutation.isPending || deleteMutation.isPending}
              />
            ))}
          </ul>
        )}

        {session?.user ? (
          <form
            className="space-y-2 pt-2 border-t"
            onSubmit={(e) => {
              e.preventDefault();
              const content = draft.trim();
              if (content) postMutation.mutate(content);
            }}
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Add to the discussion…"
              aria-label="Add to the discussion"
              rows={3}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            <Button type="submit" size="sm" disabled={!draft.trim() || postMutation.isPending}>
              {postMutation.isPending ? 'Posting…' : 'Post comment'}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground border-t pt-4">
            <Link href="/login" className="text-primary underline">Sign in</Link> to join the discussion.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function CommentItem({
  comment: c,
  userId,
  signedIn,
  onReply,
  onEdit,
  onDelete,
  busy,
}: {
  comment: Comment;
  userId?: string;
  signedIn: boolean;
  onReply: (content: string) => void;
  onEdit: (content: string) => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(c.content);
  const own = !!userId && c.userId === userId;

  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline gap-2 text-sm">
        <span className="font-medium">{c.user?.name || c.user?.email || 'Member'}</span>
        {c.createdAt && (
          <span className="text-xs text-muted-foreground">
            {new Date(c.createdAt).toLocaleString()}
          </span>
        )}
      </div>

      {editing ? (
        <div className="space-y-2">
          <textarea
            value={editDraft}
            onChange={(e) => setEditDraft(e.target.value)}
            aria-label="Edit your comment"
            rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={!editDraft.trim() || busy} onClick={() => { onEdit(editDraft); setEditing(false); }}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setEditDraft(c.content); }}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <ModeratedContent targetId={c.id}>
          <p className="text-sm whitespace-pre-wrap">{c.content}</p>
        </ModeratedContent>
      )}

      <div className="flex items-center gap-3 text-xs">
        {signedIn && !editing && (
          <button onClick={() => setReplyOpen(!replyOpen)} className="text-muted-foreground hover:text-foreground">
            Reply
          </button>
        )}
        {own && !editing && (
          <>
            <button onClick={() => setEditing(true)} className="text-muted-foreground hover:text-foreground">
              Edit
            </button>
            <button onClick={onDelete} className="text-muted-foreground hover:text-destructive">
              Delete
            </button>
          </>
        )}
        <ReportButton targetId={c.id} />
      </div>

      {replyOpen && (
        <form
          className="space-y-2 pl-4 border-l-2 border-muted"
          onSubmit={(e) => {
            e.preventDefault();
            const content = replyDraft.trim();
            if (content) {
              onReply(content);
              setReplyDraft('');
              setReplyOpen(false);
            }
          }}
        >
          <textarea
            value={replyDraft}
            onChange={(e) => setReplyDraft(e.target.value)}
            placeholder="Write a reply…"
            aria-label="Write a reply"
            rows={2}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" size="sm" variant="outline" disabled={!replyDraft.trim() || busy}>
            Reply
          </Button>
        </form>
      )}

      {(c.replies?.length ?? 0) > 0 && (
        <ul className="space-y-3 pl-4 border-l-2 border-muted pt-1">
          {c.replies!.map((r) => (
            <li key={r.id} className="space-y-0.5">
              <div className="flex items-baseline gap-2 text-sm">
                <span className="font-medium">{r.user?.name || r.user?.email || 'Member'}</span>
                {r.createdAt && (
                  <span className="text-xs text-muted-foreground">
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                )}
              </div>
              <p className="text-sm whitespace-pre-wrap">{r.content}</p>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
