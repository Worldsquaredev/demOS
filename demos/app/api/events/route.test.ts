/** @jest-environment node */
import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { GET, POST } from './route';
import { eventService } from '@/lib/events/event-service';
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@/lib/hybrid-storage-community', () => ({ communityStorage: {
  isMember: jest.fn(async (_id: string, user: string) => user === 'A'),
} }));
const req = (channel: string) => new NextRequest(`http://localhost/api/events?channel=${encodeURIComponent(channel)}`);
const publish = (channel: string) => POST(new NextRequest('http://localhost/api/events', {
  method: 'POST', body: JSON.stringify({ channel, data: { type: 'secret' } }),
}));
beforeEach(() => { (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'B' } }); });
test('B cannot subscribe or publish to A, nor arbitrary channels', async () => {
  for (const channel of ['user:A', 'private:A', 'community:private']) {
    expect((await GET(req(channel))).status).toBe(403);
    expect((await publish(channel)).status).toBe(403);
  }
});
test('own channel delivers events; community HTTP publication remains forbidden', async () => {
  const controller = new AbortController();
  const response = await GET(new NextRequest('http://localhost/api/events?channel=user:B', { signal: controller.signal }));
  const reader = response.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toContain('connected');
  expect((await publish('user:B')).status).toBe(200);
  expect(new TextDecoder().decode((await reader.read()).value)).toContain('secret');
  controller.abort();
  await reader.cancel();
  (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'A' } });
  const communityController = new AbortController();
  const community = await GET(new NextRequest('http://localhost/api/events?channel=community:private', { signal: communityController.signal }));
  expect(community.status).toBe(200);
  const communityReader = community.body!.getReader();
  await communityReader.read();
  expect((await publish('community:private')).status).toBe(403);
  communityController.abort();
  await communityReader.cancel();
});
