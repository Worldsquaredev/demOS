import { FEATURES, STATUS_LABEL, featuresByStatus } from './feature-status';

const status = (key: string) => FEATURES.find((f) => f.key === key)?.status;
const desc = (key: string) => FEATURES.find((f) => f.key === key)!.description;

describe('feature readiness labels', () => {
  it('marks shipped, verified features as available', () => {
    for (const key of ['communities', 'proposals', 'discussion', 'polls', 'receipts', 'anonymous-voting', 'meetings', 'moderation', 'editing', 'rules', 'uploads', 'elections', 'apps', 'own-data']) {
      expect(status(key)).toBe('available');
    }
  });

  it('keeps every description to one sentence', () => {
    for (const f of FEATURES) {
      expect(f.description.trim().endsWith('.')).toBe(true);
      expect(f.description.split('. ').length).toBe(1);
    }
  });

  it('lists the apps last', () => {
    expect(FEATURES[FEATURES.length - 1].key).toBe('apps');
    expect(desc('apps')).toMatch(/beta apps/i);
  });

  it('describes proposal editing as available until voting opens', () => {
    expect(desc('editing')).toMatch(/until voting opens/i);
  });

  it('marks community elections available but unverified, not for public office', () => {
    expect(status('elections')).toBe('available');
    expect(desc('elections')).toMatch(/not independently verified/i);
    expect(desc('elections')).toMatch(/not for public office/i);
  });

  it('keeps the audit caveat on anonymous voting and account review', () => {
    expect(desc('anonymous-voting')).toMatch(/not been externally audited/i);
    expect(desc('account-review')).toMatch(/not an automated humanity test/i);
    expect(desc('account-review')).toMatch(/not been externally audited/i);
  });

  it('describes receipts as lookup codes, not cryptographic proofs', () => {
    expect(desc('receipts')).toMatch(/not yet a cryptographic proof/i);
  });

  it('marks community rules available with automatic enforcement', () => {
    expect(status('rules')).toBe('available');
    expect(desc('rules')).toMatch(/community’s voting rules/i);
    expect(desc('rules')).not.toMatch(/two-thirds|\d+%/);
    expect(desc('rules')).toMatch(/enforced automatically/i);
  });

  it('lists network reach and invites as early, with their limits', () => {
    expect(status('anywhere')).toBe('early');
    expect(desc('anywhere')).toMatch(/where Tor is blocked/i);
    expect(status('invites')).toBe('early');
    expect(desc('invites')).toMatch(/must be online/i);
  });

  it('has unique keys and a label for every status', () => {
    const keys = FEATURES.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of FEATURES) expect(STATUS_LABEL[f.status]).toBeTruthy();
    expect(featuresByStatus('available').length).toBeGreaterThan(0);
  });
});
