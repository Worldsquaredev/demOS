import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { advancePoll, editPollDraft, publishPoll, type VoteDetail } from '../node/api/votes';
import { Btn, Callout, Card, Field, Txt } from '../ui';

export function PollControls({ vote, onChanged }: { vote: VoteDetail; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [options, setOptions] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (vote.kind !== 'poll' || !vote.ownedByMe || vote.storedStatus === 'ARCHIVED') return null;
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await action(); await onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const beforeDeadline = !!vote.endDate && Date.parse(vote.endDate) > Date.now();
  return <Card>
    <Txt variant="h2">Poll controls</Txt>
    {!!error && <Callout tone="warning" title="Poll action">{error}</Callout>}
    {vote.canPublish && <>
      {vote.context === 'poll' && <Btn label={editing ? 'Cancel draft edit' : 'Edit draft'} variant="secondary" disabled={busy} onPress={() => {
        if (!editing) { setTitle(vote.title); setDescription(vote.description); setOptions(vote.options.map(o => o.text).join('\n')); }
        setEditing(!editing);
      }} />}
      {editing ? <View>
        <Field label="Question" value={title} onChangeText={setTitle} />
        <Field label="Description" value={description} onChangeText={setDescription} multiline />
        <Field label="Answer options (one per line)" value={options} onChangeText={setOptions} multiline />
        <Btn label="Save draft changes" disabled={busy} onPress={() => void act(async () => {
          await editPollDraft(vote.id, title, description, options.split('\n')); setEditing(false);
        })} />
      </View> : <Btn label={busy ? 'Opening…' : 'Open voting'} disabled={busy} onPress={() => Alert.alert('Open this poll?',
        'The current electorate and options will be frozen. The community’s voting period sets the closing date.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Open voting', onPress: () => void act(() => publishPoll(vote.id)) },
        ])} />}
    </>}
    {vote.storedStatus === 'PUBLISHED' && <>
      {vote.anonymous && beforeDeadline && <Txt variant="note">Anonymous ballot reveal uses the published deadline. This poll can be finalized after that deadline, not cut short.</Txt>}
      <Btn label={beforeDeadline ? 'Close voting' : 'Finalize closed vote'} variant="ghost" disabled={busy || (vote.anonymous && beforeDeadline)} onPress={() => Alert.alert('Close this poll?',
        'It will stop accepting votes and cannot be reopened. Existing records and receipts remain in history.', [
          { text: 'Keep open', style: 'cancel' }, { text: 'Close voting', onPress: () => void act(() => advancePoll(vote.id, 'CLOSED')) },
        ])} />
    </>}
    {vote.storedStatus === 'CLOSED' && <Btn label="Archive poll" variant="ghost" disabled={busy} onPress={() => Alert.alert('Archive this poll?',
      'The result and signed history are retained. Archiving cannot reopen voting.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Archive', onPress: () => void act(() => advancePoll(vote.id, 'ARCHIVED')) },
      ])} />}
  </Card>;
}
