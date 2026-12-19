# Authentication Components

This directory contains components and utilities for authentication and role-based access control (RBAC) in the application.

## Wallet Authentication

The application supports wallet-based authentication using Sign-In with Ethereum (SIWE) and WalletConnect.

### Components

#### `WalletAuthButton`

A button component that handles wallet connection and authentication using SIWE.

```tsx
import { WalletAuthButton } from '@/components/auth/wallet-auth-button';

const LoginPage = () => (
  <div>
    <h1>Login</h1>
    <WalletAuthButton />
  </div>
);
```

#### `WalletConnectButton`

A button component that handles wallet connection and provides callbacks for success and error.

```tsx
import { WalletConnectButton } from '@/components/auth/wallet-connect-button';

const LoginPage = () => (
  <div>
    <h1>Login</h1>
    <WalletConnectButton 
      onSuccess={(address) => console.log(`Connected to ${address}`)}
      onError={(error) => console.error(error)}
    />
  </div>
);
```

For more details on wallet authentication, see the [wallet authentication documentation](../../../docs/wallet-authentication.md).

## Role-Based Access Control (RBAC)

This section contains components and utilities for implementing role-based access control (RBAC) in the application.

## Roles

The application defines the following roles:

- `USER`: Regular authenticated user (default)
- `MODERATOR`: Can moderate content and users
- `ADMIN`: Has full administrative access

## Components

### `withRole` HOC

A higher-order component that protects routes based on user role.

```tsx
import { withRole } from '@/components/auth/with-role';
import { Role } from '@/lib/roles';

// Protect a component
const AdminDashboard = () => <div>Admin Dashboard</div>;
export default withRole(AdminDashboard, Role.ADMIN);

// With custom redirect
const AdminSettings = () => <div>Admin Settings</div>;
export default withRole(AdminSettings, Role.ADMIN, '/login');
```

### `WithRole` Component

A component version of the `withRole` HOC for inline usage.

```tsx
import { WithRole } from '@/components/auth/with-role';
import { Role } from '@/lib/roles';

const AdminPage = () => (
  <div>
    <h1>Admin Area</h1>
    <WithRole requiredRole={Role.ADMIN}>
      <div>Admin-only content</div>
    </WithRole>
  </div>
);

export default AdminPage;
```

## Hooks

### `useRole` Hook

A hook to check user roles and permissions.

```tsx
import { useRole } from '@/hooks/use-role';
import { Role } from '@/lib/roles';

const MyComponent = () => {
  const { role, hasRole, hasAnyRole, isAuthenticated } = useRole();

  if (!isAuthenticated) {
    return <div>Please log in</div>;
  }

  return (
    <div>
      <p>Your role: {role}</p>
      {hasRole(Role.ADMIN) && <button>Admin Action</button>}
      {hasAnyRole([Role.ADMIN, Role.MODERATOR]) && <button>Moderator Action</button>}
    </div>
  );
};
```

### `useIsAdmin` and `useIsModerator` Hooks

Convenience hooks for common role checks.

```tsx
import { useIsAdmin, useIsModerator } from '@/hooks/use-role';

const AdminPanel = () => {
  const isAdmin = useIsAdmin();
  const isModerator = useIsModerator();

  return (
    <div>
      {isAdmin && <button>Delete User</button>}
      {isModerator && <button>Edit Content</button>}
    </div>
  );
};
```

## Utilities

### `roles.ts`

Contains role-related utilities and type definitions.

```typescript
import { Role } from '@/lib/roles';

// Check if user has a specific role
hasRole(userRole, Role.ADMIN);

// Check if user has any of the specified roles
hasAnyRole(userRole, [Role.ADMIN, Role.MODERATOR]);

// Get the highest role from an array of roles
getHighestRole(roles);

// Get the display name for a role
getRoleDisplayName(Role.ADMIN); // 'Administrator'
```

## Testing

Tests are located in the `__tests__` directory:

- `components/auth/__tests__/with-role.test.tsx`
- `hooks/__tests__/use-role.test.ts`

Run tests with:

```bash
npm test
```
