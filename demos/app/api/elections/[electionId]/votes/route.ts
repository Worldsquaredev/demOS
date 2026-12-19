import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { castVoteSchema } from './utils';
import { handleGetVote, handleCastVote, handleDeleteVote } from './handlers';

// Import types if needed for type checking
import type { CastVoteInput } from './utils';

/**
 * Election Votes API Route
 * 
 * This file handles the API routes for election votes, delegating the actual
 * implementation to specialized handler functions for better code organization.
 */

/**
 * GET /api/elections/[electionId]/votes - Get the current user's vote for an election
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  // Ensure user is authenticated and has an ID
  if (!session?.user || !('id' in session.user)) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  const userId = session.user.id as string;
  return handleGetVote((await params).electionId, userId);
}

/**
 * POST /api/elections/[electionId]/votes - Cast a vote in an election
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  // Ensure user is authenticated and has an ID
  if (!session?.user || !('id' in session.user)) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    // Parse and validate the request body
    const body = await request.json();
    const parseResult = castVoteSchema.safeParse(body);
    
    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Invalid request body', details: parseResult.error.format() },
        { status: 400 }
      );
    }
    
    const userId = session.user.id as string;
    return handleCastVote((await params).electionId, userId, parseResult.data);
  } catch (error) {
    console.error('Failed to parse vote data:', error);
    return NextResponse.json(
      { error: 'Invalid request format' },
      { status: 400 }
    );
  }
}

/**
 * DELETE /api/elections/[electionId]/votes - Withdraw the current user's vote
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ electionId: string }> }
) {
  const session = await getServerSession(authOptions);
  // Ensure user is authenticated and has an ID
  if (!session?.user || !('id' in session.user)) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  const userId = session.user.id as string;
  return handleDeleteVote((await params).electionId, userId);
}
