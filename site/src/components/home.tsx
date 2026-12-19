import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Entry } from '../lib/changelog';
import { TESTING_NOTICE } from '../lib/site-facts';
import type { Wording } from '../lib/publication';
import { DownloadButton } from './download-button';
import { Reveal } from './reveal';
import { Ribbons } from './ribbons';
import { SmoothScrollLink } from './smooth-scroll-link';
import { CharterButton } from './charter-dialog';
import { TryItDemo } from './try-it';
import { WhatsNewLink } from './whats-new';
import { IntroduceButton } from './introduce';
import { NetworkVisual } from './network-visual';
import { Qa } from './qa';
import {
  ArrowDown, ArrowRight, Check, CheckCircle2, Eye, EyeOff, FileText, HardDriveDownload,
  LineChart, ListChecks, MessagesSquare, Network, Scale, ScrollText, ShieldCheck, Sparkles, Users,
} from './icons';

/**
 * The landing page. Page order (website brief, 2026-12-17): hero, What's
 * possible, How it works, Built to earn trust (with the network), demOS in
 * action, Try it now, From one group to many, Bring your group in.
 * Honesty rules: example visuals are labelled "Example", questions open in
 * place as native disclosures, and every claim that depends on a release
 * or on publication comes from `wording` (src/lib/publication.ts).
 */

type ChipTone = 'teal' | 'violet' | 'blue' | 'amber' | 'coral' | 'neutral';
type IconType = (p: { size?: number; className?: string }) => ReactNode;

function IconChip({ icon: Icon, tone = 'neutral', size = 'md' }: { icon: IconType; tone?: ChipTone; size?: 'sm' | 'md' | 'lg' }) {
  const px = size === 'sm' ? 16 : size === 'lg' ? 24 : 20;
  return (
    <span aria-hidden="true" className={`icon-chip icon-${size} tone-${tone}`}>
      <Icon size={px} />
    </span>
  );
}

/* ---------------- Hero ---------------- */

const STACK_IDEAS = [
  { left: '8%', top: '14%', tone: 'stack-violet', delay: '0s' },
  { left: '34%', top: '8%', tone: 'stack-blue', delay: '1.2s' },
  { left: '62%', top: '16%', tone: 'stack-amber', delay: '0.6s' },
  { left: '22%', top: '52%', tone: 'stack-teal', delay: '1.8s' },
  { left: '52%', top: '50%', tone: 'stack-coral', delay: '2.4s' },
];

function StackBubble({ tone, style }: { tone: string; style?: React.CSSProperties }) {
  return (
    <span className="stack-bubble" style={style}>
      <span className={`stack-dot ${tone}`} />
      <span className="stack-lines">
        <span className="stack-line" />
        <span className="stack-line stack-line-short" />
      </span>
    </span>
  );
}

/** Decorative hero visual: many ideas (top) are organized in the open
 *  (middle) into one shared decision (bottom). aria-hidden: "How it
 *  works" tells the same story in words. */
function TransformationStack() {
  return (
    <div aria-hidden="true" className="stack">
      <div className="stack-glow" />
      <div className="stack-plane" style={{ top: '2%' }}>
        {STACK_IDEAS.map((idea, i) => (
          <span
            key={i}
            className="anim-float"
            style={{ position: 'absolute', left: idea.left, top: idea.top, width: '36%', animationDelay: idea.delay }}
          >
            <StackBubble tone={idea.tone} style={{ width: '100%' }} />
          </span>
        ))}
      </div>
      <div className="stack-plane stack-plane-middle" style={{ top: '35%' }}>
        {['stack-blue', 'stack-coral'].map((tone) => (
          <span key={tone} className="stack-card">
            <span className={`stack-card-tag ${tone}`} />
            <span className="stack-line" />
            <span className="stack-line" style={{ width: '80%' }} />
            <span className="stack-line" style={{ width: '60%' }} />
          </span>
        ))}
      </div>
      <div className="stack-plane stack-plane-bottom" style={{ top: '67%' }}>
        <span className="stack-check">
          <Check size={34} />
        </span>
      </div>
    </div>
  );
}

export const HERO_GROUPS = [
  'Student organizations', 'Neighborhoods', 'Nonprofits',
  'Co-ops', 'Small businesses', 'Labor unions',
  'Movements', 'Committees', 'Associations',
];

function Hero({ latest, wording }: { latest: Entry; wording: Wording }) {
  return (
    <section aria-labelledby="hero-title" className="act-hero bleed">
      <div className="hero-ribbons" aria-hidden="true">
        <Ribbons idPrefix="hero" />
      </div>
      <div aria-hidden="true" className="hero-veil" />
      <div aria-hidden="true" className="hero-veil-bottom" />
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="kicker-night">Ideas · Discussion · Decisions</p>
          <h1 id="hero-title" className="display-xl night-h">
            Turn shared dreams into <span className="text-gradient-brand">shared decisions.</span>
          </h1>
          <p className="hero-lede">demOS makes it easier for people to organize effectively, together.</p>
          <div className="hero-groups-wrap">
            <ul className="hero-lede hero-groups hero-groups-9">
              {HERO_GROUPS.map((g) => <li key={g}>{g}</li>)}
            </ul>
            <div className="hero-actions centered-actions hero-primary-actions">
              <SmoothScrollLink href="#possible" className="btn btn-inverse btn-lg">
                See what’s possible <ArrowDown size={16} />
              </SmoothScrollLink>
              <DownloadButton />
            </div>
            {/* A div, not a p: the panel (a dialog) may not sit inside a paragraph. */}
            <div className="hero-note-2">
              {wording.trustLine} · <WhatsNewLink entry={latest} sourcePublic={wording.sourcePublic} />
            </div>
          </div>
        </div>
        <TransformationStack />
      </div>
    </section>
  );
}

/* ---------------- What's possible ---------------- */

export const BENEFITS: Array<{ icon: IconType; tone: ChipTone; title: string; text: string }> = [
  { icon: Sparkles, tone: 'violet', title: 'Make better decisions together', text: 'Bring different perspectives into the conversation, explore alternatives and develop solutions that no one person might have considered alone.' },
  { icon: MessagesSquare, tone: 'teal', title: 'Keep things moving between meetings', text: 'Give everyone the opportunity to contribute on their own time, wherever they are. An idea doesn’t have to wait until the next meeting to move forward.' },
  { icon: ListChecks, tone: 'blue', title: 'Turn ideas into action', text: 'Establish who will carry a decision forward, follow its progress and revisit the outcome together.' },
  { icon: ScrollText, tone: 'amber', title: 'Never lose sight of what was decided', text: 'Keep a shared history of proposals, discussions and decisions that members can return to, even as people and leadership change.' },
  { icon: Scale, tone: 'coral', title: 'Organize on your own terms', text: 'Choose how your group makes decisions, establishes responsibilities and governs itself. Adapt your rules as your needs evolve.' },
  { icon: Users, tone: 'violet', title: 'Give everyone a voice', text: 'Make room for the people who couldn’t attend, those who are less comfortable speaking up and those who see things differently.' },
];

function Possible() {
  return (
    <section id="possible" aria-labelledby="possible-title" className="act-section">
      <Reveal className="act-head">
        <p className="kicker">What’s possible</p>
        <h2 id="possible-title" className="display-lg">What could your group accomplish together?</h2>
      </Reveal>
      <ul className="trust-grid benefit-grid">
        {BENEFITS.map((b) => (
          <Reveal as="li" key={b.title} className="card trust-card">
            <IconChip icon={b.icon} tone={b.tone} />
            <div>
              <h3 className="display-strong">{b.title}</h3>
              <p className="muted trust-text">{b.text}</p>
            </div>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

/* ---------------- How it works ---------------- */

function Example() {
  return <span className="badge">Example</span>;
}

function IdeasVisual() {
  const ideas = ['Expand the community garden', 'Mental health days for students', 'Flexible working hours', 'Start a tool-sharing program'];
  return (
    <div className="card card-pad">
      <div className="mock-head"><span className="mock-title">Ideas from everyone</span><Example /></div>
      <ul className="chip-row">
        {ideas.map((idea) => <li key={idea} className="chip">{idea}</li>)}
      </ul>
    </div>
  );
}

function ShapeVisual() {
  return (
    <div className="card card-pad">
      <div className="mock-head"><span className="display-strong">Community garden expansion</span><Example /></div>
      <div className="bubbles">
        <p className="bubble">Could we include a strip of native wildflowers for pollinators?</p>
        <p className="bubble bubble-reply">Great idea! I’ve added one along the southern fence.</p>
      </div>
      <div className="chip-row mock-foot">
        <span className="badge badge-success"><CheckCircle2 size={14} /> Suggestion accepted</span>
        <span className="badge badge-info">Proposal revised</span>
        <span className="mock-detail">View revision history</span>
      </div>
    </div>
  );
}

function DecideVisual() {
  const rows: Array<[string, number]> = [['Consent', 18], ['Objections', 0], ['Did not respond', 6]];
  return (
    <div className="card card-pad">
      <div className="mock-head"><span className="display-strong">Community garden expansion</span><Example /></div>
      <div className="chip-row">
        <span className="badge badge-success"><CheckCircle2 size={14} /> Adopted</span>
        <span className="badge">By consent</span>
      </div>
      <dl className="mock-rows">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p className="how-counted">
        <strong>How it was decided:</strong> The response period closed without an objection. Under this group’s
        rules, the proposal was adopted.
      </p>
    </div>
  );
}

function ActionVisual() {
  const rows: Array<[string, string]> = [
    ['Responsible member', 'Maya Chen'],
    ['Responsibility', 'Coordinate garden expansion'],
    ['Review', 'September 15, 2027'],
  ];
  return (
    <div className="card card-pad">
      <div className="mock-head"><span className="display-strong">Community garden expansion</span><Example /></div>
      <div className="chip-row">
        <span className="badge badge-success"><CheckCircle2 size={14} /> Adopted</span>
        <span className="badge badge-info">In progress</span>
      </div>
      <dl className="mock-rows">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className="chip-row mock-foot">
        <span className="mock-detail">View original proposal</span>
        <span className="mock-detail">View decision</span>
      </div>
    </div>
  );
}

export const STEPS: Array<{ icon: IconType; tone: ChipTone; title: string; text: string; visual: ReactNode; questions: Array<{ q: string; a: string }> }> = [
  {
    icon: Sparkles, tone: 'violet',
    title: 'Every voice starts as an idea',
    text: 'Anyone can share an idea, start a poll or develop a proposal. Ideas arrive from everywhere, and that is the point.',
    visual: <IdeasVisual />,
    questions: [],
  },
  {
    icon: MessagesSquare, tone: 'teal',
    title: 'Ideas take shape in the open',
    text: 'Share your perspective, suggest improvements or propose an alternative. Together, you can develop ideas that go beyond what any one person imagined.',
    visual: <ShapeVisual />,
    questions: [
      { q: 'What if we disagree?', a: 'If the author declines a suggested change, another member can put it forward as an alternative for the group to consider. Sometimes disagreement opens the door to an entirely new solution.' },
    ],
  },
  {
    icon: CheckCircle2, tone: 'blue',
    title: 'A decision everyone can follow',
    text: 'Whether your group decides by consent, majority vote or ranked choice, everyone can see the rules, understand the process and follow the outcome.',
    visual: <DecideVisual />,
    questions: [
      { q: 'What is consent?', a: 'Instead of asking whether everyone agrees that a proposal is the best possible solution, consent asks whether anyone has an objection to moving forward. By default, new groups give members 72 hours to respond anonymously. If nobody objects and there are no competing alternatives, the proposal passes, even if some members haven’t responded. If someone objects, the proposal proceeds to an anonymous vote. When there are competing alternatives, members can rank their preferences, including the option to accept neither.' },
      { q: 'Can we choose how we make decisions?', a: 'Yes. Your group can establish its own decision-making rules, including voting methods, participation requirements, approval thresholds and response periods. Members can propose changes to those rules as their needs evolve.' },
    ],
  },
  {
    icon: ListChecks, tone: 'amber',
    title: 'Decisions become action',
    text: 'A decision is only as meaningful as what comes next. Establish responsibilities, follow progress and revisit the outcome together.',
    visual: <ActionVisual />,
    questions: [
      { q: 'What if we need to reconsider?', a: 'Circumstances change, new information emerges and even well-considered decisions can have unexpected results. Members can challenge a decision within the period established by their group’s rules. A group can also schedule a future review or introduce a new proposal when circumstances change.' },
      { q: 'What happens when leadership changes?', a: 'The decisions your group makes, the discussions behind them and the responsibilities people accept form a shared history. New members and incoming leaders can look back at what came before, understand why decisions were made and carry the work forward.' },
    ],
  },
];

function Transformation() {
  return (
    <section id="how-it-works" aria-labelledby="explore-title" className="act-section">
      <Reveal className="act-head">
        <p className="kicker">How it works</p>
        <h2 id="explore-title" className="display-lg">From diverse perspectives to shared decisions</h2>
        <p className="lede">
          An idea is only the beginning. Discover how demOS helps people shape it, decide together and bring it to
          life.
        </p>
      </Reveal>
      <ol className="flow-steps">
        {STEPS.map((step, i) => (
          <li key={step.title} className="flow-step">
            <Reveal className={i % 2 === 1 ? 'flow-text-alt' : undefined}>
              <div className="flow-title-row">
                <IconChip icon={step.icon} tone={step.tone} size="lg" />
                <h3>{step.title}</h3>
              </div>
              <p className="muted flow-text">{step.text}</p>
              {step.questions.map((x) => <Qa key={x.q} q={x.q}><p>{x.a}</p></Qa>)}
            </Reveal>
            <Reveal delay={80}>{step.visual}</Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ---------------- Trust ---------------- */

const GUARDRAILS: Array<[string, string]> = [
  ['Equal voice', 'No member can be given greater voting power or the authority to cast another member’s vote.'],
  ['An open record', 'A community cannot adopt rules that conceal its governing rules, decisions or results from its members.'],
  ['The freedom to change the rules', 'A community cannot permanently prevent its members from reconsidering how it operates.'],
  ['Time to participate', 'Decision windows must provide at least 24 hours for participation, although decisions can close earlier when everyone has responded.'],
  ['The right to anonymity', 'Anonymous voting is the default. A change to named voting requires every member’s consent.'],
];

interface TrustCard { icon: IconType; tone: ChipTone; title: string; text: string; questions: Array<{ q: string; a: ReactNode }> }

export function trustCards(w: Wording): TrustCard[] {
  return [
    {
      icon: HardDriveDownload, tone: 'teal', title: 'Your data is yours',
      text: `Your personal information has no business being a business model. ${w.dataSentence} Your account lives on your devices, and private community content is encrypted for its members.`,
      questions: [
        {
          q: 'Who can see what I share?',
          a: (
            <>
              <p>
                You don’t need an email address to create an account. You choose a nickname that identifies you
                across your communities, and you can choose to share your real name within a private community.
                Public contributions can be shared across the network. Private community content is encrypted for
                members of that community. As with any shared information, members can still copy or share what
                they see.
              </p>
              {!w.scannerFree && (
                <p>
                  One thing to know about the current Android app: its link-code scanner uses Google’s ML Kit,
                  which sends Google usage and performance data about the scanner, not what you scan. The next
                  version replaces it with a scanner that sends nothing.
                </p>
              )}
            </>
          ),
        },
        { q: 'What happens if I lose my device?', a: <p>Your account is stored on your own devices. There is no central account administrator who can reset your password or restore access for you. An encrypted account backup allows you to recover your account. Keep a copy somewhere safe, separate from your device, and protect your backup passphrase.</p> },
      ],
    },
    {
      icon: EyeOff, tone: 'coral', title: 'Anonymous by design',
      text: 'Your participation matters. How you vote is your business. demOS uses cryptographic protections to keep your identity separate from your ballot.',
      questions: [
        { q: 'How does anonymous voting work?', a: <p>demOS separates the process of confirming your eligibility to vote from the process of counting your ballot. Anonymous ballots travel through two relay devices and carry no information directly identifying you. This allows your group to count votes without publishing who voted for what.</p> },
        { q: 'What are the limits of anonymity?', a: <p>Protecting anonymity is more difficult in small groups and networks, where circumstances may make it easier to infer how someone voted. Our voting technology has undergone internal testing and review. We’re continuing to evaluate and strengthen these protections.</p> },
      ],
    },
    {
      icon: Eye, tone: 'blue', title: 'A shared record',
      text: 'From the first proposal to the final outcome, members can examine the process, understand how results were reached and challenge decisions under their group’s rules.',
      questions: [
        { q: 'Can I check that my vote was counted?', a: <p>When you vote anonymously, demOS gives you a ballot receipt. You can use it to look up your ballot in the voting records and check whether it was included. If your ballot hasn’t arrived before voting closes, it won’t be counted. demOS shows you its delivery status so you know where things stand.</p> },
        { q: 'Can a decision be challenged?', a: <p>Yes. Members can formally challenge a decision within the period established by their group’s rules. By default, that period is seven days. A challenge can lead to a new vote while preserving the original result and the history of how the decision was reached.</p> },
        { q: 'Can decisions be changed or erased?', a: <p>A group can reconsider a decision, overturn it through a successful challenge or adopt a new proposal. These actions don’t rewrite the original vote. Because records are distributed across participating devices, removing a local copy doesn’t guarantee its removal from the network. This is also why it’s important to consider what information you share.</p> },
        { q: 'Who decides what content is removed?', a: <p>Members can flag content they believe violates their community’s rules. The community then decides whether it should be removed through a vote. Reports and moderation decisions are recorded so members can examine how those rules are applied.</p> },
      ],
    },
    {
      icon: ShieldCheck, tone: 'teal', title: 'Rights that can’t be voted away',
      text: 'Every community can establish its own rules, but certain fundamental protections remain in place, regardless of how a majority votes.',
      questions: [
        {
          q: 'What protections are built into demOS?',
          a: (
            <ul className="qa-list">
              {GUARDRAILS.map(([k, v]) => <li key={k}><strong>{k}.</strong> {v}</li>)}
            </ul>
          ),
        },
        { q: 'Why can’t a community remove these protections?', a: <p>The ability to govern together depends on preserving the conditions that make meaningful participation possible. These safeguards help ensure that today’s decisions don’t take away tomorrow’s ability to question, participate and change course.</p> },
      ],
    },
    {
      icon: Network, tone: 'violet', title: 'Decentralized by design',
      text: 'The people who use demOS also help power it. Participating devices work together to share information and maintain records without relying on central application databases, which are often the targets of cyber attacks.',
      questions: [
        { q: 'What does decentralization mean for me?', a: <p>When you use demOS, your device becomes part of a network of participating devices. Together, they share and check records, helping your community maintain its own information without depending on a single central operator. You don’t need to manage a server or understand the technology behind it to participate.</p> },
        { q: 'What happens if I lose my internet connection?', a: <p>You can continue accessing information already stored on your device. Nearby devices can also exchange information over a local network without an internet connection. New information can take time to reach everyone. Some activities, including anonymous voting, require other devices to be reachable, and ballots must arrive before voting closes.</p> },
      ],
    },
    {
      icon: ScrollText, tone: 'amber', title: 'Governed by a public Charter',
      text: 'Technology evolves. Leadership changes. The demOS Charter establishes the principles that guide its development today and the responsibilities of those entrusted with its future.',
      questions: [
        { q: 'Who is demOS accountable to?', a: <p>The demOS Charter places the interests of the people and communities it serves at the center of the project. Its principles guide the development of the technology, the conduct of its stewards and the evolution of its governance.</p> },
      ],
    },
  ];
}

function Trust({ wording }: { wording: Wording }) {
  return (
    <section id="trust" aria-labelledby="trust-title" className="act-section">
      <Reveal className="act-head">
        <p className="kicker">Privacy · Transparency · Resilience</p>
        <h2 id="trust-title" className="display-lg">Built to earn trust</h2>
        <p className="lede">
          The tools we use to make decisions together deserve the same scrutiny as the decisions themselves. Trust
          is something we must continually earn, and that begins with being open about how demOS works.
        </p>
      </Reveal>
      <ul className="trust-grid">
        {trustCards(wording).map((p) => (
          <Reveal as="li" key={p.title} className="card trust-card">
            <IconChip icon={p.icon} tone={p.tone} />
            <div className="trust-card-body">
              <h3 className="display-strong">{p.title}</h3>
              <p className="muted trust-text">{p.text}</p>
              {p.questions.map((x) => <Qa key={x.q} q={x.q}>{x.a}</Qa>)}
            </div>
          </Reveal>
        ))}
      </ul>
      <Reveal className="act-link">
        <CharterButton />
      </Reveal>
      <Reveal className="act-head net-head">
        <p className="kicker">The technology behind <span className="keep-case">demOS</span></p>
        <h3 className="display-md">The network is us.</h3>
        <p className="lede">
          Much of the digital world depends on infrastructure owned and controlled by a handful of corporations.
          demOS takes a different approach. Every device running demOS is part of something larger. Together, our
          devices form a distributed network that shares information, verifies records and helps keep our
          communities connected.
        </p>
      </Reveal>
      <Reveal>
        <NetworkVisual />
      </Reveal>
      <Reveal className="act-link">
        <Link href="/technology/" className="net-explore">Explore the technology <ArrowRight size={16} /></Link>
      </Reveal>
    </section>
  );
}

/* ---------------- demOS in action ---------------- */

interface UseCase {
  title: string; text: string; uses: string[];
  photo: { src: string; alt: string; credit: string; sourceUrl: string; license: string; licenseUrl: string };
}

export const USE_CASES: UseCase[] = [
  {
    title: 'Your neighborhood association',
    text: 'Bring more neighbors into the conversation. Develop community projects, consider alternatives and decide together, even when everyone can’t attend the same meeting.',
    uses: ['Proposals', 'Discussion', 'Decisions'],
    photo: {
      src: '/images/use-cases/neighborhood.webp',
      alt: 'Two volunteers planting seedlings in raised community garden beds',
      credit: 'Susan Reimer / The Baltimore Sun',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:2008_Oliver_community_garden_BaltimoreMD_PhotoBy_SusanReimer_BaltimoreSun_3926429108.jpg',
      license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    },
  },
  {
    title: 'Your student organization',
    text: 'Elect representatives, establish priorities and preserve the knowledge and commitments of each graduating generation.',
    uses: ['Elections', 'Roles', 'Records'],
    photo: {
      src: '/images/use-cases/school.webp',
      alt: 'Students gathered around a table for a group discussion',
      credit: 'Shimer College',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Montaigne_Scholarship_discussion_table_Shimer_College_2011.jpg',
      license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    },
  },
  {
    title: 'Your nonprofit or mutual aid group',
    text: 'Coordinate efforts between meetings, gather input from volunteers and keep track of who has committed to doing what.',
    uses: ['Polls', 'Meetings', 'Responsibilities'],
    photo: {
      src: '/images/use-cases/nonprofit.webp',
      alt: 'A community self-help group meeting outdoors in a circle',
      credit: 'Rishma Maini / UK Department for International Development',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Discussing_malnutrition_in_the_shade_of_a_mango_tree_(7610821280).jpg',
      license: 'CC BY-SA 2.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/2.0/',
    },
  },
  {
    title: 'Your small business',
    text: 'Draw on the experience of your entire team. Gather suggestions, explore solutions and involve employees in decisions that affect their work.',
    uses: ['Suggestions', 'Polls', 'Discussion'],
    photo: {
      src: '/images/use-cases/workplace.webp',
      alt: 'Three colleagues working through a plan together at a laptop',
      credit: 'WOCinTech Chat',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Wocintech_(microsoft)_-_135_(25720982610).jpg',
      license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    },
  },
  {
    title: 'Your labor union',
    text: 'Give members across every shift an opportunity to shape priorities, question representatives and follow the progress of shared commitments.',
    uses: ['Representation', 'Proposals', 'Accountability'],
    photo: {
      src: '/images/use-cases/committee.webp',
      alt: 'A group meeting around a long conference table',
      credit: 'WOCinTech Chat',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Wocintech_(microsoft)_-_167_(25900866622).jpg',
      license: 'CC BY 2.0', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    },
  },
];

const HIGHLIGHTS: Array<{ icon: IconType; tone: ChipTone; title: string }> = [
  { icon: Users, tone: 'violet', title: 'Start or join a community' },
  { icon: CheckCircle2, tone: 'amber', title: 'Participate in decisions' },
  { icon: FileText, tone: 'teal', title: 'Draft a real proposal' },
  { icon: LineChart, tone: 'blue', title: 'See clear, transparent results' },
];

function UseCaseCard({ useCase: u }: { useCase: UseCase }) {
  const { photo } = u;
  return (
    <article className="card uc-card">
      <div className="uc-photo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.src} alt={photo.alt} loading="lazy" />
        <span className="uc-credit">
          <a href={photo.sourceUrl} target="_blank" rel="noreferrer">{photo.credit}</a>
          {' · '}
          <a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a>
        </span>
      </div>
      <div className="uc-body">
        <h3>{u.title}</h3>
        <p className="muted uc-text">{u.text}</p>
        <ul className="chip-row uc-uses" aria-label="Uses">
          {u.uses.map((x) => <li key={x}><span className="badge">{x}</span></li>)}
        </ul>
      </div>
    </article>
  );
}

function Today({ wording }: { wording: Wording }) {
  return (
    <section id="today" aria-labelledby="today-title" className="act-today bleed">
      <div className="act-inner">
        <Reveal className="act-head-left">
          <p className="kicker"><span className="keep-case">demOS</span> in action</p>
          <h2 id="today-title" className="display-lg">Wherever people come together.</h2>
        </Reveal>
        <ul className="uc-grid">
          {USE_CASES.map((u, i) => (
            <Reveal as="li" key={u.title} delay={i * 60}>
              <UseCaseCard useCase={u} />
            </Reveal>
          ))}
        </ul>
        <p className="highlight-lede">With demOS, in minutes you could:</p>
        <ul className="highlight-row">
          {HIGHLIGHTS.map((h) => (
            <li key={h.title} className="highlight">
              <IconChip icon={h.icon} tone={h.tone} />
              <span className="highlight-title">{h.title}</span>
            </li>
          ))}
        </ul>
        <div className="highlight-cta">
          <DownloadButton />
        </div>
        {wording.teamOnlyTesting && <p className="muted testing-note">{TESTING_NOTICE}</p>}
      </div>
    </section>
  );
}

/* ---------------- Try it now ---------------- */

function Experience() {
  return (
    <section id="demo" aria-labelledby="demo-title" className="act-section">
      <Reveal className="act-head">
        <h2 id="demo-title" className="kicker">Try it now</h2>
        <p className="lede">
          Cast a vote and see how the outcome unfolds. You’re using the same counting engine that powers polls and
          elections in demOS. No account needed.
        </p>
      </Reveal>
      <Reveal delay={100}>
        <TryItDemo />
      </Reveal>
    </section>
  );
}

/* ---------------- Looking ahead + Bring your group in ---------------- */

function Wider({ wording }: { wording: Wording }) {
  const points = [
    { icon: Users, title: 'A tool for everyone', text: wording.toolForEveryone },
    { icon: LineChart, title: 'Built to grow with us', text: 'From the smallest communities to organizations spanning continents, our ambition is to make meaningful participation possible at every scale.' },
  ];
  return (
    <section id="looking-ahead" aria-labelledby="wider-title" className="act-wider bleed">
      <div className="wider-ribbons" aria-hidden="true">
        <Ribbons idPrefix="wider" animated={false} />
      </div>
      <div aria-hidden="true" className="wider-veil" />
      <div className="act-inner wider-inner">
        <div className="wider-grid">
          <Reveal>
            <p className="kicker-night">Looking ahead</p>
            <h2 id="wider-title" className="display-lg night-h">From one group to many</h2>
            <p className="hero-lede">
              From a neighborhood association to a national organization, the challenge remains much the same. How
              do we bring people together, make informed decisions and remain accountable to one another?
            </p>
            <p className="hero-lede">
              What if organizing effectively was easier? Imagine what we could accomplish if everyone had access to
              the tools to participate meaningfully in the decisions that shape our lives.
            </p>
            <ul className="wider-points">
              {points.map((p) => (
                <li key={p.title} className="wider-point">
                  <span className="wider-icon"><p.icon size={20} /></span>
                  <span>
                    <span className="wider-point-title">{p.title}</span>
                    <span className="wider-point-text">{p.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={120}>
            <figure className="wider-photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/assembly-hands.webp"
                alt="People around a meeting table raising their hands to vote"
                loading="lazy"
              />
              <figcaption>
                Photo:{' '}
                <a href="https://commons.wikimedia.org/wiki/File:Wocintech_(microsoft)_-_164_(25388901994).jpg" target="_blank" rel="noreferrer">WOCinTech Chat</a>,{' '}
                <a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noreferrer">CC BY 2.0</a>.
              </figcaption>
            </figure>
          </Reveal>
        </div>
        <Reveal className="wider-cta">
          <h3 className="display-md night-h">Bring your group in</h3>
          <div className="hero-actions centered-actions">
            <DownloadButton />
          </div>
          <IntroduceButton wording={{ sourcePublic: wording.sourcePublic, teamOnlyTesting: wording.teamOnlyTesting }} />
          <CharterButton />
        </Reveal>
      </div>
    </section>
  );
}

export function HomeSections({ latest, wording }: { latest: Entry; wording: Wording }) {
  return (
    <div className="home">
      <Hero latest={latest} wording={wording} />
      <Possible />
      <Transformation />
      <Trust wording={wording} />
      <Today wording={wording} />
      <Experience />
      <Wider wording={wording} />
    </div>
  );
}
