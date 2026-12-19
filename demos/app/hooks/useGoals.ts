import { useEffect, useState, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { goalService } from '../lib/gamification/goal.service';
import { UserGoal, GoalType, GoalProgressUpdate } from '../lib/gamification/goal.types';
import { ActivityType } from '../lib/gamification/gamification.types';

export function useGoals() {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  
  const [goals, setGoals] = useState<UserGoal[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);
  const [recentlyCompleted, setRecentlyCompleted] = useState<UserGoal[]>([]);

  // Fetch user's goals
  const fetchGoals = useCallback(async () => {
    if (!userId) return;
    
    setIsLoading(true);
    setError(null);
    
    try {
      const userGoals = await goalService.getUserGoals(userId);
      setGoals(userGoals);
    } catch (err) {
      console.error('Failed to fetch goals:', err);
      setError(err instanceof Error ? err : new Error('Failed to fetch goals'));
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  // Initial fetch
  useEffect(() => {
    fetchGoals();
  }, [fetchGoals]);

  // Update goal progress
  const updateGoalProgress = useCallback(async (update: Omit<GoalProgressUpdate, 'userId'>) => {
    if (!userId) return [];
    
    try {
      const completedGoals = await goalService.updateGoalProgress({
        userId,
        ...update
      });
      
      // Refresh goals list
      await fetchGoals();
      
      // Update recently completed
      if (completedGoals.length > 0) {
        setRecentlyCompleted(prev => [
          ...completedGoals.map(g => g.goal),
          ...prev
        ].slice(0, 5)); // Keep only the 5 most recent
        
        // Clear after animation
        setTimeout(() => {
          setRecentlyCompleted(prev => prev.filter(g => 
            !completedGoals.some(cg => cg.goal.id === g.id)
          ));
        }, 5000);
      }
      
      return completedGoals;
    } catch (err) {
      console.error('Failed to update goal progress:', err);
      return [];
    }
  }, [userId, fetchGoals]);

  // Get goal definition by type
  const getGoalDefinition = useCallback((type: GoalType) => {
    return goalService.getGoalDefinitions().find(d => d.type === type);
  }, []);

  // Categorize goals
  const activeGoals = goals.filter(g => !g.completed);
  const completedGoals = goals.filter(g => g.completed);
  
  // Progress towards daily goals
  const dailyProgress = goals
    .filter(g => g.timeFrame === 'DAILY')
    .reduce((acc, goal) => {
      acc.total += 1;
      acc.completed += goal.completed ? 1 : 0;
      return acc;
    }, { total: 0, completed: 0 });

  // Function to clear completed goals from the UI
  const clearCompleted = useCallback(() => {
    setRecentlyCompleted([]);
  }, []);

  // Alias for fetchGoals to match component expectations
  const loadGoals = fetchGoals;

  return {
    // State
    goals,
    activeGoals,
    completedGoals,
    isLoading,
    error,
    recentlyCompleted,
    dailyProgress,
    
    // Actions
    updateGoalProgress,
    getGoalDefinition,
    refresh: fetchGoals,
    loadGoals,
    clearCompleted,
  };
}

// Hook for tracking specific goal progress
export function useTrackGoal() {
  const { updateGoalProgress } = useGoals();
  
  return useCallback(async (
    goalType: GoalType,
    options: {
      increment?: number;
      setValue?: number;
      activityType?: ActivityType;
      metadata?: Record<string, any>;
    } = {}
  ) => {
    return updateGoalProgress({
      goalType,
      ...options
    });
  }, [updateGoalProgress]);
}

// Hook for tracking activity-based goals
export function useTrackActivity(activityType: string) {
  const trackGoal = useTrackGoal();
  
  return useCallback(async (goalType: GoalType, increment: number = 1) => {
    return trackGoal(goalType, { 
      increment,
      // Cast the string to ActivityType to satisfy TypeScript
      activityType: activityType as any
    });
  }, [trackGoal, activityType]);
}
