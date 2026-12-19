import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Share, View } from 'react-native';
import { delivery } from '../node/api/delivery';
import { labelDecisionExplanation } from '../vendor/core/decisions';
import { Btn, Callout, Card, Empty, Field, Loading, StatusChip, Txt } from '../ui';
import { useNav } from '../nav';

export function DeliveryScreen({ communityId, sourceType, sourceId }: { communityId: string; sourceType?: string; sourceId?: string }) {
  const nav = useNav();
  const [institutions, setInstitutions] = useState<Record<string, any>[] | null>(null);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [destination, setDestination] = useState('');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [mode, setMode] = useState<'manual' | 'email' | 'webhook'>('manual');
  const [editing, setEditing] = useState<string>();
  const [showForm, setShowForm] = useState(false);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const api = delivery();
    setInstitutions(await api.listInstitutions(communityId));
    setSubmissions(await api.list(communityId));
  }, [communityId]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  useEffect(() => { void act(load); }, [load]);
  const suggest = () => Alert.alert('Propose sending these results?', 'This starts a separate community vote. Nothing is sent now. The source text, results and destination are snapshotted.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Start approval vote', onPress: () => void act(async () => {
      if (!sourceType || !sourceId) return;
      await delivery().suggest({ communityId, sourceType, sourceId, institutionId: destination }); await load();
    }) },
  ]);
  return <View>
    <Callout tone="info" title="Community delivery">Approval authorizes sharing a results package. It does not prove that the recipient accepted it. Email and webhook adapters are not available; manual delivery is a person’s action.</Callout>
    {!!error && <Callout tone="warning" title="Could not complete">{error}</Callout>}
    {!institutions && busy && <Loading label="Loading institutions and submissions" />}
    <Btn label="Refresh" variant="ghost" disabled={busy} onPress={() => void act(load)} />
    {sourceType && sourceId && <Card>
      <Txt variant="h2">Suggest sending completed results</Txt>
      {institutions?.length === 0 && <Txt variant="note">Add a destination below first.</Txt>}
      {institutions?.map(item => <Btn key={item.id} label={`${item.name}${item.id === destination ? ' · Selected' : ''}`} variant={item.id === destination ? 'primary' : 'secondary'} onPress={() => setDestination(item.id)} />)}
      <Btn label="Start submission approval vote" disabled={busy || !destination} onPress={suggest} />
    </Card>}
    <Txt variant="h2">Institutions & destinations</Txt>
    <Btn label={showForm ? 'Cancel editing' : 'Add destination'} variant="secondary" disabled={busy} onPress={() => {
      setShowForm(!showForm); setEditing(undefined); setName(''); setTarget(''); setMode('manual');
    }} />
    {showForm && <Card>
      <Field label="Institution name" value={name} onChangeText={setName} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['manual', 'email', 'webhook'] as const).map(value => <Btn key={value} label={value === 'manual' ? 'Manual delivery' : `${value} (not connected)`}
          variant={value === mode ? 'primary' : 'secondary'} disabled={busy} onPress={() => setMode(value)} />)}
      </View>
      <Field label={mode === 'manual' ? 'Destination / delivery instructions' : mode === 'email' ? 'Email destination' : 'HTTPS webhook destination'} value={target} onChangeText={setTarget} multiline />
      <Txt variant="note">These destination details are community records. Do not enter passwords, API keys or webhook secrets.</Txt>
      <Btn label="Save destination" disabled={busy} onPress={() => void act(async () => {
        await delivery().saveInstitution(communityId, { name, target, deliveryType: mode }, editing); setShowForm(false); await load();
      })} />
    </Card>}
    {institutions?.map(item => <Card key={item.id}>
      <Txt variant="h2">{item.name}</Txt><Txt variant="note" selectable>{item.deliveryType}: {item.target}</Txt>
      <Btn label="Edit destination" variant="ghost" disabled={busy} onPress={() => {
        setEditing(item.id); setName(item.name); setTarget(item.target); setMode(item.deliveryType); setShowForm(true);
      }} />
      <Btn label="Deactivate destination" variant="ghost" disabled={busy} onPress={() => Alert.alert('Deactivate destination?', 'Existing submission snapshots are preserved. New submissions cannot use this destination.', [
        { text: 'Keep destination', style: 'cancel' }, { text: 'Deactivate', onPress: () => void act(async () => { await delivery().removeInstitution(communityId, item.id); await load(); }) },
      ])} />
    </Card>)}
    <Txt variant="h2">Submission decisions</Txt>
    {!!institutions && submissions.length === 0 && <Empty>No submissions yet. Open a completed poll or proposal to suggest sending its results.</Empty>}
    {submissions.map(item => <Card key={item.id}>
      <Txt variant="h2">{item.title}</Txt><StatusChip label={item.status} />
      <Txt variant="note">To {item.institutionName} · {item.votes.length} approval vote{item.votes.length === 1 ? '' : 's'} · {item.electorate.length} eligible account{item.electorate.length === 1 ? '' : 's'}</Txt>
      <Txt variant="note">{labelDecisionExplanation(item.content?.results?.outcome, item.content?.results?.options ?? [])}</Txt>
      <Btn label="View source" variant="ghost" onPress={() => item.sourceType === 'proposal'
        ? nav.navigate('proposal', { id: item.sourceId }) : nav.navigate('vote', { kind: 'poll', id: item.sourceId })} />
      <Btn label="Preview package" variant="secondary" onPress={() => setPreview(JSON.stringify({ title: item.title, destination: item.institution,
        content: item.content, status: item.status, deliveryNote: item.deliveryNote }, null, 2))} />
      {(item.status === 'voting' || typeof item.myApproval === 'boolean') && <Txt variant="note" accessibilityLiveRegion="polite">
        {typeof item.myApproval === 'boolean' ? `Your choice: ${item.myApproval ? 'Approve sending' : 'Do not approve sending'}.` : 'You have not cast an approval vote from this account.'}
      </Txt>}
      {item.status === 'voting' && <>
        <Txt variant="note">Approval voting ends {new Date(item.voteEndsAt).toLocaleString()}. These approval votes identify accounts.</Txt>
        <Btn label="Approve sending" variant={item.myApproval === true ? 'primary' : 'secondary'} disabled={busy} onPress={() => void act(async () => { await delivery().vote(item.id, true); await load(); })} />
        <Btn label="Do not approve sending" variant={item.myApproval === false ? 'primary' : 'secondary'} disabled={busy} onPress={() => void act(async () => { await delivery().vote(item.id, false); await load(); })} />
      </>}
      {['approved', 'submitted'].includes(item.status) && <Btn label="Share approved package" variant="secondary" disabled={busy} onPress={() => Alert.alert('Share the results package?',
        'This hands the approved text, results and destination to an app you select. Review the package first; sharing does not mark it delivered.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Choose app', onPress: () => void act(() => Share.share({ message: JSON.stringify({ title: item.title, destination: item.institution, content: item.content }, null, 2) })) },
        ])} />}
      {item.status === 'approved' && item.mine && item.institution?.deliveryType === 'manual' && <>
        <Field label="Delivery note (optional)" value={note} onChangeText={setNote} multiline />
        <Btn label="Record manual delivery" variant="ghost" disabled={busy} onPress={() => Alert.alert('Confirm manual delivery?', 'Only confirm if you actually sent or delivered the package. This is your attestation, not proof of receipt.', [
          { text: 'Not yet', style: 'cancel' }, { text: 'I delivered it', onPress: () => void act(async () => { await delivery().markSubmitted(item.id, note); setNote(''); await load(); }) },
        ])} />
      </>}
      {!!item.deliveryNote && <Txt variant="note">Delivery note: {item.deliveryNote}</Txt>}
    </Card>)}
    {preview !== null && <Card><Txt variant="h2">Package preview</Txt><Txt variant="note" selectable>{preview}</Txt><Btn label="Close preview" variant="ghost" onPress={() => setPreview(null)} /></Card>}
  </View>;
}
