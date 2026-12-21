/**
 * CHANGELOG.md (repo root) is the one source per version for the site's
 * /changelog history, the hero's "What's new" panel and the release notes
 * (WEBSITE_EDITORIAL_GUIDE.md). The format is deliberately small:
 *
 *   # title
 *   intro paragraphs
 *   ## <version> (<date, or "draft, not released">)
 *   > Headline: ...        optional, one
 *   > Summary: ...         the visible lead
 *   > Also: ...            optional closing sentence of the short version
 *   > Highlight: ...       zero or more, shown in the short version
 *   > Notice: Title | text zero or more required notices
 *   > Record: https://...  optional verified public record of this version
 *   > Provenance: ...      optional historical note
 *   **Group heading** lines, "- " bullets, paragraphs and **bold** spans
 *
 * An entry is published unless its note says "draft". Drafts never reach
 * a public build (releases.ts).
 */
export type Inline = string | { bold: string };
export type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: Inline[][] }
  | { kind: 'para'; text: Inline[] };
export interface Notice { title: string; text: Inline[] }
export interface Entry {
  version: string;
  /** The parenthesised note: a date ("16 December 2026"), or "draft, not released". */
  note: string;
  draft: boolean;
  /** "December 16, 2026" for a dated entry; the note itself for a draft. */
  dateLabel: string;
  headline: string;
  summary: Inline[];
  also: Inline[];
  highlights: Inline[][];
  notices: Notice[];
  record: string;
  provenance: string;
  blocks: Block[];
}
export interface Changelog { title: string; intro: string[]; entries: Entry[] }

export const ENTRY_HEADING = /^## (\d+\.\d+\.\d+)(?: \(([^)]*)\))?\s*$/;
const META = /^> (Headline|Summary|Also|Highlight|Notice|Record|Provenance): (.+)$/;
const DATE = /^(\d{1,2}) ([A-Z][a-z]+) (\d{4})$/;

export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ bold: m[1] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** Plain text of inline parts (for titles, sharing and tests). */
export const plain = (parts: Inline[]): string =>
  parts.map((p) => (typeof p === 'string' ? p : p.bold)).join('');

/** "16 December 2026" -> "December 16, 2026"; anything else unchanged. */
export function dateLabel(note: string): string {
  const m = DATE.exec(note);
  return m ? `${m[2]} ${Number(m[1])}, ${m[3]}` : note;
}

export function parseChangelog(md: string): Changelog {
  const doc: Changelog = { title: '', intro: [], entries: [] };
  let entry: Entry | null = null;
  let list: Inline[][] | null = null;
  for (const raw of md.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) { list = null; continue; }
    const h = ENTRY_HEADING.exec(line);
    if (h) {
      const note = h[2] ?? '';
      entry = {
        version: h[1], note, draft: /draft/i.test(note), dateLabel: dateLabel(note),
        headline: '', summary: [], also: [], highlights: [], notices: [], record: '', provenance: '',
        blocks: [],
      };
      doc.entries.push(entry);
      list = null;
      continue;
    }
    if (line.startsWith('# ') && !doc.title) { doc.title = line.slice(2).trim(); continue; }
    if (!entry) { doc.intro.push(line.trim()); continue; }
    const meta = META.exec(line);
    if (meta) {
      const value = meta[2].trim();
      list = null;
      switch (meta[1]) {
        case 'Headline': entry.headline = value; break;
        case 'Summary': entry.summary = inline(value); break;
        case 'Also': entry.also = inline(value); break;
        case 'Highlight': entry.highlights.push(inline(value)); break;
        case 'Notice': {
          const bar = value.indexOf(' | ');
          if (bar < 0 || !value.slice(0, bar).trim() || !value.slice(bar + 3).trim()) throw new Error(`CHANGELOG ${entry.version}: a Notice needs "Title | text"`);
          entry.notices.push({ title: value.slice(0, bar).trim(), text: inline(value.slice(bar + 3).trim()) });
          break;
        }
        case 'Record': entry.record = value; break;
        case 'Provenance': entry.provenance = value; break;
      }
      continue;
    }
    if (line.startsWith('>')) throw new Error(`CHANGELOG ${entry.version}: unknown line "${line}"`);
    const bullet = /^- (.*)$/.exec(line);
    if (bullet) {
      if (!list) { list = []; entry.blocks.push({ kind: 'list', items: list }); }
      list.push(inline(bullet[1]));
      continue;
    }
    list = null;
    const heading = /^\*\*([^*]+)\*\*$/.exec(line.trim());
    entry.blocks.push(heading ? { kind: 'heading', text: heading[1] } : { kind: 'para', text: inline(line.trim()) });
  }
  return doc;
}

/**
 * Build-time validation of the release record. Returns problems in plain
 * words; an empty list means the record can be built.
 */
export function validateChangelog(doc: Changelog): string[] {
  const problems: string[] = [];
  const num = (v: string) => v.split('.').map(Number).reduce((a, n) => a * 1000 + n, 0);
  doc.entries.forEach((e, i) => {
    const at = `${e.version}:`;
    if (i > 0 && num(doc.entries[i - 1].version) <= num(e.version)) problems.push(`${at} entries must be newest first`);
    if (e.draft && i > 0) problems.push(`${at} only the newest entry may be a draft`);
    if (!e.draft && !DATE.test(e.note)) problems.push(`${at} a published entry needs a date such as "16 December 2026"`);
    if (!e.summary.length) problems.push(`${at} needs a Summary line`);
    if (!e.headline) problems.push(`${at} needs a Headline line`);
    if (e.record && !/^https:\/\/github\.com\/Worldsquaredev\/demOS(-releases)?\//.test(e.record)) {
      problems.push(`${at} the Record link must be a public demOS release or source address`);
    }
    else if (e.record && !new RegExp(`/v${e.version.split('.').join('\\.')}(?![0-9.])`).test(e.record)) {
      problems.push(`${at} the Record link must be the page for ${e.version}`);
    }
    if (doc.entries.findIndex((x) => x.version === e.version) !== i) problems.push(`${at} appears more than once`);
  });
  return problems;
}

/** Published entries only, newest first. A draft is never public. */
export const publishedEntries = (doc: Changelog): Entry[] => doc.entries.filter((e) => !e.draft);
