/**
 * Vote screen — poll/election detail with anonymous voting (M5c):
 * cast, change while open, withdraw, the device's own progression,
 * receipt + "Verify", and results after close. Every notice, state
 * line and receipt string is ported verbatim from the web
 * (app/polls/[id]/page.tsx, app/elections/[id]/page.tsx,
 * components/polls/receipts.tsx, lib/vote-verification.ts); the few
 * mobile-only lines (confirm/withdraw dialogs, chips) are marked
 * MOBILE-AUTHORED below and make no anonymity claim beyond the web's.
 * Every option row is styled identically; a leader is a text label,
 * never a colour or animation. The pushed screen is a thin wrapper
 * around VoteBody in vote-body.tsx, shared with the Home feed tile.
 */
import { TourStart, TourTarget } from '../tour';
import React, { useState } from 'react';
import { View } from 'react-native';
import { ApiError, type VoteKind } from '../node/api';
import { Btn, Txt, Callout, Field, Toggle } from '../ui';
import { createPoll, type PollInput } from '../node/api/votes';
import { useNav } from '../nav';
import { VoteBody } from './vote-body';
export { VoteBody, anonHasVoted, myVoteChip, anonStateText } from './vote-body';

/** Pushed route — the whole screen IS the shared ballot body so the
 *  Home feed tile can expand into the identical experience. */
export function VoteScreen({ kind, id }: { kind: VoteKind; id: string }) {
  return <VoteBody kind={kind} id={id} />;
}
export function PollComposeScreen({ communityId }: { communityId: string }) {
  const nav = useNav();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [pollType, setPollType] = useState<NonNullable<PollInput['pollType']>>('SINGLE_CHOICE');
  const [publish, setPublish] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try {
      const vote = await createPoll(communityId, { title, description, options, pollType, publish });
      nav.replace('vote', { kind: 'poll', id: vote.id });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <View>
    <TourStart id="poll" />
    <Txt variant="h">Ask your community</Txt>
    <TourTarget id="poll-question"><Field label="Question" value={title} onChangeText={setTitle} /></TourTarget>
    <Field label="Description (optional)" value={description} onChangeText={setDescription} multiline />
    <Txt variant="h2">Answer format</Txt>
    <View style={{ gap: 8, marginBottom: 12 }}>
      {([['SINGLE_CHOICE', 'Choose one'], ['MULTIPLE_CHOICE', 'Choose several'], ['RANKED_CHOICE', 'Rank options']] as const).map(([key, label]) =>
        <Btn key={key} label={label} variant={pollType === key ? 'primary' : 'secondary'} onPress={() => setPollType(key)} disabled={busy} />)}
    </View>
    <TourTarget id="poll-options">{options.map((option, i) => <View key={i}>
      <Field label={`Option ${i + 1}`} value={option} onChangeText={text => setOptions(current => current.map((v, j) => i === j ? text : v))} />
      {options.length > 2 && <Btn label={`Remove option ${i + 1}`} variant="ghost" disabled={busy} onPress={() => setOptions(current => current.filter((_, j) => j !== i))} />}
    </View>)}</TourTarget>
    <Btn label="Add option" variant="ghost" disabled={busy || options.length >= 100} onPress={() => setOptions(current => [...current, ''])} />
    <Txt variant="note">New polls use anonymous voting tokens and relays. Delivery needs reachable peers; it is not independently audited.</Txt>
    <Toggle label="Open voting now" value={publish} disabled={busy} onChange={setPublish} />
    <Txt variant="note">{publish ? 'Eligible members are snapshotted now. The community’s voting period sets the closing date; options cannot change once voting opens.' : 'Save a private draft. It will not accept votes until published.'}</Txt>
    {!!error && <Callout tone="warning" title="Could not save">{error}</Callout>}
    <TourTarget id="poll-submit"><Btn label={busy ? 'Saving…' : publish ? 'Open poll' : 'Save draft'} disabled={busy} onPress={() => void save()} /></TourTarget>
  </View>;
}
