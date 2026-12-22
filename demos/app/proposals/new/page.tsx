'use client';

import { useState, useCallback, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AIAssistantProvider } from '@/components/ai/ai-assistant-provider';
import { ProposalEditorEnhanced } from '@/components/proposals/proposal-editor-enhanced';
import { Tour } from '@/components/guidance/tour';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/use-toast';
import { getTemplateById } from '@/lib/templates/proposal-templates';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { CommunityInstitution } from '@/components/submissions/suggest-submission-dialog';

interface ProposalSection {
  id: string;
  title: string;
  content: string;
  isExpanded?: boolean;
}

export default function NewProposalPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [initialTemplateId, setInitialTemplateId] = useState<string | undefined>(
    searchParams?.get('template') || undefined
  );

  // Get the initial title from the template if provided
  const getInitialTitle = useCallback(() => {
    if (!initialTemplateId) return 'Untitled Proposal';
    const template = getTemplateById(initialTemplateId);
    return template ? `New ${template.name}` : 'Untitled Proposal';
  }, [initialTemplateId]);

  const [title, setTitle] = useState(getInitialTitle());
  const communityId = searchParams?.get('communityId') || undefined;
  const reviewOf = searchParams?.get('reviewOf') || undefined;
  // Optional: if this community records institutions, the proposal can name
  // one — a passing For/Against vote then produces an approved submission
  // package automatically (still delivered manually by a member).
  const [autoSubmitTo, setAutoSubmitTo] = useState('');
  const [reviewAt, setReviewAt] = useState('');
  // 5c/E: an optional options list sends the proposal straight to a
  // ranked choice vote instead of consent rounds.
  const [options, setOptions] = useState<string[]>(['']);
  // Options exist only where the community decides by consent or majority.
  const [optionsAllowed, setOptionsAllowed] = useState(false);
  // Plain fetch: this page is also rendered in tests without a query client.
  const [institutions, setInstitutions] = useState<CommunityInstitution[]>([]);
  const [mandateRoleId, setMandateRoleId] = useState('');
  const [mandateRoles, setMandateRoles] = useState<{ roleId: string; name: string }[]>([]);
  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;
    fetch(`/api/communities/${communityId}/roles`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((b: any) => {
        if (cancelled) return;
        setMandateRoles((b.roles ?? []).filter((r: any) => r.mandate)
          .map((r: any) => ({ roleId: r.roleId, name: r.name })));
      })
      .catch(() => undefined);
    if (communityId !== 'global') {
      fetch(`/api/communities/${communityId}`)
        .then((r) => (r.ok ? r.json() : {}))
        .then((b: any) => {
          const method = b?.rules?.decisionMethod;
          if (!cancelled) setOptionsAllowed(typeof method === 'string' && method !== 'classic');
        })
        .catch(() => undefined);
    }
    fetch(`/api/communities/${communityId}/institutions`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => { if (!cancelled) setInstitutions(Array.isArray(list) ? list : []); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [communityId]);

  const handleSave = async (
    sections: ProposalSection[],
    savedTitle?: string,
    tags?: Array<{ id: string; name: string }>
  ) => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // The editor's title is authoritative — template selection
          // updates it without going through this page's state.
          title: savedTitle ?? title,
          description: sections.find(s => s.content?.trim())?.content?.slice(0, 500) ?? '',
          sections: sections.map((s, i) => ({
            id: s.id ?? `section-${i}`,
            title: s.title ?? '',
            content: s.content ?? '',
            order: i,
          })),
          templateId: initialTemplateId,
          communityId,
          ...(reviewOf ? { reviewOf } : {}),
          ...(reviewAt ? { reviewAt: new Date(`${reviewAt}T00:00:00`).toISOString() } : {}),
          ...(autoSubmitTo ? { autoSubmitTo } : {}),
          ...(mandateRoleId ? { mandateRoleId } : {}),
          ...(optionsAllowed && options.filter((o) => o.trim()).length >= 2
            ? { options: options.filter((o) => o.trim()).map((o) => o.trim()) }
            : {}),
          // Same tag contract as the edit-page PUT: existing tag ids
          // plus new names — the server resolves and dedupes.
          tags: (tags ?? []).map((t) => ({ id: t.id, name: t.name })),
        }),
      });
      if (!res.ok) {
        const reason = res.status === 400 ? (await res.text().catch(() => '')).trim() : '';
        throw new Error(res.status === 401 ? 'You must be signed in to save a proposal.'
          : reason && reason.length <= 300 ? reason : 'Failed to save proposal');
      }

      toast({
        title: 'Proposal saved successfully',
        description: 'Your proposal has been saved as a draft.',
      });

      router.push(communityId ? `/communities/${communityId}` : '/proposals');
    } catch (error) {
      console.error('Error saving proposal:', error);
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to save proposal. Please try again.',
        variant: 'destructive',
      });
      // The editor awaits onSave and shows its own success toast when it
      // resolves — rethrow so a failed POST can never announce "saved".
      throw error;
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="container mx-auto py-8">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold">New Proposal</h1>
          <p className="text-muted-foreground">
            Describe your idea clearly — your community will see it before anyone votes.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          {/* The editor's own Save button calls onSave -> real POST.
              A previous form="proposal-form" button here was dead UI. */}
        </div>
      </div>

      {communityId && institutions.length > 0 && (
        <div className="mb-6 max-w-md space-y-2 rounded-lg border p-4">
          <Label htmlFor="auto-submit-to">Send to an institution if it passes (optional)</Label>
          <Select value={autoSubmitTo} onValueChange={setAutoSubmitTo}>
            <SelectTrigger id="auto-submit-to">
              <SelectValue placeholder="Don't send automatically" />
            </SelectTrigger>
            <SelectContent>
              {institutions.map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.name}{i.deliveryType !== 'manual' ? ` — ${i.deliveryType} (delivery not yet available)` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            If members vote this proposal For, an approved submission package is created automatically.
            A member still delivers it — nothing is sent outside the app.
          </p>
        </div>
      )}

      {communityId && mandateRoles.length > 0 && (
        <div className="mb-6 max-w-md space-y-2 rounded-lg border p-4">
          <Label htmlFor="mandate-role">Report to a role (optional)</Label>
          <Select value={mandateRoleId} onValueChange={setMandateRoleId}>
            <SelectTrigger id="mandate-role">
              <SelectValue placeholder="No mandate role" />
            </SelectTrigger>
            <SelectContent>
              {mandateRoles.map((r) => (
                <SelectItem key={r.roleId} value={r.roleId}>{r.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            The role's page lists this proposal so its holders can report on it.
          </p>
        </div>
      )}

      {communityId && (
        <div className="mb-6 max-w-md space-y-2 rounded-lg border p-4">
          <Label htmlFor="review-at">Review date (optional)</Label>
          <input
            id="review-at" type="date" value={reviewAt}
            onChange={(e) => setReviewAt(e.target.value)}
            className="rounded-xl border bg-transparent px-3 py-2 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            On this date the community is asked to keep, change or end what this proposal decided.
          </p>
          {reviewOf && (
            <p className="text-xs text-muted-foreground">This proposal is the review of an earlier decision.</p>
          )}
        </div>
      )}

      {communityId && optionsAllowed && (
        <div className="mb-6 max-w-md space-y-2 rounded-lg border p-4">
          <Label>Options (optional)</Label>
          {options.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={o}
                maxLength={200}
                placeholder={`Option ${i + 1}`}
                onChange={(e) => setOptions(options.map((x, j) => j === i ? e.target.value : x))}
                className="flex-1 rounded-xl border bg-transparent px-3 py-2 text-sm"
              />
              {options.length > 1 && (
                <Button type="button" variant="outline" size="sm"
                  onClick={() => setOptions(options.filter((_, j) => j !== i))}>Remove</Button>
              )}
            </div>
          ))}
          {options.length < 5 && (
            <Button type="button" variant="outline" size="sm"
              onClick={() => setOptions([...options, ''])}>Add an option</Button>
          )}
          <p className="text-xs text-muted-foreground">
            With two to five options this goes straight to a ranked choice vote — Neither is always on the ballot.
          </p>
        </div>
      )}

      <Tour id="proposal" />
      <AIAssistantProvider>
        <div className="border rounded-lg overflow-hidden h-[calc(100vh-200px)]">
          <ProposalEditorEnhanced
            onSave={(data) => handleSave(data.sections, data.title, data.tags)}
            initialTitle={title}
            onTitleChange={setTitle}
            /* A template id is not a saved proposal id — uploads unlock
               after the first save creates one. */
          />
        </div>
      </AIAssistantProvider>
      
      <div className="mt-8 p-6 bg-muted/50 rounded-lg">
        <h2 className="text-xl font-semibold mb-4">Getting Started</h2>
        <div className="grid md:grid-cols-3 gap-6">
          <div>
            <h3 className="font-medium mb-2">1. Start Writing</h3>
            <p className="text-sm text-muted-foreground">
              Click on any section to start writing.
            </p>
          </div>
          <div>
            <h3 className="font-medium mb-2">2. AI Assistance (optional)</h3>
            <p className="text-sm text-muted-foreground">
              An optional AI assistant can help you draft text. It runs
              locally and needs a separate install — anything it suggests is
              yours to edit.
            </p>
          </div>
          <div>
            <h3 className="font-medium mb-2">3. Save Your Work</h3>
            <p className="text-sm text-muted-foreground">
              Save stores your proposal as a draft. You can revise a saved
              proposal until voting opens; every saved revision remains visible.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
