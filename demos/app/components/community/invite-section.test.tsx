import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InviteSection, JoinWithInvite } from './invite-section';
import { InviteWatcher } from './invite-watcher';
import { toast } from '@/components/ui/use-toast';

// Invites: clear steps for the link and the QR code, links opened from
// outside join directly, and an approved invite is announced once (owner,
// 2026-12-21).
const search = new URLSearchParams();
jest.mock('next/navigation', () => ({ useSearchParams: () => search, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated', data: { user: { id: 'me' } } }) }));
jest.mock('@/components/ui/use-toast', () => ({ toast: jest.fn() }));
jest.mock('qrcode', () => ({ __esModule: true, default: { toDataURL: async () => 'data:image/png;base64,AAAA' } }));

const LINK = `https://demos.us.com/join#demos-invite:${'A'.repeat(40)}`;
const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: async () => body }) as unknown as Promise<Response>;

const mockFetch = (impl: (u: unknown, init?: RequestInit) => Promise<Response>) => ((global as any).fetch = jest.fn(impl)) as jest.Mock;

afterEach(() => { search.delete('invite'); jest.mocked(toast).mockClear(); });

it('the inviter sees numbered steps for the link and the phone camera, and can copy a message with instructions', async () => {
  mockFetch((_u, init) => (init?.method === 'POST'
    ? json({ link: LINK, message: `You're invited… ${LINK}`, public: false }) : json({ requests: [] })));
  render(<InviteSection communityId="c1" isPublic={false} />);
  fireEvent.click(screen.getByRole('button', { name: /Create invite link/ }));
  const steps = await screen.findByRole('list', { name: 'How to invite someone' });
  expect(steps.textContent).toMatch(/Send the link/);
  expect(steps.textContent).toMatch(/scan the QR code with their phone camera/);
  expect(steps.textContent).toMatch(/Approve it and they join automatically/);
  expect(screen.getByRole('button', { name: /Copy message with instructions/ })).toBeTruthy();
  expect(screen.getByDisplayValue(LINK)).toBeTruthy();
});

it('the join form explains what to paste, and a link opened from outside (?invite=) is used straight away', async () => {
  search.set('invite', LINK);
  const fetchMock = mockFetch((_u, init) => (init?.method === 'POST'
    ? json({ link: { c: 'c1', n: 'Crew', p: true }, status: 'approved' }) : json({ joins: [] })));
  const onFound = jest.fn();
  render(<JoinWithInvite onFound={onFound} />);
  expect(screen.getByText(/it starts with https:\/\/demos\.us\.com\/join/)).toBeTruthy();
  await waitFor(() => expect(onFound).toHaveBeenCalledWith('c1'));
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
  expect(JSON.parse(String(post[1]!.body))).toEqual({ link: LINK });
});

it('tells the person once, with a toast, when an approved invite has made them a member', async () => {
  jest.useFakeTimers();
  const replies = [{ joins: [], joined: [{ communityId: 'c1', name: 'Crew' }] }, { joins: [], joined: [] }];
  mockFetch(() => json(replies.shift() ?? { joins: [], joined: [] }));
  render(<InviteWatcher intervalMs={1000} />);
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  await act(async () => { jest.advanceTimersByTime(1000); await Promise.resolve(); await Promise.resolve(); });
  expect(toast).toHaveBeenCalledTimes(1);
  expect(jest.mocked(toast).mock.calls[0][0]).toMatchObject({ title: "You're now a member of Crew" });
  jest.useRealTimers();
});
