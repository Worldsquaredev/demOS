import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { contactOrigin } from '../../../lib/core/records/peers';

export function offeredContactOrigin(): string | null {
  return contactOrigin(process.env.DEMOS_PEER_CONTACT_ORIGIN ?? '');
}

function settingsFile() {
  const directory = process.env.DEMOS_DATA_DIR || '.data';
  return { directory, file: join(directory, 'peer-contact-settings.json') };
}

export async function getContactSharing(): Promise<boolean> {
  try {
    const saved = JSON.parse(await readFile(settingsFile().file, 'utf8'));
    return saved.enabled === true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}

export async function setContactSharing(enabled: boolean): Promise<void> {
  const { directory, file } = settingsFile();
  await mkdir(directory, { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ enabled }), { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
