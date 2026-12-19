import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { rendezvousConfig, registerRendezvousContact } from '../../../lib/core/records/rendezvous';
import { getContactSharing, offeredContactOrigin } from './contact-sharing';
import { advertisedOrigin, type NodeSigner } from './dht';

function settingsFile() {
  const directory = process.env.DEMOS_DATA_DIR || '.data';
  return { directory, file: join(directory, 'rendezvous-settings.json') };
}

export async function getRendezvousEnabled(): Promise<boolean> {
  try {
    return JSON.parse(await readFile(settingsFile().file, 'utf8')).enabled === true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}

export async function setRendezvousEnabled(enabled: boolean): Promise<void> {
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

export const desktopRendezvousConfig = () => rendezvousConfig(
  process.env.NEXT_PUBLIC_DEMOS_RENDEZVOUS_NODES, process.env.DEMOS_LAB_RENDEZVOUS_NODES,
);

export const rendezvousFetch = (url: string, init: RequestInit) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(2_000) });

let lastOffer: { key: string; at: number } | undefined;

export async function offerRendezvousContact(
  config: ReturnType<typeof desktopRendezvousConfig>, signer: () => NodeSigner | null,
): Promise<void> {
  const me = signer();
  const origin = process.env.DEMOS_LAB_RENDEZVOUS_NODES !== undefined ? advertisedOrigin() : offeredContactOrigin();
  if (!me || !origin || !config.acceptsPeer(origin)) return;
  const active = async () => !!(await getRendezvousEnabled().catch(() => false)) &&
    !!(await getContactSharing().catch(() => false)) && signer()?.did === me.did;
  if (!(await active())) return;
  const key = [me.did, origin, ...config.services].join('|');
  const now = Date.now();
  if (lastOffer?.key === key && now - lastOffer.at < 60_000) return;
  lastOffer = { key, at: now };
  await registerRendezvousContact(config, origin, me.privateKey, active, rendezvousFetch);
}
