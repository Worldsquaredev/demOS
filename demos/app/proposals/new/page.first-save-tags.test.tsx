import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import NewProposalPage from './page';

// The real page + real editor: the test drives the actual Tags button
// (visible without a documentId), types a new tag, saves, and asserts
// the selection reached the POST body.
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushSpy, back: jest.fn() }),
  useSearchParams: () => ({ get: () => null }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'author-1', name: 'Synthetic Author', email: 'a@example.invalid' } } }),
}));
jest.mock('@/components/ai/ai-assistant-provider', () => ({
  AIAssistantProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: (...args: any[]) => toastSpy(...args) }),
  toast: (...args: any[]) => toastSpy(...args),
}));
jest.mock('@/components/ui/rich-text-editor', () => ({ RichTextEditor: () => <div data-testid="rte" /> }));
jest.mock('@/components/proposals/media-attachment-manager', () => ({ MediaAttachmentManager: () => null }));
jest.mock('@/lib/proposals/media-attachment.service', () => ({ mediaAttachmentService: {} }));
jest.mock('@/lib/templates/proposal-templates', () => ({ getTemplateById: () => undefined }));

const toastSpy = jest.fn();
const pushSpy = jest.fn();
let fetchMock: jest.Mock;

describe('proposals/new — tags on first save', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn(async (url: any, opts?: any) => {
      if (String(url) === '/api/tags' && !opts) {
        return { ok: true, json: async () => [] } as any;
      }
      if (String(url) === '/api/proposals' && opts?.method === 'POST') {
        return { ok: true, json: async () => ({ id: 'new-prop-1' }) } as any;
      }
      throw new Error('Unexpected fetch ' + url);
    });
    (global as any).fetch = fetchMock;
  });

  it('the Tags button is available before the proposal exists and the choice reaches POST', async () => {
    render(<NewProposalPage />);
    // No documentId yet — the control must still be there.
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }));
    const input = await screen.findByPlaceholderText('Add tag...');
    fireEvent.change(input, { target: { value: 'Budget' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(screen.getByText('Budget')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(pushSpy).toHaveBeenCalled());
    const [url, opts] = fetchMock.mock.calls.find((c: any[]) => String(c[0]) === '/api/proposals') as any[];
    const body = JSON.parse(opts.body);
    expect(body.tags).toHaveLength(1);
    expect(body.tags[0].name).toBe('Budget');
    expect(body.tags[0].id).toBeTruthy();
  });
});
