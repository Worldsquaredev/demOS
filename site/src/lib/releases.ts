/**
 * Server-side (build-time) access to the release record. Only published
 * entries leave this module: a draft is never part of a public build, so
 * it cannot leak through static HTML or payloads. For the owner's review
 * of an unreleased entry, build with DEMOS_SITE_PREVIEW_DRAFTS=1; that
 * build is refused by deploy-check and must never be deployed.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseChangelog, publishedEntries, validateChangelog, type Changelog, type Entry } from './changelog';
import { wording, type Wording } from './publication';

export const PREVIEW_DRAFTS = process.env.DEMOS_SITE_PREVIEW_DRAFTS === '1';

let cached: Changelog | null = null;
function load(): Changelog {
  if (cached) return cached;
  const doc = parseChangelog(readFileSync(join(process.cwd(), '..', 'CHANGELOG.md'), 'utf8'));
  const problems = validateChangelog(doc);
  if (problems.length) throw new Error(`CHANGELOG.md cannot be published:\n${problems.join('\n')}`);
  cached = doc;
  return doc;
}

export interface ReleaseData {
  title: string;
  intro: string[];
  /** Newest first. Published entries only, unless this is a preview build. */
  entries: Entry[];
  latest: Entry;
  wording: Wording;
  preview: boolean;
}

export function releaseData(): ReleaseData {
  const doc = load();
  const entries = PREVIEW_DRAFTS ? doc.entries : publishedEntries(doc);
  if (!entries.length) throw new Error('CHANGELOG.md has no published entry');
  return {
    title: doc.title, intro: doc.intro, entries, latest: entries[0],
    wording: wording(entries[0].version), preview: PREVIEW_DRAFTS,
  };
}
