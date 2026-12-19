/**
 * Governance 5a (ADR 070): the "Ways to decide" catalogue and the
 * structure templates carry the doc's evidence and only propose rule
 * payloads that pass the guardrails.
 */
import { CATALOGUE, CATALOGUE_GROUPS, LEFT_OUT, adoptable, BUILT_PARTS } from './catalogue';
import { TEMPLATES, adoptableTemplate } from './templates';
import { checkRulebook } from '../records/guardrails';
import { RULE_SPECS } from '../records/rules';

describe('decision catalogue', () => {
  it('covers every group in sections 3.1-3.8', () => {
    for (const g of CATALOGUE_GROUPS) {
      expect(CATALOGUE.some((e) => e.group === g.id)).toBe(true);
    }
    expect(CATALOGUE.length).toBeGreaterThanOrEqual(30);
  });

  it('every entry has an id, grade, evidence, at least one benefit and one drawback', () => {
    const ids = new Set<string>();
    for (const e of CATALOGUE) {
      expect(e.id).toBeTruthy();
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);
      expect(['A', 'B', 'C', 'mixed']).toContain(e.evidenceGrade);
      expect(e.summary.length).toBeGreaterThan(0);
      expect(e.whoUses.length).toBeGreaterThan(0);
      expect(e.evidence.length).toBeGreaterThan(0);
      expect(e.benefits.length).toBeGreaterThanOrEqual(1);
      expect(e.drawbacks.length).toBeGreaterThanOrEqual(1);
      expect(['5a', '5b', '5c', '5d']).toContain(e.requires);
    }
  });

  it('every payload passes the guardrails and uses known rule keys', () => {
    for (const e of CATALOGUE) {
      if (e.ruleChange === null) continue;
      expect(checkRulebook(e.ruleChange)).toEqual([]);
      for (const key of Object.keys(e.ruleChange)) expect(RULE_SPECS[key]).toBeDefined();
    }
  });

  it('is adoptable only for built parts with a clean payload', () => {
    const adoptableNow = CATALOGUE.filter(adoptable);
    expect(adoptableNow.length).toBeGreaterThan(0);
    for (const e of adoptableNow) expect(BUILT_PARTS.has(e.requires)).toBe(true);
    // Nothing from a later part is adoptable yet.
    for (const e of CATALOGUE.filter((x) => !BUILT_PARTS.has(x.requires))) {
      expect(adoptable(e)).toBe(false);
    }
  });

  it('keeps the left-out list visible with reasons', () => {
    expect(LEFT_OUT.length).toBeGreaterThanOrEqual(5);
    for (const l of LEFT_OUT) {
      expect(l.name.length).toBeGreaterThan(0);
      expect(l.reason.length).toBeGreaterThan(0);
    }
  });
});

describe('structure templates', () => {
  it('has every template from section 3.11', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(14);
    for (const t of TEMPLATES) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.summary.length).toBeGreaterThan(0);
      expect(t.forWhom.length).toBeGreaterThan(0);
      expect(['A', 'B', 'C', 'mixed']).toContain(t.evidenceGrade);
      expect(t.evidence.length).toBeGreaterThan(0);
      expect(['5a', '5b', '5c', '5d']).toContain(t.requires);
    }
  });

  it('every template payload passes the guardrails', () => {
    for (const t of TEMPLATES) {
      if (t.ruleChange === null) continue;
      expect(checkRulebook(t.ruleChange)).toEqual([]);
    }
  });

  it('only Small team arrives before the role mechanics', () => {
    for (const t of TEMPLATES) {
      if (t.id === 'small-team') expect(t.requires).not.toBe('5d');
      else expect(t.requires).toBe('5d');
    }
    // Only templates whose mechanics have shipped are adoptable
    // (Small team rides 5b's consent machinery).
    for (const t of TEMPLATES) {
      expect(adoptableTemplate(t)).toBe(BUILT_PARTS.has(t.requires));
    }
  });
});
