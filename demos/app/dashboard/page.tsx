"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogIn, Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHeader } from "@/components/ds/section-header";
import { IconChip } from "@/components/ds/icon-chip";
import { GuideHint } from "@/components/guidance/guide-hint";
import { Tour } from "@/components/guidance/tour";
import { ActivityList } from "@/components/activity/activity-list";
import { CommunityHeader } from "@/components/community/community-header";
import { CommunitySwitcher } from "@/components/community/community-switcher";
import { Spotlight } from "@/components/community/spotlight";
import { WhatsNext } from "@/components/community/whats-next";
import { PollsFeed } from "@/components/community/global-polls";
import { UpdateBanner } from "@/components/update-banner";
import { WhatsNewPill } from "@/components/whats-new-pill";
import { NameNotice } from "@/components/name-notice";
import { useCommunity, useCommunityEvents } from "@/components/community/use-community";
import { useActivity, useCommunities } from "@/components/shell/use-workspace-data";
import { getCurrentCommunity, setCurrentCommunity } from "@/lib/ui/local-prefs";

function NoCommunityYet() {
  return (
    <div className="space-y-4">
      <Card className="p-6 text-center sm:p-8">
        <IconChip icon={Users} tone="violet" size="lg" className="mx-auto" />
        <h2 className="mt-4 font-display text-xl font-bold">Join or start a community</h2>
        <p className="mx-auto mt-2 max-w-md text-muted-foreground">
          A community is your group: its proposals, polls, meetings, and decisions live there.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button asChild shape="pill">
            <Link href="/communities"><Search aria-hidden="true" /> Browse communities</Link>
          </Button>
          <Button asChild shape="pill" variant="outline">
            <Link href="/communities?new=1"><Plus aria-hidden="true" /> Create a community</Link>
          </Button>
        </div>
      </Card>
      <GuideHint id="home-start" title="Start with your group">
        Find your club, class, co-op, or neighborhood under Communities, or create it.
      </GuideHint>
    </div>
  );
}

export default function Dashboard() {
  const { data: session, status } = useSession();
  const queryClient = useQueryClient();
  const { mine, isLoading: loadingCommunities, userKey } = useCommunities();
  const { data: activity } = useActivity();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const mineKey = mine.map((c) => c.id).join(",");

  useEffect(() => {
    if (!mine.length) return;
    const saved = getCurrentCommunity();
    setCurrentId((prev) =>
      prev && mine.some((c) => c.id === prev) ? prev : mine.find((c) => c.id === saved)?.id ?? mine[0].id
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mineKey]);

  useEffect(() => {
    // Keep the saved "current community" in sync with what Home actually
    // shows — Create shortcuts read the pref, and users who never open the
    // switcher otherwise end up with no communityId on the create forms.
    if (currentId) setCurrentCommunity(currentId);
  }, [currentId]);

  const { data: community } = useCommunity(currentId);
  const { data: events } = useCommunityEvents(currentId);
  const isMember = useMemo(() => !!userKey && !!community?.memberIds?.includes(userKey), [community, userKey]);

  const join = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/communities/${currentId}/join`, { method: "POST" });
      if (!res.ok) throw new Error("Failed to join community");
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["community", currentId] }),
  });

  const choose = (id: string) => {
    setCurrentId(id);
    setCurrentCommunity(id);
    setSwitcherOpen(false);
  };

  if (status === "loading") {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (status === "unauthenticated") {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-display-md">Your home in demOS</h1>
        <p className="mt-3 text-muted-foreground">Sign in to see your dashboard.</p>
        <Button asChild shape="pill" className="mt-6">
          <Link href="/login"><LogIn aria-hidden="true" /> Sign in</Link>
        </Button>
      </div>
    );
  }

  const firstName = (session?.user?.name ?? "").replace(/\(.*?\)/g, "").trim().split(/\s+/)[0];
  const items = activity?.items ?? [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
      <Tour id="home" enabled={status === "authenticated"} />
      <h1 className="sr-only">Home</h1>
      <UpdateBanner />
      <WhatsNewPill />
      <NameNotice />
      <p className="mb-3 text-sm font-medium text-muted-foreground">
        {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
      </p>



      {!loadingCommunities && mine.length === 0 ? (
        <NoCommunityYet />
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
          <div className="space-y-5">
            <Card className="p-4">
              {community ? (
                <CommunityHeader
                  as="h2"
                  name={community.name}
                  memberCount={community.memberCount}
                  isMember={isMember}
                  signedIn
                  onJoin={() => join.mutate()}
                  joining={join.isPending}
                  onSwitch={() => setSwitcherOpen(true)}
                />
              ) : (
                <Skeleton className="h-14 w-full rounded-xl" />
              )}
            </Card>

            {community &&
              (community.proposals.length ? (
                <Spotlight community={community} />
              ) : (
                <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  No proposals yet. <Link href={`/proposals/new?communityId=${community.id}`} className="font-semibold text-link underline">Share the first one</Link>.
                </p>
              ))}

            <section aria-labelledby="next-title" className="space-y-3">
              <SectionHeader title={<span id="next-title">What’s next</span>} href={currentId ? `/communities/${currentId}?tab=meetings` : undefined} />
              <WhatsNext events={events} polls={community?.polls} />
            </section>

            <PollsFeed
              mineIds={new Set(mine.map((c) => c.id))}
              communityNames={new Map(mine.map((c) => [c.id, c.name]))}
            />
          </div>

          <aside className="mt-8 space-y-3 lg:mt-0" aria-labelledby="recent-title">
            <SectionHeader title={<span id="recent-title">Recent activity</span>} href="/activity" />
            {items.length ? (
              <ActivityList items={items} limit={5} />
            ) : (
              <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                When someone seconds your proposal, comments on it, or opens a vote, it shows up here.
              </p>
            )}
          </aside>
        </div>
      )}

      {/* The polls feed is everyone's — also for members of no community yet. */}
      {mine.length === 0 && !loadingCommunities && (
        <PollsFeed mineIds={new Set()} communityNames={new Map()} />
      )}

      <CommunitySwitcher
        open={switcherOpen}
        onOpenChange={setSwitcherOpen}
        communities={mine}
        currentId={currentId}
        onChoose={choose}
      />
    </div>
  );
}
