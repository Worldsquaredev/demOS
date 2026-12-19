'use client';

import { ReactNode } from 'react';

/**
 * A simplified Web3Modal provider component
 * This is a mock implementation to allow the application to run
 * without the actual Web3Modal functionality.
 */
export function Web3Modal({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Mock Web3Modal Provider */}
      {children}
    </>
  );
}
