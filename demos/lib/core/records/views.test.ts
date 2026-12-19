/** @jest-environment node */
import { electionTerms, profileName, candidateName } from './views';

describe('electionTerms', () => {
  it('returns phone string terms unchanged and maps 0.1.5 Windows term objects to their content', () => {
    expect(electionTerms(['a', 'b'])).toEqual(['a', 'b']);
    expect(electionTerms([{ id: 't1', content: 'one', version: 1 }])).toEqual(['one']);
    expect(electionTerms(['s', { id: 't2', content: 'c', version: 1 }])).toEqual(['s', 'c']);
  });

  it('drops non-term entries and non-arrays', () => {
    expect(electionTerms(undefined)).toEqual([]);
    expect(electionTerms('x')).toEqual([]);
    expect(electionTerms([{}, null, 42, { content: 5 }])).toEqual([]);
  });
});

// Candidate display names come from the account's own profile record;
// the typed name on older nominations is only a fallback.
const viewWithProfiles = (profiles: Record<string, string | undefined>) => ({
  head: async (type: string, id: string) =>
    type === 'profile' && profiles[id] ? { data: { name: profiles[id] } } : undefined,
});

describe('profileName / candidateName', () => {
  const v = viewWithProfiles({ 'acct-a': 'Alice Profile' }) as any;

  it('reads the name from the account profile record', async () => {
    await expect(profileName(v, 'acct-a')).resolves.toBe('Alice Profile');
    await expect(profileName(v, 'acct-none')).resolves.toBeNull();
    await expect(profileName(v, null)).resolves.toBeNull();
  });

  it('prefers the profile name over a typed candidacy name', async () => {
    await expect(candidateName(v, 'acct-a', 'Typed Alice')).resolves.toBe('Alice Profile');
  });

  it('falls back to the typed name, then the account id', async () => {
    await expect(candidateName(v, 'acct-b', 'Typed Bob')).resolves.toBe('Typed Bob');
    await expect(candidateName(v, 'acct-b', '')).resolves.toBe('acct-b');
    await expect(candidateName(v, 'acct-b', undefined)).resolves.toBe('acct-b');
    await expect(candidateName(v, null, 'x')).resolves.toBeNull();
  });
});
