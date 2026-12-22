/** @jest-environment node */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { HELP_TOPICS, helpFor } from './content';
import { TOURS, tourSteps, parseSeen, serializeSeen } from './tours';

const REPO = resolve(__dirname, '..', '..', '..', '..');
function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e.startsWith('.') || e === 'vendor') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(p);
  }
  return out;
}
const desktop = sources(join(REPO, 'demos', 'app')).filter((f) => !f.includes(`${join('demos', 'app', 'src-tauri')}`)).map((f) => readFileSync(f, 'utf8')).join('\n');
const phone = sources(join(REPO, 'packages', 'mobile', 'src')).map((f) => readFileSync(f, 'utf8')).join('\n');

describe('Help & tips (shared by both apps)', () => {
  it('every topic and question has an id, a title and an answer, with unique ids', () => {
    const ids = HELP_TOPICS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of HELP_TOPICS) {
      expect(t.title && t.summary && t.items.length).toBeTruthy();
      const qs = t.items.map((i) => i.id);
      expect(new Set(qs).size).toBe(qs.length);
      for (const i of t.items) { expect(i.q.trim()).toBeTruthy(); expect(i.a.length).toBeGreaterThan(0); }
    }
  });

  it('each app gets its own wording, with the screen names it uses', () => {
    const text = (p: 'desktop' | 'phone') => JSON.stringify(helpFor(p));
    expect(text('desktop')).toContain('Groups');
    expect(text('phone')).toContain('Communities');
    expect(text('desktop')).toContain('Windows protected your PC');
    expect(text('phone')).not.toContain('Windows protected your PC');
    expect(text('phone')).toContain('unknown apps');
  });

  it('keeps the honest limits people need to know', () => {
    const all = JSON.stringify(HELP_TOPICS);
    expect(all).toMatch(/not been checked by outside experts/);
    expect(all).toMatch(/not independently verified/);
    expect(all).toMatch(/only way to get your account back/);
  });
});

describe('product tours', () => {
  it('have unique ids and at least one step each', () => {
    expect(new Set(TOURS.map((t) => t.id)).size).toBe(TOURS.length);
    for (const t of TOURS) expect(t.steps.length).toBeGreaterThan(0);
  });

  // A UI change must not silently break a tour (ALPHA.md step D): every step's
  // target must exist in that app's source.
  it.each(TOURS.map((t) => t.id))('every target of the %s tour exists in both apps', (id) => {
    for (const s of tourSteps(id, 'desktop')) if (s.target) expect(desktop).toMatch(new RegExp(`data-tour="${s.target}"|tour: '${s.target}'`));
    for (const s of tourSteps(id, 'phone')) if (s.target) expect(phone).toMatch(new RegExp(`useTourTarget\\('${s.target}'\\)|<TourTarget id="${s.target}"|tourTab: '${s.target}'`));
  });

  it('remembers which tours were seen, ignoring unknown ids', () => {
    expect([...parseSeen(serializeSeen(new Set(['home', 'poll'])))]).toEqual(['home', 'poll']);
    expect(parseSeen('["home","nope"]').has('home')).toBe(true);
    expect(parseSeen('not json').size).toBe(0);
  });
});
