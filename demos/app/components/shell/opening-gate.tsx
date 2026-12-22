'use client';

import { useSidebarCollapsed } from './sidebar-state';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CharterGate } from './charter-gate';
import { BackupSection } from '@/components/settings/device-sections';
import { Button } from '@/components/ui/button';
import { acknowledgeBackupRisk, hasBackupSkipAck, hasCharterAck, needsBackupPrompt } from '@/lib/ui/local-prefs';

/** Local opening gates: do not mount product content until acknowledged. */
export function OpeningGate({ children }: { children: React.ReactNode }) {
  const [collapsed] = useSidebarCollapsed();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [charter, setCharter] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setCharter(hasCharterAck());
    setSkipped(hasBackupSkipAck());
    fetch('/api/device/status').then(r => {
      if (!r.ok) throw new Error();
      return r.json();
    }).then(s => {
      if (active) { setUnsaved(!!s.hasAccount && !s.backupSavedAt); setReady(true); }
    }).catch(() => { if (active) setError('Could not load account status. Reload to try again.'); });
    return () => { active = false; };
  }, [pathname]);
  if (!ready) return <p role="status" className="p-6">{error || 'Loading account…'}</p>;
  if (!charter) return <CharterGate onDone={() => setCharter(true)} />;
  if (needsBackupPrompt(!unsaved, skipped) || saving) return <section className="container max-w-xl space-y-5 py-10">
    <h1 className="text-2xl font-bold">Save your backup</h1>
    <p>A backup is the only way back if you lose this device. Without one, your account may be lost permanently.</p>
    {saving ? <BackupSection onSaved={() => { setUnsaved(false); setSaving(false); }} /> :
      <Button onClick={() => setSaving(true)}>Save your backup</Button>}
    {error && <p role="alert">{error}</p>}
    <Button variant="outline" onClick={() => {
      try { acknowledgeBackupRisk(); setSkipped(true); setSaving(false); }
      catch { setError('Could not save this choice. Allow local storage and try again.'); }
    }}>I understand the risk — skip</Button>
  </section>;
  return <>
    {/* Inside the area beside the sidebar, centred like the page (it sat under the sidebar). */}
    {unsaved && <div className={collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-64'}><div className="mx-auto max-w-3xl px-4 sm:px-6">
      <aside className="my-3 flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm" aria-label="Backup reminder">
        <p>Save a backup so you can recover your account if you lose this device.</p>
        <Button size="sm" variant="outline" onClick={() => setSaving(true)}>Save your backup</Button>
      </aside>
    </div></div>}
    {children}
  </>;
}
