/**
 * Publication facts the site's wording depends on. Each one is a claim
 * about the world outside this repository, so it is switched by hand, in
 * one place, at the moment it becomes true (WEBSITE_EDITORIAL_GUIDE.md).
 * publication.test.ts fails when a switch and the release record disagree.
 * Server-side only: browser code takes what it needs from site-facts.ts
 * or from the `Wording` it is handed, so no unreleased version number is
 * shipped in a script.
 */
import { SOURCE_REPOSITORY, LICENSE_URL } from '../../../demos/lib/core/source';
import { TEAM_ONLY_TESTING } from './site-facts';

export const PUBLICATION = {
  /**
   * The official source repository is public, with its license and
   * name-and-logo policy readable while logged out. False until the
   * repository is published; "open source" and every source, license and
   * trademark link stay off the site until then.
   */
  sourcePublic: true,
  /**
   * The Beta is still tested by the development team only (ADR 001).
   * While true the site does not invite outside pilots, and download
   * surfaces carry the testing notice.
   */
  teamOnlyTesting: TEAM_ONLY_TESTING,
  /**
   * First version whose Android app no longer includes Google's ML Kit
   * link scanner, which sent usage and performance data about the scanner
   * to Google. The sentence "operates without advertising, tracking or
   * data mining" is used only once the latest published release is at
   * least this version; until then the scanner is disclosed instead.
   */
  scannerFreeFrom: '0.1.7',
  /**
   * First version whose phones and computers reach each other from any
   * network through Tor (ADR 084/085). Until the latest published release
   * is at least this version, the site describes local-network connections
   * only.
   */
  anywhereFrom: '0.1.7',
  /** First release with the standalone helper asset and in-app export. */
  helperFrom: '0.1.9',
} as const;


const num = (v: string) => v.split('.').map(Number).reduce((a, n) => a * 1000 + n, 0);

export const hasHelperDownload = (version: string) => num(version) >= num(PUBLICATION.helperFrom);

export interface Wording {
  sourcePublic: boolean;
  teamOnlyTesting: boolean;
  /** The latest published Android build sends nothing to Google. */
  scannerFree: boolean;
  /** The latest published release connects devices from any network (Tor). */
  anywhere: boolean;
  /** Hero and footer line, without the "What's new" item. */
  trustLine: string;
  /** Second sentence of "Your data is yours". */
  dataSentence: string;
  /** "A tool for everyone" (Looking ahead). */
  toolForEveryone: string;
  sourceUrl: string | null;
  licenseUrl: string | null;
  trademarkUrl: string | null;
  docsUrl: string | null;
}

/** The wording that is true for the latest published version. */
export function wording(latestVersion: string, facts: { sourcePublic: boolean; teamOnlyTesting: boolean } = PUBLICATION): Wording {
  const scannerFree = num(latestVersion) >= num(PUBLICATION.scannerFreeFrom);
  const anywhere = num(latestVersion) >= num(PUBLICATION.anywhereFrom);
  const { sourcePublic, teamOnlyTesting } = facts;
  // "No ads or data mining" stays as the owner decided (2026-12-17): demOS
  // itself mines nothing. The scanner's reports to Google are disclosed
  // under "Your data is yours" until the release that removes it.
  const parts = ['Free'];
  if (sourcePublic) parts.push('Open source');
  parts.push('No ads or data mining');
  return {
    sourcePublic, teamOnlyTesting, scannerFree, anywhere,
    trustLine: parts.join(' · '),
    dataSentence: scannerFree
      ? 'demOS operates without advertising, tracking or data mining.'
      : 'demOS has no advertising.',
    toolForEveryone: sourcePublic
      ? 'Free to use, open source and guided by a public Charter, demOS is being developed for the benefit of everyone.'
      : 'Free to use and guided by a public Charter, demOS is being developed for the benefit of everyone.',
    sourceUrl: sourcePublic ? SOURCE_REPOSITORY : null,
    licenseUrl: sourcePublic ? LICENSE_URL : null,
    trademarkUrl: sourcePublic ? `${SOURCE_REPOSITORY}/blob/main/TRADEMARKS.md` : null,
    docsUrl: sourcePublic ? `${SOURCE_REPOSITORY}/tree/main/docs` : null,
  };
}
