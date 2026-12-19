/**
 * Small facts that browser code may import. Nothing here names an
 * unreleased version (see publication.ts for the rest).
 */
export const SITE_URL = 'https://demos.us.com';

/**
 * The Beta is still tested by the development team only (ADR 001). While
 * true the site does not invite outside pilots, and download surfaces
 * carry the testing notice.
 */
export const TEAM_ONLY_TESTING = true;

/** Shown wherever a visitor is about to download while the Beta is still
 *  tested by the development team only. */
export const TESTING_NOTICE =
  'This Beta is still being tested by the development team. Please keep using your established procedures for official decisions and elections. If you’re updating, save an account backup in Settings first.';
