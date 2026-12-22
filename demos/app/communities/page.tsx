'use client';

import { JoinWithInvite } from '@/components/community/invite-section';
import { Tour } from '@/components/guidance/tour';
import { useEffect, useState, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Plus, Search, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { PageHeader } from '@/components/ds/page-header';
import { SectionHeader } from '@/components/ds/section-header';
import { CommunityAvatar } from '@/components/ds/avatars';
import { useCommunities, useMutedCommunities, type CommunitySummary } from '@/components/shell/use-workspace-data';
import { TEMPLATES, asksWhoItRepresents } from '@/lib/governance/templates';
import { PLACE_GROUP_RULES_NOTE } from '@/components/community/place-status';

function CommunityCard({ community, member, muted }: { community: CommunitySummary; member: boolean; muted?: boolean }) {
  const count = community.memberIds?.length ?? 0;
  return (
    <Link
      href={`/communities/${community.id}`}
      className="surface flex h-full items-start gap-3 p-4 transition-[border-color,box-shadow] duration-2 hover:border-primary/30 hover:shadow-[var(--highlight),var(--shadow-md)] focus-ring"
    >
      <CommunityAvatar name={community.name} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-display font-bold">{community.name}</span>
          {member && <Badge variant="success">Member</Badge>}
          {muted && <Badge variant="neutral">Muted</Badge>}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{community.description || 'No description yet.'}</span>
        <span className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          {count} member{count === 1 ? '' : 's'}
        </span>
      </span>
    </Link>
  );
}

function Grid({ items, isMine, muted }: { items: CommunitySummary[]; isMine: (c: CommunitySummary) => boolean; muted: Set<string> }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((c) => (
        <li key={c.id}><CommunityCard community={c} member={isMine(c)} muted={muted.has(c.id)} /></li>
      ))}
    </ul>
  );
}

export default function CommunitiesPage() {
  const { data: session, status: sessionStatus } = useSession();
  const queryClient = useQueryClient();
  const { data: communities, isLoading, isError, userKey } = useCommunities();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'public'|'private'>('public');
  const [search, setSearch] = useState('');
  // Round three (ADR 079): 1 what kind of group, 2 whom it represents
  // (skipped for member-only templates), 3 name and details.
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [kind, setKind] = useState<string | null | undefined>(undefined); // template id; null = something else
  const [represents, setRepresents] = useState<'members' | 'place' | null>(null);
  const [placeName, setPlaceName] = useState('');
  const router = useRouter();
  // An invite opened from outside (demos:// on Windows) while demOS is locked:
  // unlock first, then come back here with the invite.
  useEffect(() => {
    if (sessionStatus !== 'unauthenticated') return;
    const invite = new URLSearchParams(window.location.search).get('invite');
    if (invite) router.replace(`/login?callbackUrl=${encodeURIComponent(`/communities?invite=${encodeURIComponent(invite)}`)}`);
  }, [sessionStatus, router]);
  const resetCreate = () => {
    setStep(1); setKind(undefined); setRepresents(null); setPlaceName('');
    setName(''); setDescription(''); setVisibility('public');
  };
  const isPlace = represents === 'place';

  // The Create sheet links here with ?new=1.
  useEffect(() => {
    if (session && new URLSearchParams(window.location.search).get('new') === '1') setIsCreateOpen(true);
  }, [session]);

  const createMutation = useMutation({
    mutationFn: async (input: { name: string; description: string; visibility: string; place?: { name: string } }) => {
      const res = await fetch('/api/communities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to create community');
      }
      return res.json();
    },
    onSuccess: (created: { id: string }) => {
      queryClient.invalidateQueries({ queryKey: ['communities'] });
      setIsCreateOpen(false);
      const template = typeof kind === 'string' && !isPlace ? TEMPLATES.find((t) => t.id === kind) : undefined;
      resetCreate();
      if (template?.ruleChange) {
        // Templates are adopted by proposal (governance 5a): open the
        // governance page at the chosen template so the group can propose it.
        toast({ title: 'Community created', description: `Propose the ${template.name} rules to your group from here.` });
        router.push(`/communities/${created.id}/governance#template-${template.id}`);
      } else {
        toast({ title: 'Community created' });
        router.push(`/communities/${created.id}`);
      }
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const q = search.trim().toLowerCase();
  const match = (c: CommunitySummary) => !q || c.name.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q);
  const muted = useMutedCommunities();
  const isMine = (c: CommunitySummary) => !!userKey && (!!c.virtual || (c.memberIds ?? []).includes(userKey));
  const all = (communities ?? []).filter(match);
  const mine = all.filter((c) => isMine(c));
  const discover = all.filter((c) => !isMine(c));

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-5 sm:px-6 lg:py-8">
      <PageHeader
        title="Communities"
        description="Groups that organize, deliberate, and make decisions together."
        actions={
          session ? (
            <Button shape="pill" data-tour="groups-create" onClick={() => setIsCreateOpen(true)}><Plus aria-hidden="true" /> Create community</Button>
          ) : (
            <Button asChild variant="outline" shape="pill"><Link href="/login">Sign in to create a community</Link></Button>
          )
        }
      />

      {session && <Suspense fallback={null}><JoinWithInvite onFound={(cid) => router.push(`/communities/${encodeURIComponent(cid)}`)} /></Suspense>}

      {session && <Tour id="groups" />}
      <div className="relative max-w-xl" data-tour="groups-search">
        <Label htmlFor="community-search" className="sr-only">Search communities</Label>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input id="community-search" type="search" className="pl-10" placeholder="Search by name or description…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-2xl" />)}
        </div>
      ) : isError ? (
        <EmptyState icon={AlertCircle} title="Error loading communities" description="Something went wrong. Please try again." />
      ) : !communities?.length ? (
        <EmptyState icon={Users} title="No communities yet" description="Create the first community to get started." />
      ) : (
        <>
          {!mine.length && !discover.length && (
            <p className="text-sm text-muted-foreground">No communities match “{search}”.</p>
          )}
          {mine.length > 0 && <section className="space-y-3"><SectionHeader title="Your communities" /><Grid items={mine} isMine={isMine} muted={muted} /></section>}
          {discover.length > 0 && <section className="space-y-3"><SectionHeader title={mine.length ? 'Discover' : 'Communities'} /><Grid items={discover} isMine={isMine} muted={muted} /></section>}
        </>
      )}

      <Dialog open={isCreateOpen} onOpenChange={(open) => { setIsCreateOpen(open); if (!open) resetCreate(); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create a community</DialogTitle>
            <DialogDescription>
              {step === 1 ? 'Step 1: what kind of group is this?'
                : step === 2 ? 'Step 2: who does this group aim to represent?'
                : 'Name and details.'}
            </DialogDescription>
          </DialogHeader>
          {step === 1 && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (kind === undefined) return;
                if (asksWhoItRepresents(kind)) setStep(2);
                else { setRepresents('members'); setStep(3); }
              }}
            >
              <fieldset className="space-y-2">
                <legend className="sr-only">What kind of group is this?</legend>
                {TEMPLATES.map((t) => (
                  <label key={t.id} className="flex items-start gap-2 text-sm">
                    <input type="radio" name="kind" checked={kind === t.id} onChange={() => setKind(t.id)} className="mt-1" />
                    <span><b>{t.name}</b> — {t.forWhom}</span>
                  </label>
                ))}
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="kind" checked={kind === null} onChange={() => setKind(null)} className="mt-1" />
                  <span><b>Something else</b></span>
                </label>
              </fieldset>
              <DialogFooter>
                <Button type="submit" disabled={kind === undefined}>Next</Button>
              </DialogFooter>
            </form>
          )}
          {step === 2 && (
            <form
              className="space-y-4"
              onSubmit={(e) => { e.preventDefault(); if (represents) setStep(3); }}
            >
              <fieldset className="space-y-2">
                <legend className="sr-only">Who does this group aim to represent?</legend>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="represents" checked={represents === 'members'} onChange={() => setRepresents('members')} className="mt-1" />
                  <span><b>Its members</b>: a club, team, project or association. Decisions apply to members.</span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="represents" checked={represents === 'place'} onChange={() => setRepresents('place')} className="mt-1" />
                  <span><b>Everyone in a place with its own government</b>: a city, county, state or province, country or tribal nation. Decisions are advisory, and most rules are fixed so the group stays open and fair to newcomers.</span>
                </label>
              </fieldset>
              {isPlace && (
                <div className="space-y-1.5">
                  <Label htmlFor="community-place">Which place?</Label>
                  <Input id="community-place" value={placeName} onChange={(e) => setPlaceName(e.target.value)} maxLength={120} placeholder="For example: Springfield, Illinois" />
                  <p className="text-xs text-muted-foreground">
                    A place group is public. Every result says it is advisory and does not decide anything for this place. {PLACE_GROUP_RULES_NOTE}
                  </p>
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setStep(1)}>Back</Button>
                <Button type="submit" disabled={!represents || (isPlace && placeName.trim().length < 2)}>Next</Button>
              </DialogFooter>
            </form>
          )}
          {step === 3 && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate({
                  name, description,
                  visibility: isPlace ? 'public' : visibility,
                  ...(isPlace ? { place: { name: placeName.trim() } } : {}),
                });
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="community-name">Name</Label>
                <Input id="community-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="community-description">Description (optional)</Label>
                <Textarea id="community-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} />
                {isPlace ? (
                  <p className="text-sm text-muted-foreground"><b>Public</b> — anyone can join. A group that speaks for a place is open to everyone in it.</p>
                ) : (
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Who can join?</legend>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="radio" name="visibility" checked={visibility==='public'} onChange={() => setVisibility('public')} className="mt-1" />
                      <span><b>Public</b> — anyone can join.</span>
                    </label>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="radio" name="visibility" checked={visibility==='private'} onChange={() => setVisibility('private')} className="mt-1" />
                      <span><b>Private</b> — people join only with an invite from a member.</span>
                    </label>
                  </fieldset>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setStep(asksWhoItRepresents(kind ?? null) ? 2 : 1)}>Back</Button>
                <Button type="submit" disabled={name.trim().length < 3 || createMutation.isPending}>
                  {createMutation.isPending ? 'Creating…' : isPlace ? 'Create place group' : 'Create'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
