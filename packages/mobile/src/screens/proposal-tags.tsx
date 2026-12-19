import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { createPublicTag, tagCatalog, type PublicTag } from '../node/api/tags';
import { MAX_TAGS_PER_PROPOSAL } from '../vendor/core/tags';
import { Btn, Callout, Field, Txt } from '../ui';

export function ProposalTags({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [catalog, setCatalog] = useState<PublicTag[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => tagCatalog().then(setCatalog).catch(e => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => { void load(); }, []);
  return <View style={{ marginVertical: 12 }}>
    <Txt variant="h2">Tags</Txt>
    <Txt variant="note">Up to 20 tags. New tag names and their creator accounts are public, even for a private proposal. Never enter private information. Creating a tag writes a catalog entry immediately; discarding this proposal does not delete it.</Txt>
    {value.map(id => <Btn key={id} label={`Remove ${catalog.find(t => t.id === id)?.name ?? id}`} variant="secondary" disabled={busy} onPress={() => onChange(value.filter(t => t !== id))} />)}
    <Field label="Find or name a public tag" value={search} onChangeText={setSearch} />
    {catalog.filter(t => !value.includes(t.id) && t.name.toLowerCase().includes(search.toLowerCase())).slice(0, 12).map(t =>
      <Btn key={t.id} label={`Add ${t.name}`} variant="ghost" disabled={busy || value.length >= MAX_TAGS_PER_PROPOSAL} onPress={() => onChange([...value, t.id])} />)}
    <Btn label="Create public tag" variant="secondary" disabled={busy || !search.trim() || value.length >= MAX_TAGS_PER_PROPOSAL} onPress={async () => {
      setBusy(true); setError('');
      try { const tag = await createPublicTag(search); if (!value.includes(tag.id)) onChange([...value, tag.id]); setSearch(''); await load(); }
      catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      finally { setBusy(false); }
    }} />
    {!!error && <Callout tone="warning" title="Tags">{error}<Btn label="Retry tag catalog" variant="ghost" onPress={() => void load()} /></Callout>}
  </View>;
}
