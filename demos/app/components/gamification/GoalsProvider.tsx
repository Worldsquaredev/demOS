'use client';

import React from 'react';

// Create a mock context for goals
export const GoalsContext = React.createContext({
  goals: [],
  completedGoals: [],
  loadGoals: () => {},
  clearCompleted: () => {}
});

// Simplified GoalsProvider that doesn't cause hook errors
export function GoalsProvider({ children }: { children: React.ReactNode }) {
  // In a real implementation, we would fetch goals and handle state here
  console.log('[GoalsProvider] Using simplified implementation');
  
  return (
    <GoalsContext.Provider value={{
      goals: [],
      completedGoals: [],
      loadGoals: () => console.log('loadGoals called'),
      clearCompleted: () => console.log('clearCompleted called')
    }}>
      {children}
    </GoalsContext.Provider>
  );
}
