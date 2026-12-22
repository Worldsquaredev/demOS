/**
 * Communities tab — my communities, invites, joinable public
 * communities, and the create form, over src/node/api. Honest
 * loading/empty/error states only; nothing fabricated.
 */
import { TourStart, TourTarget } from '../tour';
import { ScanOrPaste } from './link';
import { redeemInviteLink, pendingJoins, incomingInviteLink, clearIncomingInvite, onIncomingInvite, type JoinAttempt } from '../node/invites';
import { onStatusChange as subscribe } from '../node/node';
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  listCommunities, createCommunity, getMutedCommunities, ApiError,
  type CommunitySummary,
} from '../node/api';
import { Card, Btn, Field, Txt, ListRow, Callout, StatusChip, Toggle, Empty, Loading } from '../ui';
import { useNav, Icon } from '../nav';
import { useTheme } from '../theme';
import { TEMPLATES, asksWhoItRepresents } from '../vendor/core/governance/templates';

/** Same wording as the desktop place-status component (round three). */
export const PLACE_GROUP_RULES_NOTE =
  'Its rules are fixed so it stays open and fair to newcomers: only the reminder settings can be changed, and no role can be given powers.';

const isMine = (c: CommunitySummary) => c.myRole === 'owner' || c.myRole === 'member';

function CommunityRow({ c, muted }: { c: CommunitySummary; muted?: boolean }) {
  const nav = useNav();
  const t = useTheme();
  const count = c.memberCount === null ? null : `${c.memberCount} member${c.memberCount === 1 ? '' : 's'}`;
  return (
    <ListRow
      icon={<Icon name="users" color={t.accentForeground} size={20} />}
      title={c.name}
      meta={[count, c.public ? 'Public' : 'Private', muted ? 'Muted' : null].filter(Boolean).join(' · ')}
      trailing={
        c.myRole === 'owner' ? <StatusChip label="Owner" /> :
        c.myRole === 'member' ? <StatusChip label="Member" /> :
        c.myRole === 'invited' ? <StatusChip label="Invited" /> : undefined
      }
      onPress={() => nav.navigate('community', { id: c.id })}
    />
  );
}

export function Communities() {
  const [all, setAll] = useState<CommunitySummary[] | null>(null);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  // Round three (ADR 079): 1 what kind of group, 2 whom it represents
  // (skipped for member-only templates), 3 name and details.
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [kind, setKind] = useState<string | null | undefined>(undefined); // template id; null = something else
  const [represents, setRepresents] = useState<'members' | 'place' | null>(null);
  const [placeName, setPlaceName] = useState('');
  const isPlace = represents === 'place';
  const resetCreate = () => {
    setStep(1); setKind(undefined); setRepresents(null); setPlaceName('');
    setName(''); setDesc(''); setIsPublic(true);
  };
  const [busy, setBusy] = useState(false);
  const [createErr, setCreateErr] = useState('');
  const [muted, setMuted] = useState<Set<string>>(new Set());
  const nav = useNav();
  const [incoming, setIncoming] = useState(incomingInviteLink());
  useEffect(() => onIncomingInvite(setIncoming), []);

  const refresh = useCallback(async () => {
    try {
      setAll(await listCommunities());
      setMuted(new Set(await getMutedCommunities()));
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setAll([]);
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const submit = async () => {
    setCreateErr('');
    setBusy(true);
    try {
      const c = await createCommunity(name, desc, {
        visibility: isPlace || isPublic ? 'public' : 'private',
        ...(isPlace ? { place: { name: placeName.trim() } } : {}),
      });
      const template = typeof kind === 'string' && !isPlace ? TEMPLATES.find((t) => t.id === kind) : undefined;
      setCreating(false);
      resetCreate();
      await refresh();
      // Templates are adopted by proposal (governance 5a): open the group's
      // governance screen so it can propose the chosen template.
      if (template?.ruleChange) nav.navigate('community-governance', { communityId: c.id });
      else nav.navigate('community', { id: c.id });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'name-taken' && e.existing) {
        setCreateErr(`A community named "${e.existing.name}" already exists.`);
      } else {
        setCreateErr(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const mine = all?.filter(isMine) ?? [];
  const invited = all?.filter((c) => c.myRole === 'invited') ?? [];
  const joinable = all?.filter((c) => !isMine(c) && c.myRole !== 'invited' && c.public) ?? [];

  return (
    <View>
      <Txt variant="h">Communities</Txt>
      {!!err && <Callout tone="warning" title="Could not load communities">{err}</Callout>}
      {all === null && !err && <Loading label="Loading communities" />}
      {all !== null && mine.length === 0 && invited.length === 0 && !err && (
        <Empty>You haven't joined a community yet. Join a public one below, or start your own.</Empty>
      )}
      <TourTarget id="groups-list">{mine.map((c) => <CommunityRow key={c.id} c={c} muted={muted.has(c.id)} />)}</TourTarget>

      {invited.length > 0 && (
        <>
          <Txt variant="h2" style={{ marginTop: 8 }}>Invitations</Txt>
          {invited.map((c) => <CommunityRow key={c.id} c={c} muted={muted.has(c.id)} />)}
        </>
      )}

      <TourStart id="groups" />
      <TourTarget id="groups-invite"><JoinWithInvite onFound={(id) => nav.navigate('community', { id })} initialLink={incoming} /></TourTarget>

      {joinable.length > 0 && (
        <>
          <Txt variant="h2" style={{ marginTop: 8 }}>Public communities you could join</Txt>
          {joinable.map((c) => <CommunityRow key={c.id} c={c} muted={muted.has(c.id)} />)}
        </>
      )}

      {creating ? (
        <Card>
          <Txt variant="h">New community</Txt>
          {step === 1 && (
            <>
              <Txt variant="h2">What kind of group is this?</Txt>
              {TEMPLATES.map((tpl) => (
                <ListRow
                  key={tpl.id}
                  title={tpl.name}
                  meta={tpl.forWhom}
                  trailing={kind === tpl.id ? <StatusChip label="Chosen" /> : undefined}
                  onPress={() => setKind(tpl.id)}
                />
              ))}
              <ListRow
                title="Something else"
                trailing={kind === null ? <StatusChip label="Chosen" /> : undefined}
                onPress={() => setKind(null)}
              />
              <Btn
                label="Next"
                disabled={kind === undefined}
                onPress={() => {
                  if (kind === undefined) return;
                  if (asksWhoItRepresents(kind)) setStep(2);
                  else { setRepresents('members'); setStep(3); }
                }}
              />
            </>
          )}
          {step === 2 && (
            <>
              <Txt variant="h2">Who does this group aim to represent?</Txt>
              <ListRow
                title="Its members"
                meta="A club, team, project or association. Decisions apply to members."
                trailing={represents === 'members' ? <StatusChip label="Chosen" /> : undefined}
                onPress={() => setRepresents('members')}
              />
              <ListRow
                title="Everyone in a place with its own government"
                meta="A city, county, state or province, country or tribal nation. Decisions are advisory, and most rules are fixed so the group stays open and fair to newcomers."
                trailing={represents === 'place' ? <StatusChip label="Chosen" /> : undefined}
                onPress={() => setRepresents('place')}
              />
              {isPlace && (
                <>
                  <Field label="Which place?" value={placeName} onChangeText={setPlaceName} placeholder="For example: Springfield, Illinois" />
                  <Txt variant="note">A place group is public. Every result says it is advisory and does not decide anything for this place. {PLACE_GROUP_RULES_NOTE}</Txt>
                </>
              )}
              <Btn label="Next" disabled={!represents || (isPlace && placeName.trim().length < 2)} onPress={() => setStep(3)} />
              <View style={{ height: 8 }} />
              <Btn label="Back" variant="ghost" onPress={() => setStep(1)} />
            </>
          )}
          {step === 3 && (
            <>
              <Field label="Name" value={name} onChangeText={setName} />
              <Field label="Description (optional)" value={desc} onChangeText={setDesc} multiline />
              {isPlace ? (
                <Txt variant="note">Public: anyone can join. A group that speaks for a place is open to everyone in it.</Txt>
              ) : (
                <>
                  <Toggle
                    label="Public community"
                    value={isPublic}
                    onChange={setIsPublic}
                    hint="Public communities sync openly; private ones need invites."
                  />
                  <Txt variant="note">
                    {isPublic
                      ? 'Public community records sync openly — any node can hold and read them.'
                      : 'Private community records stay sealed; members join by invite.'}
                  </Txt>
                </>
              )}
              {!!createErr && <Txt variant="err" accessibilityLiveRegion="assertive">{createErr}</Txt>}
              <Btn label={busy ? 'Creating…' : isPlace ? 'Create place group' : 'Create community'} onPress={submit} disabled={busy || name.trim().length < 3} />
              <View style={{ height: 8 }} />
              <Btn label="Back" variant="ghost" onPress={() => setStep(asksWhoItRepresents(kind ?? null) ? 2 : 1)} />
            </>
          )}
          <View style={{ height: 8 }} />
          <Btn label="Cancel" variant="ghost" onPress={() => { setCreating(false); resetCreate(); }} />
        </Card>
      ) : (
        <TourTarget id="groups-create"><Btn label="Start a community" variant="secondary" onPress={() => { resetCreate(); setCreating(true); }} /></TourTarget>
      )}
    </View>
  );
}

const JOIN_STATUS: Record<string, string> = {
  sending: 'Sending your request\u2026 demOS keeps trying until the inviting device answers.',
  pending: 'Request sent. A member will approve it, and then you join automatically.',
  approved: 'Approved. You join automatically as soon as the group reaches this phone.',
  joined: 'You\u2019re a member now.',
  declined: 'A member declined this request.',
  used: 'This invite link has already been used. Ask for a new one.',
  expired: 'This invite link has expired. Ask for a new one.',
  unknown: 'The inviting device does not recognise this link. Ask for a new one.',
};

/** Join with an invite: scan the QR code or paste the link. */
export function JoinWithInvite({ onFound, initialLink }: { onFound: (id: string) => void; initialLink?: string }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [joins, setJoins] = useState<JoinAttempt[]>([]);
  useEffect(() => {
    const load = () => { void pendingJoins().then(setJoins).catch(() => {}); };
    load();
    return subscribe(load);
  }, []);
  const use = (code: string) => {
    setOpen(false);
    void redeemInviteLink(code).then((r) => {
      if (!r) { setMsg('That is not a demOS invite. Check that you copied the whole link.'); return; }
      if (r.link.p) {
        setMsg(`Connecting to "${r.link.n}"\u2026 you join automatically when it appears, usually within a minute or two.`);
        onFound(r.link.c);
        return;
      }
      setMsg(r.error && r.status === 'sending' ? `${JOIN_STATUS.sending} (${r.error})` : JOIN_STATUS[r.status] ?? '');
      void pendingJoins().then(setJoins);
    }).catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
  };
  // An invite link opened from outside demOS (camera, message, email).
  const handled = React.useRef('');
  useEffect(() => {
    if (initialLink && handled.current !== initialLink) { handled.current = initialLink; clearIncomingInvite(initialLink); use(initialLink); }
  }, [initialLink]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Card>
    <Txt variant="h2">Join with an invite</Txt>
    <Txt variant="note">{'Tap the invite link you were sent, or scan an invite QR code with your phone camera, and demOS opens it here. You can also paste the link or scan the code below.'}</Txt>
    {!open && <Btn label="Scan or paste an invite" variant="secondary" onPress={() => { setMsg(''); setOpen(true); }} />}
    {open && <>
      <ScanOrPaste placeholder="https://demos.us.com/join#…" onCode={use} />
      <Btn label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
    </>}
    {!!msg && <Txt variant="note" accessibilityLiveRegion="polite">{msg}</Txt>}
    {joins.filter((j) => !j.link.p).map((j) => <View key={j.link.t} style={{ marginTop: 6 }}>
      <Txt variant="p">{j.link.n || 'A private group'}</Txt>
      <Txt variant="note">{JOIN_STATUS[j.status] ?? ''}</Txt>
    </View>)}
  </Card>;
}
