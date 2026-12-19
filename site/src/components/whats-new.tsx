'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Entry } from '../lib/changelog';
import { InlineText, ReleaseBlocks, ReleaseNotices, ReleaseRecord } from './release-view';

/**
 * Hero entry point: "What's new in x.y.z" opens the latest published
 * release in place (same dialog conventions as the Charter). The short
 * version comes first; "Explore everything that's changed" swaps the
 * highlights for the full announcement in the same panel.
 */
export function WhatsNewLink({ entry, sourcePublic }: { entry: Entry; sourcePublic: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false);
  const close = () => ref.current?.close();
  const hasFull = entry.blocks.length > 0;
  return (
    <>
      <button type="button" className="link-button" onClick={() => { setFull(false); ref.current?.showModal(); }}>
        What’s new in {entry.version}
      </button>
      <dialog
        ref={ref}
        className="charter-dialog"
        aria-labelledby="whats-new-title"
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      >
        <div className="charter-head">
          <div>
            <p className="kicker">What’s new · {entry.version}</p>
            <h2 id="whats-new-title">{entry.headline}</h2>
            <p className="muted">{entry.dateLabel}</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={close}>Close</button>
        </div>
        <div className="charter-body release-body">
          <p className="release-summary"><InlineText parts={entry.summary} /></p>
          {full ? (
            <>
              <ReleaseBlocks blocks={entry.blocks} />
              {entry.provenance && <p className="muted release-provenance">{entry.provenance}</p>}
              <ReleaseRecord entry={entry} sourcePublic={sourcePublic} />
            </>
          ) : (
            <>
              {entry.highlights.length > 0 && (
                <ul>{entry.highlights.map((h, i) => <li key={i}><InlineText parts={h} /></li>)}</ul>
              )}
              {entry.also.length > 0 && <p><InlineText parts={entry.also} /></p>}
              <ReleaseNotices entry={entry} />
            </>
          )}
          <div className="release-actions">
            {hasFull && !full && (
              <button type="button" className="btn btn-outline" onClick={() => setFull(true)}>
                Explore everything that’s changed ↓
              </button>
            )}
            <Link href="/changelog/" className="btn btn-charter" onClick={close}>Previous releases →</Link>
          </div>
        </div>
      </dialog>
    </>
  );
}

/**
 * /changelog history. The latest published release is open; older ones show
 * version, date, headline and summary with their details collapsed. A
 * version in the address (#0.1.5) opens that release before scrolling to
 * it, on first load and whenever the hash changes, so links from the apps
 * and Back/Forward land on readable text. Without JavaScript every release
 * is still on the page and each "details" opens natively.
 */
export function ChangelogHistory({ entries, sourcePublic }: { entries: Entry[]; sourcePublic: boolean }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const apply = () => {
      const v = decodeURIComponent(window.location.hash.slice(1));
      if (!entries.some((e) => e.version === v)) return;
      setOpen((o) => ({ ...o, [v]: true }));
      // After the panel has opened, so the target's position is final.
      requestAnimationFrame(() => document.getElementById(v)?.scrollIntoView({ block: 'start' }));
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, [entries]);

  return (
    <>
      {entries.map((e, i) => {
        const hasDetails = e.blocks.length > 0 || !!e.provenance || !!e.record || e.notices.length > 0;
        const isOpen = open[e.version] ?? i === 0;
        return (
          <section key={e.version} id={e.version} className="section changelog-entry" aria-labelledby={`v-${e.version}`}>
            <h2 id={`v-${e.version}`}>
              <a href={`#${e.version}`} className="changelog-anchor" title="Link to this release">{e.version}</a>
              <span className="muted changelog-note"> · {e.dateLabel}</span>
              {e.headline && <span className="changelog-headline"> · {e.headline}</span>}
            </h2>
            <p className="release-summary">
              <InlineText parts={e.summary} />
              {e.also.length > 0 && <> <InlineText parts={e.also} /></>}
            </p>
            {hasDetails && (
              <details
                className="release-details"
                open={isOpen}
                onToggle={(ev) => {
                  const now = (ev.currentTarget as HTMLDetailsElement).open;
                  setOpen((o) => (o[e.version] === now ? o : { ...o, [e.version]: now }));
                }}
              >
                <summary>{i === 0 ? 'Everything in this release' : `Everything in ${e.version}`}</summary>
                {e.blocks.length > 0 ? <ReleaseBlocks blocks={e.blocks} /> : <ReleaseNotices entry={e} />}
                {e.provenance && <p className="muted release-provenance">{e.provenance}</p>}
                <ReleaseRecord entry={e} sourcePublic={sourcePublic} />
              </details>
            )}
          </section>
        );
      })}
    </>
  );
}
