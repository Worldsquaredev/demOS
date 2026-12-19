'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Printer, QrCode, RotateCcw, Share2 } from './icons';
import {
  exampleShareText, faqShareText, insertExample, introduceContent, type MessageKey,
} from '../lib/introduce-content';
import { SITE_URL } from '../lib/site-facts';
import type { Wording } from '../lib/publication';

/**
 * "Introduce demOS to your group": a panel opened in place (same dialog
 * conventions as the Charter). It collects nothing and sends nothing:
 * text is copied to the clipboard or handed to the device's own share
 * sheet, the QR code is drawn in the browser, and every edit is forgotten
 * when the panel closes.
 */

export const INTRO_PDF = '/demOS-introduction.pdf';

function useShareTools() {
  const [status, setStatus] = useState('');
  const [manual, setManual] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => { setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function'); }, []);
  const copy = async (text: string, what: string) => {
    setManual(null);
    try {
      if (!navigator.clipboard) throw new Error('no-clipboard');
      await navigator.clipboard.writeText(text);
      setStatus(`${what} copied.`);
    } catch {
      // Insecure origin or permission refused: offer the text to select by hand.
      setManual(text);
      setStatus(`Copying isn’t available here. Select the text below and copy it.`);
    }
  };
  const share = async (text: string, title = 'demOS') => {
    setManual(null);
    try {
      await navigator.share({ title, text });
      setStatus('Shared.');
    } catch (e) {
      // Closing the share sheet is not an error.
      if ((e as { name?: string })?.name === 'AbortError') setStatus('');
      else { setManual(text); setStatus('Sharing isn’t available here. Select the text below and copy it.'); }
    }
  };
  const reset = () => { setStatus(''); setManual(null); };
  return { status, manual, canShare, copy, share, reset, setStatus };
}

export function IntroduceButton({ wording }: { wording: Pick<Wording, 'sourcePublic' | 'teamOnlyTesting'> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const content = useMemo(() => introduceContent(wording), [wording]);
  const originals = useMemo(
    () => Object.fromEntries(content.messages.map((m) => [m.key, m.text])) as Record<MessageKey, string>,
    [content],
  );
  const [variant, setVariant] = useState<MessageKey>('conversational');
  const [texts, setTexts] = useState<Record<MessageKey, string>>(originals);
  const [examples, setExamples] = useState<Record<string, string>>(
    () => Object.fromEntries(content.examples.map((e) => [e.key, e.text])),
  );
  const [qr, setQr] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const tools = useShareTools();
  const message = content.messages.find((m) => m.key === variant)!;

  const open = () => ref.current?.showModal();
  const close = () => ref.current?.close();
  // Closing forgets every edit: nothing is stored.
  const onClose = () => {
    setTexts(originals);
    setExamples(Object.fromEntries(content.examples.map((e) => [e.key, e.text])));
    setVariant('conversational');
    setShowQr(false);
    tools.reset();
  };

  const toggleQr = async () => {
    if (!qr) {
      try {
        setQr(await QRCode.toDataURL(SITE_URL, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }));
      } catch {
        tools.setStatus('The QR code could not be drawn. Use the address instead.');
        return;
      }
    }
    setShowQr((s) => !s);
  };

  const addExample = (key: string) => {
    const r = insertExample(texts[variant], examples[key], message.closing);
    if (r.added) {
      setTexts((t) => ({ ...t, [variant]: r.text }));
      tools.setStatus(`Example added to the ${message.label.toLowerCase()} introduction.`);
    } else tools.setStatus('That example is already in the introduction.');
  };

  return (
    <>
      <button type="button" className="night-link link-button" onClick={open}>
        Introduce demOS to your group →
      </button>
      <dialog
        ref={ref}
        className="charter-dialog"
        aria-labelledby="introduce-title"
        onClose={onClose}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      >
        <div className="charter-head">
          <div>
            <h2 id="introduce-title">Introduce demOS to your group</h2>
            <p className="muted">Here are a few ways to start the conversation.</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={close}>Close</button>
        </div>
        <div className="charter-body intro-body">
          <p className="intro-status" role="status" aria-live="polite">{tools.status}</p>
          {tools.manual !== null && (
            <textarea className="report-textarea intro-manual" readOnly rows={4} value={tools.manual} aria-label="Text to copy" onFocus={(e) => e.currentTarget.select()} />
          )}

          <section aria-labelledby="intro-share">
            <h3 id="intro-share">Share demOS</h3>
            <div className="chip-row">
              {tools.canShare && (
                <button type="button" className="btn btn-brand" onClick={() => void tools.share(SITE_URL)}><Share2 size={16} /> Share</button>
              )}
              <button type="button" className="btn btn-outline" onClick={() => void tools.copy(SITE_URL, 'Link')}><Copy size={16} /> Copy link</button>
              <button type="button" className="btn btn-outline" aria-expanded={showQr} onClick={() => void toggleQr()}><QrCode size={16} /> {showQr ? 'Hide QR code' : 'Show QR code'}</button>
            </div>
            {showQr && qr && (
              <div className="intro-qr">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt={`QR code for ${SITE_URL}`} width={220} height={220} />
                <p className="muted">Scan to open <a href={SITE_URL}>{SITE_URL}</a></p>
                <a className="btn btn-outline" href={qr} download="demOS-qr-code.png"><Download size={16} /> Download QR code</a>
              </div>
            )}
          </section>

          <section aria-labelledby="intro-message">
            <h3 id="intro-message">Introduce demOS</h3>
            <div role="radiogroup" aria-label="Message style" className="chip-row">
              {content.messages.map((m) => (
                <button
                  key={m.key} type="button" role="radio" aria-checked={variant === m.key}
                  className={`chip chip-btn${variant === m.key ? ' chip-checked' : ''}`}
                  onClick={() => setVariant(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <textarea
              className="report-textarea intro-text" rows={9} aria-label={`${message.label} introduction, editable`}
              value={texts[variant]}
              onChange={(e) => setTexts((t) => ({ ...t, [variant]: e.target.value }))}
            />
            <div className="chip-row">
              <button type="button" className="btn btn-brand" onClick={() => void tools.copy(texts[variant], 'Message')}><Copy size={16} /> Copy message</button>
              {tools.canShare && (
                <button type="button" className="btn btn-outline" onClick={() => void tools.share(texts[variant])}><Share2 size={16} /> Share</button>
              )}
              <button
                type="button" className="btn btn-ghost" disabled={texts[variant] === originals[variant]}
                onClick={() => { setTexts((t) => ({ ...t, [variant]: originals[variant] })); tools.setStatus('Original message restored.'); }}
              >
                <RotateCcw size={16} /> Restore original
              </button>
            </div>
          </section>

          <details className="qa intro-resource">
            <summary>Share an example</summary>
            <p className="muted">Each example can be edited, added to your introduction above, or shared by itself.</p>
            {content.examples.map((ex) => (
              <div key={ex.key} className="intro-example">
                <label htmlFor={`ex-${ex.key}`} className="intro-example-title">{ex.title}</label>
                <textarea
                  id={`ex-${ex.key}`} className="report-textarea" rows={4} value={examples[ex.key]}
                  onChange={(e) => setExamples((x) => ({ ...x, [ex.key]: e.target.value }))}
                />
                <div className="chip-row">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => addExample(ex.key)}>Add to introduction</button>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => void tools.copy(exampleShareText(examples[ex.key]), 'Example')}>Copy example</button>
                  {tools.canShare && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => void tools.share(exampleShareText(examples[ex.key]))}>Share example</button>
                  )}
                </div>
              </div>
            ))}
          </details>

          <details className="qa intro-resource">
            <summary>Common questions</summary>
            {content.faqs.map((group) => (
              <div key={group.title}>
                <h4 className="intro-group">{group.title}</h4>
                {group.items.map((f) => (
                  <details key={f.n} className="qa intro-faq">
                    <summary>{f.q}</summary>
                    <p>{f.a[0]}</p>
                    {f.paths && <ul>{f.paths.map((p) => <li key={p}>{p}</li>)}</ul>}
                    {f.a.slice(1).map((p) => <p key={p}>{p}</p>)}
                    {f.reportLink && <p><Link href="/report/" prefetch={false} onClick={close}>Report a problem →</Link></p>}
                    <div className="chip-row">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => void tools.copy(faqShareText(f), 'Answer')}>Copy answer</button>
                      {tools.canShare && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => void tools.share(faqShareText(f), f.q)}>Share</button>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            ))}
          </details>

          <details className="qa intro-resource">
            <summary>Printable introduction</summary>
            <p className="muted">One page for US Letter paper, with the site address and a QR code. It prints clearly in black and white.</p>
            <a className="btn btn-outline" href={INTRO_PDF} target="_blank" rel="noreferrer"><Printer size={16} /> Open the one-page introduction (PDF)</a>
          </details>
        </div>
      </dialog>
    </>
  );
}
