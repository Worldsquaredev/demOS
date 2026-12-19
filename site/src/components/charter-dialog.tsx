'use client';

import { DownloadButton } from './download-button';
import { useRef } from 'react';
import { CHARTER_SECTIONS, CHARTER_VERSION } from '../../../demos/app/lib/charter';

/** "Read the demOS Charter" button that opens the full Charter in place,
 *  with a Download Beta button at its end. */
export function CharterButton({ className = 'btn btn-charter' }: { className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => ref.current?.close();
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.showModal()}>
        Read the demOS Charter
      </button>
      <dialog
        ref={ref}
        className="charter-dialog"
        aria-labelledby="charter-dialog-title"
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      >
        <div className="charter-head">
          <div>
            <h2 id="charter-dialog-title">The demOS Charter</h2>
            <p className="muted">Version {CHARTER_VERSION}</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={close}>Close</button>
        </div>
        <div className="charter-body">
          {CHARTER_SECTIONS.map((section) => (
            <section key={section.title}>
              <h3>{section.title}</h3>
              {section.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
            </section>
          ))}
          <div className="charter-end">
            <DownloadButton onClick={close} />
          </div>
        </div>
      </dialog>
    </>
  );
}
