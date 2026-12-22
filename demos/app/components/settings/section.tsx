'use client';

import { createContext, useContext, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/** Settings layout (owner, 2026-12-21): groups in one agreed order, the
 *  same as the phone, each panel collapsed to its title bar until opened.
 *  A Section on its own is a panel; inside a SettingsGroup it becomes an
 *  always-open subsection of that panel. */
const InGroup = createContext(false);
/** The Settings page turns this on; elsewhere (for example /source) a
 *  section shows open as a plain panel. */
const Collapsing = createContext(false);
export function CollapsedByDefault({ children }: { children: React.ReactNode }) {
  return <Collapsing.Provider value={true}>{children}</Collapsing.Provider>;
}

function Panel({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  const collapsing = useContext(Collapsing);
  const [open, setOpen] = useState(false);
  if (!collapsing) {
    return (
      <section aria-labelledby={id} className="surface space-y-4 p-5">
        <div>
          <h2 id={id} className="font-display text-lg font-bold">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {children}
      </section>
    );
  }
  return (
    <section aria-labelledby={id} className="surface p-0">
      <h2 className="font-display text-xl font-bold">
        <button type="button" id={id} aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen((o) => !o)}
          className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-5 py-3 text-left focus-ring">
          {title}
          <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-2 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {open && (
        <div id={`${id}-body`} className="space-y-5 px-5 pb-5">
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
          {children}
        </div>
      )}
    </section>
  );
}

export function SettingsGroup({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <Panel id={id} title={title}>
      <InGroup.Provider value={true}>
        <div className="space-y-5 divide-y [&>*:not(:first-child)]:pt-5">{children}</div>
      </InGroup.Provider>
    </Panel>
  );
}

export function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  const nested = useContext(InGroup);
  if (!nested) return <Panel id={id} title={title} description={description}>{children}</Panel>;
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div>
        <h3 id={id} className="font-display text-base font-bold">{title}</h3>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
