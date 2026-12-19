import type { ReactNode } from 'react';

/** A question that opens in place. Native <details>: works without
 *  JavaScript, from the keyboard, and never depends on hover. */
export function Qa({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="qa">
      <summary>{q}</summary>
      <div className="qa-body">{children}</div>
    </details>
  );
}
