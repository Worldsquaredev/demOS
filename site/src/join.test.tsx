import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { JoinDetails, joinView } from './components/join';
import { encodeInviteLink } from '../../demos/lib/core/records/invite-link';

// demos.us.com/join (owner, 2026-12-21): reads the invite after "#" and sends nothing.
const O = `http://${'b'.repeat(56)}.onion`;
const code = encodeInviteLink({ c: 'g1', n: 'Garden club', p: false, t: 'ab'.repeat(16), o: O });

it('reads the invite from the hash, also when a messaging app encoded the colon', () => {
  expect(joinView(`#${code}`)).toEqual({ name: 'Garden club', isPublic: false, appLink: `demos://join#${code}`, webLink: `https://demos.us.com/join#${code}` });
  expect(joinView(`#${code.replace(':', '%3A')}`)?.appLink).toBe(`demos://join#${code}`);
  expect(joinView('#demos-invite:short')).toBeNull();
  expect(joinView('')).toBeNull();
});

it('names the group, offers the app link, the paste route and the steps for newcomers', () => {
  const html = renderToStaticMarkup(<JoinDetails view={joinView(`#${code}`)} platform="android" />);
  expect(html).toContain('Garden club');
  expect(html).toContain(`href="demos://join#${code}"`);
  expect(html).toContain('href="/download/"');
  expect(html).toContain('for this phone');
  expect(html).toMatch(/Join with an invite/);
  expect(html).toMatch(/works once/);
});

it('a cut-off or broken link says so plainly', () => {
  expect(renderToStaticMarkup(<JoinDetails view={null} platform={null} />)).toMatch(/role="alert".*incomplete/);
});

it('sends nothing: the page has no network calls', () => {
  const src = readFileSync(join(__dirname, 'components', 'join.tsx'), 'utf8');
  expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
});
