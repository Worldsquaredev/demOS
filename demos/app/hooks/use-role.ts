'use client';

import { useSession } from 'next-auth/react';
import { Role, hasRole, hasAnyRole } from '@/lib/roles';

/**
 * Hook to check user roles and permissions
 * @returns Object with role checking utilities
 */
export function useRole() {
  const { data: session, status } = useSession();
  
  /**
   * Check if the current user has a specific role or higher
   */
  const hasRequiredRole = (requiredRole: Role): boolean => {
    if (status !== 'authenticated' || !session?.user?.role) return false;
    return hasRole(session.user.role as Role, requiredRole);
  };

  /**
   * Check if the current user has any of the specified roles
   */
  const hasAnyOfRoles = (roles: Role[]): boolean => {
    if (status !== 'authenticated' || !session?.user?.role) return false;
    return hasAnyRole(session.user.role as Role, roles);
  };

  /**
   * Get the current user's role
   */
  const getCurrentRole = (): Role | null => {
    if (status !== 'authenticated' || !session?.user?.role) return null;
    return session.user.role as Role;
  };

  return {
    /** Current user's role */
    role: getCurrentRole(),
    
    /** Check if user has a specific role or higher */
    hasRole: hasRequiredRole,
    
    /** Check if user has any of the specified roles */
    hasAnyRole: hasAnyOfRoles,
    
    /** Check if user is logged in */
    isAuthenticated: status === 'authenticated',
    
    /** Authentication status */
    status,
  };
}

/**
 * Hook to check if the current user is an admin
 * @returns boolean indicating if the user is an admin
 */
export function useIsAdmin() {
  const { hasRole } = useRole();
  return hasRole(Role.ADMIN);
}

/**
 * Hook to check if the current user is a moderator or admin
 * @returns boolean indicating if the user is a moderator or admin
 */
export function useIsModerator() {
  const { hasRole } = useRole();
  return hasRole(Role.MODERATOR);
}
