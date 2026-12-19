"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { FileText, HelpCircle, LogIn, LogOut, Settings, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/ds/avatars";
import { ListRow } from "@/components/ds/list-row";
import { SectionHeader } from "@/components/ds/section-header";
import { ActivityList } from "@/components/activity/activity-list";
import { useActivity, useCommunities } from "@/components/shell/use-workspace-data";

// Real data only: the earlier points, streaks, badges, sample activity and
// simulated privacy toggles were fabricated and have been removed.
export default function ProfilePage() {
  const { data: session, status } = useSession();
  const { mine } = useCommunities();
  const { data: activity } = useActivity();
  const { data: proposals } = useQuery<Array<{ id: string }>>({
    queryKey: ["proposals"],
    queryFn: async () => {
      const res = await fetch("/api/proposals");
      if (!res.ok) return [];
      return res.json();
    },
    enabled: status === "authenticated",
  });
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const { data: me } = useQuery<{ bio: string | null }>({
    queryKey: ["me"],
    queryFn: async () => {
      const res = await fetch("/api/users/me");
      if (!res.ok) return { bio: null };
      return res.json();
    },
    enabled: status === "authenticated",
  });
  const [bio, setBio] = useState<string | null>(null);
  const [bioState, setBioState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  if (status === "loading") return <div className="mx-auto max-w-3xl px-4 py-10 text-muted-foreground">Loading your profile…</div>;
  if (status === "unauthenticated") {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-display-md">Your profile</h1>
        <p className="mt-3 text-muted-foreground">Sign in to see and edit your profile.</p>
        <Button asChild shape="pill" className="mt-6"><Link href="/login"><LogIn aria-hidden="true" /> Sign in</Link></Button>
      </div>
    );
  }

  const user = session?.user;
  const displayName = user?.name || "Member";

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    if (!next) return;
    setSaving(true);
    setNameError(null);
    try {
      const res = await fetch("/api/users/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: next }) });
      if (!res.ok) throw new Error("Failed");
      const body = await res.json().catch(() => ({}));
      if (body?.collision) {
        setNameError("Someone in your communities already uses this nickname. You can still use it; people will see a short ID tag to tell you apart.");
        setSaving(false);
        return;
      }
      window.location.reload();
    } catch {
      setNameError("Couldn’t save your name. Please try again.");
      setSaving(false);
    }
  };

  const bioValue = bio ?? me?.bio ?? "";
  const saveBio = async (e: React.FormEvent) => {
    e.preventDefault();
    setBioState("saving");
    try {
      const res = await fetch("/api/users/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bio: bioValue.trim() }) });
      if (!res.ok) throw new Error("Failed");
      setBioState("saved");
    } catch {
      setBioState("error");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-5 sm:px-6 lg:py-8">
      <h1 className="sr-only">Your profile</h1>
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <UserAvatar name={displayName} size="lg" className="h-16 w-16 text-xl" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl font-bold [overflow-wrap:anywhere]">{displayName}</p>
          <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{user?.id}</p>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3" aria-labelledby="name-title">
          <SectionHeader title={<span id="name-title">Display name</span>} description="How other members see you." />
          <form onSubmit={saveName} className="surface space-y-3 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="display-name">Name</Label>
              <Input id="display-name" defaultValue={user?.name ?? ""} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            {nameError && <p role="alert" className="text-sm text-destructive">{nameError}</p>}
            <Button type="submit" disabled={saving || !name.trim()}>{saving ? "Saving…" : "Save name"}</Button>
          </form>
          <SectionHeader title={<span id="bio-title">Bio</span>} description="A few words about you, shown with your name. Public, like your name." />
          <form onSubmit={saveBio} className="surface space-y-3 p-4" aria-labelledby="bio-title">
            <div className="space-y-1.5">
              <Label htmlFor="bio">Bio</Label>
              <Textarea id="bio" value={bioValue} maxLength={500} rows={3}
                onChange={(e) => { setBio(e.target.value); setBioState("idle"); }} />
              <p className="text-xs text-muted-foreground">{bioValue.length}/500</p>
            </div>
            {bioState === "error" && <p role="alert" className="text-sm text-destructive">Couldn’t save your bio. Please try again.</p>}
            {bioState === "saved" && <p role="status" className="text-sm text-muted-foreground">Bio saved.</p>}
            <Button type="submit" disabled={bioState === "saving"}>{bioState === "saving" ? "Saving…" : "Save bio"}</Button>
          </form>
        </section>

        <section className="space-y-3" aria-labelledby="mine-title">
          <SectionHeader title={<span id="mine-title">Your communities</span>} href="/communities" linkLabel="Browse" />
          {mine.length ? (
            <ul className="space-y-2">
              {mine.slice(0, 5).map((c) => (
                <li key={c.id}>
                  <ListRow href={`/communities/${c.id}`} icon={Users} tone="coral" title={c.name} meta={`${(c.memberIds ?? []).length} members`} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">You haven’t joined a community yet.</p>
          )}
          <ListRow href="/proposals" icon={FileText} tone="teal" title="Your proposals" meta={`${proposals?.length ?? 0} written or shared with you`} />
        </section>
      </div>

      <section className="space-y-3" aria-labelledby="act-title">
        <SectionHeader title={<span id="act-title">Recent activity</span>} href="/activity" />
        {activity?.items?.length ? (
          <ActivityList items={activity.items} limit={5} />
        ) : (
          <p className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Nothing yet.</p>
        )}
      </section>

      <div className="flex flex-wrap gap-2 border-t pt-5">
        <Button asChild variant="outline" shape="pill"><Link href="/settings"><Settings aria-hidden="true" /> Settings</Link></Button>
        <Button asChild variant="outline" shape="pill"><Link href="/help"><HelpCircle aria-hidden="true" /> Help & tips</Link></Button>
        <Button variant="ghost" shape="pill" onClick={() => signOut({ callbackUrl: "/" })}><LogOut aria-hidden="true" /> Sign out</Button>
      </div>
    </div>
  );
}
