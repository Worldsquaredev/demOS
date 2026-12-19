import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { SiteShell } from './shell';

jest.mock('./site-nav', () => ({ SiteNav: () => null }));
jest.mock('../../../demos/app/public/logo-color.png', () => ({ src: '/_next/static/media/test-logo.png' }));

it('renders the approved pillar mark beside the home wordmark without a gradient', () => {
  const html = renderToStaticMarkup(<SiteShell>Content</SiteShell>);
  expect(html).toContain('class="site-brand-mark" aria-hidden="true"');
  expect(html).toContain('mask-image:url(/_next/static/media/test-logo.png)');
  expect(html).toContain('<span>demOS</span>');
  const css = readFileSync(resolve(__dirname, '../../app/globals.css'), 'utf8');
  const mark = css.match(/\.site-brand-mark\s*\{([^}]+)\}/)?.[1];
  expect(mark).toMatch(/background-color:\s*currentColor/);
  expect(mark).not.toContain('gradient');
});
