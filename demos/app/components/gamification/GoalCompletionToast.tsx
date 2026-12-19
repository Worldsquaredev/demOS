"use client"

import { useEffect, useState } from 'react';
import { Toast, ToastDescription, ToastTitle } from '@/components/ui/toast';
import { CheckCircle, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

type Goal = {
  id: string;
  title: string;
  xpReward?: number;
};

export function GoalCompletionToast() {
  // TODO: Replace with actual goals hook
  const recentlyCompleted: Goal[] = [];
  const [visibleToasts, setVisibleToasts] = useState<Record<string, boolean>>({});

  // Show new toasts when they're added to recentlyCompleted
  useEffect(() => {
    const newToasts = { ...visibleToasts };
    let hasChanges = false;

    // Add new toasts
    recentlyCompleted.forEach((goal: Goal) => {
      if (!visibleToasts[goal.id]) {
        newToasts[goal.id] = true;
        hasChanges = true;
      }
    });

    // Clean up old toasts
    Object.keys(visibleToasts).forEach(id => {
      if (!recentlyCompleted.some((g: Goal) => g.id === id)) {
        delete newToasts[id];
        hasChanges = true;
      }
    });

    if (hasChanges) {
      setVisibleToasts(newToasts);
    }
  }, [recentlyCompleted, visibleToasts]);

  // Auto-remove toasts after delay
  useEffect(() => {
    if (Object.keys(visibleToasts).length === 0) return;

    const timer = setTimeout(() => {
      setVisibleToasts({});
    }, 5000);

    return () => clearTimeout(timer);
  }, [visibleToasts]);

  if (Object.keys(visibleToasts).length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2">
      <AnimatePresence>
        {recentlyCompleted
          .filter((goal: Goal) => visibleToasts[goal.id])
          .map((goal: Goal) => (
            <motion.div
              key={goal.id}
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              transition={{ duration: 0.2, type: 'spring', stiffness: 500, damping: 30 }}
              className="relative w-80"
            >
              <Toast className="bg-white border border-green-100 shadow-lg overflow-hidden">
                <div className="absolute top-0 left-0 h-1 w-full bg-green-500"></div>
                <div className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="bg-green-100 p-2 rounded-full">
                      <CheckCircle className="w-5 h-5 text-green-600" />
                    </div>
                    <div className="flex-1">
                      <ToastTitle className="text-sm font-medium">
                        Goal Completed! 🎉
                      </ToastTitle>
                      <ToastDescription className="text-sm mt-1">
                        {goal.title}
                      </ToastDescription>
                      <div className="mt-2 text-xs text-muted-foreground">
                        <span className="font-medium">+{goal.xpReward || 0} XP</span>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setVisibleToasts(prev => ({
                          ...prev,
                          [goal.id]: false
                        }));
                      }}
                      className="text-gray-400 hover:text-gray-500"
                      type="button"
                      aria-label="Close"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </Toast>
            </motion.div>
          ))}
      </AnimatePresence>
    </div>
  );
}
