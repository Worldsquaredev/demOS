"use client";

import { GpollBody } from "@/components/polls/gpoll-body";
export { GpollBody };

/** Pushed page — the whole screen IS the shared body so the dashboard
 *  feed tile can expand into the identical experience (bare). */
export function GpollPage({ id }: { id: string }) {
  return <GpollBody id={id} />;
}
