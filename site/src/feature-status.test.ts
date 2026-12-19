import { FEATURES, STATUS_LABEL } from './lib/feature-status';

/**
 * The site ports demos/app/lib/feature-status.ts so the landing page shows
 * the same readiness labels as the app homepage. If the two copies drift,
 * one of them is lying; this test fails instead.
 */
describe('feature-status port', () => {
  it('matches the app source exactly', async () => {
    const app = await import('../../demos/app/lib/feature-status');
    expect(FEATURES).toEqual(app.FEATURES);
    expect(STATUS_LABEL).toEqual(app.STATUS_LABEL);
  });

  it('no feature description still says downloads open soon', () => {
    for (const f of FEATURES) expect(f.description).not.toContain('open soon');
  });
});
