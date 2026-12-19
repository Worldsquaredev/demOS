"use client";

import React, { createContext, useContext, useState, useEffect } from 'react';
import { ImageErrorDashboard } from './image-error-dashboard';

// Define context for monitoring state
type MonitoringContextType = {
  isDevelopment: boolean;
  showMonitoring: boolean;
  toggleMonitoring: () => void;
};

const MonitoringContext = createContext<MonitoringContextType>({
  isDevelopment: false,
  showMonitoring: false,
  toggleMonitoring: () => {},
});

export const useMonitoring = () => useContext(MonitoringContext);

/**
 * Monitoring Provider Component
 * 
 * Provides monitoring tools and controls for development environments.
 * Only shows monitoring tools in development mode.
 */
export function MonitoringProvider({ children }: { children: React.ReactNode }) {
  // Determine if we're in development environment
  const [isDevelopment, setIsDevelopment] = useState(false);
  const [showMonitoring, setShowMonitoring] = useState(false);
  
  useEffect(() => {
    // Check if we're in development mode
    // process.env.NODE_ENV is replaced at build time
    setIsDevelopment(process.env.NODE_ENV === 'development');
    
    // Add keyboard shortcut to toggle monitoring (Ctrl+Shift+M)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === 'M') {
        setShowMonitoring(prev => !prev);
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  
  const toggleMonitoring = () => {
    setShowMonitoring(prev => !prev);
  };
  
  return (
    <MonitoringContext.Provider value={{ isDevelopment, showMonitoring, toggleMonitoring }}>
      {children}
      {isDevelopment && showMonitoring && <ImageErrorDashboard />}
    </MonitoringContext.Provider>
  );
}
