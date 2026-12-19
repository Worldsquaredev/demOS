'use client';

/**
 * ClientSideOnly Component
 * 
 * This component ensures that its children are only rendered on the client side,
 * which helps prevent server-side rendering issues with components that use
 * browser-specific APIs.
 */

import React, { useState, useEffect } from 'react';

interface ClientSideOnlyProps {
  children: () => React.ReactNode;
}

/**
 * ClientSideOnly Component
 * Renders children only on the client side
 */
export function ClientSideOnly({ children }: ClientSideOnlyProps) {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) {
    return null;
  }

  return <>{children()}</>;
}
