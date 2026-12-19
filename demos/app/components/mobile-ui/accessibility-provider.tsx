'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';

interface AccessibilityContextType {
  // Font size preferences
  fontSize: 'default' | 'large' | 'x-large';
  setFontSize: (size: 'default' | 'large' | 'x-large') => void;
  
  // High contrast mode
  highContrast: boolean;
  toggleHighContrast: () => void;
  
  // Reduced motion preference
  reducedMotion: boolean;
  toggleReducedMotion: () => void;
  
  // Screen reader active
  screenReaderActive: boolean;
}

const AccessibilityContext = createContext<AccessibilityContextType | undefined>(undefined);

export function AccessibilityProvider({ children }: { children: React.ReactNode }) {
  const [fontSize, setFontSize] = useState<'default' | 'large' | 'x-large'>('default');
  const [highContrast, setHighContrast] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [screenReaderActive, setScreenReaderActive] = useState(false);

  // Check for user's system preferences on component mount
  useEffect(() => {
    // Check for reduced motion preference
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(prefersReducedMotion.matches);

    // Listen for changes to the reduced motion preference
    const handleReducedMotionChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    prefersReducedMotion.addEventListener('change', handleReducedMotionChange);

    // Check if screen reader might be active (not 100% reliable)
    if (typeof document !== 'undefined') {
      setScreenReaderActive(
        document.querySelector('body')?.getAttribute('role') === 'application' ||
        !!document.querySelector('[aria-live]')
      );
    }

    // Load saved preferences from localStorage
    try {
      const savedFontSize = localStorage.getItem('demOS-font-size');
      if (savedFontSize) {
        setFontSize(savedFontSize as 'default' | 'large' | 'x-large');
      }
      
      const savedHighContrast = localStorage.getItem('demOS-high-contrast');
      if (savedHighContrast) {
        setHighContrast(savedHighContrast === 'true');
      }
    } catch (error) {
      console.error('Error loading accessibility preferences:', error);
    }

    return () => {
      prefersReducedMotion.removeEventListener('change', handleReducedMotionChange);
    };
  }, []);

  // Save preferences to localStorage when they change
  useEffect(() => {
    try {
      localStorage.setItem('demOS-font-size', fontSize);
      localStorage.setItem('demOS-high-contrast', highContrast.toString());
    } catch (error) {
      console.error('Error saving accessibility preferences:', error);
    }
  }, [fontSize, highContrast]);

  // Apply accessibility classes to the document
  useEffect(() => {
    const htmlElement = document.documentElement;
    
    // Apply font size classes
    htmlElement.classList.remove('text-size-default', 'text-size-large', 'text-size-x-large');
    htmlElement.classList.add(`text-size-${fontSize}`);
    
    // Apply high contrast class
    if (highContrast) {
      htmlElement.classList.add('high-contrast');
    } else {
      htmlElement.classList.remove('high-contrast');
    }
    
    // Apply reduced motion class
    if (reducedMotion) {
      htmlElement.classList.add('reduced-motion');
    } else {
      htmlElement.classList.remove('reduced-motion');
    }
  }, [fontSize, highContrast, reducedMotion]);

  const toggleHighContrast = () => setHighContrast(prev => !prev);
  const toggleReducedMotion = () => setReducedMotion(prev => !prev);

  return (
    <AccessibilityContext.Provider
      value={{
        fontSize,
        setFontSize,
        highContrast,
        toggleHighContrast,
        reducedMotion,
        toggleReducedMotion,
        screenReaderActive,
      }}
    >
      {children}
    </AccessibilityContext.Provider>
  );
}

export function useAccessibility() {
  const context = useContext(AccessibilityContext);
  if (context === undefined) {
    throw new Error('useAccessibility must be used within an AccessibilityProvider');
  }
  return context;
}
