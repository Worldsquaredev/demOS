/**
 * Revision history (pushed route) — list of proposalVersion records,
 * newest first (GET /api/proposals/[id]/versions shape). Tapping a row
 * expands that revision's snapshot read-only; nothing here is editable.
 */
import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { getProposal, restoreProposalRevision } from '../node/api/proposals';
import { useNav } from '../nav';
import { richTextToPlain } from '../vendor/core/rich-text';
import {
  ApiError, proposalHistory, type ProposalRevision,
} from '../node/api';
import { Btn, Card, Callout, Empty, ListRow, Loading, StatusChip, Txt } from '../ui';
import { shortDid } from './community';

export function ProposalVersionsScreen({ id }: { id: string }) {
  const [revs, setRevs] = useState<ProposalRevision[] | null>(null);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [canRestore, setCanRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const nav = useNav();

  useEffect(() => {
    void Promise.all([proposalHistory(id), getProposal(id)]).then(([history, proposal]) => {
      setRevs(history); setCanRestore(proposal.canEdit && !proposal.frozen);
    }).catch((e) => {
      setErr(e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e));
      setRevs([]);
    });
  }, [id]);

  if (revs === null) return err ? <Callout tone="warning" title="Could not load">{err}</Callout> : <Loading label="Loading revision history" />;
  if (revs.length === 0) {
    return <Empty>No stored revisions. A revision is written the first time this proposal is saved or edited.</Empty>;
  }

  return (
    <View>
      <Txt variant="h">Revision history</Txt>
      <Txt variant="note">
        Every saved edit becomes a permanent revision. The newest is what members see now.
      </Txt>
      {!!err && <Callout tone="warning" title="Revision action">{err}</Callout>}
      {revs.map((r) => {
        const open = openId === r.id;
        return (
          <View key={r.id} style={{ marginBottom: 10 }}>
            <ListRow
              title={`Version ${r.version} — ${r.title}`}
              meta={`${r.authorName ?? shortDid(r.authorId)} · ${r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'}`}
              trailing={r.version === revs[0]?.version ? <StatusChip label="Current" /> : undefined}
              accessibilityLabel={`Show version ${r.version} of ${r.title}`}
              onPress={() => setOpenId(open ? null : r.id)}
            />
            {open && (
              <Card style={{ padding: 12, marginTop: -4 }}>
                {!!r.description && <Txt variant="p" selectable>{richTextToPlain(r.description, true)}</Txt>}
                {r.sections.map((s, i) => (
                  <View key={i} style={{ marginBottom: 8 }}>
                    {!!s.title && <Txt variant="h2">{s.title}</Txt>}
                    <Txt variant="p" selectable style={{ marginBottom: 0 }}>{richTextToPlain(s.content, true)}</Txt>
                  </View>
                ))}
                {r.sections.length === 0 && !r.description && (
                  <Txt variant="note" style={{ marginBottom: 0 }}>This version has no body text.</Txt>
                )}
                {canRestore && r.id !== revs[0]?.id && <Btn label="Restore as a new revision" variant="secondary" disabled={busy} onPress={() => Alert.alert('Restore this text?',
                  'This restores the title, summary, sections and tags as a new revision. It does not erase history, change delivery mandates or restore local file bytes.', [
                    { text: 'Cancel', style: 'cancel' }, { text: 'Restore', onPress: async () => {
                      setBusy(true); setErr('');
                      try { await restoreProposalRevision(id, r.id); nav.replace('proposal', { id }); }
                      catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
                      finally { setBusy(false); }
                    } },
                  ])} />}
              </Card>
            )}
          </View>
        );
      })}
    </View>
  );
}
