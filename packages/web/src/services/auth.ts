import { APP_NAME } from '@socra/shared';
import { setCookie, getCookie, deleteCookie } from '@/utils/cookies';

// Types
export interface User {
  id: string;
  username: string;
  email: string;
  displayName?: string;
  avatar?: string;
  isVerified: boolean;
}

export interface AuthState {
  isAuthenticated: boolean;
  user: User | null;
  loading: boolean;
  error: string | null;
}

// Mock data for development
const MOCK_USER: User = {
  id: '1',
  username: 'testuser',
  email: 'test@example.com',
  displayName: 'Test User',
  avatar: '/avatar-placeholder.png',
  isVerified: true,
};

// Storage and cookie keys
const TOKEN_KEY = `${APP_NAME.toLowerCase()}_auth_token`;
const USER_KEY = `${APP_NAME.toLowerCase()}_user`;

/**
 * Auth service for handling authentication-related operations
 */
export const AuthService = {
  /**
   * Get the current authentication token from storage and cookies
   */
  getToken: (): string | null => {
    if (typeof window === 'undefined') return null;
    // Try to get from cookie first (for SSR compatibility)
    const cookieToken = getCookie(TOKEN_KEY);
    if (cookieToken) return cookieToken;
    
    // Fall back to localStorage
    return localStorage.getItem(TOKEN_KEY);
  },

  /**
   * Set the authentication token in storage and cookies
   */
  setToken: (token: string): void => {
    if (typeof window === 'undefined') return;
    // Set in both localStorage and cookies
    localStorage.setItem(TOKEN_KEY, token);
    setCookie(TOKEN_KEY, token, { days: 7, path: '/' });
  },

  /**
   * Remove the authentication token from storage and cookies
   */
  removeToken: (): void => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(TOKEN_KEY);
    deleteCookie(TOKEN_KEY);
  },

  /**
   * Get the current user from storage
   */
  getUser: (): User | null => {
    if (typeof window === 'undefined') return null;
    const userJson = localStorage.getItem(USER_KEY);
    if (!userJson) return null;
    try {
      return JSON.parse(userJson) as User;
    } catch (error) {
      console.error('Failed to parse user from storage', error);
      return null;
    }
  },

  /**
   * Set the user in storage
   */
  setUser: (user: User): void => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },

  /**
   * Remove the user from storage
   */
  removeUser: (): void => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(USER_KEY);
  },

  /**
   * Check if the user is authenticated
   */
  isAuthenticated: (): boolean => {
    return !!AuthService.getToken();
  },

  /**
   * Login with email and password
   * @param email User email
   * @param password User password
   * @returns Promise with user data
   */
  login: async (email: string, password: string): Promise<User> => {
    // In a real app, this would make an API call
    // For now, we'll simulate a successful login with mock data
    return new Promise((resolve) => {
      setTimeout(() => {
        AuthService.setToken('mock_jwt_token');
        AuthService.setUser(MOCK_USER);
        resolve(MOCK_USER);
      }, 500);
    });
  },

  /**
   * Register a new user
   * @param username Username
   * @param email User email
   * @param password User password
   * @returns Promise with user data
   */
  register: async (username: string, email: string, password: string): Promise<User> => {
    // In a real app, this would make an API call
    // For now, we'll simulate a successful registration with mock data
    return new Promise((resolve) => {
      setTimeout(() => {
        const newUser = { ...MOCK_USER, username, email };
        AuthService.setToken('mock_jwt_token');
        AuthService.setUser(newUser);
        resolve(newUser);
      }, 500);
    });
  },

  /**
   * Logout the current user
   */
  logout: async (): Promise<void> => {
    // In a real app, this might make an API call to invalidate the token
    return new Promise((resolve) => {
      setTimeout(() => {
        AuthService.removeToken();
        AuthService.removeUser();
        resolve();
      }, 300);
    });
  },
};

export default AuthService;
