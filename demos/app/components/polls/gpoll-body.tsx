"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import { BarChart3, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Callout } from "@/components/ds/callout";
import { PageHeader } from "@/components/ds/page-header";
import { BallotOption, ResultBar } from "@/components/ds/ballot";
import { toast } from "@/components/ui/use-toast";

type GpollState =
  | "no-account" | "no-key-yet" | "waiting-for-members" | "ready" | "key-conflict";

interface PollView {
  id: string;
  question: string;
  options: string[];
  kind: "single" | "ranked";
  answered: boolean;
  myChoice?: number | number[];
  pending: boolean;
  changeLimited?: boolean;
  ringSize?: number;
  results?: {
    respondents: number;
    kind: "single" | "ranked";
    counts?: number[];
    points?: number[];
    firstChoice?: number[];
  };
}

/** Exact copy from docs/global-polls.md — {k} is the ring size. */
const ANON_COPY = (k: number) =>
  `Anonymous: your answer is signed as one of ${k} members, without showing which. Answers are public, so anyone can count them.`;

const SYBIL_NOTICE =
  "Public communities are open to join — results can include duplicate or fake accounts.";

const CHANGE_LIMIT_COPY =
  "You've reached the limit of 200 answers to this poll.";

/** Drag-to-rank ballot (@hello-pangea/dnd): the whole row is the drag
 *  handle and the library's keyboard sensor covers Space + arrow keys.
 *  A ranked answer must rank every option — all start listed. */
function RankedBallot({
  options, order, onChange, disabled,
}: {
  options: string[];
  order: number[];
  onChange: (next: number[]) => void;
  disabled?: boolean;
}) {
  return (
    <DragDropContext
      onDragEnd={(r) => {
        if (!r.destination || r.destination.index === r.source.index) return;
        const next = [...order];
        const [item] = next.splice(r.source.index, 1);
        next.splice(r.destination.index, 0, item);
        onChange(next);
      }}
    >
      <Droppable droppableId="ranked-ballot" isDropDisabled={disabled}>
        {(provided) => (
          <ol
            className="space-y-2"
            aria-label="Rank the options"
            ref={provided.innerRef}
            {...provided.droppableProps}
          >
            {order.map((opt, i) => (
              <Draggable key={opt} draggableId={String(opt)} index={i} isDragDisabled={disabled}>
                {(drag) => (
                  <li
                    ref={drag.innerRef}
                    {...drag.draggableProps}
                    {...drag.dragHandleProps}
                    className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 shadow-[var(--highlight),var(--shadow-xs)] focus-ring"
                    aria-label={`${options[opt]}, ranked ${i + 1} of ${order.length}`}
                  >
                    <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-ring bg-ring text-xs font-bold text-white dark:text-[hsl(231_55%_8%)]">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 font-semibold text-foreground">{options[opt]}</span>
                  </li>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
          </ol>
        )}
      </Droppable>
    </DragDropContext>
  );
}

/**
 * Global catalogue poll detail (ADR 046) — same layout and components
 * as a regular poll page (polls/[id]/page.tsx). Always open; "Change
 * answer" replaces the earlier answer up to the 200-answer limit.
 */
export function GpollBody({ id, bare }: { id: string; bare?: boolean }) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery<{ state: GpollState; poll: PollView }>({
    queryKey: ["global-poll", id],
    queryFn: async () => {
      const res = await fetch(`/api/global-polls/${id}`);
      if (res.status === 404) throw new Error("not-found");
      if (!res.ok) throw new Error("Failed to load poll");
      return res.json();
    },
    retry: (n, e) => (e as Error).message !== "not-found" && n < 2,
  });

  const [changing, setChanging] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [order, setOrder] = useState<number[] | null>(null);

  const poll = data?.poll;
  const answer = useMutation({
    mutationFn: async (choice: number | number[]) => {
      const res = await fetch(`/api/global-polls/${id}/answer`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Answer failed");
      return body;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["global-poll", id] });
      queryClient.invalidateQueries({ queryKey: ["global-polls"] });
      setChanging(false);
      toast({ title: "Answer queued", description: "Your anonymous answer is on its way through the relays." });
    },
    onError: (err: Error) =>
      toast({
        title: "Couldn't send answer",
        description: err.message === "change-limit" ? CHANGE_LIMIT_COPY : err.message,
        variant: "destructive",
      }),
  });

  if (isLoading) {
    return (
      <div className={bare ? "space-y-4" : "mx-auto max-w-3xl space-y-4 px-4 py-5 sm:px-6"}>
        {!bare && <Skeleton className="h-16 w-full rounded-2xl" />}
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (isError || !poll) {
    return (
      <div className={bare ? "text-center" : "mx-auto max-w-3xl px-4 py-16 text-center"}>
        <p className="font-display text-display-sm">Poll not found</p>
        <Button asChild variant="outline" shape="pill" className="mt-4">
          <Link href="/communities/global?tab=polls">Back to Global</Link>
        </Button>
      </div>
    );
  }

  const state = data!.state;
  const answered = poll.answered;
  const showForm = (!answered || changing) && !poll.changeLimited;
  const k = poll.ringSize;
  const startChange = () => {
    setSelected(typeof poll.myChoice === "number" ? poll.myChoice : null);
    setOrder(Array.isArray(poll.myChoice) ? [...poll.myChoice] : poll.options.map((_, i) => i));
    setChanging(true);
  };
  const submit = () => {
    if (poll.kind === "ranked") answer.mutate(order ?? poll.options.map((_, i) => i));
    else if (selected !== null) answer.mutate(selected);
  };

  return (
    <div className={bare ? "space-y-5" : "mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6 lg:py-8"}>
      {!bare && <PageHeader
        back={{ href: "/communities/global?tab=polls", label: "Global" }}
        eyebrow="Poll"
        title={poll.question}
        actions={<Badge variant="neutral">{poll.kind === "ranked" ? "Ranked choice" : "Single choice"}</Badge>}
      />}

      {state === "no-key-yet" && (
        <Callout tone="info" title="Setting up your poll key">
          demOS is still preparing your anonymous poll key. This happens once, automatically — check back shortly.
        </Callout>
      )}
      {state === "waiting-for-members" && (
        <Callout tone="info" title="Waiting for more members">
          Anonymous answers need at least one other registered poll key to hide yours among. You can answer once another member&apos;s poll key has arrived — no fake data is shown.
        </Callout>
      )}
      {state === "key-conflict" && (
        <Callout tone="warning" title="Poll key conflict">
          Two of your devices created different poll keys and this device couldn&apos;t adopt the one the network kept. Answering is paused here; another device holding the shared key can still answer.
        </Callout>
      )}
      {state === "no-account" && (
        <Callout tone="info" title="Sign-in needed">
          <Link href="/login" className="font-semibold text-link underline">Sign in</Link> to answer polls.
        </Callout>
      )}

      <Card className="space-y-5 p-4 sm:p-6">
        {showForm && (state === "ready" || state === "waiting-for-members") && (
          <div className="space-y-4">
            {answered && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">
                Changing your answer replaces the earlier one — only your latest counts.
              </p>
            )}
            {poll.kind === "ranked" ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Rank every option. First is your favourite. Drag to reorder, or focus an option and use Space and the arrow keys.
                </p>
                <RankedBallot
                  options={poll.options}
                  order={order ?? poll.options.map((_, i) => i)}
                  onChange={setOrder}
                  disabled={answer.isPending || state !== "ready"}
                />
              </>
            ) : (
              <fieldset className="space-y-2" disabled={answer.isPending || state !== "ready"}>
                <legend className="mb-2 text-sm text-muted-foreground">Choose one answer.</legend>
                {poll.options.map((text, i) => (
                  <BallotOption
                    key={i}
                    label={text}
                    mode="single"
                    selected={selected === i}
                    onSelect={() => setSelected(i)}
                  />
                ))}
              </fieldset>
            )}
            {k !== undefined && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                {ANON_COPY(k)}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                shape="pill"
                disabled={
                  answer.isPending || state !== "ready" ||
                  (poll.kind === "ranked" ? false : selected === null)
                }
                onClick={submit}
              >
                {answer.isPending ? "Signing…" : answered ? "Change answer" : "Answer anonymously"}
              </Button>
              {answered && (
                <Button variant="outline" shape="pill" onClick={() => setChanging(false)}>
                  Keep my answer
                </Button>
              )}
            </div>
          </div>
        )}

        {!showForm && poll.results && (
          <div className="space-y-4" aria-live="polite">
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              {poll.results.respondents} {poll.results.respondents === 1 ? "person has" : "people have"} answered
              {poll.pending && <Badge variant="neutral">Sending…</Badge>}
            </p>
            {poll.kind === "ranked" ? (
              <div className="space-y-3.5">
                {poll.options.map((text, i) => {
                  const pts = poll.results!.points?.[i] ?? 0;
                  const totalPts = (poll.results!.points ?? []).reduce((a, b) => a + b, 0);
                  const first = poll.results!.firstChoice?.[i] ?? 0;
                  const firstPct = poll.results!.respondents > 0
                    ? Math.round((first / poll.results!.respondents) * 100) : 0;
                  return (
                    <ResultBar
                      key={i}
                      label={text}
                      count={pts}
                      total={totalPts}
                      mine={Array.isArray(poll.myChoice) && poll.myChoice[0] === i}
                      note={`ranked first by ${firstPct}%`}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3.5">
                {poll.options.map((text, i) => (
                  <ResultBar
                    key={i}
                    label={text}
                    count={poll.results!.counts?.[i] ?? 0}
                    total={poll.results!.respondents}
                    mine={poll.myChoice === i}
                  />
                ))}
              </div>
            )}
            <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
              {SYBIL_NOTICE}
            </p>
            {k !== undefined && (
              <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground">
                {ANON_COPY(k)}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              {poll.changeLimited ? (
                <span className="text-sm text-muted-foreground">{CHANGE_LIMIT_COPY}</span>
              ) : (
                <>
                  <Button variant="outline" size="sm" shape="pill" onClick={startChange}>
                    <RefreshCw aria-hidden="true" /> Change answer
                  </Button>
                  <span className="text-sm text-muted-foreground">Always open — you can change your answer at any time.</span>
                </>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
