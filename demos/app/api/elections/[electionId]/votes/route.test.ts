import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { GET, POST, DELETE } from './route';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import * as handlers from './handlers';
import * as utils from './utils';

// Mock dependencies — hoisted before route import so the ESM
// next-auth/openid-client chain never loads
jest.mock('next-auth/next', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('./handlers', () => ({
  handleGetVote: jest.fn(),
  handleCastVote: jest.fn(),
  handleDeleteVote: jest.fn(),
}));

jest.mock('./utils', () => ({
  castVoteSchema: {
    safeParse: jest.fn(),
  },
  validateElection: jest.fn(),
  getUserVote: jest.fn(),
}));

describe('Election Vote API Routes', () => {
  const mockElectionId = 'election-123';
  const mockUserId = 'user-456';
  // Next 15: params is a Promise the route awaits
  const mockParams = { params: Promise.resolve({ electionId: mockElectionId }) };

  beforeEach(() => {
    jest.clearAllMocks();

    jest.mocked(getServerSession).mockResolvedValue({
      user: { id: mockUserId, email: 'user@example.com', name: 'Test User' },
    } as any);
  });

  describe('GET', () => {
    it('should return 401 if user is not authenticated', async () => {
      jest.mocked(getServerSession).mockResolvedValueOnce(null);

      const response = await GET(new Request('https://example.com'), mockParams as any);

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual(expect.objectContaining({ error: 'Unauthorized' }));
    });

    it('should call handleGetVote with correct parameters', async () => {
      const mockResponse = NextResponse.json({ vote: { id: 'vote-123' } });
      jest.mocked(handlers.handleGetVote).mockResolvedValueOnce(mockResponse as any);

      const response = await GET(new Request('https://example.com'), mockParams as any);

      expect(handlers.handleGetVote).toHaveBeenCalledWith(mockElectionId, mockUserId);
      expect(response).toBe(mockResponse);
    });
  });

  describe('POST', () => {
    const mockVoteData = { candidateIds: ['candidate-1'] };

    it('should return 401 if user is not authenticated', async () => {
      jest.mocked(getServerSession).mockResolvedValueOnce(null);

      const request = new Request('https://example.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mockVoteData),
      });
      const response = await POST(request, mockParams as any);

      expect(response.status).toBe(401);
    });

    it('should return 400 if request body validation fails', async () => {
      jest.mocked(utils.castVoteSchema.safeParse).mockReturnValueOnce({
        success: false,
        error: { format: () => ({ message: 'Invalid data' }) },
      } as any);

      const request = new Request('https://example.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const response = await POST(request, mockParams as any);

      expect(response.status).toBe(400);
    });

    it('should call handleCastVote with correct parameters when validation passes', async () => {
      jest.mocked(utils.castVoteSchema.safeParse).mockReturnValueOnce({
        success: true,
        data: mockVoteData,
      } as any);
      const mockResponse = NextResponse.json({ vote: { id: 'vote-123' } }, { status: 201 });
      jest.mocked(handlers.handleCastVote).mockResolvedValueOnce(mockResponse as any);

      const request = new Request('https://example.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mockVoteData),
      });
      const response = await POST(request, mockParams as any);

      expect(handlers.handleCastVote).toHaveBeenCalledWith(mockElectionId, mockUserId, mockVoteData);
      expect(response).toBe(mockResponse);
    });

    it('should handle JSON parsing errors', async () => {
      const request = new Request('https://example.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'invalid-json',
      });
      const response = await POST(request, mockParams as any);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(expect.objectContaining({ error: 'Invalid request format' }));
    });
  });

  describe('DELETE', () => {
    it('should return 401 if user is not authenticated', async () => {
      jest.mocked(getServerSession).mockResolvedValueOnce(null);

      const response = await DELETE(new Request('https://example.com', { method: 'DELETE' }), mockParams as any);

      expect(response.status).toBe(401);
    });

    it('should call handleDeleteVote with correct parameters', async () => {
      const mockResponse = NextResponse.json({ success: true });
      jest.mocked(handlers.handleDeleteVote).mockResolvedValueOnce(mockResponse);

      const response = await DELETE(new Request('https://example.com', { method: 'DELETE' }), mockParams as any);

      expect(handlers.handleDeleteVote).toHaveBeenCalledWith(mockElectionId, mockUserId);
      expect(response).toBe(mockResponse);
    });
  });
});
