/**
 * Product tours (owner, 2026-12-21): short coachmark walkthroughs that start
 * the first time someone opens a part of the app, so new members need no
 * one to show them around. Shared by both apps; each step names the element
 * it points at per app (`data-tour` on Windows, `useTourTarget` on the
 * phone). A step without a target, or whose target is not on screen, is
 * shown as a centred card.
 *
 * Keep tours true: when a round changes a screen a tour points at, update
 * the tour before the changelog, packaging and publishing (ALPHA.md step D).
 * `tours.test.ts` fails when a step's target no longer exists in an app.
 *
 * No platform APIs: the phone uses a vendored copy.
 */
import type { HelpPlatform, HelpText } from './content';

export type TourId = 'home' | 'groups' | 'group' | 'poll' | 'proposal' | 'proposal-page' | 'election' | 'invite';

export interface TourStep {
  title: HelpText;
  body: HelpText;
  /** The element to point at, per app; omitted for an introduction card. */
  target?: { desktop?: string; phone?: string };
}

export interface Tour { id: TourId; name: string; steps: TourStep[] }

export const TOURS: Tour[] = [
  {
    id: 'home', name: 'Getting around',
    steps: [
      { title: 'Welcome to demOS', body: 'This short tour shows you around. It takes less than a minute, and you can skip it at any time.' },
      { target: { desktop: 'nav-home', phone: 'tab-home' }, title: 'Home', body: { desktop: 'Home shows My stuff (what you made or took part in) and, below it, Activity: votes, meetings and news from your groups, most urgent first. Open Activity with its title.', phone: 'Home shows your own things first, then votes, meetings and news from your groups, most urgent first.' } },
      { target: { desktop: 'nav-groups', phone: 'tab-communities' }, title: { desktop: 'Groups', phone: 'Communities' }, body: 'Find and join groups here, use an invitation someone sent you, or start your own group.' },
      { target: { desktop: 'history', phone: 'history-stats' }, title: 'Your history',
        body: { desktop: 'These numbers count what you took part in: proposals, polls, elections and moderation. Only you can see them. Click one to find those items again.', phone: 'These numbers count what you took part in: proposals, polls, elections and moderation. Only you can see them. Tap one to find those items again.' } },
      { target: { desktop: 'nav-help', phone: 'tab-settings' }, title: { desktop: 'Help & tips', phone: 'Settings and help' },
        body: { desktop: 'Answers to common questions are here. You can also replay these tours from this page.', phone: 'Settings holds your backup, your devices and Help & tips, where you can also replay these tours.' } },
    ],
  },
  {
    id: 'groups', name: 'Finding a group',
    steps: [
      { target: { desktop: 'groups-invite', phone: 'groups-invite' }, title: 'Have an invitation?', body: { desktop: 'Paste the invite link you were sent here and choose Join. Clicking the link in your email or message also brings you here.', phone: 'Tapping the invite link you were sent, or scanning its QR code with your camera, brings you here. You can also paste the link.' } },
      { target: { desktop: 'groups-search', phone: 'groups-list' }, title: 'Public groups', body: 'Public groups are listed here. Open one to see what it is about, then join.' },
      { target: { desktop: 'groups-create', phone: 'groups-create' }, title: 'Start your own', body: 'Starting a group takes a minute. demOS asks what kind of group it is and suggests rules that fit. Your club, class, co-op or neighbourhood may already be here: look before you create it.' },
    ],
  },
  {
    id: 'group', name: 'Inside a group',
    steps: [
      { target: { desktop: 'group-tabs', phone: 'group-tabs' }, title: 'Everything in one place', body: 'Discuss proposals, decide with polls and elections, and keep meetings and records, all inside the group.' },
      { title: 'Where we talk', body: 'A group can list links to its other channels on this page. Members can propose changes, and the links only update if the group approves.' },
      { target: { desktop: 'group-settings', phone: 'group-settings' }, title: 'Rules and invitations', body: 'See how your group decides, propose changes to its rules, and invite people.' },
    ],
  },
  {
    id: 'poll', name: 'Making a poll',
    steps: [
      { target: { desktop: 'poll-question', phone: 'poll-question' }, title: 'Ask one clear question', body: 'Short, neutral questions get the clearest answers.' },
      { target: { desktop: 'poll-options', phone: 'poll-options' }, title: 'Add the choices', body: 'Every option looks the same on the ballot, so no choice is favoured. Ranked choice lets people put options in order.' },
      { target: { desktop: 'poll-submit', phone: 'poll-submit' }, title: 'Open the poll', body: 'Members can vote until it closes. Then the result shows how it was counted.' },
    ],
  },
  {
    id: 'proposal', name: 'Writing a proposal',
    steps: [
      { target: { desktop: 'proposal-title', phone: 'proposal-title' }, title: 'Name your idea', body: 'A short title helps people see at a glance what you are proposing.' },
      { target: { desktop: 'proposal-body', phone: 'proposal-body' }, title: 'Explain it', body: 'Say what you propose and why. Sections make longer proposals easier to read and discuss.' },
      { target: { desktop: 'proposal-save', phone: 'proposal-save' }, title: 'Save, then share', body: 'Members can comment and second it. Your group’s rules decide what happens next.' },
    ],
  },
  {
    // Was the "Seconding means worth a vote" tip (tips were folded into the tours, 2026-12-21).
    id: 'proposal-page', name: 'Reading a proposal',
    steps: [
      { target: { desktop: 'proposal-second', phone: 'proposal-second' }, title: 'Seconding means “worth a vote”', body: 'A second doesn’t mean you agree, only that the group should decide on it. You can still vote against it later.' },
    ],
  },
  {
    id: 'election', name: 'Holding an election',
    steps: [
      { target: { desktop: 'election-form', phone: 'election-form' }, title: 'Fill a position', body: 'Name the position, choose how votes are counted and when voting happens.' },
      { target: { desktop: 'election-submit', phone: 'election-submit' }, title: 'An early version', body: 'Ballots are anonymous, but results are not independently verified. Use elections for your group’s own positions, not for public office.' },
    ],
  },
  {
    id: 'invite', name: 'Inviting people',
    steps: [
      { target: { desktop: 'invite-create', phone: 'invite-create' }, title: 'Invite people', body: 'Create a link, then send it or let someone scan the QR code with their phone camera. In a private group you approve each person, and they join automatically.' },
    ],
  },
];

export const tourById = (id: TourId): Tour | undefined => TOURS.find((t) => t.id === id);

/** The steps one app shows, with its wording and its target. */
export function tourSteps(id: TourId, platform: HelpPlatform): Array<{ title: string; body: string; target?: string }> {
  const pick = (t: HelpText) => (typeof t === 'string' ? t : t[platform]);
  return (tourById(id)?.steps ?? []).map((s) => ({ title: pick(s.title), body: pick(s.body), target: s.target?.[platform] }));
}

/* ---------- "seen" state: a set of tour ids, stored per device ---------- */

export function parseSeen(raw: string | null | undefined): Set<TourId> {
  try { const v = JSON.parse(raw ?? '[]'); return new Set(Array.isArray(v) ? v.filter((x) => TOURS.some((t) => t.id === x)) : []); } catch { return new Set(); }
}
export const serializeSeen = (seen: Set<TourId>): string => JSON.stringify([...seen].sort());
