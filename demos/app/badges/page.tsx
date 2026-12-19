"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Award, CheckCircle2, Lock } from "lucide-react";

type ApiBadge = {
  id: string;
  name: string;
  description: string;
  icon: string;
  rarity: string;
  category: string;
  xpReward: number;
  progress: { current: number; required: number; percentage: number };
  unlocked: boolean;
  unlockedAt?: string | null;
  hidden?: boolean;
};

export default function BadgesPage() {
  const { status } = useSession();
  const [badges, setBadges] = useState<ApiBadge[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("all");

  useEffect(() => {
    if (status !== "authenticated") {
      setIsLoading(status === "loading");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/badges");
        if (!res.ok) throw new Error("Could not load badges");
        const data = await res.json();
        if (!cancelled) setBadges(data.badges ?? []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load badges");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status]);

  const categories = useMemo(
    () => Array.from(new Set(badges.map((b) => b.category).filter(Boolean))),
    [badges]
  );

  const filteredBadges = badges.filter((badge) => {
    if (activeTab === "all") return true;
    if (activeTab === "earned") return badge.unlocked;
    if (activeTab === "unearned") return !badge.unlocked;
    return badge.category === activeTab;
  });

  if (status === "unauthenticated") {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-12 text-center">
        <Award className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <h1 className="text-3xl font-bold mb-2">Achievement Badges</h1>
        <p className="text-muted-foreground mb-6">
          Sign in to see the badges you have earned and your progress toward new ones.
        </p>
        <Button asChild>
          <Link href="/login?callbackUrl=/badges">Sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-7xl px-4 py-12">
      <div className="text-center mb-12">
        <h1 className="text-3xl font-bold mb-4">Achievement Badges</h1>
        <p className="text-xl text-muted-foreground max-w-3xl mx-auto">
          Badges you earn by taking part in your communities
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="mb-8">
        <div className="flex justify-center mb-8">
          <TabsList className="flex flex-wrap gap-1 h-auto">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="earned">Earned</TabsTrigger>
            <TabsTrigger value="unearned">In progress</TabsTrigger>
            {categories.map((c) => (
              <TabsTrigger key={c} value={c} className="capitalize">
                {c}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value={activeTab}>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="text-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
                <p className="text-muted-foreground">Loading badges...</p>
              </div>
            </div>
          ) : error ? (
            <div className="text-center py-12 bg-muted/50 rounded-lg">
              <h3 className="text-xl font-medium mb-2">Could not load badges</h3>
              <p className="text-muted-foreground">{error}</p>
            </div>
          ) : filteredBadges.length === 0 ? (
            <div className="text-center py-12 bg-muted/50 rounded-lg">
              <Award className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-xl font-medium mb-2">No badges yet</h3>
              <p className="text-muted-foreground">
                {activeTab === "earned"
                  ? "Take part in proposals, polls, and elections to earn your first badge."
                  : "No badges match the selected filter."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
              {filteredBadges.map((badge) => (
                <Card key={badge.id} className={`h-full ${badge.unlocked ? "border-primary/20" : ""}`}>
                  <CardHeader className="pb-2 text-center">
                    <div className="mx-auto mb-2 flex items-center justify-center w-16 h-16 rounded-full bg-primary/10">
                      {badge.unlocked ? (
                        <Award className="h-8 w-8 text-primary" />
                      ) : (
                        <Lock className="h-8 w-8 text-muted-foreground" />
                      )}
                    </div>
                    <CardTitle className="text-lg">{badge.name}</CardTitle>
                    <CardDescription>{badge.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-center">
                    {badge.unlocked ? (
                      <div className="flex items-center justify-center text-sm text-muted-foreground">
                        <CheckCircle2 className="h-4 w-4 mr-1 text-green-500" />
                        {badge.unlockedAt
                          ? `Earned on ${new Date(badge.unlockedAt).toLocaleDateString()}`
                          : "Earned"}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex justify-between text-sm">
                          <span>Progress</span>
                          <span className="text-primary">
                            {badge.progress.current} / {badge.progress.required}
                          </span>
                        </div>
                        <Progress value={badge.progress.percentage} />
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
