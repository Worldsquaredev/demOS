'use client';

import React, { useEffect, useState } from 'react';
import { useGamification } from '@/hooks/useGamification';
import { toast } from 'sonner';
import { Zap, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface XPEarnedToastProps {
  userId?: string;
  position?: 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left';
  duration?: number;
}

export function XPEarnedToast({
  userId,
  position = 'bottom-right',
  duration = 3000,
}: XPEarnedToastProps) {
  const { stats, loading, error } = useGamification();
  const [lastXP, setLastXP] = useState<number | null>(null);
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState('');
  const [xpAmount, setXpAmount] = useState(0);
  
  useEffect(() => {
    if (loading || error || !stats) return;

    // Check if XP has increased
    if (lastXP !== null && stats.xp > lastXP) {
      const xpEarned = stats.xp - lastXP;
      setXpAmount(xpEarned);

      // Determine the activity type based on the XP amount
      let activityMessage = '';

      if (xpEarned >= 100) {
        activityMessage = 'Completed a major activity';
      } else if (xpEarned >= 50) {
        activityMessage = 'Engaged with content';
      } else if (xpEarned >= 25) {
        activityMessage = 'Participated in the community';
      } else {
        activityMessage = 'Earned XP';
      }

      setMessage(activityMessage);
      setShow(true);

      // Auto-hide after duration
      const timer = setTimeout(() => {
        setShow(false);
      }, duration);

      return () => clearTimeout(timer);
    }

    // Update last XP value
    setLastXP(stats.xp);
  }, [stats?.xp, lastXP, duration, loading, error]);
  
  // Handle close
  const handleClose = () => {
    setShow(false);
  };
  
  // Position classes
  const positionClasses = {
    'top-right': 'top-4 right-4',
    'bottom-right': 'bottom-4 right-4',
    'top-left': 'top-4 left-4',
    'bottom-left': 'bottom-4 left-4',
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.95, transition: { duration: 0.15 } }}
          transition={{ type: 'spring', damping: 25, stiffness: 300 }}
          className={cn(
            'fixed z-50 w-full max-w-xs rounded-lg border bg-background p-4 shadow-lg',
            positionClasses[position]
          )}
          role="alert"
        >
          <div className="flex items-start">
            <div className="flex-shrink-0">
              <div className="relative">
                <div className="h-10 w-10 rounded-full bg-gradient-to-br from-amber-100 to-amber-200 flex items-center justify-center">
                  <Zap className="h-5 w-5 text-amber-600" />
                </div>
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ 
                    type: 'spring',
                    delay: 0.2,
                    damping: 10,
                    stiffness: 200
                  }}
                  className="absolute -top-1 -right-1 bg-amber-500 text-white text-xs font-bold rounded-full h-5 w-5 flex items-center justify-center"
                >
                  +{xpAmount}
                </motion.div>
              </div>
            </div>
            <div className="ml-3 flex-1 pt-0.5">
              <p className="text-sm font-medium text-foreground">
                {message}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Keep participating to earn more XP!
              </p>
              <div className="mt-2 w-full bg-muted rounded-full h-1.5">
                <div 
                  className="bg-gradient-to-r from-amber-400 to-amber-600 h-full rounded-full"
                  style={{ 
                    width: `${stats?.progressToNextLevel || 0}%`,
                    transition: 'width 0.5s ease-out'
                  }}
                />
              </div>
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>Level {stats?.level || 0}</span>
                <span>{stats?.progressToNextLevel || 0}% to next</span>
              </div>
            </div>
            <div className="ml-4 flex flex-shrink-0">
              <button
                type="button"
                className="inline-flex rounded-md text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-amber-500"
                onClick={handleClose}
              >
                <span className="sr-only">Close</span>
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          
          {/* Progress bar animation */}
          <motion.div
            initial={{ width: '100%' }}
            animate={{ width: '0%' }}
            transition={{ duration: duration / 1000, ease: 'linear' }}
            className="absolute bottom-0 left-0 h-0.5 bg-amber-500/30"
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Helper function to combine class names
function cn(...classes: (string | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}
