/**
 * Names (5h, ADR 078). Display names are always resolved at display
 * time from live profile records — never baked into other records —
 * because people can change them.
 *
 * - `generatedName`: the fallback when a member skips the nickname
 *   field, "User " + the last 5 hex chars of the account id.
 * - `nameKey`: a collision skeleton so lookalike names (case, spacing,
 *   Cyrillic/Greek confusables, 0/o, 1/l/i) count as the same name.
 * - `displayNames`: the one function every surface uses; colliding
 *   labels get a short id tag so two "Sam"s stay distinguishable.
 */
import type { ReplicaView } from '../records/types';

/** "User XXXXX" — last 5 hex chars of the account id, uppercase. */
export function generatedName(accountId: string): string {
  const hex = accountId.replace(/^did:demos:/, '');
  return `User ${hex.slice(-5).toUpperCase()}`;
}

/** Normalise for comparison: NFKC, case-fold, collapse spaces. */
function normalise(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Does this string look like a generated fallback name? A profile may
 *  only carry it when it equals the author's own generated name. */
export function isGeneratedFormat(name: string): boolean {
  return /^user\s+[0-9a-f]{5,}$/i.test(normalise(name));
}

/* Common confusables → one skeleton char per lookalike group.
 * Cyrillic and Greek letters that render like Latin ones, plus the
 * classic 0/o and 1/l/i groups. Anything unlisted keeps itself. */
const CONFUSABLES: Record<string, string> = {
  // digits / latin variants
  '0': 'o', '1': 'i', 'l': 'i', '|': 'i', '!': 'i',
  // Cyrillic lookalikes (lowercase after case-fold)
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x',
  'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'һ': 'h', 'к': 'k',
  'м': 'm', 'т': 't', 'н': 'h', 'в': 'b', 'г': 'r', 'ԁ': 'd',
  'ԛ': 'q', 'ԝ': 'w', 'ᴧ': 'n', 'ү': 'y',
  // Greek lookalikes
  'α': 'a', 'β': 'b', 'γ': 'y', 'δ': 'd', 'ε': 'e', 'ζ': 'z',
  'η': 'n', 'θ': 'o', 'ι': 'i', 'κ': 'k', 'λ': 'x', 'μ': 'u',
  'ν': 'v', 'ξ': 'e', 'ο': 'o', 'π': 'n', 'ρ': 'p', 'ς': 'c',
  'σ': 'o', 'τ': 't', 'υ': 'u', 'φ': 'o', 'χ': 'x', 'ω': 'w',
  'Α': 'a', 'Β': 'b', 'Ε': 'e', 'Η': 'h', 'Ι': 'i', 'Κ': 'k',
  'Μ': 'm', 'Ν': 'n', 'Ο': 'o', 'Ρ': 'p', 'Τ': 't', 'Χ': 'x',
  'Ζ': 'z',
};

/**
 * Collision skeleton: two names count as "the same name" when their
 * keys match. NFKC + case-fold, confusables mapped, then every
 * space/punctuation mark stripped so "Sam 1", "sam.1" and "Sаm1"
 * (Cyrillic а) all land on the same key.
 */
export function nameKey(name: string): string {
  let out = '';
  for (const ch of normalise(name)) {
    if (/\s/.test(ch) || /[\p{P}\p{S}]/u.test(ch)) continue;
    out += CONFUSABLES[ch] ?? ch;
  }
  return out;
}

/** The uppercase hex tail of an account id, `len` chars. */
function idTag(accountId: string, len: number): string {
  const hex = accountId.replace(/^did:demos:/, '');
  return hex.slice(-len).toUpperCase();
}

/**
 * Resolve display labels for a set of account ids.
 *
 * - nickname from the account's profile head, else `generatedName`.
 * - Two ids whose name keys collide each get " · <TAG>" appended, where
 *   the tag is the shortest uppercase id suffix (min 5 chars) that
 *   separates every colliding label. Generated names that collide on
 *   their 5 chars extend exactly the same way.
 * - `alwaysTag`: every label carries its 5-char tag even without a
 *   collision — used where mistaking one person for another is worst:
 *   profile pages, candidate and nominee lists, role holders, draw
 *   prompts, member pickers, invitation approvals.
 */
export async function displayNames(
  view: ReplicaView,
  accountIds: readonly string[],
  opts: {
    alwaysTag?: boolean;
    /** Private-community context: appends "(Real Name)" when the member
     *  shares one there (`real-name` record, not withdrawn). */
    communityId?: string;
    profileName?: (accountId: string) => Promise<string | undefined>;
  } = {},
): Promise<Map<string, string>> {
  const ids = [...new Set(accountIds)];
  const raw = new Map<string, string>();
  for (const id of ids) {
    let name: string | undefined;
    if (opts.profileName) name = await opts.profileName(id).catch(() => undefined);
    else name = (await view.head('profile', id).catch(() => undefined))?.data?.name;
    raw.set(id, typeof name === 'string' && name.trim() ? name.trim() : generatedName(id));
  }
  const real = new Map<string, string>();
  if (opts.communityId) {
    for (const id of ids) {
      const rn = await view.head('real-name', `real-name|${opts.communityId}|${id}`)
        .catch(() => undefined);
      const n = rn?.data?.name;
      if (rn && !(rn.data as any).withdrawn && typeof n === 'string' && n.trim()) {
        real.set(id, n.trim());
      }
    }
  }
  // Group by collision key.
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const k = nameKey(raw.get(id)!);
    groups.set(k, [...(groups.get(k) ?? []), id]);
  }
  const out = new Map<string, string>();
  for (const id of ids) {
    const members = groups.get(nameKey(raw.get(id)!))!;
    const tagged = opts.alwaysTag || members.length > 1;
    const rn = real.get(id);
    const suffix = rn ? ` (${rn})` : '';
    if (!tagged) { out.set(id, `${raw.get(id)!}${suffix}`); continue; }
    // Shortest suffix (>=5) that makes this label unique in the group.
    let len = 5;
    if (members.length > 1) {
      const tags = new Map<string, number>();
      for (const other of members) tags.set(other, 5);
      for (let guard = 0; guard < 64; guard++) {
        let clash = false;
        const seen = new Map<string, string>();
        for (const other of members) {
          const t = idTag(other, tags.get(other)!);
          const prev = seen.get(t);
          if (prev !== undefined && prev !== other) {
            tags.set(prev, tags.get(prev)! + 1);
            tags.set(other, tags.get(other)! + 1);
            clash = true;
          }
          seen.set(idTag(other, tags.get(other)!), other);
        }
        if (!clash) break;
      }
      len = tags.get(id)!;
    }
    out.set(id, `${raw.get(id)} · ${idTag(id, len)}${suffix}`);
  }
  return out;
}

/** Convenience: one label. */
export async function displayName(
  view: ReplicaView, accountId: string, opts: { alwaysTag?: boolean } = {},
): Promise<string> {
  return (await displayNames(view, [accountId], opts)).get(accountId)!;
}
