"use client";

import React, { createContext, useContext, useState, useEffect } from 'react';
import { AuthService, User, AuthState } from '@/services/auth';

// Initial auth state
const initialState: AuthState = {
  isAuthenticated: false,
  user: null,
  loading: true,
  error: null,
};

// Create context
interface AuthContextType extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Provider component
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AuthState>(initialState);

  // Initialize auth state from storage on mount
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        const isAuthenticated = AuthService.isAuthenticated();
        const user = AuthService.getUser();

        setState({
          isAuthenticated,
          user,
          loading: false,
          error: null,
        });
      } catch (error) {
        setState({
          isAuthenticated: false,
          user: null,
          loading: false,
          error: 'Failed to initialize authentication',
        });
      }
    };

    initializeAuth();
  }, []);

  // Login handler
  const login = async (email: string, password: string) => {
    setState({ ...state, loading: true, error: null });

    try {
      const user = await AuthService.login(email, password);
      setState({
        isAuthenticated: true,
        user,
        loading: false,
        error: null,
      });
    } catch (error) {
      setState({
        ...state,
        isAuthenticated: false,
        loading: false,
        error: error instanceof Error ? error.message : 'Login failed',
      });
    }
  };

  // Register handler
  const register = async (username: string, email: string, password: string) => {
    setState({ ...state, loading: true, error: null });

    try {
      const user = await AuthService.register(username, email, password);
      setState({
        isAuthenticated: true,
        user,
        loading: false,
        error: null,
      });
    } catch (error) {
      setState({
        ...state,
        isAuthenticated: false,
        loading: false,
        error: error instanceof Error ? error.message : 'Registration failed',
      });
    }
  };

  // Logout handler
  const logout = async () => {
    setState({ ...state, loading: true, error: null });

    try {
      await AuthService.logout();
      setState({
        isAuthenticated: false,
        user: null,
        loading: false,
        error: null,
      });
    } catch (error) {
      setState({
        ...state,
        loading: false,
        error: error instanceof Error ? error.message : 'Logout failed',
      });
    }
  };

  // Clear error
  const clearError = () => {
    setState({ ...state, error: null });
  };

  // Context value
  const value = {
    ...state,
    login,
    register,
    logout,
    clearError,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// Custom hook to use auth context
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthProvider;
