// Define the Role enum locally since we can't access @prisma/client right now
export enum Role {
  USER = 'USER',
  MODERATOR = 'MODERATOR',
  ADMIN = 'ADMIN',
}

export type UserRole = Role;

// Define the minimum role required for different actions
export const ROLES = {
  // User can view public content and their own data
  USER: [Role.USER, Role.MODERATOR, Role.ADMIN],
  
  // Moderator can manage content and users
  MODERATOR: [Role.MODERATOR, Role.ADMIN],
  
  // Admin has full access
  ADMIN: [Role.ADMIN],
} as const;

// Type guard to check if a string is a valid role
export function isRole(role: string): role is Role {
  return Object.values(Role).includes(role as Role);
}

// Check if a user has at least the required role
export function hasRole(userRole: Role, requiredRole: Role): boolean {
  const roleHierarchy = {
    [Role.USER]: 0,
    [Role.MODERATOR]: 1,
    [Role.ADMIN]: 2,
  };
  
  return roleHierarchy[userRole] >= roleHierarchy[requiredRole];
}

// Get the highest role from an array of roles
export function getHighestRole(roles: Role[]): Role {
  if (roles.includes(Role.ADMIN)) return Role.ADMIN;
  if (roles.includes(Role.MODERATOR)) return Role.MODERATOR;
  return Role.USER;
}

// Check if a user has any of the required roles
export function hasAnyRole(userRole: Role, requiredRoles: Role[]): boolean {
  return requiredRoles.some(role => hasRole(userRole, role));
}

// Get the display name for a role
export function getRoleDisplayName(role: Role): string {
  const displayNames = {
    [Role.USER]: 'User',
    [Role.MODERATOR]: 'Moderator',
    [Role.ADMIN]: 'Administrator',
  };
  
  return displayNames[role] || role;
}
