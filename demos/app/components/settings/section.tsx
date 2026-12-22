'use client';

import { createContext, useContext } from 'react';

/** Settings layout (owner, 2026-12-21): groups in one agreed order, the
 *  same as the phone. A Section on its own is a panel; inside a
 *  SettingsGroup it becomes a subsection of that panel. */
const InGroup = createContext(false);

export function SettingsGroup({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="surface space-y-5 p-5">
      <h2 id={id} className="font-display text-xl font-bold">{title}</h2>
      <InGroup.Provider value={true}>
        <div className="space-y-5 divide-y [&>*:not(:first-child)]:pt-5">{children}</div>
      </InGroup.Provider>
    </section>
  );
}

export function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  const nested = useContext(InGroup);
  const Heading = nested ? 'h3' : 'h2';
  return (
    <section aria-labelledby={id} className={nested ? 'space-y-4' : 'surface space-y-4 p-5'}>
      <div>
        <Heading id={id} className={nested ? 'font-display text-base font-bold' : 'font-display text-lg font-bold'}>{title}</Heading>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
