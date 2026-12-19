import { GET } from './route';
import { listCandidates } from '@/lib/network/discovery';
jest.mock('@/lib/network/discovery', () => ({ listCandidates: jest.fn() }));

describe('GET /api/public/peers', () => {
  it('returns candidate origins unauthenticated with CORS open', async () => {
    (listCandidates as jest.Mock).mockReturnValue([
      { did: 'did:ethr:0x' + 'cd'.repeat(20), origin: 'http://127.0.0.1:3999', lastSeen: 123, source: 'lan' },
      { did: '', origin: 'http://127.0.0.1:3998', lastSeen: 124, source: 'bootstrap' },
      { did: 'did:ethr:0x' + 'bb'.repeat(20), origin: 'https://volunteer.example.test', lastSeen: 125, contact: true, source: 'exchange' },
    ]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.json();
    expect(body.peers).toEqual([
      { did: 'did:ethr:0x' + 'cd'.repeat(20), origin: 'http://127.0.0.1:3999', lastSeen: 123 },
      { did: '', origin: 'http://127.0.0.1:3998', lastSeen: 124 },
    ]);
  });
});
