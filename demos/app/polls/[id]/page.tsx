"use client";

import { use } from "react";
import { GpollPage } from "@/components/polls/gpoll-page";
import { PollVoteBody } from "@/components/polls/poll-vote-body";
import { gpollById } from "../../../lib/core/gpolls";

export default function PollDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // ADR 046 catalogue polls share this route — same URL shape as any poll.
  if (gpollById(id)) return <GpollPage id={id} />;
  // PollVoteBody is the whole screen body: PageHeader, disclosures,
  // ballot and results. The dashboard feed tile expands into the same
  // component with bare — no duplicated ballot or cast logic.
  return <PollVoteBody id={id} />;
}
