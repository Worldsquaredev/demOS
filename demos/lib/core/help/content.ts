/**
 * Help & tips, shared by both apps (owner, 2026-12-21). One plain-language
 * library so the Windows and Android apps say the same thing. Written for
 * people who are not confident with technology: short sentences, everyday
 * words, the place to tap or click named exactly as it appears.
 *
 * Keep it true: when a round changes what an answer describes, update the
 * answer before the changelog, packaging and publishing (ALPHA.md step D).
 * `help.test.ts` checks the structure and the screen names it mentions.
 *
 * No platform APIs: the phone uses a vendored copy.
 */

export type HelpPlatform = 'desktop' | 'phone';

/** Text that differs by app; a plain string is the same on both. */
export type HelpText = string | { desktop: string; phone: string };

export interface HelpItem {
  id: string;
  q: string;
  a: HelpText[];
  /** Shown only in this app. */
  only?: HelpPlatform;
}

export interface HelpTopic {
  id: string;
  title: string;
  summary: string;
  items: HelpItem[];
}

/** Where things are, by app (the words on the screen). */
export const PLACES = {
  groups: { desktop: 'Groups', phone: 'Communities' },
  settings: { desktop: 'Settings (in the menu)', phone: 'Settings (bottom right)' },
} as const;

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'start',
    title: 'Getting started',
    summary: 'What demOS is, your account and your PIN.',
    items: [
      { id: 'what', q: 'What is demOS?', a: [
        'demOS is a free app for groups to share ideas, discuss them and make decisions together. Your group sets its own rules for how it decides.',
        'There is no company server in the middle. Your phone and computer keep your group’s records and pass them to the other members’ devices.',
      ] },
      { id: 'no-email', q: 'Why is there no email or password?', a: [
        'Your account lives on your devices, not on a website. Your device holds a secret key that proves it is you, and your PIN keeps that key locked when you are away.',
        'This means nobody can reset your account for you. Save a backup (see “Your devices and backup”) so you can get your account back if you lose your device.',
      ] },
      { id: 'pin', q: 'What is my PIN for?', a: [
        { desktop: 'demOS asks for your PIN when it starts, to unlock your account on this computer. Choose a PIN you will remember; it never leaves this device.', phone: 'demOS asks for your PIN (or your phone’s fingerprint or screen lock, if you chose that) to unlock your account. demOS locks itself again after 5 minutes away.' },
        'If you forget your PIN, only a backup can recover the account.',
      ] },
      { id: 'home', q: 'What is on Home?', a: [
        { desktop: '“My stuff” lists what you made or took part in: your proposals, polls you created or answered (until they close), meetings you set up and replies to you. “Activity” lists everything else from your groups, then Global. Click a title to open or close its list. The Activity page shows both together.', phone: 'The Activity list on Home shows your own things first (votes you answered, until they close, your proposals and meetings, replies to you), then everything else from your groups, then Global.' },
        'Within each list, meetings happening now come first, then whatever closes soonest, then the newest news. Tap or click the X on a row to hide it for today.',
      ] },
      { id: 'history', q: 'What are the numbers next to History?', a: [
        { desktop: 'They count what you took part in: proposals (yellow), polls (green), elections (violet) and moderation (orange). Click one to see those items on the History page, where you can search, sort and open anything still open, for example to change a vote.', phone: 'The four numbers at the top of Home count what you took part in: proposals (yellow), polls (green), elections (violet) and moderation (orange). Tap one to see those items, search them and open anything still open, for example to change a vote.' },
        'Only you can see them. They are worked out on your own device and never shared.',
      ] },
      { id: 'global', q: 'What is Global?', a: [
        'Global is a space every account belongs to. It has polls anyone can answer, for fun and to get to know each other. Nothing decided there binds anyone.',
      ] },
      { id: 'tours', q: 'Can I see the quick tours again?', a: [
        'Yes. Short tours show you around the first time you open Home, groups, a new poll, a new proposal, elections and invitations. Choose “Show the tours again” on this page to see them again.',
      ] },
    ],
  },
  {
    id: 'groups',
    title: 'Groups and invitations',
    summary: 'Find a group, join one with an invitation, or start your own.',
    items: [
      { id: 'find', q: 'How do I find a group?', a: [
        { desktop: 'Open Groups. Public groups are listed there, and you can search by name. Open one and choose Join.', phone: 'Open Communities (bottom of the screen). Public groups are listed there. Open one and tap Join.' },
        'Private groups are not listed. You join them with an invitation.',
      ] },
      { id: 'invite-join', q: 'Someone sent me an invitation. What do I do?', a: [
        '1. If you don’t have demOS yet, install it from demos.us.com/download and create your account.',
        { desktop: '2. Click the invite link you were sent. If demOS does not open, open it yourself, go to Groups, find “Join with an invite”, paste the link and choose Join.', phone: '2. Tap the invite link you were sent, or point your phone camera at the invite QR code and tap the link that appears. demOS opens the invitation. If it does not, open Communities, tap “Scan or paste an invite” and paste the link.' },
        '3. For a private group, a member approves your request. You then join automatically and demOS tells you. This can take a while if the person who invited you is offline.',
      ] },
      { id: 'invite-make', q: 'How do I invite someone?', a: [
        'Open your group, go to its rules and settings, and find “Invite people”. Create an invite link.',
        { desktop: 'Choose “Copy message with instructions” and send it by email or message, or let someone next to you scan the QR code with their phone camera.', phone: 'Tap “Share invite” to send it by message or email, or let someone next to you scan the QR code with their phone camera.' },
        'For a private group each link works once, for one person, and expires after 7 days. Their request appears under “Invite people”; approve it and they join automatically.',
        'The person who invites must have demOS running and connected for the request to arrive.',
      ] },
      { id: 'start-group', q: 'How do I start a group?', a: [
        { desktop: 'Open Groups and choose to create a group. demOS asks what kind of group it is and suggests rules that fit. You can change most rules later by proposing a change.', phone: 'Open Communities and tap “Start a community”. demOS asks what kind of group it is and suggests rules that fit. You can change most rules later by proposing a change.' },
      ] },
      { id: 'public-private', q: 'What is the difference between public and private groups?', a: [
        'A public group’s posts can be copied and read by any demOS device. Anyone can join.',
        'A private group’s content is locked so only its members’ devices can read it, and people join only by invitation. Members can still copy or share what they see.',
      ] },
      { id: 'group-links', q: 'Where can I find links to my group’s other channels?', a: [
        'Look for “Where we talk” on the group page. Members can propose adding or changing links. The links stay as they are until the group approves the change.',
      ] },
      { id: 'leave', only: 'phone', q: 'How do I leave a group?', a: [
        'Open the group, go to its rules and settings, and tap “Leave community”. What you already posted stays in the group’s records.',
      ] },
    ],
  },
  {
    id: 'deciding',
    title: 'Proposals, polls and elections',
    summary: 'Share an idea, discuss it, and decide together.',
    items: [
      { id: 'proposal', q: 'How do I share a proposal?', a: [
        'Open your group, go to Proposals and write your idea in sections. Save it, then share it with the group.',
        'Members can comment. Your group’s rules say how a proposal moves on, for example how long people have to respond.',
      ] },
      { id: 'second', q: 'What does “second” mean?', a: [
        'To second a proposal is to say it is worth deciding on. It does not mean you agree with it. Many groups need one or more seconds before a proposal goes to a decision.',
      ] },
      { id: 'poll', q: 'How do I run a poll?', a: [
        'Open your group and create a poll. Choose single choice, multiple choice or ranked choice, add the options and say when it closes.',
        'After it closes, the result shows how it was counted.',
      ] },
      { id: 'vote', q: 'How do I vote? Can I change my vote?', a: [
        'Open the poll or election, choose your answer and confirm. You can change your vote until voting closes; each change gives you a new receipt.',
        'You can vote only if you were a member when voting opened.',
      ] },
      { id: 'elections', q: 'Are elections official?', a: [
        'Elections in demOS are for your group’s own positions. They are an early version: results are not independently verified, so don’t use them for public office or anything legally binding.',
      ] },
      { id: 'challenge', q: 'What if we got a decision wrong?', a: [
        'Members can challenge a decision within the time your group’s rules allow, or propose something new. The original vote stays in the record.',
      ] },
    ],
  },
  {
    id: 'privacy',
    title: 'Voting privacy and what others see',
    summary: 'Who can see your votes, posts and name.',
    items: [
      { id: 'anonymous', q: 'Can people see how I voted?', a: [
        'Poll and election ballots carry nothing that names you. They travel through two other members’ devices so others cannot easily tell which device sent them.',
        'This protection is weaker in small groups (fewer than 5 voters) and has not been checked by outside experts yet. Moderation votes are not anonymous.',
      ] },
      { id: 'sending', q: 'Why does my vote say “Sending…”?', a: [
        'An anonymous ballot needs two other members’ devices to be online to pass it along. demOS keeps trying. If they stay offline until voting closes, the ballot may not count. Ask other members to open demOS.',
      ] },
      { id: 'name', q: 'Who sees my name?', a: [
        'Everyone in your groups sees your nickname. In a private group you can also share your real name with that group only. It is never shown in public groups.',
      ] },
      { id: 'receipt', q: 'What is a receipt?', a: [
        'A receipt is a code that lets you check your ballot was recorded and counted. Keep it private: together with your device, it can show how you voted.',
      ] },
    ],
  },
  {
    id: 'devices',
    title: 'Your devices and backup',
    summary: 'Use demOS on a phone and a computer, and never lose your account.',
    items: [
      { id: 'backup', q: 'Why should I save a backup?', a: [
        'Your account exists only on your devices. If you lose them, a backup is the only way to get your account back.',
        { desktop: 'Go to Settings, find Backup and save a backup file. Choose a passphrase you will remember and keep the file somewhere safe, such as a USB stick.', phone: 'Go to Settings, find Backup and tap “Save a new backup”. Choose a passphrase you will remember and keep the file somewhere safe.' },
        'A new backup replaces older ones: older backups stop working.',
      ] },
      { id: 'link', q: 'How do I use demOS on my phone and my computer?', a: [
        'Create your account on one device, then link the other to it. They then share your account and your groups.',
        { desktop: 'On the computer, open Settings, go to Devices and choose “Link a phone”. On the phone, choose “Link to my account on a computer” and scan the code the computer shows. Both devices need to be on the same Wi-Fi for this step.', phone: 'On the phone, choose “Link a computer” in Settings (or “Link to my account on a computer” when you first open demOS) and scan the code the computer shows. Both devices need to be on the same Wi-Fi for this step.' },
      ] },
      { id: 'locked', q: 'What does my device do while demOS is locked?', a: [
        { desktop: 'While demOS runs (also in the tray), this computer keeps syncing and relaying, and does its share of voting work: handing out voting tokens, confirming which ballots arrived and helping count results.', phone: 'While demOS is locked, this phone keeps syncing and relaying, and does its share of voting work: handing out voting tokens, confirming which ballots arrived and helping count results.' },
        'It uses a separate duty key for this. The duty key cannot vote for you, post, read private groups or change your account. Someone using your unlocked device could make it do that voting work, but nothing in your name.',
      ] },
      { id: 'new-device', q: 'I have a new phone or computer. What do I do?', a: [
        'If your old device still works, link the new one to it. If not, install demOS on the new device and choose “Restore account” with your backup file and passphrase.',
      ] },
      { id: 'lost', q: 'I lost my phone. What now?', a: [
        'On another device with your account, open Settings, go to Devices and choose Revoke next to the lost device, so it can no longer act for you. Then restore your account on a new phone from your backup.',
      ] },
    ],
  },
  {
    id: 'connection',
    title: 'Connection and missing content',
    summary: 'Why something hasn’t arrived yet, and how devices connect.',
    items: [
      { id: 'missing', q: 'I can’t see a post someone else made.', a: [
        'Your device shows only what it has received. Records travel between members’ devices, so something new can take a few minutes to arrive, longer if few members are online.',
        { desktop: 'Keep demOS running. You can check the connection under Settings.', phone: 'Keep demOS open for a moment, and check Settings > Network to see whether this phone is connected.' },
      ] },
      { id: 'anywhere', q: 'Does demOS work on mobile data and different networks?', a: [
        'Yes. Devices reach each other through Tor, a privacy network, so you don’t need the same Wi-Fi. On some networks Tor is blocked; then only devices on the same Wi-Fi can connect.',
        'Running demOS uses about 2 MB of data an hour.',
      ] },
      { id: 'background', q: 'Does demOS need to stay open?', a: [
        { desktop: 'When you close the window, demOS keeps running in the system tray (near the clock) so your group can still reach you. Choose Quit in the tray menu to stop it fully.', phone: 'demOS keeps working in the background with a quiet notification. After you restart your phone, open demOS once so it can start again. Android limits background work to about 6 hours a day; opening demOS resets this.' },
      ] },
      { id: 'support', q: 'What is “Support the network”?', a: [
        'demOS has no central server; members’ devices carry the network. With “Support the network” on, other people’s devices can reach yours to sync and to find each other. It helps everyone, especially new members.',
      ] },
      { id: 'helper', q: 'Can I support the network with a spare computer?', a: [
        'Yes. An optional helper node on 64-bit Linux or a Raspberry Pi helps reachable devices find each other and pass records along. It doesn’t need a demOS account.',
        { desktop: 'Go to Settings > Network > Updates & sharing and choose “Save helper bundle for offline sharing”. Copy the file to the Linux computer. You can also find the bundle and setup steps at demos.us.com/download/.', phone: 'Go to Settings > Network > Updates & sharing and choose “Share helper bundle offline”. Send the file to the Linux computer or save it to copy later. You can also find the bundle and setup steps at demos.us.com/download/.' },
      ] },
    ],
  },
  {
    id: 'updates',
    title: 'Updates and installing',
    summary: 'How demOS updates, and warnings you may see.',
    items: [
      { id: 'how', q: 'How does demOS update?', a: [
        'demOS checks for updates once a day and downloads them in the background. It always asks you before installing. Your groups and account are kept.',
        { desktop: 'When an update is ready, demOS shows it in Settings and offers to install it.', phone: 'When an update is ready, Home shows “ready to install”. By default the download waits for Wi-Fi.' },
      ] },
      { id: 'smartscreen', only: 'desktop', q: 'Windows says “Windows protected your PC”.', a: [
        'This warning appears because the demOS installer is not yet signed with a paid certificate. If you downloaded it from demos.us.com or our GitHub release page, choose “More info”, then “Run anyway”.',
      ] },
      { id: 'grey', only: 'desktop', q: 'The demOS window stays grey.', a: [
        'demOS needs a part of Windows called Microsoft Edge WebView2. Most computers have it. If yours does not, install the “WebView2 Runtime” from Microsoft’s website, then start demOS again.',
      ] },
      { id: 'unknown-apps', only: 'phone', q: 'Android asks about “unknown apps”.', a: [
        'The first time demOS installs an update, Android asks you to allow it. Tap Settings, turn on “Allow from this source”, go back and tap Install again. Android then asks you to confirm the update.',
      ] },
    ],
  },
  {
    id: 'safety',
    title: 'Safety and moderation',
    summary: 'Reporting content, and what can and cannot be removed.',
    items: [
      { id: 'flag', q: 'How do I report something that breaks the rules?', a: [
        'Flag it. Your group then reviews it and can vote to remove it. Who flagged it stays private; every report and its outcome is listed on the public moderation ledger.',
      ] },
      { id: 'delete', q: 'Can I delete what I posted?', a: [
        'You can edit or delete your own comments. Because records are copied to other members’ devices, removing your copy does not guarantee it is gone everywhere. Think before you share.',
      ] },
    ],
  },
  {
    id: 'words',
    title: 'Words used in demOS',
    summary: 'Short explanations of terms you will see.',
    items: [
      { id: 'glossary', q: 'What do these words mean?', a: [
        'Group (or community): the people you decide things with, and their shared space.',
        'Proposal: an idea written down for the group to discuss and decide on.',
        'Second: saying a proposal is worth deciding on (not that you agree).',
        'Consent: a decision passes unless someone has a serious objection.',
        'Quorum: the share of members who must take part for a vote to count.',
        'Relay: another member’s device that passes your anonymous ballot along.',
        'Backup: a file, protected by a passphrase, that restores your account.',
        'Tor: a privacy network demOS uses so devices can reach each other from anywhere.',
      ] },
    ],
  },
  {
    id: 'problem',
    title: 'Something not working?',
    summary: 'Tell us, and we will look at it.',
    items: [
      { id: 'report', q: 'How do I report a problem?', a: [
        { desktop: 'Choose “Report a problem” on this page. You see exactly what will be sent and choose what to include. It opens an email to the team; nothing is sent until you send it.', phone: 'Tap “Report a problem” on this page. You see exactly what will be sent and choose what to include. It opens an email to the team; nothing is sent until you send it.' },
      ] },
    ],
  },
];

/** The text for one app. */
export const helpText = (t: HelpText, platform: HelpPlatform): string => (typeof t === 'string' ? t : t[platform]);

/** The topics and items one app shows, with its own wording. */
export function helpFor(platform: HelpPlatform): Array<{ id: string; title: string; summary: string; items: Array<{ id: string; q: string; a: string[] }> }> {
  return HELP_TOPICS.map((t) => ({
    id: t.id, title: t.title, summary: t.summary,
    items: t.items.filter((i) => !i.only || i.only === platform).map((i) => ({ id: i.id, q: i.q, a: i.a.map((x) => helpText(x, platform)) })),
  })).filter((t) => t.items.length);
}
