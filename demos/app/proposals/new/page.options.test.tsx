import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import NewProposalPage from './page';

// The Options box shows only where options work (consent or majority);
// a 400 from the server is shown as its message (owner's PC, 2026-12-19).
let communityId = 'c1';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useSearchParams: () => ({ get: (key: string) => (key === 'communityId' ? communityId : null) }),
}));
const toastSpy = jest.fn();
jest.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: (...args: any[]) => toastSpy(...args) }),
  toast: (...args: any[]) => toastSpy(...args),
}));
jest.mock('@/components/ai/ai-assistant-provider', () => ({
  AIAssistantProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
let editorProps: any = null;
jest.mock('@/components/proposals/proposal-editor-enhanced', () => ({
  ProposalEditorEnhanced: (props: any) => { editorProps = props; return <div>editor</div>; },
}));
jest.mock('@/lib/templates/proposal-templates', () => ({ getTemplateById: () => null }));

const withRules = (decisionMethod: string | undefined, post?: any) => {
  (global as any).fetch = jest.fn(async (url: string, init?: any) => {
    if (init?.method === 'POST') return post;
    if (url === `/api/communities/${communityId}`) return { ok: true, json: async () => ({ rules: decisionMethod ? { decisionMethod } : undefined }) };
    return { ok: true, json: async () => ({}) };
  });
};

describe('proposals/new options', () => {
  beforeEach(() => { jest.clearAllMocks(); communityId = 'c1'; });

  it('shows the Options box in a consent community', async () => {
    withRules('consent');
    render(<NewProposalPage />);
    expect(await screen.findByText('Options (optional)')).toBeTruthy();
  });

  it.each([['a classic community', 'c1', 'classic'], ['Global', 'global', undefined]])('hides it in %s', async (_l, id, method) => {
    communityId = id;
    withRules(method);
    render(<NewProposalPage />);
    await waitFor(() => expect((global as any).fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Options (optional)')).toBeNull();
  });

  it("shows the server's reason when a save is refused", async () => {
    withRules('consent', { ok: false, status: 400, text: async () => 'Options are only available in communities that decide by consent or majority. Remove the options to save this proposal.' });
    render(<NewProposalPage />);
    await expect(editorProps.onSave({ title: 'T', sections: [] })).rejects.toThrow();
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringMatching(/only available in communities that decide by consent or majority/),
    })));
  });
});
