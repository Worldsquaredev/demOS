import React, { useCallback, useEffect, useState } from 'react';
import { TourStart, TourTarget } from '../tour';
import { Alert, Linking, Share, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { createInviteLink, joinRequests, decideJoinRequest } from '../node/invites';
import { onStatusChange as subscribe } from '../node/node';
import type { InviteState } from '../vendor/core/records/invite-link';
import { myProfile, saveProfile, leaveCommunity, updateCommunity, communityInvites, setCommunityInvite,
  myRealName, setRealName, withdrawRealName, nicknameCollision,
  proposeRuleChange, communityResources, saveCommunityResource,
  type CommunityResource, type ResourceKind, type RuleField, type ResourceInput, deleteCommunity } from '../node/api/workspace';
import { getCommunity, describeRules, type CommunityDetail } from '../node/api';
import { RULE_SPECS, GUARDRAIL_NOTE } from '../vendor/core/records/rules';
import { Btn, Callout, Card, Empty, Field, Loading, Txt } from '../ui';
import { useNav } from '../nav';
import { DateTimeField } from './date-time';

function useAction() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }, []);
  return { busy, error, act };
}

export function ProfileScreen({ refresh }: { refresh: () => Promise<void> }) {
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof myProfile>> | null>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [saved, setSaved] = useState(false);
  const [collision, setCollision] = useState(false);
  const { busy, error, act } = useAction();
  const load = useCallback(async () => {
    const p = await myProfile(); setProfile(p); setName(p.name); setBio(p.bio);
  }, []);
  useEffect(() => { void act(load); }, [act, load]);
  return <View>
    {!!error && <Callout tone="warning" title="Profile">{error}</Callout>}
    {!profile ? error ? <Btn label="Retry profile" disabled={busy} onPress={() => void act(load)} /> : <Loading label="Loading profile" /> : <>
      <Txt variant="note" selectable>{profile.accountId}</Txt>
      <Txt variant="note">Your name and bio are public profile records. Do not put private information here.</Txt>
      <Field label="Nickname (up to 80 characters)" value={name} onChangeText={v => { setName(v); setSaved(false); setCollision(false); }} />
      <Txt variant="note">Everyone in your communities sees this. Don't use your real name unless you want people to know it. Leave it blank for a generated name.</Txt>
      {collision && (
        <Txt variant="note">Someone in your communities already uses this nickname. You can still use it; people will see a short ID tag to tell you apart.</Txt>
      )}
      <Field label="Bio (optional, up to 500 characters)" value={bio} onChangeText={v => { setBio(v); setSaved(false); }} multiline />
      {saved && <Txt variant="note" accessibilityLiveRegion="polite">Profile saved on this device. Peers receive it through sync.</Txt>}
      <Btn label={busy ? 'Saving…' : 'Save profile'} disabled={busy} onPress={() => void act(async () => {
        await saveProfile(name, bio); await refresh(); setSaved(true);
        setCollision(name.trim() ? await nicknameCollision(name.trim()).catch(() => false) : false);
      })} />
    </>}
  </View>;
}

export function CommunitySettingsScreen({ communityId }: { communityId: string }) {
  const nav = useNav();
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [invitee, setInvitee] = useState('');
  const [invites, setInvites] = useState<Awaited<ReturnType<typeof communityInvites>>>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [realNameDraft, setRealNameDraft] = useState('');
  const [realNameShared, setRealNameShared] = useState(false);
  const [saved, setSaved] = useState('');
  const { busy, error, act } = useAction();
  const load = useCallback(async () => {
    const c = await getCommunity(communityId);
    setCommunity(c); setName(c.name); setDescription(c.description);
    if (c.myRole === 'member' || c.myRole === 'owner') setInvites(await communityInvites(communityId));
    const rn = await myRealName(communityId).catch(() => null);
    setRealNameShared(!!rn && !rn.withdrawn);
  }, [communityId]);
  useEffect(() => { void act(load); }, [load]);
  const member = community?.myRole === 'member' || community?.myRole === 'owner';
  return <View>
    {!!error && <Callout tone="warning" title="Community action">{error}</Callout>}
    {!!saved && <Txt variant="note" accessibilityLiveRegion="polite">{saved}</Txt>}
    {!community ? error ? <Btn label="Retry community" disabled={busy} onPress={() => void act(load)} /> : <Loading label="Loading community" /> : <>
      {member && !community.virtual && <InvitePeopleCard communityId={communityId} isPublic={community.public} />}
      <Card>
        <Txt variant="h2">How decisions work</Txt>
        {community.rules && describeRules(community.rules, community.public).map(line => <Txt key={line} variant="p">{line}</Txt>)}
        {community.rules && Object.entries(community.rules).map(([key, val]) => <Txt key={key} variant="note">{key}: {String(val)}</Txt>)}
      </Card>
      {member && !community.virtual && <>
        <Card>
          <Txt variant="h2">Community details</Txt>
          <Txt variant="note">Members can update the name and description. Visibility and ownership cannot be changed here.</Txt>
          <Field label="Community name" value={name} onChangeText={setName} />
          <Field label="Description" value={description} onChangeText={setDescription} multiline />
          <Btn label="Save details" disabled={busy} onPress={() => void act(async () => {
            await updateCommunity(communityId, name, description); setSaved('Community details saved.'); await load();
          })} />
        </Card>
        <Card>
          <Txt variant="h2">Invitations</Txt>
          <Txt variant="note">Invite by account ID, not device ID. Private-group members may need the owner’s node online to receive the group key.</Txt>
          <Field label="Invitee account ID" value={invitee} onChangeText={setInvitee} />
          <Btn label="Invite account" disabled={busy} onPress={() => void act(async () => {
            await setCommunityInvite(communityId, invitee.trim(), true); setInvitee(''); await load();
          })} />
          {invites.filter(i => i.active).map(i => <View key={i.accountId}>
            <Txt variant="note" selectable>{i.accountId}</Txt>
            <Btn label="Revoke invitation" variant="ghost" disabled={busy} onPress={() => Alert.alert('Revoke invitation?', 'This stops this invitation from being used to join; it does not remove an existing member.', [
              { text: 'Keep invitation', style: 'cancel' }, { text: 'Revoke', onPress: () => void act(async () => { await setCommunityInvite(communityId, i.accountId, false); await load(); }) },
            ])} />
          </View>)}
        </Card>
      </>}
      {member && !community.public && <Card>
        <Txt variant="h2">Real name</Txt>
        <Txt variant="note">Only members of this private community see this — shown as "Nickname (Real name)". It never appears in public communities.</Txt>
        {realNameShared ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt variant="p" style={{ flex: 1, marginBottom: 0 }}>Shared.</Txt>
            <Btn label="Stop sharing" variant="ghost" disabled={busy} onPress={() => void act(async () => {
              await withdrawRealName(communityId); setRealNameShared(false); setSaved('Real name withdrawn.');
            })} />
          </View>
        ) : (
          <View style={{ gap: 6 }}>
            <Field label="Your real name" value={realNameDraft} onChangeText={setRealNameDraft} />
            <Btn label="Show my real name in this group" variant="secondary" disabled={busy || !realNameDraft.trim()}
              onPress={() => void act(async () => {
                await setRealName(communityId, realNameDraft.trim()); setRealNameShared(true); setSaved('Real name shared in this community only.');
              })} />
          </View>
        )}
      </Card>}
      {member && <Card>
        <Txt variant="h2">Ways to decide</Txt>
        <Txt variant="note">Documented variations and templates, with the evidence for and against each.</Txt>
        <Btn label="Open the catalogue" variant="secondary" disabled={busy}
          onPress={() => nav.navigate('community-governance', { communityId })} />
      </Card>}
      {member && <Card>
        <Txt variant="h2">Change our rules</Txt>
        <Txt variant="note">Leave a field empty to keep the current value. Every changed field goes into one rule-change proposal, which follows the same proposal process as everything else. It does not change rules immediately.</Txt>
        {(Object.keys(RULE_SPECS) as RuleField[]).map(key => {
          const spec = RULE_SPECS[key];
          const current = (community?.rules as unknown as Record<string, unknown> | undefined)?.[key];
          const currentText = current === null || current === undefined ? 'not set'
            : spec.kind === 'bool' ? (current ? 'yes' : 'no') : String(current);
          return <View key={key} style={{ gap: 4 }}>
            <Txt variant="p">{spec.label}</Txt>
            <Txt variant="note">
              {spec.help} Current: {currentText}.{spec.guardrail ? ` ${GUARDRAIL_NOTE[spec.guardrail]}` : ''}
            </Txt>
            {spec.kind === 'enum' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {(spec.values ?? []).map(v => <Btn key={v} label={String(v)} variant={edits[key] === v ? 'primary' : 'secondary'} disabled={busy}
                  onPress={() => setEdits(s => ({ ...s, [key]: String(v) }))} />)}
                {edits[key] !== undefined && <Btn label="keep current" variant="ghost" disabled={busy}
                  onPress={() => setEdits(s => { const n = { ...s }; delete n[key]; return n; })} />}
              </View>
            ) : spec.kind === 'bool' ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {['yes', 'no'].map(v => <Btn key={v} label={v} variant={edits[key] === v ? 'primary' : 'secondary'} disabled={busy}
                  onPress={() => setEdits(s => ({ ...s, [key]: v }))} />)}
                {edits[key] !== undefined && <Btn label="keep current" variant="ghost" disabled={busy}
                  onPress={() => setEdits(s => { const n = { ...s }; delete n[key]; return n; })} />}
              </View>
            ) : (
              <Field label={`New value${spec.min !== undefined || spec.max !== undefined ? ` (${spec.min ?? 'any'}–${spec.max ?? 'any'})` : ''}`}
                value={edits[key] ?? ''} onChangeText={v => setEdits(s => ({ ...s, [key]: v }))} keyboardType="numeric" />
            )}
          </View>;
        })}
        <Btn label="Create rule-change proposal" disabled={busy} onPress={() => void act(async () => {
          const change: Record<string, unknown> = {};
          for (const [key, raw] of Object.entries(edits)) {
            const spec = RULE_SPECS[key];
            if (!spec || raw === '') continue;
            const v = spec.kind === 'bool' ? raw === 'yes' : spec.kind === 'enum' ? raw : Number(raw);
            if (typeof v === 'number' && !Number.isFinite(v)) continue;
            if (v !== (community?.rules as unknown as Record<string, unknown> | undefined)?.[key]) change[key] = v;
          }
          if (!Object.keys(change).length) throw new Error('Change at least one rule value first.');
          const proposal = await proposeRuleChange(communityId, change);
          nav.replace('proposal', { id: proposal.id });
        })} />
      </Card>}
      {member && !community.virtual && <Btn label="Leave community" variant="ghost" disabled={busy} onPress={() => Alert.alert('Leave community?',
        'Your signed history is retained. You stop receiving future private keys. Rejoining a private community needs an active invitation.', [
          { text: 'Stay', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: () => void act(async () => { await leaveCommunity(communityId); nav.setTab('communities'); }) },
        ])} />}
      {/* Owner, 2026-12-21: the creator may delete a group nobody else ever joined. */}
      {community.canDelete && <Btn label="Delete this group" variant="danger" disabled={busy} onPress={() => Alert.alert('Delete this group?',
        'Nobody else has joined it, so you can delete it. It disappears for good, on every device.', [
          { text: 'Keep it', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void act(async () => { await deleteCommunity(communityId); nav.setTab('communities'); }) },
        ])} />}
      {member && !community.canDelete && !community.virtual && community.closed !== 'archived' && <Txt variant="note">{'To close a group that has other members, propose “Archive the group (read-only)” under the rules above. It needs at least two-thirds of the votes.'}</Txt>}
    </>}
  </View>;
}

export function ResourcesScreen({ communityId, kind }: { communityId: string; kind: ResourceKind }) {
  const [items, setItems] = useState<CommunityResource[] | null>(null);
  const [editing, setEditing] = useState<string | undefined>();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ResourceInput>({ title: '' });
  const { busy, error, act } = useAction();
  const load = useCallback(async () => { setItems(await communityResources(communityId, kind)); }, [communityId, kind]);
  useEffect(() => { void act(load); }, [load]);
  const field = (key: keyof ResourceInput, label: string, multiline = false) => <Field label={label} value={form[key] ?? ''}
    onChangeText={value => setForm(current => ({ ...current, [key]: value }))} multiline={multiline} />;
  const openLink = (url: string) => Alert.alert('Open external link?', url, [
    { text: 'Cancel', style: 'cancel' }, { text: 'Open', onPress: () => void act(async () => {
      const parsed = new URL(url);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Only HTTP(S) links without credentials can be opened.');
      await Linking.openURL(url);
    }) },
  ]);
  return <View>
    {!!error && <Callout tone="warning" title="Community records">{error}</Callout>}
    <Txt variant="note">{kind === 'document' ? 'Text and optional external links. demOS does not host uploaded files here.' : 'Meeting records and optional external join links; calls are hosted by the linked service.'}</Txt>
    <Btn label={open ? 'Cancel editing' : kind === 'document' ? 'Add document' : 'Schedule meeting'} variant="secondary" disabled={busy} onPress={() => {
      setOpen(!open); setEditing(undefined); setForm({ title: '' });
    }} />
    {open && <Card>
      {field('title', 'Title')}
      {kind === 'document' ? <>{field('body', 'Document text (optional)', true)}{field('url', 'File link (optional)')}</> : <>
        {field('description', 'Description (optional)', true)}
        <DateTimeField label="Starts" value={form.startDate} onChange={value => setForm(current => ({ ...current, startDate: value }))} />
        <DateTimeField label="Ends (optional)" value={form.endDate} fallback={form.startDate} optional onChange={value => setForm(current => ({ ...current, endDate: value }))} />
        {field('link', 'Meeting link (optional)')}
      </>}
      <Btn label={busy ? 'Saving…' : 'Save'} disabled={busy} onPress={() => void act(async () => {
        const normalized = kind === 'event' ? { ...form, startDate: form.startDate?.trim().replace(' ', 'T'), endDate: (form.endDate?.trim() || form.startDate?.trim())?.replace(' ', 'T') } : form;
        await saveCommunityResource(communityId, kind, normalized, editing); setOpen(false); await load();
      })} />
    </Card>}
    <Btn label="Refresh" variant="ghost" disabled={busy} onPress={() => void act(load)} />
    {!items && busy && <Loading label="Loading records" />}
    {items?.length === 0 && <Empty>Nothing here yet.</Empty>}
    {items?.map(item => <Card key={item.id}>
      <Txt variant="h2">{item.title}</Txt>
      {!!item.startDate && <Txt variant="note">{new Date(item.startDate).toLocaleString()}{item.endDate ? ` – ${new Date(item.endDate).toLocaleString()}` : ''}</Txt>}
      {!!(item.body || item.description) && <Txt variant="p" selectable>{item.body || item.description}</Txt>}
      {!!(item.url || item.link) && <Btn label={kind === 'event' ? 'Open meeting link' : 'Open linked file'} variant="ghost" onPress={() => openLink((item.url || item.link)!)} />}
      {item.mine && <Btn label="Edit" variant="ghost" onPress={() => {
        setEditing(item.id); setForm({ title: item.title, body: item.body, url: item.url, description: item.description, link: item.link, startDate: item.startDate, endDate: item.endDate }); setOpen(true);
      }} />}
    </Card>)}
  </View>;
}

/** Invite people: a link and QR code. In a private group each link works
 *  once and a member approves the person here (owner, 2026-12-19). */
function InvitePeopleCard({ communityId, isPublic }: { communityId: string; isPublic: boolean }) {
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [requests, setRequests] = useState<InviteState[]>([]);
  const { busy, error, act } = useAction();
  const load = useCallback(async () => setRequests(await joinRequests(communityId)), [communityId]);
  useEffect(() => { void load(); return subscribe(() => { void load(); }); }, [load]);
  return <Card>
    <Txt variant="h2">Invite people</Txt>
    <Txt variant="note">
      {isPublic
        ? 'Anyone with this link or QR code can join this group in demOS. You can share it as often as you like.'
        : 'Each link works once, for one person, and expires after 7 days. You approve the person before they join.'}
    </Txt>
    <TourStart id="invite" />
    <TourTarget id="invite-create"><Btn label={link ? 'Make another link' : 'Create invite link'} disabled={busy} onPress={() => void act(async () => {
      const made = await createInviteLink(communityId);
      setLink(made.link); setMessage(made.message);
    })} /></TourTarget>
    {!!error && <Txt variant="err" accessibilityLiveRegion="assertive">{error}</Txt>}
    {!!link && <View style={{ gap: 10, alignItems: 'center', marginTop: 8 }}>
      <View style={{ backgroundColor: '#fff', padding: 12, borderRadius: 12 }}>
        <QRCode value={link} size={220} />
      </View>
      <View accessibilityLabel="How to invite someone" style={{ alignSelf: 'stretch', gap: 4 }}>
        <Txt variant="p">{'1. Tap Share invite and send it by message or email. It includes simple steps for people new to demOS.'}</Txt>
        <Txt variant="p">{'2. Or, if they are next to you, they point their phone camera at this QR code and tap the link that appears.'}</Txt>
        <Txt variant="p">{'3. If demOS is installed, the link opens it. If not, the page that opens shows them how to install it first.'}</Txt>
        {!isPublic && <Txt variant="p">{'4. Their request appears below. Tap Approve and they join automatically.'}</Txt>}
      </View>
      <Btn label="Share invite" variant="secondary" onPress={() => { void Share.share({ message: message || link }).catch(() => {}); }} />
      <Txt variant="note" selectable>{link}</Txt>
    </View>}
    {requests.length > 0 && <View style={{ marginTop: 12, gap: 6 }}>
      <Txt variant="h2">Requests to join</Txt>
      {requests.map((r) => <View key={r.token} style={{ gap: 4 }}>
        <Txt variant="p">{`${r.request!.displayName || 'Someone'} · ${r.request!.accountId.slice(-6).toUpperCase()}`}</Txt>
        {r.request!.status === 'pending' ? <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="Approve" disabled={busy} onPress={() => void act(async () => { await decideJoinRequest(r.token, true); await load(); })} />
          <Btn label="Decline" variant="ghost" disabled={busy} onPress={() => void act(async () => { await decideJoinRequest(r.token, false); await load(); })} />
        </View> : <Txt variant="note">{r.request!.status === 'approved' ? 'Approved. They join automatically when their device next connects.' : 'Declined.'}</Txt>}
      </View>)}
    </View>}
  </Card>;
}
