import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { ProposalEditorEnhanced } from './proposal-editor-enhanced';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u1', name: 'User One', email: 'u1@example.com' } } }),
}));
jest.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: () => null }),
}));
jest.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: (...args: any[]) => toastSpy(...args) }),
  toast: (...args: any[]) => toastSpy(...args),
}));

const toastSpy = jest.fn();
jest.mock('@/components/ui/rich-text-editor', () => ({
  RichTextEditor: () => <div data-testid="rte" />,
}));
jest.mock('@/components/proposals/media-attachment-manager', () => ({
  MediaAttachmentManager: () => <div data-testid="attachments" />,
}));
jest.mock('@/lib/proposals/media-attachment.service', () => ({
  mediaAttachmentService: {},
}));

const sections = [
  { id: 's1', title: 'Section', content: 'text', order: 0, isExpanded: true },
];

describe('ProposalEditorEnhanced save', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows an error toast and no success toast when onSave rejects', async () => {
    const onSave = jest.fn(async () => { throw new Error('POST failed'); });
    render(<ProposalEditorEnhanced initialSections={sections as any} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() =>
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Error saving proposal' }))
    );
    expect(toastSpy).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Proposal saved' }));
  });

  it('passes the editor title to onSave', async () => {
    const onSave = jest.fn(async () => {});
    render(<ProposalEditorEnhanced initialSections={sections as any} initialTitle="Initial" onSave={onSave} />);
    fireEvent.change(screen.getByPlaceholderText('Proposal Title'), { target: { value: 'Edited title' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(((onSave.mock.calls as any[])[0][0] as any).title).toBe('Edited title');
  });

  it('opens a real Tags manager and persists chosen tags through save', async () => {
    const onSave = jest.fn(async () => {});
    render(<ProposalEditorEnhanced initialSections={sections as any} initialTags={[{ id: 'tag-budget', name: 'Budget' }]} documentId="prop-1" onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: /tags/i }));
    // The assigned tag is listed in the manager.
    expect(await screen.findByText('Budget')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect((onSave.mock.calls as any[])[0][0].tags).toEqual([{ id: 'tag-budget', name: 'Budget' }]);
  });
});

describe('ProposalEditorEnhanced version history', () => {
  const versions = [
    { id: 'v2', proposalId: 'prop-1', version: 2, title: 'Second save', sections: [{ id: 's1', title: 'S', content: 'new', order: 0 }], authorId: 'u1', createdAt: '2026-02-02T00:00:00Z' },
    { id: 'v1', proposalId: 'prop-1', version: 1, title: 'First save', sections: [{ id: 's1', title: 'S', content: 'old', order: 0 }], authorId: 'u1', createdAt: '2026-01-01T00:00:00Z' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (String(url).endsWith('/versions') && !opts) {
        return { ok: true, json: async () => versions } as any;
      }
      if (opts?.method === 'PUT') {
        return { ok: true, json: async () => ({}) } as any;
      }
      // Post-restore readback of the persisted proposal.
      if (String(url).endsWith('/api/proposals/prop-1') && !opts) {
        return {
          ok: true,
          json: async () => ({
            title: 'Persisted title',
            description: 'persisted description',
            sections: [{ id: 's1', title: 'S', content: 'new', order: 0, attachments: [] }],
          }),
        } as any;
      }
      return { ok: false, text: async () => 'unexpected' } as any;
    });
  });

  it('fetches the real revision list when opened', async () => {
    render(<ProposalEditorEnhanced initialSections={sections as any} documentId="prop-1" />);
    fireEvent.click(screen.getByRole('button', { name: /version history/i }));
    await waitFor(() => expect(screen.getByText('Second save')).toBeInTheDocument());
    expect(screen.getByText('First save')).toBeInTheDocument();
    expect((global.fetch as jest.Mock).mock.calls.map((c: any[]) => c[0])).toContain('/api/proposals/prop-1/versions');
  });

  it('restores a version through the proposal API, appending a revision', async () => {
    render(<ProposalEditorEnhanced initialSections={sections as any} documentId="prop-1" />);
    fireEvent.click(screen.getByRole('button', { name: /version history/i }));
    const restoreButtons = await screen.findAllByRole('button', { name: /restore/i });
    fireEvent.click(restoreButtons[0]);
    await waitFor(() =>
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Version restored' }))
    );
    const putCall = (global.fetch as jest.Mock).mock.calls.find((c: any[]) => c[1]?.method === 'PUT') as any[] | undefined;
    expect(putCall?.[0]).toBe('/api/proposals/prop-1');
    const body = JSON.parse((putCall as any[])[1].body as string);
    expect(body.title).toBe('Second save');
    expect(body.sections[0].content).toBe('new');
  });

  it('sends the full snapshot — content and section attachments — then updates state from the persisted proposal', async () => {
    const versionsWithAttachment = [
      {
        id: 'v2', proposalId: 'prop-1', version: 2, title: 'With file',
        description: 'd2', content: { blocks: ['b1'] },
        sections: [{ id: 's1', title: 'S', content: 'new', order: 0, attachments: [{ id: 'a1', name: 'f.pdf', type: 'application/pdf', size: 10 }] }],
        authorId: 'u1', createdAt: '2026-02-02T00:00:00Z',
      },
    ];
    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (String(url).endsWith('/versions') && !opts) {
        return { ok: true, json: async () => versionsWithAttachment } as any;
      }
      if (opts?.method === 'PUT') {
        return { ok: true, json: async () => ({}) } as any;
      }
      if (String(url).endsWith('/api/proposals/prop-1') && !opts) {
        return {
          ok: true,
          json: async () => ({
            title: 'Persisted title',
            description: 'persisted',
            sections: [{ id: 's1', title: 'S', content: 'new', order: 0, attachments: [{ id: 'a1', name: 'f.pdf', url: '/api/proposals/prop-1/attachments/a1' }] }],
          }),
        } as any;
      }
      return { ok: false, text: async () => 'unexpected' } as any;
    });

    render(<ProposalEditorEnhanced initialSections={sections as any} documentId="prop-1" />);
    fireEvent.click(screen.getByRole('button', { name: /version history/i }));
    fireEvent.click(await screen.findByRole('button', { name: /restore/i }));
    await waitFor(() =>
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Version restored' }))
    );

    // The PUT carries the complete revision snapshot.
    const putCall = (global.fetch as jest.Mock).mock.calls.find((c: any[]) => c[1]?.method === 'PUT') as any[];
    const body = JSON.parse(putCall[1].body as string);
    expect(body.title).toBe('With file');
    expect(body.description).toBe('d2');
    expect(body.content).toEqual({ blocks: ['b1'] });
    expect(body.sections[0].attachments).toEqual([
      expect.objectContaining({ id: 'a1', name: 'f.pdf' }),
    ]);

    // The editor then read the proposal back — the title shows what the
    // server persisted, not what was requested.
    const getCall = (global.fetch as jest.Mock).mock.calls.find(
      (c: any[]) => String(c[0]).endsWith('/api/proposals/prop-1') && !c[1]
    );
    expect(getCall).toBeTruthy();
    expect(screen.getByPlaceholderText('Proposal Title')).toHaveValue('Persisted title');
  });
});

describe('ProposalEditorEnhanced collaborators', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global as any).fetch = jest.fn(async (url: string, opts?: any) => {
      if (String(url).endsWith('/collaborators') && !opts) {
        return {
          ok: true,
          json: async () => [
            { id: 'c1', userId: 'u1', role: 'admin', status: 'accepted', acceptedAt: 'x' },
            { id: 'c2', userId: 'did:peer:abc', role: 'editor', status: 'accepted', acceptedAt: 'x' },
            { id: 'c3', userId: 'u9', name: 'Ivy', role: 'viewer', status: 'pending', invitedAt: 'x', acceptedAt: null },
          ],
        } as any;
      }
      if (String(url).endsWith('/api/proposals/prop-1') && !opts) {
        return { ok: true, json: async () => ({ authorId: 'u1' }) } as any;
      }
      return { ok: true, json: async () => ({}) } as any;
    });
  });

  it('lists real collaborators with status badges and lets an admin manage them', async () => {
    render(<ProposalEditorEnhanced initialSections={sections as any} documentId="prop-1" />);
    fireEvent.click(screen.getByRole('button', { name: /collaborators/i }));
    await waitFor(() => expect(screen.getByText('did:peer:abc')).toBeInTheDocument());
    expect(screen.getByText('u1 (You) (Author)')).toBeInTheDocument();
    // The pending invitee shows a pending badge, not an accepted role.
    expect(screen.getByText('Ivy')).toBeInTheDocument();
    expect(screen.getByText('· pending')).toBeInTheDocument();
    // Admin (u1 is the author) sees the invite form and per-row controls.
    expect(screen.getByLabelText(/account id/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
  });

  it('posts a pending invitation for an existing user', async () => {
    render(<ProposalEditorEnhanced initialSections={sections as any} documentId="prop-1" />);
    fireEvent.click(screen.getByRole('button', { name: /collaborators/i }));
    await waitFor(() => expect(screen.getByLabelText(/account id/i)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/account id/i), { target: { value: 'did:demos:ivy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    await waitFor(() => {
      const post = (global.fetch as jest.Mock).mock.calls.find(
        (c: any[]) => String(c[0]).endsWith('/collaborators') && c[1]?.method === 'POST'
      );
      expect(post).toBeTruthy();
      expect(JSON.parse((post as any[])[1].body)).toEqual({ userId: 'did:demos:ivy', role: 'editor' });
    });
  });
});
