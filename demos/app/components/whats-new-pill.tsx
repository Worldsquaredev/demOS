'use client';

import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * "Updated to <version> · See what's new" (stage 5f). The node decides when
 * it shows (/api/whats-new: 7 days after an actual update, never on a fresh
 * install); opening or closing it hides it for that version.
 */
export function WhatsNewPill() {
  const [info, setInfo] = useState<{ version: string; url: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void fetch('/api/whats-new')
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (b?.show && b.version) setInfo({ version: b.version, url: b.url }); })
      .catch(() => {});
  }, []);

  if (!info) return null;

  const send = (action: 'open' | 'close') => fetch('/api/whats-new', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  const open = async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError('This page needs an internet connection.');
      return;
    }
    const r = await send('open');
    if (!r?.opened) window.open(info.url, '_blank', 'noopener,noreferrer');
    setInfo(null);
  };
  const close = () => { void send('close'); setInfo(null); };

  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
      <Sparkles className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      <p className="flex-1 text-sm font-medium">Updated to {info.version}</p>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
      <Button size="sm" shape="pill" onClick={() => void open()}>
        See what&apos;s new
      </Button>
      <Button size="sm" shape="pill" variant="outline" onClick={close} aria-label="Close the what's new message">
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
