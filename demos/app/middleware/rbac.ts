import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';

type Role = 'USER' | 'EDITOR' | 'ADMIN' | 'SUPER_ADMIN';

interface UserSession {
  user?: {
    id: string;
    email: string;
    role: Role;
    permissions?: Record<string, boolean>;
  };
}

export const requireRole = (roles: Role | Role[]) => {
  return async (req: Request) => {
    const session = await getServerSession(authOptions) as UserSession | null;
    
    if (!session?.user) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const userRole = session.user.role;
    const requiredRoles = Array.isArray(roles) ? roles : [roles];

    if (!requiredRoles.includes(userRole)) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    return null;
  };
};

export const checkPermission = (permission: string) => {
  return async (req: Request) => {
    const session = await getServerSession(authOptions) as UserSession | null;
    
    if (!session?.user) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const userPermissions = session.user.permissions || {};
    
    if (!userPermissions[permission]) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    return null;
  };
};
