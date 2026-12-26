/**
 * Exterior communication links (Slack, Teams, Discord and so on): the
 * shape of a change and how it applies. Free of imports so the web and
 * phone screens can share it with the validators.
 */

export interface CommunityLink {
  url: string;
  label?: string;
}

/** `set` adds a link or renames the one with the same URL; `remove` drops
 *  by URL. Changing a URL is one of each. */
export interface LinksChange {
  set?: CommunityLink[];
  remove?: string[];
}

export const MAX_LINKS_PER_CHANGE = 10;
export const MAX_LINK_URL = 400;
export const MAX_LINK_LABEL = 40;

const SERVICES: [RegExp, string][] = [
  [/(^|\.)slack\.com$/, 'Slack'],
  [/(^|\.)teams\.(microsoft|live)\.com$/, 'Microsoft Teams'],
  [/(^|\.)discord\.(gg|com)$/, 'Discord'],
  [/(^|\.)(signal\.group|signal\.me)$/, 'Signal'],
  [/(^|\.)(chat\.whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  [/(^|\.)(t\.me|telegram\.me)$/, 'Telegram'],
  [/(^|\.)matrix\.to$/, 'Matrix'],
  [/(^|\.)zoom\.us$/, 'Zoom'],
  [/^meet\.google\.com$/, 'Google Meet'],
];

// Parsed by hand: React Native's URL class does not implement hostname.
const HTTPS = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::(\d{1,5}))?(?:[/?#][^\s\\]*)?$/i;

export const linkHost = (url: string): string => HTTPS.exec(url)?.[1].toLowerCase() ?? '';

/** Only plain https addresses: no scripts, app schemes or embedded
 *  credentials. */
export function isLinkUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > MAX_LINK_URL || /[\u0000-\u001f\u007f]/.test(url)) return false;
  const match = HTTPS.exec(url);
  if (!match) return false;
  const port = match[2];
  return port === undefined || (Number(port) >= 1 && Number(port) <= 65535);
}

/** What people typed, as a stored address: `slack.com/x` gains https. */
export function normalizeLinkUrl(input: string): string {
  const s = input.trim();
  // `host:8443` is an address with a port, not a scheme.
  return s && !/^[a-z][a-z0-9+.-]*:(?!\d{1,5}(?:[/?#]|$))/i.test(s) ? `https://${s}` : s;
}

export function linkService(url: string): string | null {
  const host = linkHost(url);
  return SERVICES.find(([re]) => re.test(host))?.[1] ?? null;
}

export const linkLabel = (l: CommunityLink): string =>
  l.label || linkService(l.url) || linkHost(l.url);

const isLink = (l: unknown): boolean => {
  if (!l || typeof l !== 'object' || Array.isArray(l)) return false;
  const { url, label, ...rest } = l as Record<string, unknown>;
  return Object.keys(rest).length === 0 && isLinkUrl(url) && (label === undefined ||
    (typeof label === 'string' && label.trim().length > 0 && label.length <= MAX_LINK_LABEL));
};

export function isLinksChange(change: unknown): change is LinksChange {
  if (!change || typeof change !== 'object' || Array.isArray(change)) return false;
  const { set = [], remove = [], ...rest } = change as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !Array.isArray(set) || !Array.isArray(remove)) return false;
  const n = set.length + remove.length;
  return n > 0 && n <= MAX_LINKS_PER_CHANGE && set.every(isLink) && remove.every(isLinkUrl);
}

export function applyLinksChange(links: CommunityLink[], change: LinksChange): CommunityLink[] {
  const out = links.filter((l) => !change.remove?.includes(l.url));
  for (const next of change.set ?? []) {
    const i = out.findIndex((l) => l.url === next.url);
    if (i === -1) out.push(next);
    else out[i] = next;
  }
  return out;
}

/** The change that turns `before` into `after`; null when nothing differs. */
export function diffLinks(before: CommunityLink[], after: CommunityLink[]): LinksChange | null {
  const set = after.filter((a) => {
    const old = before.find((b) => b.url === a.url);
    return !old || (old.label ?? '') !== (a.label ?? '');
  });
  const remove = before.filter((b) => !after.some((a) => a.url === b.url)).map((b) => b.url);
  return set.length || remove.length
    ? { ...(set.length ? { set } : {}), ...(remove.length ? { remove } : {}) }
    : null;
}

/** One line per change, for the text members read before responding. */
export function describeLinksChange(change: LinksChange): string[] {
  return [
    ...(change.set ?? []).map((l) => `Add or update ${linkLabel(l)}: ${l.url}`),
    ...(change.remove ?? []).map((url) => `Remove ${url}`),
  ];
}
