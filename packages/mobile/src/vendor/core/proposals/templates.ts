/**
 * Proposal templates, shared by both apps (owner, 2026-12-21: "complete
 * them"). Each template is a set of sections with a short prompt that says
 * what to write; the prompt shows as hint text and is never saved as the
 * proposal's words. Written for community groups (clubs, co-ops, unions,
 * neighbourhoods, classes), in plain language, and neutral: a template
 * helps someone explain an idea, it never argues for one.
 *
 * Changing a group's own rules has its own flow (Rules & settings), and a
 * review of an adopted decision starts from that decision; neither is here.
 * No platform APIs: the phone uses a vendored copy.
 */

export interface TemplateSection { id: string; title: string; hint: string }
export interface ProposalTemplate {
  id: string;
  name: string;
  /** One line shown in the picker. */
  description: string;
  sections: TemplateSection[];
}

const s = (id: string, title: string, hint: string): TemplateSection => ({ id, title, hint });

export const PROPOSAL_TEMPLATES: ProposalTemplate[] = [
  {
    id: 'general', name: 'A general idea', description: 'Any idea for the group: what it is, why, and what happens next.',
    sections: [
      s('idea', 'The idea', 'In one or two sentences, what do you propose the group does?'),
      s('why', 'Why', 'What problem does it solve or what does it make better? Who does it affect?'),
      s('how', 'How it would work', 'The main steps, who would do them, and roughly when.'),
      s('next', 'If we agree', 'What happens first, and how will we know it worked?'),
    ],
  },
  {
    id: 'spending', name: 'Spending money', description: 'Ask the group to spend money on something.',
    sections: [
      s('what', 'What we would buy or pay for', 'Describe it plainly, with where it would come from.'),
      s('cost', 'Cost', 'The amount, any ongoing costs, and the quotes or prices you found.'),
      s('why', 'Why it is worth it', 'What the group gets, and what happens if we do not spend it.'),
      s('alternatives', 'Other options considered', 'Cheaper, free or different ways to get the same result, and why you chose this one.'),
      s('accountability', 'Who handles it', 'Who places the order or pays, and how they report back to the group.'),
    ],
  },
  {
    id: 'event', name: 'An event or activity', description: 'Plan a meeting, gathering, campaign day or other activity.',
    sections: [
      s('what', 'What and why', 'What the event is and what it is for.'),
      s('when-where', 'When and where', 'Date, time, place (or online link), and how long it lasts.'),
      s('who', 'Who it is for', 'Who is invited, how many people you expect, and how it will be accessible.'),
      s('needs', 'What it needs', 'Volunteers, equipment, money, permissions.'),
      s('roles', 'Who does what', 'Who organises, who helps on the day, who follows up.'),
    ],
  },
  {
    id: 'project', name: 'A project', description: 'Something the group works on over weeks or months.',
    sections: [
      s('goal', 'Goal', 'What the project should achieve, in a sentence or two.'),
      s('scope', 'What is included', 'What the project does, and what it deliberately leaves out.'),
      s('plan', 'Plan and timeline', 'The main stages and when each should be done.'),
      s('people', 'People and resources', 'Who leads, who helps, and what it needs (time, money, tools).'),
      s('risks', 'Risks', 'What could go wrong, and what we would do about it.'),
      s('done', 'How we know it is done', 'What success looks like, and when we will check.'),
    ],
  },
  {
    id: 'policy', name: 'A guideline or policy', description: 'Agree how the group handles something from now on.',
    sections: [
      s('situation', 'The situation', 'What keeps happening, or what is unclear today.'),
      s('proposal', 'The guideline', 'The wording you propose, as you would want it written down.'),
      s('effect', 'Who it affects and how', 'Members, volunteers, visitors, partners: what changes for each.'),
      s('fairness', 'Fairness and exceptions', 'Anyone it might treat unfairly, and how exceptions are handled.'),
      s('review', 'Review', 'When the group should look at it again.'),
    ],
  },
  {
    id: 'statement', name: 'A statement or position', description: 'Agree a message the group sends or a position it takes.',
    sections: [
      s('text', 'The statement', 'The exact words, as they would be published or sent.'),
      s('audience', 'To whom', 'Who receives it, and how it will be shared.'),
      s('why', 'Why we should say this', 'The reasons, and the facts it relies on (with sources).'),
      s('voices', 'Who it speaks for', 'Say clearly that it speaks for the group’s members who agreed, not for everyone.'),
    ],
  },
  {
    id: 'partnership', name: 'Working with another group', description: 'Partner with, join or support another organisation.',
    sections: [
      s('who', 'The other group', 'Who they are and how we know them.'),
      s('what', 'What we would do together', 'The activity, the commitment from each side, and for how long.'),
      s('why', 'Why', 'What each side gains.'),
      s('terms', 'Conditions', 'Money, names or logos, data, and how either side can end it.'),
    ],
  },
  {
    id: 'request', name: 'A request to someone outside', description: 'Ask a council, employer, landlord or other body for something.',
    sections: [
      s('ask', 'What we ask for', 'The specific request, as you would write it to them.'),
      s('to', 'Who we ask', 'The person or body, and the right way to reach them.'),
      s('reasons', 'Our reasons', 'Why it matters to members, with facts and examples.'),
      s('followup', 'Follow-up', 'Who sends it, by when, and what we do if there is no answer.'),
    ],
  },
];

export const templateById = (id: string | null | undefined): ProposalTemplate | undefined =>
  PROPOSAL_TEMPLATES.find((t) => t.id === id);
