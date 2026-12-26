import Link from 'next/link';
import type { ReactNode } from 'react';
import { releaseData } from '../../src/lib/releases';
import { Qa } from '../../src/components/qa';
import { CharterButton } from '../../src/components/charter-dialog';
import { Laptop, Smartphone } from '../../src/components/icons';

/**
 * "Explore the technology": the plain-language account behind "The
 * network is us". Each topic stands alone; the first paragraph is always
 * visible and the question opens in place. It describes what the
 * published apps do and says what is still being learned; it promises no
 * uptime, delivery, anonymity or scale beyond that.
 */

export const metadata = {
  title: 'Explore the technology behind demOS',
  description: 'How demOS devices find one another, share and check records, keep ballots private, and what is still being learned.',
};

interface Topic { id: string; title: string; text: string; questions: Array<{ q: string; a: string }>; visual?: ReactNode }

function ProposalVisual() {
  const devices: Array<{ icon: typeof Smartphone; name: string; state: string; late?: boolean }> = [
    { icon: Smartphone, name: 'Your phone', state: 'Has the revised proposal' },
    { icon: Laptop, name: 'A neighbor’s computer', state: 'Has the revised proposal' },
    { icon: Smartphone, name: 'A phone that was offline', state: 'Reconnects and receives the update', late: true },
  ];
  return (
    <figure className="card card-pad tech-visual">
      <div className="mock-head"><span className="display-strong">Community garden expansion</span><span className="badge">Example</span></div>
      <ul className="tech-devices">
        {devices.map((d) => (
          <li key={d.name} className={d.late ? 'tech-device tech-device-late' : 'tech-device'}>
            <d.icon size={22} />
            <span><strong>{d.name}</strong><span className="muted">{d.state}</span></span>
          </li>
        ))}
      </ul>
      <figcaption className="muted">One proposal, three devices. Each keeps its own copy and passes on what the others are missing.</figcaption>
    </figure>
  );
}

const TOPICS: Topic[] = [
  {
    id: 'finding', title: 'Finding one another',
    text: 'Participating phones and computers find other devices and exchange information. Nearby devices can connect over a local network, even when the internet is unavailable.',
    questions: [{ q: 'Does every device have to be online together?', a: 'Devices can catch up as they reconnect, provided a reachable device has the records they need. Some activities, including anonymous voting, depend on other devices being available at the right time.' }],
  },
  {
    id: 'records', title: 'Where a proposal lives',
    text: 'A proposal can reach your device while its author is away. Participating devices store records and share updates. As the garden proposal changes, members can follow its revision history.',
    questions: [{ q: 'What does syncing do?', a: 'When devices connect, they can exchange records they’re missing. One person’s screen may show a change before another’s does. Private community content is encrypted for members.' }],
    visual: <ProposalVisual />,
  },
  {
    id: 'checking', title: 'Checking a record',
    text: 'A digital signature lets a device check whether a signed record has changed and whether it matches the key that signed it.',
    questions: [{ q: 'What does that tell me about the author?', a: 'A valid signature alone can’t tell you who is behind an account or whether a claim is true. Members still need to examine the proposal and the information behind it.' }],
  },
  {
    id: 'ballots', title: 'Keeping ballots private',
    text: 'A group needs to know which ballots count. Your choice should remain your own. demOS separates eligibility checks from ballot counting and uses two relay devices to pass along anonymous ballots.',
    questions: [{ q: 'What can I check after voting?', a: 'Your receipt helps you look up your ballot in the records available to you. It isn’t independent proof of the whole result. In a small group, circumstances can still give people clues about how someone voted. Check the delivery status before voting closes. Late ballots don’t count.' }],
  },
  {
    id: 'contributing', title: 'What your device contributes',
    text: 'Your device can receive updates, share records and relay information for other people. Their devices can do the same for you. This shared work helps information move through the network.',
    questions: [
      { q: 'What does that cost me?', a: 'Storing records takes space. Sharing and checking them uses data, processing power and battery. The amount varies with activity and connectivity. Check your device’s storage, battery and network settings to see what demOS uses.' },
      { q: 'What happens when I lock demOS?', a: 'When the app can keep running, it can continue syncing and relaying information while locked. A separate, limited key called a duty key lets it carry out background tasks. That key can’t cast your vote, post as you, read private community content or change your account.' },
      { q: 'Can I run a helper on a spare computer?', a: 'An optional helper on 64-bit Linux or Raspberry Pi can help devices find one another and exchange records when they can reach it. It doesn’t need an account or a screen. If your demOS app includes the helper bundle, you can copy it from Settings → Network → Updates & sharing and set it up without internet.' },
    ],
  },
  {
    id: 'offline', title: 'When a device goes offline',
    text: 'You can read records already on your device. Other members may continue sharing copies they have. When you reconnect, your view can catch up.',
    questions: [{ q: 'Will a record always be available?', a: 'Availability depends on which copies still exist and which devices can be reached. If the only device with a record is offline, you may have to wait. An account backup protects your access. Don’t assume it contains a complete archive of community records.' }],
  },
  {
    id: 'learning', title: 'What we’re still learning',
    text: 'Helping a small group reach a decision is different from keeping a very large number of devices up to date. As demOS develops, we need to understand how quickly information travels, what the work costs participating devices and how reliably ballots arrive before a deadline.',
    questions: [{ q: 'What would it take to serve larger communities?', a: 'We need evidence from different devices, network conditions and group sizes. A demonstration or a controlled test can answer some questions. It can’t establish how every community will experience demOS.' }],
  },
];

/** "Finding one another" once the latest release connects from anywhere. */
const FINDING_ANYWHERE: Topic = {
  id: 'finding', title: 'Finding one another',
  text: 'Participating phones and computers find one another and exchange information from any network, over Wi-Fi or mobile data. They connect through Tor, a network run by volunteers, so no demOS server sits in the middle. Nearby devices can also connect over a local network, even when the internet is unavailable.',
  questions: [
    { q: 'How does a new device find the network?', a: 'Through a starting point built into the app, a connection link someone shares, or an invite to a group. After that, devices pass along the addresses of others. A device’s network address isn’t linked to your account.' },
    { q: 'Does every device have to be online together?', a: 'Devices can catch up as they reconnect, provided a reachable device has the records they need. Some activities, including anonymous voting, depend on other devices being available at the right time.' },
  ],
};

export default function TechnologyPage() {
  const { wording } = releaseData();
  const topics = TOPICS.map((t) => (t.id === 'finding' && wording.anywhere ? FINDING_ANYWHERE : t));
  return (
    <div className="tech-page">
      <p className="tech-back"><Link href="/#trust">← Built to earn trust</Link></p>
      <p className="kicker">The technology behind <span className="keep-case">demOS</span></p>
      <h1 className="display-lg">The network is us.</h1>
      <p className="lede">
        When a neighbor proposes expanding the community garden, how does that idea get from their phone to yours?
        And how can you check what happened to it a month later? The answers start with the devices we already use.
      </p>
      {topics.map((t) => (
        <section key={t.id} id={t.id} className="section tech-topic" aria-labelledby={`tech-${t.id}`}>
          <h2 id={`tech-${t.id}`}>{t.title}</h2>
          <p>{t.text}</p>
          {t.visual}
          {t.questions.map((x) => <Qa key={x.q} q={x.q}><p>{x.a}</p></Qa>)}
          {t.id === 'contributing' && <p><a href="/download/#helper-node">Run a helper node</a></p>}
        </section>
      ))}
      <section className="section tech-topic" aria-labelledby="tech-see">
        <h2 id="tech-see">See for yourself</h2>
        <p>Explore the principles that guide demOS, the changes made in each release and the technical work behind them.</p>
        <div className="chip-row tech-links">
          <CharterButton />
          <Link href="/changelog/" className="btn btn-charter">What’s new</Link>
          {wording.sourceUrl && <a href={wording.sourceUrl} className="btn btn-charter">Source code</a>}
          {wording.docsUrl && <a href={wording.docsUrl} className="btn btn-charter">Technical documentation</a>}
        </div>
        <p className="tech-back"><Link href="/#trust">← Back to Built to earn trust</Link></p>
      </section>
    </div>
  );
}
