/**
 * Ported from demos/app/lib/feature-status.ts — the single source of truth
 * for what demOS can do today (Charter Art. III/VII: trust is earned by
 * labelling honestly). The site landing reads this so readiness labels
 * cannot drift from reality. `src/feature-status.test.ts` fails when this
 * copy diverges from the app original; update a status only when the
 * behavior has shipped and been verified.
 */
export type FeatureStatus = 'available' | 'early' | 'not-yet';

export interface Feature {
  key: string;
  title: string;
  description: string;
  status: FeatureStatus;
}

export const STATUS_LABEL: Record<FeatureStatus, string> = {
  available: 'Available',
  early: 'Early version',
  'not-yet': 'In progress',
};

export const FEATURES: Feature[] = [
  {
    key: 'communities',
    title: 'Start or join a community',
    description: 'A home for your group’s proposals, polls, meetings, records and rules, alongside Global, a space every account belongs to.',
    status: 'available',
  },
  {
    key: 'polls',
    title: 'Run quick polls',
    description: 'Single choice, multiple choice or ranked choice, with how the result was counted.',
    status: 'available',
  },
  {
    key: 'rules',
    title: 'Set your own rules',
    description: 'Propose and vote on rule changes under the community’s voting rules, with thresholds, timing and quorum enforced automatically.',
    status: 'available',
  },
  {
    key: 'discussion',
    title: 'Talk it through',
    description: 'Comment and reply on proposals, polls and elections, and edit or delete your own words.',
    status: 'available',
  },
  {
    key: 'anonymous-voting',
    title: 'Vote anonymously',
    description: 'Ballots carry nothing that identifies you and travel through two relay devices, with weaker protection in small groups and networks, and the design has not been externally audited.',
    status: 'available',
  },
  {
    key: 'receipts',
    title: 'Check your vote',
    description: 'Your receipt is your ballot’s record ID, a lookup key (not yet a cryptographic proof) that lets anyone holding the records check your ballot was counted.',
    status: 'available',
  },
  {
    key: 'meetings',
    title: 'Meetings and records',
    description: 'Schedule meetings with a link and keep minutes and documents in one place.',
    status: 'available',
  },
  {
    key: 'proposals',
    title: 'Share proposals',
    description: 'Write a proposal in sections and put it in front of your community.',
    status: 'available',
  },
  {
    key: 'editing',
    title: 'Edit a proposal after saving',
    description: 'Authors and editors can revise saved proposals with visible revision history until voting opens.',
    status: 'available',
  },
  {
    key: 'uploads',
    title: 'File uploads',
    description: 'Attach up to 10 files to a saved proposal.',
    status: 'available',
  },
  {
    key: 'elections',
    title: 'Hold elections',
    description: 'Run first-past-the-post, majority or ranked-choice elections in a community with anonymous ballots, though results are not independently verified and are not for public office.',
    status: 'available',
  },
  {
    key: 'submissions',
    title: 'Send decisions to institutions',
    description: 'Record institutions, get the community’s approval to send a completed decision, and deliver the results package by hand (email and webhook delivery are not available yet).',
    status: 'early',
  },
  {
    key: 'own-data',
    title: 'Your data on your own devices',
    description: 'Your records are signed and kept on your own devices, which sync with each other, and private-community content is encrypted so only that community can read it.',
    status: 'available',
  },
  {
    key: 'anywhere',
    title: 'Connect from any network',
    description: 'Your devices sync through Tor from different networks with no setup, using about 2 MB an hour while running, and where Tor is blocked only devices on the same network connect.',
    status: 'early',
  },
  {
    key: 'invites',
    title: 'Invite people with a link or QR code',
    description: 'Private-group links work once and a member approves each request, and the device that made the link must be online.',
    status: 'early',
  },
  {
    key: 'moderation',
    title: 'Community moderation',
    description: 'Everyone can flag content, and the community votes on removal under its own rules, with every report on a public ledger.',
    status: 'available',
  },
  {
    key: 'account-review',
    title: 'Review suspected non-human accounts',
    description: 'Suspected non-human accounts face a timed challenge and an attributed panel vote with appeal; it is not an automated humanity test and has not been externally audited.',
    status: 'early',
  },
  {
    key: 'apps',
    title: 'Phone and desktop apps',
    description: 'The Windows and Android beta apps are available to download.',
    status: 'available',
  },
];

export const featuresByStatus = (status: FeatureStatus) => FEATURES.filter((f) => f.status === status);
