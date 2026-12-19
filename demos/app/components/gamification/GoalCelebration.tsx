import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle, X } from 'lucide-react';
import { useGoals } from '../../hooks/useGoals';
import { UserGoal } from '../../lib/gamification/goal.types';
import { Button } from '@/components/ui/button';

export function GoalCelebration() {
  const { completedGoals, clearCompleted } = useGoals();

  if (completedGoals.length === 0) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm">
      <AnimatePresence>
        {completedGoals.map((goal: UserGoal) => (
          <motion.div
            key={goal.id}
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 100, transition: { duration: 0.2 } }}
            className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-4 border border-green-200 dark:border-green-800 relative"
          >
            <div className="flex items-start">
              <div className="flex-shrink-0">
                <CheckCircle className="h-6 w-6 text-green-500" />
              </div>
              <div className="ml-3">
                <h3 className="text-sm font-medium text-gray-900 dark:text-white">
                  Goal Completed!
                </h3>
                <div className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  {goal.goalDefinition?.title || `Goal #${goal.id}`}
                </div>
                <div className="mt-1 text-xs text-green-600 dark:text-green-400">
                  +{goal.xpReward} XP Earned!
                </div>
              </div>
              <button
                onClick={clearCompleted}
                className="absolute top-2 right-2 text-gray-400 hover:text-gray-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      {completedGoals.length > 1 && (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={clearCompleted}
            className="text-xs"
          >
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
}
