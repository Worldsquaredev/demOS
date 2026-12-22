/** @jest-environment node */
import { PROPOSAL_TEMPLATES, templateById } from './templates';

describe('proposal templates (shared by both apps)', () => {
  it('each has a name, a description and sections with a prompt; ids are unique', () => {
    expect(new Set(PROPOSAL_TEMPLATES.map((t) => t.id)).size).toBe(PROPOSAL_TEMPLATES.length);
    for (const t of PROPOSAL_TEMPLATES) {
      expect(t.name && t.description).toBeTruthy();
      expect(t.sections.length).toBeGreaterThanOrEqual(3);
      expect(new Set(t.sections.map((s) => s.id)).size).toBe(t.sections.length);
      for (const s of t.sections) { expect(s.title.trim()).toBeTruthy(); expect(s.hint.trim()).toBeTruthy(); }
    }
  });
  it('finds a template by id', () => {
    expect(templateById('spending')?.name).toBe('Spending money');
    expect(templateById('nope')).toBeUndefined();
  });
});
