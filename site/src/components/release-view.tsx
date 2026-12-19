import type { Block, Entry, Inline } from '../lib/changelog';

/** Shared pieces for showing one release: the hero panel and the history
 *  page render the same record (CHANGELOG.md) through these. */

export function InlineText({ parts }: { parts: Inline[] }) {
  return <>{parts.map((p, i) => (typeof p === 'string' ? <span key={i}>{p}</span> : <strong key={i}>{p.bold}</strong>))}</>;
}

export function ReleaseBlocks({ blocks, level = 3 }: { blocks: Block[]; level?: 3 | 4 }) {
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === 'heading' ? <H key={i}>{b.text}</H>
          : b.kind === 'list' ? (
            <ul key={i}>{b.items.map((item, j) => <li key={j}><InlineText parts={item} /></li>)}</ul>
          ) : <p key={i}><InlineText parts={b.text} /></p>)}
    </>
  );
}

export function ReleaseNotices({ entry, level = 3 }: { entry: Entry; level?: 3 | 4 }) {
  const H = level === 3 ? 'h3' : 'h4';
  return (
    <>
      {entry.notices.map((n) => (
        <div key={n.title} className="release-notice">
          <H>{n.title}</H>
          <p><InlineText parts={n.text} /></p>
        </div>
      ))}
    </>
  );
}

/** The link to this version's public record, worded for what it really is. */
export function ReleaseRecord({ entry, sourcePublic }: { entry: Entry; sourcePublic: boolean }) {
  if (!entry.record) return null;
  const complete = sourcePublic && !entry.record.includes('/demOS-releases/');
  return (
    <p className="release-record">
      <a href={entry.record}>
        {complete ? 'View the complete technical record →' : 'View this release’s files and checksums on GitHub →'}
      </a>
    </p>
  );
}
