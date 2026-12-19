'use client';

import { useEffect, useMemo, useState } from 'react';

/**
 * Report a problem on the public site. There is no backend on a static
 * export. Download or copy the previewed JSON and email it to the beta team.
 * Opening the email draft does not attach or send the report.
 */

const REPORT_EMAIL = 'demos.beta.team@gmail.com';
const REPORT_MAILTO = `mailto:${REPORT_EMAIL}?subject=demOS%20beta%20problem%20report`;

const MAX_ENTRIES = 50;
const logBuf: string[] = [];
let installed = false;

function logPush(kind: string, parts: unknown[]) {
  const text = parts
    .map((p) => (typeof p === 'string' ? p : p instanceof Error ? `${p.name}: ${p.message}` : String(p)))
    .join(' ')
    .slice(0, 500);
  logBuf.push(`${new Date().toISOString()} [${kind}] ${text}`);
  if (logBuf.length > MAX_ENTRIES) logBuf.splice(0, logBuf.length - MAX_ENTRIES);
}

function installLogCapture() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => logPush('error', [e.message, e.filename ? `${e.filename}:${e.lineno}` : '']));
  window.addEventListener('unhandledrejection', (e) => logPush('unhandledrejection', [e.reason]));
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => { logPush(level, args); orig(...args); };
  }
}

export function ReportForm() {
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [incSys, setIncSys] = useState(true);
  const [incLog, setIncLog] = useState(true);
  const [copied, setCopied] = useState(false);
  // The preview holds the time and this browser's details, which differ
  // from the prebuilt page, so it is filled in once the page is running.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    installLogCapture();
    setReady(true);
  }, []);

  const bundle = useMemo(() => {
    const b: Record<string, unknown> = {
      kind: 'demos-bug-report', version: 1, surface: 'public-site',
      description: description.trim() || '(empty)',
      contact: contact.trim() || null,
    };
    if (incSys) {
      b.system = {
        collectedAt: new Date().toISOString(),
        page: typeof location !== 'undefined' ? location.pathname : '',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        platform: typeof navigator !== 'undefined' ? navigator.platform : '',
        language: typeof navigator !== 'undefined' ? navigator.language : '',
      };
    }
    if (incLog) b.logTail = logBuf.join('\n') || '(no messages captured this session)';
    return b;
  }, [description, contact, incSys, incLog]);

  const json = useMemo(() => JSON.stringify(bundle, null, 2), [bundle]);

  const download = () => {
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `demos-bug-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(json); setCopied(true); }
    catch { setCopied(false); }
  };

  return (
    <div className="card report-form">
      <label className="report-label" htmlFor="report-desc">What happened?</label>
      <textarea
        id="report-desc"
        className="report-textarea"
        rows={4}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="What you did, what you expected, what happened instead."
      />
      <label className="report-label" htmlFor="report-contact">Contact (optional)</label>
      <input
        id="report-contact"
        className="report-input"
        type="email"
        autoComplete="email"
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        placeholder="Email if you want a follow-up"
      />
      <fieldset className="report-fieldset">
        <legend>Attach</legend>
        <label><input type="checkbox" checked={incSys} onChange={(e) => setIncSys(e.target.checked)} /> Version, platform &amp; page</label>
        <label><input type="checkbox" checked={incLog} onChange={(e) => setIncLog(e.target.checked)} /> Recent messages from this session (errors &amp; warnings, in-memory only)</label>
      </fieldset>
      <label className="report-label">Preview: exactly what is included</label>
      <pre className="report-preview">{ready ? json : ''}</pre>
      <div className="hero-actions">
        <a className="btn btn-brand" href={REPORT_MAILTO}>Open email draft</a>
        <button type="button" className="btn btn-outline" onClick={download}>Download bundle</button>
        <button type="button" className="btn btn-outline" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy to clipboard'}
        </button>
      </div>
      <p className="muted report-note">
        Download the bundle and attach it, or copy and paste the preview into an email to {REPORT_EMAIL}.
        Opening a draft does not attach the report or send it.
      </p>
    </div>
  );
}
