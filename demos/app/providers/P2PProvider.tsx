'use client';

import { P2PProvider as P2PProviderComponent } from '@/lib/context/P2PContext';

// P2PProviderComponent is SSR-safe: it skips service init when window is
// undefined and dynamically imports P2PService. Rendering it unconditionally
// keeps the context defined during SSR so consumer pages don't crash.
export function P2PProvider({ children }: { children: React.ReactNode }) {
  return (
    <P2PProviderComponent>
      {children}
    </P2PProviderComponent>
  );
}
