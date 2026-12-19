/**
 * Copy for "Introduce demOS to your group" (owner-approved wording, with
 * the publication substitutions from the website brief applied by
 * `introduceContent`): three messages, five examples and fourteen
 * questions. Nothing here is sent anywhere; the panel only copies or
 * hands text to the device's own share sheet.
 */
import { SITE_URL } from './site-facts';
import type { Wording } from './publication';

export type MessageKey = 'short' | 'conversational' | 'formal';
export interface Message { key: MessageKey; label: string; text: string; closing: string }
export interface Example { key: string; title: string; text: string }
export interface Faq { n: number; q: string; a: string[]; paths?: string[]; reportLink?: boolean }
export interface FaqGroup { title: string; items: Faq[] }

export function introduceContent(w: Pick<Wording, 'sourcePublic' | 'teamOnlyTesting'>) {
  const open = w.sourcePublic;
  const messages: Message[] = [
    {
      key: 'short', label: 'Short', closing: 'What do you think?',
      text: [
        'Has anyone heard of demOS? It\'s a free app that helps groups organize, discuss ideas and make decisions together. I think it could be useful for us.',
        'What do you think?',
        SITE_URL,
      ].join('\n\n'),
    },
    {
      key: 'conversational', label: 'Conversational', closing: 'Take a look and let me know what you think.',
      text: [
        'I came across an app called demOS that I think could be useful to our group. It gives us a place to share ideas, develop proposals, make decisions and keep track of what we\'ve agreed to, even between meetings.',
        `${open ? 'It\'s free, open source and designed to protect our privacy.' : 'It\'s free and designed to protect our privacy.'} We can also establish our own rules for how we make decisions.`,
        w.teamOnlyTesting
          ? 'It\'s currently in Beta and still being tested by its development team, so it isn\'t ready for our official decisions yet.'
          : 'It\'s currently in Beta, and development is ongoing.',
        'Take a look and let me know what you think.',
        SITE_URL,
      ].join('\n\n'),
    },
    {
      key: 'formal', label: 'Formal', closing: 'I invite you to explore its capabilities and consider whether it could benefit our organization.',
      text: [
        'I would like to introduce demOS for our consideration as a tool to support our organization\'s activities.',
        'demOS provides a shared space for developing proposals, conducting polls and elections, managing meetings, making decisions and maintaining organizational records. It allows groups to establish their own decision-making procedures while providing members with greater opportunities to participate.',
        `${open ? 'The application is free, open source and designed with privacy, transparency and accountability in mind.' : 'The application is free and designed with privacy, transparency and accountability in mind.'} ${w.teamOnlyTesting
          ? 'It\'s currently in Beta and still being tested by its development team. We should keep using our established procedures for official decisions and elections.'
          : 'It\'s currently in Beta, and development is ongoing.'}`,
        'I invite you to explore its capabilities and consider whether it could benefit our organization.',
        SITE_URL,
      ].join('\n\n'),
    },
  ];

  const examples: Example[] = [
    { key: 'neighborhood', title: 'Neighborhood association', text: 'Imagine we have $5,000 available for neighborhood improvements. We could suggest projects, compare costs, develop proposals and decide together how to spend it, including neighbors who couldn\'t attend the meeting.' },
    { key: 'student', title: 'Student organization', text: 'Imagine we\'re planning our biggest event of the year. We could gather suggestions, agree on a budget, establish responsibilities and leave next year\'s organizers a record of what we did and why.' },
    { key: 'nonprofit', title: 'Nonprofit or mutual aid group', text: 'Imagine we\'re organizing a winter clothing drive. We could determine where help is needed most, coordinate volunteers, establish responsibilities and follow our progress between meetings.' },
    { key: 'business', title: 'Small business', text: 'Imagine we\'re trying to improve how we handle busy periods without overburdening our team. Everyone could share their experiences, suggest changes and help develop a solution we could try and evaluate together.' },
    { key: 'union', title: 'Labor union', text: 'Imagine we\'re preparing for contract negotiations. Members across every shift could propose bargaining priorities, discuss competing concerns and identify which issues matter most to the membership.' },
  ];

  const faqs: FaqGroup[] = [
    {
      title: 'Getting started',
      items: [
        { n: 1, q: 'How much does demOS cost?', a: ['demOS is free to download and use. There are no subscription fees, advertisements or charges based on the size of your community.'] },
        { n: 2, q: 'What devices can we use?', a: ['demOS is currently available for Windows computers and Android devices. Members of the same community can participate using either platform.'] },
        { n: 3, q: 'Does everyone in our group need an account?', a: ['Each person who wants to participate in demOS needs their own account. Creating one is free and doesn\'t require an email address or phone number. Your account lives on your devices.'] },
        {
          n: 4, q: 'Can we try demOS before committing to it?',
          a: [`Absolutely. You can explore the interactive voting demonstration on this website without creating an account. ${w.teamOnlyTesting
            ? 'The current testing program is limited to the development team.'
            : 'You can also download demOS, create a community and experiment with a few members of your group before introducing it more widely.'}`],
        },
      ],
    },
    {
      title: 'Working together',
      items: [
        { n: 5, q: 'Can we keep our existing rules and procedures?', a: ['demOS allows your community to establish its own decision-making rules, including voting methods, participation requirements, approval thresholds and response periods. You can adapt many of these settings to your existing procedures. Certain fundamental protections, including equal voting power, access to community records and the right to reconsider governing rules, cannot be voted away.'] },
        { n: 6, q: 'Can demOS complement our existing meetings?', a: ['Absolutely. You can schedule meetings, share documents, keep minutes and continue discussions between meetings. Members who couldn\'t attend can catch up on what happened and contribute to ongoing decisions.'] },
        { n: 7, q: 'What happens when our leadership changes?', a: ['Your community can hold elections, establish roles and organize the transfer of responsibilities. Proposals, discussions, decisions and records remain accessible to members, allowing incoming leaders to review previous commitments, understand how decisions were reached and carry the work forward.'] },
      ],
    },
    {
      title: 'Privacy and trust',
      items: [
        { n: 8, q: 'Who can see our discussions and decisions?', a: ['That depends on the type of community you create. Public contributions can be shared across the network. Private community content is encrypted for members of that community. As with any shared information, members can still copy or share what they see.'] },
        { n: 9, q: 'Can anyone see how I voted?', a: ['Voting is anonymous by default. demOS uses cryptographic protections to separate your identity from your ballot. In smaller groups, circumstances may make it easier to infer how someone voted. Changing to named voting requires every member\'s consent.'] },
        { n: 10, q: 'What happens if I lose my device?', a: ['You can recover your account using an encrypted account backup. Because demOS doesn\'t maintain a central database of user accounts, nobody can restore access on your behalf. We recommend keeping a backup somewhere safe, separate from your device.'] },
        {
          n: 11, q: 'Who owns and operates demOS?',
          a: [
            `${open ? 'demOS is an independent, open-source project guided by a public Charter.' : 'demOS is an independent project guided by a public Charter.'} Its founder currently retains responsibility for the direction and development of the official application.`,
            'The network itself is powered by participating devices, distributing the responsibility for sharing information and maintaining records among its users.',
            'Our long-term intention is for the people who use demOS to collectively steward its development and determine its future.',
          ],
        },
      ],
    },
    {
      title: 'Development and reliability',
      items: [
        { n: 12, q: 'What does Beta mean for our organization?', a: ['demOS is still growing, and you have an opportunity to help shape its future. As you explore its capabilities, you may encounter bugs, incomplete features or changes in how things work. Your experiences, ideas and feedback can directly influence how demOS develops and how well it serves communities like yours.'] },
        {
          n: 13, q: 'Can we rely on demOS for official decisions and elections?',
          a: [w.teamOnlyTesting
            ? 'Use your established procedures for official decisions and elections. The current build is for testing. Please don\'t rely on demOS for binding decisions or elections.'
            : 'While demOS is in Beta, we recommend using it alongside your established procedures before relying on it for binding decisions or elections. Take the time to understand how it works, evaluate its suitability for your organization and maintain independent records of consequential decisions.'],
        },
        {
          n: 14, q: 'How can we report a problem?',
          a: [
            'You can report a website problem here or report an app problem directly within demOS.',
            'You can review your report and choose what information to include before sending it. Your experiences help us understand what works, what doesn\'t and where our efforts can make the greatest difference.',
          ],
          paths: ['Windows: Help → Report a problem', 'Android: Settings → Report a problem'],
          reportLink: true,
        },
      ],
    },
  ];

  return { messages, examples, faqs };
}

/** Text of one answer for copying or sharing: the question, the answer and the site address. */
export function faqShareText(f: Faq): string {
  return [f.q, ...f.a.slice(0, 1), ...(f.paths ?? []), ...f.a.slice(1), SITE_URL].join('\n\n');
}

/**
 * Add an example to a message: before the closing invitation when it is
 * still there, otherwise before the site address, otherwise at the end.
 * Never duplicates the address or the example, and never drops edits.
 */
export function insertExample(message: string, example: string, closing: string): { text: string; added: boolean } {
  const ex = example.trim();
  if (!ex) return { text: message, added: false };
  if (message.includes(ex)) return { text: message, added: false };
  const before = (marker: string): string | null => {
    const at = message.lastIndexOf(marker);
    if (at < 0) return null;
    const head = message.slice(0, at).replace(/\s+$/, '');
    return `${head}${head ? '\n\n' : ''}${ex}\n\n${message.slice(at)}`;
  };
  const text = before(closing) ?? before(SITE_URL) ?? `${message.replace(/\s+$/, '')}${message.trim() ? '\n\n' : ''}${ex}`;
  return { text, added: true };
}

/** An example with the site address, for sharing it by itself. */
export const exampleShareText = (text: string): string =>
  text.includes(SITE_URL) ? text.trim() : `${text.trim()}\n\n${SITE_URL}`;
