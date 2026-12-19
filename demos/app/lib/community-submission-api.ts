import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { SubmissionError } from './community-delivery-service';

/** Common HTTP boundary; domain functions remain the authority for membership. */
export async function submissionApi(action: (userId: string) => Promise<unknown>) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id ?? session?.user?.email;
    if (!userId) throw new SubmissionError('Unauthorized', 401);
    return NextResponse.json(await action(userId));
  } catch (error) {
    if (error instanceof SubmissionError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    console.error('Community submission request failed:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
