import React, { useCallback, useEffect, useState } from 'react';
import { TourStart, TourTarget } from '../tour';
import { Alert, View } from 'react-native';
import { approveNominee, cancelElection, createElection, electionManagement, nominateForElection, scheduleElection, updateElectionWindow,
  updateElectionDetails, type ElectionManagement, type ElectionMethod } from '../node/api/elections';
import { Btn, Callout, Card, Field, Loading, StatusChip, Txt } from '../ui';
import { useNav } from '../nav';
import { DateTimeField } from './date-time';

const METHODS = [['FIRST_PAST_THE_POST', 'Most votes'], ['MAJORITY', 'Majority'], ['RANKED_CHOICE', 'Ranked choice']] as const;

export function ElectionComposeScreen({ communityId }: { communityId: string }) {
  const nav = useNav();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [terms, setTerms] = useState('');
  const [method, setMethod] = useState<ElectionMethod>('FIRST_PAST_THE_POST');
  const [startDate, setStartDate] = useState(() => new Date(Date.now() + 86400000).toISOString());
  const [endDate, setEndDate] = useState(() => new Date(Date.now() + 8 * 86400000).toISOString());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try {
      const vote = await createElection(communityId, { title, description, terms: terms.split('\n').filter(t => t.trim()),
        electionType: method, anonymous: true, startDate, endDate });
      nav.replace('vote', { kind: 'election', id: vote.id });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <View>
    <Callout tone="warning" title="Community elections · Unverified">Candidate identity and results are not independently verified. Do not use for binding public-office elections.</Callout>
    <TourStart id="election" />
    <TourTarget id="election-form"><Field label="Election title" value={title} onChangeText={setTitle} /></TourTarget>
    <Field label="Description" value={description} onChangeText={setDescription} multiline />
    <Field label="Terms (one per line)" value={terms} onChangeText={setTerms} multiline placeholder="What role or responsibility is being filled?" />
    <Txt variant="h2">Counting method</Txt>
    <View style={{ gap: 8, marginBottom: 12 }}>
      {METHODS.map(([key, label]) =>
        <Btn key={key} label={label} variant={method === key ? 'primary' : 'secondary'} disabled={busy} onPress={() => setMethod(key)} />)}
    </View>
    <DateTimeField label="Voting starts" value={startDate} onChange={setStartDate} />
    <DateTimeField label="Voting ends" value={endDate} onChange={setEndDate} />
    <Txt variant="note">New elections use anonymous voting tokens and relays; delivery needs reachable peers.</Txt>
    <Txt variant="note">This creates a draft for nominations. The creator approves candidates, then schedules voting before its start date. At least two approved community members are required.</Txt>
    {!!error && <Callout tone="warning" title="Could not create">{error}</Callout>}
    <TourTarget id="election-submit"><Btn label={busy ? 'Creating…' : 'Create election draft'} disabled={busy} onPress={() => void save()} /></TourTarget>
  </View>;
}

export function ElectionManagementCard({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [data, setData] = useState<ElectionManagement | null>(null);
  const [statement, setStatement] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTerms, setEditTerms] = useState('');
  const [editMethod, setEditMethod] = useState<ElectionMethod>('FIRST_PAST_THE_POST');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setData(await electionManagement(id)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [id]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load]);
  const act = async (action: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await action(); await load(); onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <Card>
    <Txt variant="h2">{data?.draft ? 'Nominations' : 'Election terms'}</Txt>
    {!data && !error && <Loading label="Loading election" />}
    {!!error && <Callout tone="warning" title="Election action">{error}</Callout>}
    {data?.terms.map((term, i) => <Txt key={i} variant="p">{term}</Txt>)}
    {data && <Txt variant="note">Voting: {new Date(data.startDate).toLocaleString()} – {new Date(data.endDate).toLocaleString()}</Txt>}
    {data?.draft && <>
      {data.nominees.map(n => <View key={n.accountId} style={{ marginBottom: 12 }}>
        <Txt variant="h2">{n.name}{n.mine ? ' (you)' : ''}</Txt>
        <StatusChip label={n.approved ? 'Approved' : 'Awaiting approval'} />
        {!!n.statement && <Txt variant="p">{n.statement}</Txt>}
        {data.owner && <Btn label={n.approved ? 'Revoke approval' : 'Approve candidate'} variant="secondary" disabled={busy}
          onPress={() => void act(() => approveNominee(id, n.accountId, !n.approved))} />}
        {n.mine && <Btn label="Withdraw nomination" variant="ghost" disabled={busy}
          onPress={() => Alert.alert('Withdraw nomination?', 'You can nominate yourself again while this election is a draft.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Withdraw', onPress: () => void act(() => nominateForElection(id, n.statement, true)) },
          ])} />}
      </View>)}
      {data.canNominate && <>
        <Field label="Your candidate statement (up to 2,000 characters)" value={statement} onChangeText={setStatement} multiline />
        <Btn label={data.nominees.some(n => n.mine) ? 'Update my nomination' : 'Nominate myself'} disabled={busy}
          onPress={() => void act(() => nominateForElection(id, statement))} />
      </>}
      {data.owner && <>
        <Btn label={editing ? 'Cancel details edit' : 'Edit election details'} variant="ghost" disabled={busy} onPress={() => {
          if (!editing) { setEditTitle(data.title); setEditDescription(data.description); setEditTerms(data.terms.join('\n')); setEditMethod(data.electionType); }
          setEditing(!editing);
        }} />
        {editing && <>
          <Field label="Election title" value={editTitle} onChangeText={setEditTitle} />
          <Field label="Description" value={editDescription} onChangeText={setEditDescription} multiline />
          <Field label="Terms (one per line)" value={editTerms} onChangeText={setEditTerms} multiline />
          {METHODS.map(([key, label]) => <Btn key={key} label={label} variant={editMethod === key ? 'primary' : 'secondary'} disabled={busy} onPress={() => setEditMethod(key)} />)}
          <Btn label="Save election details" disabled={busy} onPress={() => void act(async () => {
            await updateElectionDetails(id, editTitle, editDescription, editTerms.split('\n').filter(t => t.trim()), { electionType: editMethod }); setEditing(false);
          })} />
        </>}
        <DateTimeField label="Voting starts" value={startDate || data.startDate} onChange={setStartDate} />
        <DateTimeField label="Voting ends" value={endDate || data.endDate} onChange={setEndDate} />
        <Btn label="Update voting window" variant="ghost" disabled={busy} onPress={() => void act(async () => {
          await updateElectionWindow(id, startDate || data.startDate, endDate || data.endDate);
          setStartDate(''); setEndDate('');
        })} />
      </>}
      {data.owner && <Btn label="Schedule voting" variant="secondary" disabled={busy} onPress={() => Alert.alert('Schedule election?',
        'This freezes the approved candidates and current electorate. Nominations close and voting opens at the planned start time.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Schedule', onPress: () => void act(() => scheduleElection(id)) },
        ])} />}
    </>}
    {data?.canCancel && <Btn label="Cancel election" variant="ghost" disabled={busy} onPress={() => Alert.alert('Cancel this election?',
      'It will stop accepting ballots and cannot be reopened.', [
        { text: 'Keep election', style: 'cancel' }, { text: 'Cancel election', style: 'destructive', onPress: () => void act(() => cancelElection(id)) },
      ])} />}
  </Card>;
}
