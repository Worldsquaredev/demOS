import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/api/auth/[...nextauth]/route';
import { proposalStorage, signatureStorage } from '@/lib/hybrid-storage-proposal';
import { canAccessProposal, roleOf } from '@/lib/proposal-collaborators';

const userKey = (session: any) => session?.user?.id ?? session?.user?.email;

// POST /api/proposals/[id]/signatures - Record a signature on a proposal
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    // Under SIWE there is no server-held user privateKey — the client
    // signs the proposal content wallet-side and submits the signature.
    const { signature } = await request.json();
    if (!signature) return new NextResponse('Signature is required', { status: 400 });

    const { id } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });
    if (!roleOf(proposal, userId)) return new NextResponse('Forbidden', { status: 403 });

    if (await signatureStorage.getForUser(id, userId)) {
      return new NextResponse('You have already signed this proposal', { status: 400 });
    }

    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(/, /)[0] : request.headers.get('x-real-ip');

    await signatureStorage.put(id, userId, {
      signature,
      signedAt: new Date().toISOString(),
      ipAddress: ip || undefined,
      userAgent: request.headers.get('user-agent') || undefined,
      revoked: false,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error signing proposal:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}

// GET /api/proposals/[id]/signatures - List signatures
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const userId = userKey(session);
    if (!userId) return new NextResponse('Unauthorized', { status: 401 });

    const { id } = await params;
    const proposal = await proposalStorage.get(id);
    if (!proposal) return new NextResponse('Proposal not found', { status: 404 });

    // Read follows the proposal rule: pending invitees may preview
    // (they see only their own signatures below); declined/revoked
    // records grant nothing.
    if (!canAccessProposal(proposal, userId)) return new NextResponse('Forbidden', { status: 403 });
    const role = roleOf(proposal, userId);

    const all = await signatureStorage.getAll(id);
    // Admins/authors see all signatures; others see only their own.
    const signatures = (role === 'author' || role === 'admin')
      ? all
      : all.filter((s: any) => s.userId === userId);

    return NextResponse.json({ signatures });
  } catch (error) {
    console.error('Error fetching signatures:', error);
    return new NextResponse('Internal Server Error', { status: 500 });
  }
}
