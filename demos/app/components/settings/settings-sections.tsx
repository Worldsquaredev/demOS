'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { signOut, useSession } from 'next-auth/react';
import { LogOut, Monitor, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { COPYRIGHT_LINE } from '../../../lib/core/source';
import { ThemeSwitcher } from '@/components/shell/theme-switcher';
import { ResetTipsButton } from '@/components/guidance/guide-hint';

import { useCommunities, useMutedCommunities, useNotificationPreferences } from '@/components/shell/use-workspace-data';
import { setCommunityMuted, setNotificationPreferences, type NotificationPreferences } from '@/lib/ui/local-prefs';

export function NotificationsSection() {
  const muted = useMutedCommunities();
  const preferences = useNotificationPreferences();
  const { data: communities = [] } = useCommunities();
  const labels: Record<keyof NotificationPreferences, string> = {
    proposalUpdates: 'Proposal updates', votesClosing: 'Votes closing', moderation: 'Moderation',
  };
  return <Section id="notifications" title="Notifications" description="Activity feed preferences on this device only. No push notifications; nothing is synced.">
    {(Object.keys(labels) as Array<keyof NotificationPreferences>).map(key =>
      <label key={key} className="flex gap-3"><input type="checkbox" checked={preferences[key]} onChange={e => setNotificationPreferences({ ...preferences, [key]: e.target.checked })} />{labels[key]}</label>,
    )}
    <h3 className="font-semibold">Muted communities</h3>
    {muted.size === 0 ? <p className="text-sm text-muted-foreground">No muted communities.</p> :
      <ul className="space-y-2">{[...muted].map(id => <li key={id} className="flex items-center justify-between gap-3">
        <span>{communities.find(c => c.id === id)?.name ?? id}</span>
        <Button variant="outline" onClick={() => setCommunityMuted(id, false)} aria-label={`Unmute ${communities.find(c => c.id === id)?.name ?? id}`}>Unmute</Button>
      </li>)}</ul>}
  </Section>;
}

type DesktopSettings = { runInBackground: boolean; startAtSignIn: boolean };

export function BackgroundSection() {
  const [desktop, setDesktop] = useState(false);
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!('__TAURI__' in window || '__TAURI_INTERNALS__' in window)) return;
    setDesktop(true);
    void invoke<DesktopSettings>('get_desktop_settings').then(setSettings).catch(() => setError('Could not load background settings.'));
  }, []);
  if (!desktop) return null;
  const save = async (next: DesktopSettings) => {
    setBusy(true); setError('');
    try { await invoke('set_desktop_settings', next); setSettings(next); }
    catch { setError('Could not save background settings. Please try again.'); }
    finally { setBusy(false); }
  };
  return <Section id="background" title="Background duties">
    <p className="text-sm text-muted-foreground">Duties like anonymous-vote relaying only run while demOS is running or in the background. Use Quit in the tray menu to fully stop demOS.</p>
    {settings && <div className="space-y-3">
      <label className="flex gap-3"><input type="checkbox" disabled={busy} checked={settings.runInBackground} onChange={e => void save({ ...settings, runInBackground: e.target.checked })} />Keep demOS running when you close the window</label>
      <label className="flex gap-3"><input type="checkbox" disabled={busy} checked={settings.startAtSignIn} onChange={e => void save({ ...settings, startAtSignIn: e.target.checked })} />Start demOS when you sign in to Windows</label>
      <p className="text-sm text-muted-foreground">Sign-in startup applies only to installed release copies, not development builds. Both preferences are on by default.</p>
    </div>}
    {error && <p role="alert">{error}</p>}
  </Section>;
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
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

export function SupportNetworkSection() {
  return <DiscoverySetting section="network-support" title="Support the network"
    label="Support the network"
    hint="demOS has no central server: devices like this one carry the network. When this is on, other people’s devices can reach this computer through Tor to sync and to find one another, and new installs may start from it. Its address reveals nothing about who you are. Turning it off saves some data; your own syncing continues either way."
    unavailable="Tor is not available in this build, so other devices cannot reach this computer." />;
}

export function PeerContactSection() {
  return <DiscoverySetting section="peer-contact" title="Peer contact sharing"
    label="Share this device’s demOS contact address"
    hint="On by default. Connected demOS peers can save this address and pass it on. Turning it off stops new offers from this device; it does not delete copies peers already have or stop discovery."
    unavailable="This device has no sync address it can share. It can still discover peers." />;
}

export function RendezvousSection() {
  return <><DiscoverySetting section="rendezvous" title="Rendezvous nodes"
    label="Use rendezvous nodes to find peers"
    hint="On by default. Rendezvous nodes can introduce peers when no known peer connects. Turning this off stops lookups and new contact offers, not sync with peers already found."
    unavailable="No rendezvous nodes are configured in this build." showToggleWhenUnavailable />
    <RendezvousHostSection />
  </>;
}

type HostSettings = {
  enabled: boolean;
  publicOrigin: string;
  bindHost: string;
  port: number;
  listener: { bindHost: string; port: number } | null;
  overridden: boolean;
};

export function RendezvousHostSection() {
  const [desktop, setDesktop] = useState(false);
  const [settings, setSettings] = useState<HostSettings | null>(null);
  const [origin, setOrigin] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const url = '/api/device/rendezvous/host';
  useEffect(() => {
    if (!('__TAURI__' in window || '__TAURI_INTERNALS__' in window)) return;
    setDesktop(true);
    void fetch(url, { cache: 'no-store' }).then(async res => {
      if (!res.ok) throw new Error();
      const saved: HostSettings = await res.json();
      setSettings(saved);
      setOrigin(saved.publicOrigin);
    }).catch(() => setError('Could not load rendezvous hosting settings.'));
  }, []);
  if (!desktop) return null;

  const save = async (enabled: boolean, publicOrigin?: string) => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, publicOrigin }),
      });
      if (res.status === 400) {
        setError('Enter an HTTPS DNS origin without a path or trailing slash, or leave it blank.');
        return;
      }
      if (!res.ok) throw new Error();
      const saved: HostSettings = await res.json();
      setSettings(saved);
      if (publicOrigin !== undefined) setOrigin(saved.publicOrigin);
    } catch { setError('Could not save rendezvous hosting settings. Please try again.'); }
    finally { setSaving(false); }
  };

  return <Section id="rendezvous-host" title="Rendezvous hosting">
    {settings && <>
      <label className="flex gap-3">
        <input type="checkbox" role="switch" checked={settings.enabled} disabled={saving}
          onChange={e => void save(e.target.checked)} />
        Host a rendezvous node
      </label>
      <p className="text-sm text-muted-foreground">Quit demOS from the tray and reopen it to apply changes.</p>
      <p className="text-sm">Listener: {settings.listener
        ? `active on ${settings.listener.bindHost}:${settings.listener.port}`
        : 'not active'}. Saved address: {settings.bindHost}:{settings.port}.</p>
      {settings.overridden && <p className="text-sm">Environment overrides take precedence over saved settings.</p>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault();
        void save(settings.enabled, origin.trim());
      }}>
        <label className="grid gap-1 text-sm">
          Public HTTPS origin (optional)
          <input className="rounded-md border border-input bg-background px-3 py-2" value={origin}
            onChange={e => setOrigin(e.target.value)} placeholder="https://node.example.net:43281" disabled={saving} />
        </label>
        <Button type="submit" variant="outline" disabled={saving || origin.trim() === settings.publicOrigin}>Save origin</Button>
      </form>
    </>}
    {error && <p role="alert">{error}</p>}
  </Section>;
}

function DiscoverySetting({ section, title, label, hint, unavailable, showToggleWhenUnavailable = false }: {
  section: string; title: string; label: string; hint: string; unavailable: string; showToggleWhenUnavailable?: boolean;
}) {
  const [settings, setSettings] = useState<{ available: boolean; enabled: boolean } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void fetch(`/api/device/${section}`, { cache: 'no-store' }).then(async res => {
      if (!res.ok) throw new Error();
      setSettings(await res.json());
    }).catch(() => setError('Could not load this setting.'));
  }, [section]);

  const save = async (enabled: boolean) => {
    setError('');
    setSaving(true);
    try {
      const res = await fetch(`/api/device/${section}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) throw new Error();
      setSettings(await res.json());
    } catch { setError('Could not save this setting. Please try again.'); }
    finally { setSaving(false); }
  };

  return <Section id={section} title={title}>
    {settings && (settings.available || showToggleWhenUnavailable) && <>
      <label className="flex gap-3">
        <input type="checkbox" checked={settings.enabled} disabled={saving} onChange={e => void save(e.target.checked)} />
        {label}
      </label>
      <p className="text-sm text-muted-foreground">{hint}</p>
    </>}
    {settings && !settings.available && <p className="text-sm text-muted-foreground">{unavailable}</p>}
    {error && <p role="alert">{error}</p>}
  </Section>;
}

export function AppearanceSection() {
  return (
    <Section id="appearance" title="Appearance" description="Light for open clarity, dark for immersive depth, or follow your device.">
      <ThemeSwitcher className="w-full max-w-md" />
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Monitor className="h-3.5 w-3.5" aria-hidden="true" /> Saved on this device.
      </p>
    </Section>
  );
}

export function AccountSection() {
  const { data: session } = useSession();
  return (
    <Section id="account" title="Account">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Name</dt>
          <dd className="font-medium">{session?.user?.name || 'Not set'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Account ID</dt>
          <dd className="font-mono text-xs [overflow-wrap:anywhere]">{session?.user?.id || 'Not set'}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm" shape="pill">
          <Link href="/profile"><User aria-hidden="true" /> Edit your name</Link>
        </Button>
        <Button variant="ghost" size="sm" shape="pill" onClick={() => signOut({ callbackUrl: '/' })}>
          <LogOut aria-hidden="true" /> Sign out
        </Button>
      </div>
    </Section>
  );
}

export function GuidanceSection() {
  return (
    <Section id="guidance" title="Tips" description="Short tips appear only where they help. Bring back any you chose not to see again.">
      <ResetTipsButton />
    </Section>
  );
}

export function PrivacySection() {
  return (
    <Section id="privacy" title="Your data, in plain language">
      <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
        <li>Installed apps store records locally and sync with peers. Public posts replicate openly; private-community content is encrypted for member devices. Your unlocked local app can read your account's content, and some metadata remains visible.</li>
        <li>
          Poll and election votes are anonymous: your ballot is authorized by blind signatures from a random
          panel of members and carries nothing that identifies you. Moderation review votes stay linked to
          accounts so the community can see who voted.
        </li>
        <li>
          Anonymous voting is not externally audited. Panel members must have demOS running to issue tokens
          and to unlock results; 3 colluding panel members could see running totals before close (never who
          voted what). Ballots travel through two relay devices; the first hop sees your device send a fixed-size
          message. Colluding relays or a network-wide observer could correlate timing; there is no decoy traffic,
          and small networks, especially electorates under 5, have weak secrecy. With fewer than two reachable
          relays, ballots wait and may miss the close.
        </li>
        <li>Theme and tip preferences stay on this device.</li>
      </ul>
    </Section>
  );
}

/** AGPL-3.0 section 5(d): the interactive app shows its copyright, the
 *  absence of warranty, the license and where the source is. */
export function AboutSection() {
  return (
    <Section id="about" title="About demOS">
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>{COPYRIGHT_LINE}</p>
        <p>
          demOS is free software under the GNU Affero General Public License, version 3 or later. It comes
          with no warranty.
        </p>
        <p>
          <Link href="/source" className="underline">License and source code</Link>
          {' · '}
          <a href="/NOTICE.txt" className="underline">Third-party notices</a>
        </p>
      </div>
    </Section>
  );
}

type RealNameShare = { communityId: string; name: string; withdrawn: boolean };

/** 5h: share your real name inside a private community only — it is
 *  sealed with that community's key and shown there as
 *  "Nickname (Real Name)". */
export function RealNameSection() {
  const { mine } = useCommunities();
  const privateCommunities = mine.filter((c) => c.visibility === 'private');
  const [shares, setShares] = useState<RealNameShare[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const reload = () =>
    fetch('/api/users/me/real-name').then((r) => (r.ok ? r.json() : { shares: [] }))
      .then((b) => setShares(b.shares ?? [])).catch(() => {});
  useEffect(() => { void reload(); }, []);
  const act = async (communityId: string, body: Record<string, unknown>) => {
    setBusy(communityId); setError('');
    try {
      const res = await fetch('/api/users/me/real-name', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ communityId, ...body }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'failed');
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy('');
    }
  };
  if (privateCommunities.length === 0) return null;
  return (
    <Section id="real-name" title="Real name" description="Only members of the private community see this — shown as &quot;Nickname (Real name)&quot;. It never appears in public communities.">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <ul className="space-y-3">
        {privateCommunities.map((c) => {
          const share = shares.find((s) => s.communityId === c.id);
          const shared = share && !share.withdrawn;
          return (
            <li key={c.id} className="rounded-2xl border p-3 space-y-2">
              <p className="text-sm font-medium">{c.name}</p>
              {shared ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">Shared as “{share.name}”.</p>
                  <Button variant="outline" size="sm" disabled={busy === c.id}
                    onClick={() => void act(c.id, { withdrawn: true })}>
                    Stop sharing
                  </Button>
                </div>
              ) : (
                <form className="flex items-center gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  void act(c.id, { name: drafts[c.id] ?? '' });
                }}>
                  <input
                    aria-label={`Your real name in ${c.name}`}
                    className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm"
                    value={drafts[c.id] ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                    maxLength={80}
                  />
                  <Button type="submit" size="sm" variant="outline"
                    disabled={busy === c.id || !(drafts[c.id] ?? '').trim()}>
                    Show my real name
                  </Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
