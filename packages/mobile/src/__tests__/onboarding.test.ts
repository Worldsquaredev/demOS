import AsyncStorage from '@react-native-async-storage/async-storage';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CHARTER_VERSION, CHARTER_SECTIONS } from '../charter';
import {
  CHARTER_ACK_KEY, BACKUP_SKIP_ACK_KEY, accountGate, hasCharterAck, acknowledgeCharter,
  hasBackupSkipAck, acknowledgeBackupRisk, needsBackupPrompt,
  BACKUP_BANNER_SNOOZE_KEY, nextLocalDay, snoozeBackupBanner, backupBannerSnoozedUntil, showBackupBanner,
} from '../onboarding';

jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: jest.fn(async (k: string) => data.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { data.set(k, v); }),
    clear: jest.fn(async () => { data.clear(); }),
  } };
});
beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });
const unlocked = { hasAccount: true, unlocked: true };

it('fresh installs start at welcome and do not write acknowledgment on reading or routing', async () => {
  expect(accountGate({ hasAccount: false, unlocked: false }, await hasCharterAck(), 'loading')).toBe('welcome');
  expect(await hasCharterAck()).toBe(false);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});
it.each(['create', 'restore'])('%s accounts cannot reach the app before explicit Charter acknowledgment', async () => {
  expect(accountGate(unlocked, await hasCharterAck(), 'welcome')).toBe('charter');
  expect(await AsyncStorage.getItem(CHARTER_ACK_KEY)).toBeNull();
  await acknowledgeCharter();
  expect(accountGate(unlocked, await hasCharterAck(), 'charter')).toBe('app');
  expect(JSON.parse((await AsyncStorage.getItem(CHARTER_ACK_KEY))!)).toEqual({ version: CHARTER_VERSION, at: expect.any(String) });
});
it('persists acknowledgment, re-prompts for changed versions and treats malformed storage as unacknowledged', async () => {
  await acknowledgeCharter();
  expect(await hasCharterAck()).toBe(true);
  expect(await hasCharterAck('next')).toBe(false);
  await AsyncStorage.setItem(CHARTER_ACK_KEY, JSON.stringify({ version: 'old', at: 'then' }));
  expect(accountGate(unlocked, await hasCharterAck(), 'app')).toBe('charter');
  await AsyncStorage.setItem(CHARTER_ACK_KEY, '{');
  expect(await hasCharterAck()).toBe(false);
});
it('does not skip unlock and preserves the setup backup offer', () => {
  expect(accountGate({ hasAccount: true, unlocked: false }, false, 'loading')).toBe('unlock');
  expect(accountGate(unlocked, true, 'backup')).toBe('backup');
});
it('lands on the Home tab after setup — no pushed community landing', () => {
  // The initial stack stays empty: opening lands on the Home tab.
  const nav = readFileSync(join(__dirname, '../nav.tsx'), 'utf8');
  expect(nav).toContain('useState<Route[]>([])');
  // Nothing pushes a landing screen after a fresh create/restore either.
  const app = readFileSync(join(__dirname, '../App.tsx'), 'utf8');
  expect(app).not.toContain("navigate('community'");
});
it.each([[undefined, false, true], [undefined, true, false], ['saved', false, false], ['saved', true, false]])('backup=%s skip=%s blocks=%s', (saved, skip, expected) => {
  expect(needsBackupPrompt(saved, skip as boolean)).toBe(expected);
});
it('explicit skip persists permanently without pretending the backup was saved', async () => {
  expect(needsBackupPrompt(undefined, await hasBackupSkipAck())).toBe(true);
  await acknowledgeBackupRisk();
  expect(await AsyncStorage.getItem(BACKUP_SKIP_ACK_KEY)).toBe('true');
  expect(needsBackupPrompt(undefined, await hasBackupSkipAck())).toBe(false);
  expect(await AsyncStorage.getItem(CHARTER_ACK_KEY)).toBeNull();
});
it('keeps background sync only in Settings, inside Network (owner, 2026-12-21)', () => {
  const home = readFileSync(join(__dirname, '../screens/home.tsx'), 'utf8');
  const settings = readFileSync(join(__dirname, '../screens/settings.tsx'), 'utf8');
  expect(home).not.toContain('isBackgroundEnabled');
  expect(home).not.toContain('title="Background sync"');
  expect(settings).toMatch(/<Txt variant="h">Network<\/Txt>[\s\S]*?<BackgroundSyncCard startupError=\{backgroundError\} \/>/);
});

it('keeps the whole Charter byte-identical to the shared web source, including key paragraphs', () => {
  expect(readFileSync(join(__dirname, '../charter.ts'), 'utf8')).toBe(readFileSync(join(__dirname, '../../../../demos/app/lib/charter.ts'), 'utf8'));
  expect(CHARTER_SECTIONS[0].paragraphs).toContain('demOS exists to help address these challenges.');
  expect(CHARTER_SECTIONS.find(s => s.title === 'Article VIII: Human Dignity')?.paragraphs[0]).toBe('Every person possesses inherent worth and deserves to be treated with dignity, respect, and fairness. Institutions exist to serve people, not the other way around.');
});
it('is Charter 1.2 with no em dashes anywhere in the text', () => {
  expect(CHARTER_VERSION).toBe('1.2');
  expect(JSON.stringify(CHARTER_SECTIONS)).not.toContain('—');
});
it('a 1.1 acknowledgment is stale and sends the account back through the Charter', async () => {
  await AsyncStorage.setItem(CHARTER_ACK_KEY, JSON.stringify({ version: '1.1', at: new Date().toISOString() }));
  expect(await hasCharterAck()).toBe(false);
  expect(accountGate({ hasAccount: true, unlocked: true }, false, 'app')).toBe('charter');
});
it('wires the explicit action (not an effect) and keeps the restore and create paths behind refresh', () => {
  const screen = readFileSync(join(__dirname, '../screens/account.tsx'), 'utf8');
  const app = readFileSync(join(__dirname, '../App.tsx'), 'utf8');
  expect(screen).toContain('demOS keeps your account on your devices, not on a server.');
  expect(screen).toContain('I have read and acknowledge the demOS Charter');
  expect(screen).toContain('try { await acknowledgeCharter(); onDone(); }');
  expect(screen).not.toContain('Scroll to the end');
  expect(screen).toContain('CHARTER_SECTIONS[page]');
  expect(app).toContain("gate === 'charter'");
  expect(app).toContain('I understand the risk — skip');
  expect(app).toContain('onRequestClose={() => {}}');
  expect(app).toContain('showBackupBanner(status.backupSavedAt, snoozedUntil) && <Card>');
});

it('a skipped backup hides the reminder banner until the next local day', async () => {
  const evening = new Date(2026, 11, 4, 23, 30);
  expect(nextLocalDay(evening)).toBe(new Date(2026, 11, 5).getTime());
  expect(await backupBannerSnoozedUntil()).toBe(0);
  expect(showBackupBanner(undefined, 0, evening.getTime())).toBe(true);
  await snoozeBackupBanner(evening);
  expect(await AsyncStorage.getItem(BACKUP_BANNER_SNOOZE_KEY)).toBe(String(new Date(2026, 11, 5).getTime()));
  const until = await backupBannerSnoozedUntil();
  expect(showBackupBanner(undefined, until, new Date(2026, 11, 4, 23, 59).getTime())).toBe(false);
  expect(showBackupBanner(undefined, until, new Date(2026, 11, 5, 0, 0).getTime())).toBe(true);
  expect(showBackupBanner('saved', 0, evening.getTime())).toBe(false);
  // Every "Skip for now" in the backup flow snoozes; the shell reads it.
  const account = readFileSync(join(__dirname, '../screens/account.tsx'), 'utf8');
  expect(account).not.toContain('label="Skip for now" variant="ghost" onPress={onDone}');
  const app = readFileSync(join(__dirname, '../App.tsx'), 'utf8');
  expect(app).toContain('showBackupBanner(status.backupSavedAt, snoozedUntil)');
});
