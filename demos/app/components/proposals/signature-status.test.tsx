import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { SignatureStatus } from './signature-status';

jest.mock('next-auth/react', () => ({ useSession: jest.fn() }));

// Wording changes must not change the legacy signatures API/record shape.
describe('proposal endorsement labels', () => {
  beforeEach(() => {
    (useSession as jest.Mock).mockReturnValue({ data: { user: { id: 'u1' } } });
    global.fetch = jest.fn(async (url) => ({
      ok: true,
      json: async () => String(url).endsWith('/signatures') ? {
        signatures: [{ id: 's1', userId: 'u1', signedAt: '2026-01-01', revoked: false,
          user: { name: 'Synthetic member' } }],
      } : { hasKeys: true, keyRevoked: false },
    })) as jest.Mock;
  });

  it('displays existing signature records as endorsements', async () => {
    render(<SignatureStatus proposalId="p1" />);
    expect(await screen.findByText('You have endorsed this proposal')).toBeInTheDocument();
    expect(screen.getByText('Endorsements')).toBeInTheDocument();
    expect(screen.getByText(/Endorsed on/)).toBeInTheDocument();
    expect(screen.queryByText('Signatures')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/proposals/p1/signatures');
  });

  it('retains authentication wording but calls the action endorsement', async () => {
    (useSession as jest.Mock).mockReturnValue({ data: null });
    await act(async () => { render(<SignatureStatus proposalId="p1" />); });
    expect(screen.getByText('Sign in to view or add endorsements')).toBeInTheDocument();
  });
});
