/**
 * Public beta downloads live on GitHub Releases in the public
 * Worldsquaredev/demOS-releases repo. Asset names stay the same on every
 * release, so the "latest" URLs below always point at the newest build.
 */
export const RELEASES_URL = 'https://github.com/Worldsquaredev/demOS-releases/releases';
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`;
export const HELPER_DOWNLOAD = `${LATEST_RELEASE_URL}/download/demos-linux-helper.tar.gz`;

export type Platform = 'windows' | 'android' | 'other';

export const DOWNLOADS: Record<Exclude<Platform, 'other'>, { label: string; file: string; url: string }> = {
  windows: {
    label: 'Windows (64-bit)',
    file: 'demOS-windows-x64-setup.exe',
    url: `${RELEASES_URL}/latest/download/demOS-windows-x64-setup.exe`,
  },
  android: {
    label: 'Android',
    file: 'demOS-android.apk',
    url: `${RELEASES_URL}/latest/download/demOS-android.apk`,
  },
};

/** Which build this browser's operating system needs. Based on the OS the
 *  browser reports, not the screen size (narrow desktop windows and wide
 *  Android tablets both exist). */
export function detectPlatform(nav: Pick<Navigator, 'userAgent'> & { userAgentData?: { platform?: string } }): Platform {
  const hinted = nav.userAgentData?.platform?.toLowerCase();
  if (hinted === 'android') return 'android';
  if (hinted === 'windows') return 'windows';
  const ua = nav.userAgent;
  if (/Android/i.test(ua)) return 'android';
  if (/Windows NT/i.test(ua)) return 'windows';
  return 'other';
}
