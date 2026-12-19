/**
 * The five guardrails (ADR 067, governance.md section 4): checks every
 * device runs on every rule-carrying record, on local write and on
 * ingest. A payload that tries to vote a guardrail away is rejected; an
 * older stored payload that fails these checks never applies
 * (effectiveRuleOverrides skips it).
 *
 * Reason strings are `guardrail-1` .. `guardrail-5`:
 *   1 equal voice — no weights, no exclusion, no deciding on others' behalf
 *   2 open record — nothing may hide rules, decisions or results
 *   3 rules stay changeable — no bar above 90%, never more than one
 *     second for a rule change, future changes cannot be forbidden
 *   4 minimum notice — no decision window below MIN_NOTICE_MS
 *   5 anonymity — named ballots apply only with every member's consent
 */
import { RULE_SPECS, type RuleSpec } from './rules';

export const MIN_NOTICE_MS = 24 * 3600 * 1000;

export interface GuardrailViolation {
  guardrail: 1 | 2 | 3 | 4 | 5;
  key?: string;
  reason: string;
}

const specNumber = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function validValue(spec: RuleSpec, v: unknown): boolean {
  if (v === null) return spec.nullable === true;
  switch (spec.kind) {
    case 'bool': return typeof v === 'boolean';
    case 'enum': return typeof v === 'string' && (spec.values as readonly string[]).includes(v);
    case 'int': return specNumber(v, spec.min ?? -Infinity, spec.max ?? Infinity) && Number.isInteger(v);
    case 'num': return specNumber(v, spec.min ?? -Infinity, spec.max ?? Infinity);
  }
}

const WINDOW_MS: Record<NonNullable<RuleSpec['unit']>, number> = {
  hours: 3600_000,
  days: 86_400_000,
};

/**
 * Check a rulebook payload (a proposal's `ruleChange`, a community's
 * `rules`). Returns [] when the payload may stand; otherwise the
 * violations, worst first is not guaranteed — callers use violations[0].
 */
/** Payload keys that carry role definitions and grants (governance 5d,
 *  6.1): not rulebook values, checked by checkRolePayload instead. */
export const ROLE_PAYLOAD_KEYS: ReadonlySet<string> = new Set([
  'roles', 'powerGrants', 'roleRemovals',
]);

export const POWER_IDS = [
  'admit', 'profile', 'documents', 'submit', 'pin', 'open-selection',
] as const;

/**
 * Shape-check role payload entries (the six powers only; seats 1-15;
 * no power that decides for others exists in the list — the check also
 * refuses anything outside it). Returns violations like checkRulebook.
 */
export function checkRolePayload(payload: unknown): GuardrailViolation[] {
  const bad = (): GuardrailViolation[] => [{ guardrail: 1, reason: 'guardrail-1' }];
  if (typeof payload !== 'object' || payload === null) return bad();
  const p = payload as Record<string, unknown>;
  for (const r of (p.roles as unknown[] | undefined) ?? []) {
    if (typeof r !== 'object' || r === null) return bad();
    const e = r as Record<string, unknown>;
    if (typeof e.roleId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(e.roleId)) return bad();
    if (typeof e.name !== 'string' || !e.name.trim() || e.name.length > 120) return bad();
    if (typeof e.purpose !== 'string' || !e.purpose.trim() || e.purpose.length > 1000) return bad();
    if (!Number.isInteger(e.seats) || (e.seats as number) < 1 || (e.seats as number) > 15) return bad();
    if (e.termDays !== undefined &&
        (!Number.isInteger(e.termDays) || (e.termDays as number) < 30 || (e.termDays as number) > 730)) {
      return bad();
    }
    if (!['lot', 'election', 'rotation'].includes(e.method as string)) return bad();
    if (e.pool !== undefined && !['all', 'volunteers'].includes(e.pool as string)) return bad();
    for (const pw of (e.powers as unknown[] | undefined) ?? []) {
      if (!(POWER_IDS as readonly string[]).includes(pw as string)) return bad();
    }
    if (e.mandate !== undefined && typeof e.mandate !== 'string') return bad();
  }
  for (const g of (p.powerGrants as unknown[] | undefined) ?? []) {
    if (typeof g !== 'object' || g === null) return bad();
    const e = g as Record<string, unknown>;
    if (typeof e.roleId !== 'string' || !e.roleId) return bad();
    if (!Array.isArray(e.powers) || e.powers.length === 0) return bad();
    for (const pw of e.powers as unknown[]) {
      if (!(POWER_IDS as readonly string[]).includes(pw as string)) return bad();
    }
  }
  for (const rm of (p.roleRemovals as unknown[] | undefined) ?? []) {
    if (typeof rm !== 'object' || rm === null ||
        typeof (rm as Record<string, unknown>).roleId !== 'string') return bad();
  }
  return [];
}

export function checkRulebook(change: unknown): GuardrailViolation[] {
  const violations: GuardrailViolation[] = [];
  if (typeof change !== 'object' || change === null || Array.isArray(change)) {
    return [{ guardrail: 1, reason: 'guardrail-1' }];
  }
  for (const [key, value] of Object.entries(change as Record<string, unknown>)) {
    if (ROLE_PAYLOAD_KEYS.has(key)) {
      violations.push(...checkRolePayload({ [key]: value }));
      continue;
    }
    const spec = RULE_SPECS[key];
    if (!spec) {
      // An unknown key is the only shape a weighting, member-exclusion
      // or result-hiding rule can take — treated as an equal-voice
      // violation.
      violations.push({ guardrail: 1, key, reason: 'guardrail-1' });
      continue;
    }
    if (!validValue(spec, value)) {
      violations.push({ guardrail: spec.guardrail ?? 1, key, reason: `guardrail-${spec.guardrail ?? 1}` });
      continue;
    }
    if (spec.guardrail === 4 && spec.unit && typeof value === 'number' &&
        value * WINDOW_MS[spec.unit] < MIN_NOTICE_MS) {
      violations.push({ guardrail: 4, key, reason: 'guardrail-4' });
    }
  }
  return violations;
}

/** The 11 keys 0.1.5 could write in a rulebook payload — before
 *  checkRulebook existed, so a stored payload limited to them may hold
 *  values the guardrails now refuse. */
export const LEGACY_RULE_KEYS: ReadonlySet<string> = new Set([
  'secondsPercent',
  'secondsRequired',
  'secondsWindowDays',
  'discussionPeriodDays',
  'votingPeriodDays',
  'quorumPercent',
  'ruleChangeThresholdPercent',
  'votingCooldownDays',
  'referendumPercent',
  'referendumWindowDays',
  'votingDays',
]);

/**
 * The ingest-side check (D13): a 0.1.6 device must never refuse a
 * record a 0.1.5 device wrote — 0.1.5 validated nothing, so a payload
 * limited to the legacy keys is stored even when it fails the
 * guardrails (it simply never applies — effectiveRuleOverrides skips
 * failing payloads). Only a payload carrying a post-0.1.5 key could
 * not come from a 0.1.5 writer: a failing one is tampered and refused.
 */
export function checkRulebookForIngest(change: unknown): GuardrailViolation[] {
  if (typeof change === 'object' && change !== null && !Array.isArray(change) &&
      Object.keys(change).every((k) => LEGACY_RULE_KEYS.has(k))) {
    return [];
  }
  return checkRulebook(change);
}
