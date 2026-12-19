'use client';

import { useEffect, useRef, useState } from 'react';
import { CHARTER_SECTIONS, CHARTER_VERSION } from '@/lib/charter';
import { acknowledgeCharter } from '@/lib/ui/local-prefs';
import { Button } from '@/components/ui/button';

export function CharterGate({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('');
  const [page, setPage] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const last = page === CHARTER_SECTIONS.length - 1;
  const section = CHARTER_SECTIONS[page];
  useEffect(() => {
    window.scrollTo(0, 0);
    headingRef.current?.focus();
  }, [page]);
  return <section className="container mx-auto max-w-3xl space-y-5 px-4 py-10">
    <h1 className="font-display text-3xl font-bold">The demOS Charter · {CHARTER_VERSION}</h1>
    {page === 0 && <p>Read the Charter before continuing. It has {CHARTER_SECTIONS.length} sections, one per page, and the acknowledgment is on the last page. Your acknowledgment is saved only on this browser, not synced to your account. A new installation or Charter version asks again.</p>}
    <p aria-live="polite" className="text-sm text-muted-foreground">{`Section ${page + 1} of ${CHARTER_SECTIONS.length}`}</p>
    <section className="space-y-3">
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold">{section.title}</h2>
      {section.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
    </section>
    {error && <p role="alert">{error}</p>}
    <div className="flex gap-3">
      {page > 0 && <Button variant="outline" onClick={() => setPage(page - 1)}>Back</Button>}
      {!last && <Button onClick={() => setPage(page + 1)}>Next</Button>}
      {last && <Button onClick={() => {
        try { acknowledgeCharter(); onDone(); }
        catch { setError('Could not save acknowledgment on this browser. Allow local storage and try again.'); }
      }}>I have read and acknowledge the demOS Charter</Button>}
    </div>
  </section>;
}
