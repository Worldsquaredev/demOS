"use client";

import { ReactNode } from "react";

// Pass-through: the real SessionProvider lives in app/providers.tsx, seeded
// with the server session from the root layout. A second nested
// SessionProvider here served a stale 'unauthenticated' context to
// useSession() consumers even when a valid session cookie existed.
export function AuthProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}