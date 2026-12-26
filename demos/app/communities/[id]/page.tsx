'use client';

import { use, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { queryTab } from '@/components/community/query-tab';
import { useSession } from 'next-auth/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, BadgeCheck, BarChart3, BellOff, BookOpen, CalendarDays, ChevronLeft, FileText, FolderOpen, Landmark, Users, Vote, Settings, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/use-toast';
import { SectionHeader } from '@/components/ds/section-header';
import { CreateElectionDialog } from '@/components/elections/create-election-dialog';
import { CommunityHeader } from '@/components/community/community-header';
import { WhatsNext } from '@/components/community/whats-next';
import { ElectionsSection, PollsSection, ProposalsSection } from '@/components/community/decision-sections';
import { DocumentsSection, MeetingsSection, MembersSection, RulesSection } from '@/components/community/record-sections';
import { SubmissionsSection } from '@/components/community/submissions-section';
import { RolesSection, PinnedStrip } from '@/components/community/roles-section';
import { useCommunity, useCommunityDocuments, useCommunityEvents } from '@/components/community/use-community';
import { useMutedCommunities } from '@/components/shell/use-workspace-data';
import { PlaceStatus } from '@/components/community/place-status';
import { CommunityLinks } from '@/components/community/community-links';
import { linksDecisionRules, resolveCommunityRules } from '@/lib/community-governance';
import { GroupClosing } from '@/components/community/group-closing';
import { InviteSection } from '@/components/community/invite-section';
import { Tour } from '@/components/guidance/tour';
import { setCommunityMuted, setCurrentCommunity } from '@/lib/ui/local-prefs';

const TABS: { value: string; label: string; icon: LucideIcon }[] = [
  { value: 'proposals', label: 'Proposals', icon: FileText },
  { value: 'polls', label: 'Polls', icon: BarChart3 },
  { value: 'elections', label: 'Elections', icon: Vote },
  { value: 'meetings', label: 'Meetings', icon: CalendarDays },
  { value: 'documents', label: 'Documents', icon: FolderOpen },
  { value: 'submissions', label: 'Submissions', icon: Landmark },
  { value: 'members', label: 'Members', icon: Users },
  { value: 'roles', label: 'Roles', icon: BadgeCheck },
  { value: 'rules', label: 'How we decide', icon: BookOpen },
  { value: 'settings', label: 'Settings', icon: Settings },
];

export default function CommunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const userId = session?.user?.id ?? session?.user?.email;
  const { data: community, isLoading, isError } = useCommunity(id);
  const { data: documents } = useCommunityDocuments(id);
  const { data: events } = useCommunityEvents(id);
  const [tab, setTab] = useState('proposals');
  const [electionOpen, setElectionOpen] = useState(false);
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get('tab') ?? null;
  const newParam = searchParams?.get('new') ?? null;
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabNow = useRef(tab);
  tabNow.current = tab;
  const mounted = useRef(false);
  // The global community is virtual: every account is a member and
  // nobody can join or leave it (ADR 021/040).
  const isGlobal = id === 'global';
  const isMember = !!userId && (isGlobal || !!community?.memberIds?.includes(userId));
  const method = linksDecisionRules(
    resolveCommunityRules(community?.memberCount ?? 0, community?.rules), !!community?.place,
  ).decisionMethod;
  const byConsent = method !== 'majority' && method !== 'supermajority';
  const mutedCommunities = useMutedCommunities();
  const muted = mutedCommunities.has(id);

  // Deep links (the Create sheet, notifications): ?tab=… and
  // ?new=election. Followed on every change, not only on first load: a
  // link to this same page only changes the query, so the page never
  // remounts. A link followed here scrolls the tabs into view.
  useEffect(() => {
    const next = queryTab(tabParam, newParam, TABS.map((x) => x.value));
    if (next && next !== tabNow.current) {
      setTab(next);
      if (mounted.current) tabsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }
    if (newParam === 'election') setElectionOpen(true);
    mounted.current = true;
  }, [tabParam, newParam]);

  // Members' most recent community becomes the one Home and Create use.
  useEffect(() => {
    if (isMember) setCurrentCommunity(id);
  }, [id, isMember]);

  const changeTab = (value: string) => {
    setTab(value);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', value);
    url.searchParams.delete('new');
    window.history.replaceState(null, '', url);
  };

  const invite = useMutation({
    mutationFn: async (inviteeId: string) => {
      const res = await fetch(`/api/communities/${id}/invites`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inviteeId }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Invite failed');
      return res.json();
    },
    onSuccess: () => toast({ title: 'Invite sent' }),
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  const join = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/communities/${id}/join`, { method: 'POST' });
      if (!res.ok) throw new Error('Failed to join community');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['community', id] });
      queryClient.invalidateQueries({ queryKey: ['communities'] });
      toast({ title: 'Joined community' });
    },
    onError: (err: Error) => toast({ title: 'Error', description: err.message, variant: 'destructive' }),
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 sm:px-6">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError || !community) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <EmptyState
          icon={AlertCircle}
          title="Community not found"
          description="This community doesn't exist or couldn't be loaded."
          action={<Button asChild variant="outline"><Link href="/communities">Back to communities</Link></Button>}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
      <Link href="/communities" className="-ml-1 mb-3 inline-flex items-center gap-1 rounded-lg px-1 py-1 text-sm font-medium text-muted-foreground hover:text-foreground focus-ring">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" /> All communities
      </Link>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-8">
        <div className="min-w-0 space-y-5">
          <Card className="p-4">
            <CommunityHeader
              name={community.name}
              memberCount={community.memberCount}
              isMember={isMember}
              signedIn={!!session}
              joinable={!isGlobal}
              onJoin={() => join.mutate()}
              joining={join.isPending}
            />
            {community.description && <p className="mt-3 text-sm text-muted-foreground">{community.description}</p>}
            {community.closed === 'archived' && (
              <p role="status" className="mt-3 rounded-2xl border p-3 text-sm"><strong>Archived.</strong> Members voted to archive this group. Everything stays readable; nothing new can be added.</p>
            )}
            <div className="mt-3"><PlaceStatus communityId={id} place={community.place} isMember={isMember} /></div>
            {!isGlobal && (
              <CommunityLinks
                communityId={id}
                links={community.links}
                isMember={isMember}
                readOnly={community.closed === 'archived'}
                byConsent={byConsent}
              />
            )}
            {/* Per-community mute (ADR 020): a local-only setting on this
                device; muted communities leave the activity feed. */}
            <div className="mt-3 border-t pt-3">
              <Button
                variant="outline"
                size="sm"
                shape="pill"
                aria-pressed={muted}
                onClick={() => setCommunityMuted(id, !muted)}
              >
                <BellOff aria-hidden="true" /> {muted ? 'Unmute community' : 'Mute community'}
              </Button>
            </div>
          </Card>

          {isMember && <PinnedStrip communityId={id} />}

          <div ref={tabsRef} className="scroll-mt-16" />
          <Tour id="group" />
          <Tabs value={tab} onValueChange={changeTab} className="w-full">
            <div className="sticky top-14 z-30 -mx-4 bg-background/85 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0">
              <TabsList className="w-full lg:h-auto lg:flex-wrap" data-tour="group-tabs">
                {TABS.map(({ value, label, icon: Icon }) => (
                  <TabsTrigger key={value} value={value} {...(value === 'settings' ? { 'data-tour': 'group-settings' } : {})}>{/* data-tour="group-settings" */}
                    <Icon aria-hidden="true" /> {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <div className="pt-3">
              <TabsContent value="proposals"><ProposalsSection community={community} isMember={isMember} /></TabsContent>
              <TabsContent value="polls"><PollsSection community={community} isMember={isMember} /></TabsContent>
              <TabsContent value="elections"><ElectionsSection community={community} isMember={isMember} onCreate={() => setElectionOpen(true)} /></TabsContent>
              <TabsContent value="meetings"><MeetingsSection communityId={id} isMember={isMember} events={events ?? []} /></TabsContent>
              <TabsContent value="documents"><DocumentsSection communityId={id} isMember={isMember} documents={documents ?? []} /></TabsContent>
              <TabsContent value="submissions"><SubmissionsSection communityId={id} isMember={isMember} /></TabsContent>
              <TabsContent value="members"><MembersSection members={community.members ?? community.memberIds.map((id) => ({ id, name: null, image: null }))} /></TabsContent>
              <TabsContent value="roles"><RolesSection communityId={id} isMember={isMember} memberIds={community?.memberIds ?? []} /></TabsContent>
              <TabsContent value="rules"><RulesSection community={community} /></TabsContent>
              <TabsContent value="settings">
                {isMember && !isGlobal
                  ? <>
                      {community.closed !== 'archived' && <InviteSection communityId={id} isPublic={community.visibility !== 'private'} />}
                      <GroupClosing communityId={id} isMember={isMember} canDelete={!!community.canDelete} archived={community.closed === 'archived'} />
                    </>
                  : <p className="text-sm text-muted-foreground">{isGlobal ? 'Everyone is already in Global.' : 'Group settings are for members.'}</p>}
              </TabsContent>
            </div>
          </Tabs>
        </div>

        <aside className="mt-8 hidden space-y-3 lg:mt-0 lg:block" aria-labelledby="rail-next">
          <div className="sticky top-6 space-y-3">
            <SectionHeader title={<span id="rail-next">What’s next</span>} />
            <WhatsNext events={events} polls={community.polls} />
          </div>
        </aside>
      </div>

      <CreateElectionDialog
        open={electionOpen}
        onOpenChange={setElectionOpen}
        communityId={id}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['community', id] })}
      />
    </div>
  );
}
