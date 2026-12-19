// Mock for next-auth/react - using Jest globals
import React from 'react';

export const useSession = jest.fn(() => ({
  data: {
    user: {
      id: '1',
      name: 'Test User',
      email: 'test@example.com',
      role: 'USER',
    },
    expires: '2025-12-31T23:59:59.999Z',
  },
  status: 'authenticated',
}));

export const signIn = jest.fn(() => Promise.resolve({}));
export const signOut = jest.fn(() => Promise.resolve({}));
export const getSession = jest.fn(() => Promise.resolve({}));
export const getCsrfToken = jest.fn(() => Promise.resolve(''));
export const getProviders = jest.fn(() => Promise.resolve({}));

const mockSession = {
  user: {
    id: '1',
    name: 'Test User',
    email: 'test@example.com',
    role: 'USER',
  },
  expires: '2025-12-31T23:59:59.999Z',
};

export function SessionProvider({ children }: { children: React.ReactNode }) {
  return React.createElement('div', { 'data-testid': 'session-provider' }, children);
}
