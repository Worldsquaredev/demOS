export const REPORT_EMAIL = 'demos.beta.team@gmail.com';
export const REPORT_SUBJECT = 'demOS beta problem report';
export const MAX_MAILTO_CHARS = 100_000;

const buildMailto = (json: string) =>
  `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(REPORT_SUBJECT)}&body=${encodeURIComponent(json)}`;

/** Fits a diagnostic bundle into a mailto by dropping the oldest logTail
 *  lines first; returns the json shown in the preview and the mailto link. */
export function fitReportForEmail(
  bundle: Record<string, unknown>,
  max = MAX_MAILTO_CHARS,
): { json: string; mailto: string; trimmedLines: number } {
  let trimmedLines = 0;
  let fitted = bundle;
  if (buildMailto(JSON.stringify(bundle, null, 2)).length > max && typeof bundle.logTail === 'string') {
    const lines = (bundle.logTail as string).split('\n');
    while (lines.length > 0) {
      lines.shift();
      trimmedLines++;
      const tail = `(${trimmedLines} older lines left out to fit the email)\n${lines.join('\n')}`;
      fitted = { ...bundle, logTail: tail };
      if (buildMailto(JSON.stringify(fitted, null, 2)).length <= max) break;
    }
  }
  const json = JSON.stringify(fitted, null, 2);
  return { json, mailto: buildMailto(json), trimmedLines };
}
