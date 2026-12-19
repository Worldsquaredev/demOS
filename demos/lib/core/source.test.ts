import * as core from './source';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const twin = require('../../app/desktop/source-info.cjs');

describe('source and legal notices (AGPL sections 5(d), 6, 13)', () => {
  it('points each version at its source tag', () => {
    expect(core.sourceUrl('0.1.7')).toBe(`${core.SOURCE_REPOSITORY}/tree/v0.1.7`);
    expect(core.sourceTag('0.1.7')).toBe('v0.1.7');
  });

  it('falls back to the repository for an unknown or malformed version', () => {
    for (const v of [null, undefined, '', '0.1', '0.1.7-beta.10', 'latest']) {
      expect(core.sourceUrl(v as string | null | undefined)).toBe(core.SOURCE_REPOSITORY);
    }
  });

  it('summarises the license for status endpoints', () => {
    expect(core.sourceInfo('0.1.7')).toEqual({
      name: 'demOS',
      version: '0.1.7',
      copyright: core.COPYRIGHT_LINE,
      license: 'AGPL-3.0-or-later',
      licenseUrl: core.LICENSE_URL,
      repository: core.SOURCE_REPOSITORY,
      url: `${core.SOURCE_REPOSITORY}/tree/v0.1.7`,
    });
    expect(core.WARRANTY_NOTICE).toMatch(/WITHOUT ANY WARRANTY/);
  });

  it('the desktop CommonJS twin agrees with the TS core', () => {
    for (const k of ['PROJECT_NAME', 'COPYRIGHT_LINE', 'LICENSE_ID', 'LICENSE_URL', 'SOURCE_REPOSITORY'] as const) {
      expect(twin[k]).toBe(core[k]);
    }
    for (const v of ['0.1.7', '10.0.0', null, '0.1', 'x']) {
      expect(twin.sourceInfo(v)).toEqual(core.sourceInfo(v));
    }
  });
});
