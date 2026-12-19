import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadRendezvousHost, rendezvousPort } from '@/desktop/rendezvous-host.cjs';
import { rendezvousOriginAllowed } from '../../../../../lib/core/records/rendezvous';
import { errorResponse, json, requireUnlockedSession } from '../../_util';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

function state(settings: ReturnType<typeof loadRendezvousHost>) {
  return json({
    ...settings,
    listener: JSON.parse(process.env.DEMOS_RENDEZVOUS_LISTENER || 'null'),
    overridden: process.env.DEMOS_RENDEZVOUS_HOST_OVERRIDDEN === '1',
  }, { headers });
}

export async function GET() {
  try {
    const denied = await requireUnlockedSession();
    if (denied) return denied;
    const dir = process.env.DEMOS_DESKTOP === '1' && process.env.DEMOS_DATA_DIR;
    if (!dir) return json(null, { status: 404, headers });
    return state(loadRendezvousHost(dir, {}));
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const denied = await requireUnlockedSession();
    if (denied) return denied;
    const dir = process.env.DEMOS_DESKTOP === '1' && process.env.DEMOS_DATA_DIR;
    if (!dir) return json(null, { status: 404, headers });
    const body = await request.json().catch(() => null);
    if (typeof body?.enabled !== 'boolean' ||
        (body.publicOrigin !== undefined && (typeof body.publicOrigin !== 'string' ||
          (body.publicOrigin !== '' && !rendezvousOriginAllowed(body.publicOrigin, false))))) {
      return json({ error: 'invalid-host-settings' }, { status: 400, headers });
    }
    let port: number | undefined;
    if (body.port !== undefined) {
      try { port = rendezvousPort(body.port); }
      catch { return json({ error: 'invalid-host-port' }, { status: 400, headers }); }
    }
    const saved = loadRendezvousHost(dir, {});
    const next = { ...saved, enabled: body.enabled, port: port ?? saved.port,
      publicOrigin: body.publicOrigin ?? saved.publicOrigin };
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'rendezvous-host.json');
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
    return state(next);
  } catch (error) { return errorResponse(error); }
}
