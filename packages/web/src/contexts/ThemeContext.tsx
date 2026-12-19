"use client";

import React from 'react';

type ThemeMode = 'light' | 'dark';

interface ThemeContextType {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
}

const ThemeContext = React.createContext<ThemeContextType | undefined>(undefined);

export const useTheme = () => {
  const context = React.useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

interface ThemeProviderProps {
  children: React.ReactNode;
}

const ThemeProvider = ({ children }: ThemeProviderProps) => {
  // Initialize theme from localStorage or system preference
  const [theme, setThemeState] = React.useState<ThemeMode>('light');
  
  // Initialize theme on mount
  React.useEffect(() => {
    // Check if we're in a browser environment
    if (typeof window !== 'undefined') {
      const storedTheme = localStorage.getItem('socra_theme') as ThemeMode | null;
      
      if (storedTheme) {
        setThemeState(storedTheme);
      } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        setThemeState('dark');
      }
    }
  }, []);
  
  // Update document with theme changes
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      if (theme === 'dark') {
        document.documentElement.classList.add('dark-theme');
      } else {
        document.documentElement.classList.remove('dark-theme');
      }
      
      // Save to localStorage
      localStorage.setItem('socra_theme', theme);
    }
  }, [theme]);
  
  const toggleTheme = () => {
    setThemeState((prevTheme: ThemeMode) => (prevTheme === 'light' ? 'dark' : 'light'));
  };
  
  const setTheme = (newTheme: ThemeMode) => {
    setThemeState(newTheme);
  };
  
  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export default ThemeProvider;
