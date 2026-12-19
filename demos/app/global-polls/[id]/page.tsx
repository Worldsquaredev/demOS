"use client";

import { use } from "react";
import { redirect } from "next/navigation";

/** Kept as a redirect: polls live at /polls/[id]. */
export default function GlobalPollRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  redirect(`/polls/${id}`);
}
