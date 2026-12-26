import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CommunityLinks } from './community-links';

const slack = { url: 'https://maple.slack.com' };
const post = jest.fn<(url: string, init: any) => Promise<any>>();

beforeEach(() => {
  post.mockReset();
  post.mockResolvedValue({ ok: true, json: async () => ({}) });
  global.fetch = post as any;
});

const show = (props: Partial<React.ComponentProps<typeof CommunityLinks>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CommunityLinks communityId="c1" links={{ links: [slack], pending: [] }} isMember byConsent {...props} />
    </QueryClientProvider>,
  );

const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send to the group' }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('CommunityLinks', () => {
  it('lists the links as safe external buttons', () => {
    show();
    const link = screen.getByRole('link', { name: /Slack/ });
    expect(link.getAttribute('href')).toBe(slack.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(/decided by group consent/)).toBeTruthy();
  });

  it('gives a visitor the links without the form, and nothing when there are none', () => {
    const { unmount } = show({ isMember: false });
    expect(screen.queryByRole('button', { name: 'Propose a change' })).toBeNull();
    unmount();
    const { container } = show({ isMember: false, links: { links: [], pending: [] } });
    expect(container.textContent).toBe('');
  });

  it('shows nothing at all on the Global community, even to a member', () => {
    const { container } = show({ communityId: 'global' });
    expect(container.textContent).toBe('');
  });

  it('keeps archived community links readable without a proposal form', () => {
    show({ readOnly: true });
    expect(screen.getByRole('link', { name: /Slack/ }).getAttribute('href')).toBe(slack.url);
    expect(screen.queryByRole('button', { name: 'Propose a change' })).toBeNull();
  });

  it('points at a change the group is still deciding', () => {
    show({ links: { links: [], pending: [{ proposalId: 'p1', title: 't' }] } });
    expect(screen.getByRole('link', { name: 'See it' }).getAttribute('href')).toBe('/proposals/p1');
  });

  it('sends only what changed: an edit and an addition', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Propose a change' }));
    type('Link 1 name', 'Work chat');
    fireEvent.click(screen.getByRole('button', { name: 'Add another link' }));
    type('Link 2 address', 'discord.gg/maple');
    send();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][0]).toBe('/api/communities/c1/links');
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({
      set: [{ ...slack, label: 'Work chat' }, { url: 'https://discord.gg/maple' }],
    });
  });

  it('sends a removal', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Propose a change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove link 1' }));
    send();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ remove: [slack.url] });
  });

  it.each([
    ['javascript:alert(1)', /starting with https/],
    [slack.url, /listed twice/],
  ])('refuses %s without sending', (value, message) => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Propose a change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add another link' }));
    type('Link 2 address', value);
    send();
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(post).not.toHaveBeenCalled();
  });
});
