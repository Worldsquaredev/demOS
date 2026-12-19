'use client';

import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Role, hasRole } from '@/lib/roles';

interface WithRoleProps {
  children: React.ReactNode;
  requiredRole: Role;
  redirectTo?: string;
}

/**
 * Higher-order component that protects routes based on user role
 * Usage: export default withRole(MyComponent, Role.ADMIN);
 */
export function withRole<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  requiredRole: Role,
  redirectTo = '/unauthorized'
) {
  const WithRoleWrapper = (props: P) => {
    const { data: session, status } = useSession();
    const router = useRouter();

    useEffect(() => {
      if (status === 'loading') return;
      
      const userRole = session?.user?.role as Role | undefined;
      
      // If user is not authenticated or doesn't have the required role, redirect
      if (!userRole || !hasRole(userRole, requiredRole)) {
        router.push(redirectTo);
      }
    }, [session, status, router, redirectTo]);

    // Show loading state while checking auth
    if (status === 'loading' || !session) {
      return <div>Loading...</div>;
    }


    // Check if user has the required role
    const userRole = session.user?.role as Role | undefined;
    if (!userRole || !hasRole(userRole, requiredRole)) {
      return <div>You don't have permission to view this page.</div>;
    }

    return <WrappedComponent {...props} />;
  };

  // Set display name for debugging
  const displayName = WrappedComponent.displayName || WrappedComponent.name || 'Component';
  WithRoleWrapper.displayName = `withRole(${displayName})`;

  return WithRoleWrapper;
}

/**
 * Component version of the withRole HOC
 * Usage: <WithRole requiredRole={Role.ADMIN}><YourComponent /></WithRole>
 */
export function WithRole({ children, requiredRole, redirectTo = '/unauthorized' }: WithRoleProps) {
  const { data: session, status } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === 'loading') return;
    
    const userRole = session?.user?.role as Role | undefined;
    
    // If user is not authenticated or doesn't have the required role, redirect
    if (!userRole || !hasRole(userRole, requiredRole)) {
      router.push(redirectTo);
    }
  }, [session, status, router, requiredRole, redirectTo]);

  // Show loading state while checking auth
  if (status === 'loading' || !session) {
    return <div>Loading...</div>;
  }

  // Check if user has the required role
  const userRole = session.user?.role as Role | undefined;
  if (!userRole || !hasRole(userRole, requiredRole)) {
    return <div>You don't have permission to view this content.</div>;
  }

  return <>{children}</>;
}
