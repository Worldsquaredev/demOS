// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2025-2026 Josef Sellers and demOS contributors
/**
 * Round three (ADR 079), group screen: a place group's notice, or for any
 * other group the place-claim report count (a public label) and a link to
 * report it. Mirrors demos/app/components/community/place-status.tsx.
 */
import React, { useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { reportSummary, type ReportSummary } from '../node/api/moderation';
import { Btn, Callout, Txt } from '../ui';
import { useNav } from '../nav';
import { useTheme } from '../theme';
import { PLACE_GROUP_RULES_NOTE } from './communities';

export function PlaceStatus({ communityId, place }: {
  communityId: string;
  place: { name: string; via: 'claim' | 'review'; notice: string } | null | undefined;
}) {
  const t = useTheme();
  const nav = useNav();
  const [reports, setReports] = useState<ReportSummary | null>(null);
  useEffect(() => {
    if (place) return;
    let alive = true;
    void reportSummary(communityId, 'community').then((r) => { if (alive) setReports(r); }).catch(() => {});
    return () => { alive = false; };
  }, [communityId, place]);

  if (place) {
    return (
      <Callout tone="info" title="Place group · advisory">
        {`This group speaks for everyone in ${place.name}. ${place.notice} ${PLACE_GROUP_RULES_NOTE}`}
        {place.via === 'review' ? ' Members decided in a review that this group speaks for a place.' : ''}
      </Callout>
    );
  }
  const count = reports?.count ?? 0;
  return (
    <View>
      {count > 0 && (
        <Callout tone="warning" title={`Reported as speaking for a place · ${count} report${count === 1 ? '' : 's'}`}>
          {`${count === 1 ? 'A member says' : `${count} members say`} this group claims to speak for everyone in a place with its own government, but it was not created as a place group.`}
          {reports?.reviewOpen ? ' Members are reviewing it.' : ''}
          {reports?.reviewFailed ? ' Members reviewed it and decided it represents its own members.' : ''}
        </Callout>
      )}
      {!!reports?.reviewOpen && !!reports.reviewPollId && (
        <Btn label="See the review vote" variant="ghost"
          onPress={() => nav.navigate('vote', { kind: 'poll', id: reports.reviewPollId })} />
      )}
      {/* Subtle, as on the desktop (owner, 2026-12-21); the report screen explains it. */}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Report this group"
        onPress={() => nav.navigate('report', { targetId: communityId, targetType: 'community' })}
        style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ color: t.mutedForeground, fontSize: 13, textDecorationLine: 'underline' }}>Report</Text>
      </TouchableOpacity>
      <View style={{ height: 4 }} />
    </View>
  );
}
