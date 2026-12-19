import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import NewProposalPage from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: (...args: any[]) => pushSpy(...args), back: jest.fn() }),
  useSearchParams: () => ({
    get: (key: string) => ({ template: 'business-proposal', communityId: null } as any)[key] ?? null,
  }),
}));
jest.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: (...args: any[]) => toastSpy(...args) }),
  toast: (...args: any[]) => toastSpy(...args),
}));

const toastSpy = jest.fn();
const pushSpy = jest.fn();
let editorProps: any = null;
let fetchMock: jest.Mock;
jest.mock('@/components/ai/ai-assistant-provider', () => ({
  AIAssistantProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
// Capture the props the page hands to the editor so the test can drive
// onSave exactly the way the real editor does.
jest.mock('@/components/proposals/proposal-editor-enhanced', () => ({
  ProposalEditorEnhanced: (props: any) => {
    editorProps = props;
    return <button onClick={() => props.onSave({ title: 'Editor title', sections: [{ id: 's1', title: 'S', content: 'x' }] })}>editor-save</button>;
  },
}));
jest.mock('@/lib/templates/proposal-templates', () => ({
  getTemplateById: (id: string) => ({ id, name: 'Business Proposal', sections: [] }),
}));

describe('proposals/new handleSave', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    editorProps = null;
  });

  it('saves the title the editor reports, not the stale parent state', async () => {
    fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ id: 'new-id' }) }) as any);
    (global as any).fetch = fetchMock;
    render(<NewProposalPage />);
    fireEvent.click(screen.getByText('editor-save'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse((fetchMock.mock.calls[0][1] as any).body);
    expect(body.title).toBe('Editor title');
  });

  it('a failed POST surfaces an error and never reports success or navigates', async () => {
    fetchMock = jest.fn(async () => ({ ok: false, status: 500 }) as any);
    (global as any).fetch = fetchMock;
    render(<NewProposalPage />);
    await expect(editorProps.onSave({ title: 'T', sections: [] })).rejects.toThrow();
    await waitFor(() =>
      expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: 'Error' }))
    );
    expect(toastSpy).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Proposal saved successfully' }));
    expect(pushSpy).not.toHaveBeenCalled();
  });
});
