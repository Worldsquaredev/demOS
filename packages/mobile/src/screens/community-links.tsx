// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
/**
 * Group screen: the "Where we talk" row of exterior comms links, and the
 * form that proposes a change to the group. Mirrors
 * demos/app/components/community/community-links.tsx.
 */
import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { proposeLinksChange, type CommunityDetail } from '../node/api';
import { linksDecisionRules } from '../vendor/core/records/rules';
import {
  diffLinks, isLinkUrl, linkLabel, normalizeLinkUrl, MAX_LINKS_PER_CHANGE, type CommunityLink,
} from '../vendor/core/records/links';
import { Btn, Callout, Field, Txt } from '../ui';
import { useNav } from '../nav';

interface Row { url: string; label: string }

export function CommunityLinksRow({ community, onSent }: {
  community: CommunityDetail; onSent: () => void;
}) {
  const nav = useNav();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { links, rules, place } = community;
  const isMember = community.myRole === 'owner' || community.myRole === 'member';
  const canPropose = isMember && community.closed !== 'archived';
  if (community.id === 'global' || !links || (!isMember && links.links.length === 0)) return null;
  const current = links.links;
  const method = rules ? linksDecisionRules(rules, !!place).decisionMethod : 'consent';
  const decidedBy = method === 'majority' || method === 'supermajority' ? 'a group vote' : 'group consent';

  const edit = (i: number, patch: Partial<Row>) =>
    setRows((r) => r && r.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  const send = async () => {
    const next: CommunityLink[] = (rows ?? [])
      .filter((r) => r.url.trim())
      .map((r) => ({ url: normalizeLinkUrl(r.url), ...(r.label.trim() ? { label: r.label.trim().slice(0, 40) } : {}) }));
    const change = diffLinks(current, next);
    if (next.some((l) => !isLinkUrl(l.url))) return setError('Each link needs a web address starting with https://');
    if (new Set(next.map((l) => l.url)).size !== next.length) return setError('The same address is listed twice');
    if (!change) return setError('Nothing has changed yet');
    if ((change.set?.length ?? 0) + (change.remove?.length ?? 0) > MAX_LINKS_PER_CHANGE) {
      return setError(`Change at most ${MAX_LINKS_PER_CHANGE} links at a time`);
    }
    setError('');
    setBusy(true);
    try {
      await proposeLinksChange(community.id, change);
      setRows(null);
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginBottom: 10 }}>
      <Txt variant="label">WHERE WE TALK</Txt>
      {current.length === 0 && <Txt variant="note">No links yet.</Txt>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
        {current.map((link) => (
          <Btn key={link.url} variant="ghost" label={`${linkLabel(link)} ↗`}
            onPress={() => void Linking.openURL(link.url).catch(() => setError('Could not open that link'))} />
        ))}
      </View>
      {links.pending.map((p) => (
        <Btn key={p.proposalId} variant="secondary" label="A change is waiting for the group"
          onPress={() => nav.navigate('proposal', { id: p.proposalId })} />
      ))}
      {canPropose && rows === null && (
        <>
          <Txt variant="note">{`Adding or changing a link is decided by ${decidedBy}.`}</Txt>
          <Btn variant="ghost" label="Propose a change" onPress={() => {
            setError('');
            setRows(current.length
              ? current.map((l) => ({ url: l.url, label: l.label ?? '' }))
              : [{ url: '', label: '' }]);
          }} />
        </>
      )}
      {canPropose && rows !== null && (
        <View style={{ gap: 4 }}>
          <Txt variant="note">{`Your change goes to the group and is decided by ${decidedBy}. The links stay as they are until it passes.`}</Txt>
          {rows.map((row, i) => (
            <View key={i}>
              <Field label={`Link ${i + 1} address`} value={row.url} keyboardType="url"
                placeholder="https://your-group.slack.com" onChangeText={(url) => edit(i, { url })} />
              <Field label={`Link ${i + 1} name (optional)`} value={row.label}
                onChangeText={(label) => edit(i, { label })} />
              <Btn variant="ghost" label={`Remove link ${i + 1}`}
                onPress={() => setRows((r) => r && r.filter((_, j) => j !== i))} />
            </View>
          ))}
          <Btn variant="secondary" label="Add another link"
            onPress={() => setRows((r) => [...(r ?? []), { url: '', label: '' }])} />
          <Btn label={busy ? 'Sending…' : 'Send to the group'} disabled={busy} onPress={() => void send()} />
          <Btn variant="ghost" label="Cancel" onPress={() => setRows(null)} />
        </View>
      )}
      {!!error && <Callout tone="warning">{error}</Callout>}
    </View>
  );
}
