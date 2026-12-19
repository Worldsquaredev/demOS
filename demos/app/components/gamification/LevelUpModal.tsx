'use client';

import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Trophy, X, Zap, Award, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface LevelUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  newLevel: number;
  levelTitle: string;
  rewards?: {
    xp?: number;
    badge?: {
      name: string;
      description: string;
      image?: string;
    };
  };
}

export function LevelUpModal({ isOpen, onClose, newLevel, levelTitle, rewards }: LevelUpModalProps) {
  const [isMounted, setIsMounted] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setIsMounted(true);
      // Small delay to ensure the component is mounted before starting the animation
      const timer = setTimeout(() => {
        setIsAnimating(true);
      }, 100);
      return () => clearTimeout(timer);
    } else {
      setIsAnimating(false);
      // Delay unmounting to allow exit animation to play
      const timer = setTimeout(() => {
        setIsMounted(false);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  if (!isMounted) return null;

  const getLevelVariant = (level: number) => {
    if (level >= 40) return 'diamond';
    if (level >= 25) return 'platinum';
    if (level >= 15) return 'gold';
    if (level >= 5) return 'silver';
    return 'bronze';
  };

  const variant = getLevelVariant(newLevel);
  
  const variantStyles = {
    bronze: 'from-amber-200 to-amber-500 text-amber-900',
    silver: 'from-gray-300 to-gray-500 text-gray-900',
    gold: 'from-yellow-200 to-yellow-500 text-yellow-900',
    platinum: 'from-blue-200 to-blue-500 text-blue-900',
    diamond: 'from-purple-200 via-pink-200 to-blue-200 text-purple-900',
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md p-0 overflow-hidden border-0 bg-transparent shadow-none">
        <div className={cn(
          'relative rounded-2xl overflow-hidden',
          'transition-all duration-500 ease-out',
          isAnimating ? 'scale-100 opacity-100' : 'scale-90 opacity-0',
          'bg-gradient-to-br',
          variantStyles[variant]
        )}>
          {/* Decorative elements */}
          <div className="absolute inset-0 overflow-hidden">
            <div className="absolute -top-20 -left-20 w-40 h-40 bg-white/10 rounded-full"></div>
            <div className="absolute -bottom-20 -right-20 w-60 h-60 bg-white/5 rounded-full"></div>
            <div className="absolute top-1/2 right-10 w-20 h-20 bg-white/10 rounded-full"></div>
            
            {/* Animated sparkles */}
            {[1, 2, 3, 4, 5].map((i) => (
              <div 
                key={i}
                className={cn(
                  'absolute rounded-full bg-white/80',
                  'animate-float opacity-0',
                  i % 2 === 0 ? 'w-2 h-2' : 'w-1.5 h-1.5',
                )}
                style={{
                  top: `${Math.random() * 100}%`,
                  left: `${Math.random() * 100}%`,
                  animationDelay: `${i * 0.2}s`,
                }}
              />
            ))}
          </div>
          
          <div className="relative z-10 p-8 text-center">
            <button
              onClick={onClose}
              className={cn(
                'absolute top-4 right-4 rounded-full p-1',
                'transition-colors hover:bg-black/10',
                'focus:outline-none focus:ring-2 focus:ring-white/50',
                'text-white/80 hover:text-white'
              )}
            >
              <X className="h-5 w-5" />
              <span className="sr-only">Close</span>
            </button>
            
            <div className={cn(
              'mx-auto flex h-24 w-24 items-center justify-center rounded-full mb-6',
              'border-4 border-white/20',
              'transform transition-transform duration-500',
              isAnimating ? 'scale-100 rotate-0' : 'scale-90 rotate-12',
              'shadow-lg',
              variant === 'diamond' ? 'bg-gradient-to-br from-purple-100 to-pink-100' : 'bg-white'
            )}>
              <Trophy className={cn(
                'h-12 w-12',
                variant === 'diamond' ? 'text-purple-600' : 
                variant === 'platinum' ? 'text-blue-600' :
                variant === 'gold' ? 'text-yellow-600' :
                variant === 'silver' ? 'text-gray-600' : 'text-amber-600'
              )} />
              <span className="absolute text-2xl font-bold">{newLevel}</span>
            </div>
            
            <h2 className="text-3xl font-bold mb-2 text-white">Level Up!</h2>
            <p className="text-lg font-medium mb-6 text-white/90">
              You've reached level {newLevel}
            </p>
            <p className="text-sm font-medium mb-6 text-white/80">
              {levelTitle}
            </p>
            
            {(rewards?.xp || rewards?.badge) && (
              <div className="bg-white/10 backdrop-blur-sm rounded-lg p-4 mb-6">
                <h3 className="text-sm font-medium text-white/80 mb-3">Rewards Unlocked</h3>
                <div className="space-y-3">
                  {rewards.xp && (
                    <div className="flex items-center justify-center gap-2">
                      <Zap className="h-5 w-5 text-yellow-300" />
                      <span className="text-white font-medium">+{rewards.xp} XP</span>
                    </div>
                  )}
                  {rewards.badge && (
                    <div className="flex flex-col items-center gap-1">
                      <div className="h-12 w-12 rounded-full bg-gradient-to-br from-yellow-200 to-yellow-400 flex items-center justify-center mb-1">
                        <Award className="h-6 w-6 text-yellow-700" />
                      </div>
                      <span className="text-white font-medium">{rewards.badge.name}</span>
                      <span className="text-xs text-white/70">{rewards.badge.description}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
            
            <div className="flex justify-center gap-3 mt-6">
              <Button
                onClick={onClose}
                className={cn(
                  'bg-white text-gray-900 hover:bg-white/90',
                  'px-6 py-2 rounded-full font-medium',
                  'transition-all duration-200',
                  'hover:shadow-lg hover:scale-105',
                  'focus:outline-none focus:ring-2 focus:ring-white',
                  'border border-white/20'
                )}
              >
                Awesome!
              </Button>
            </div>
          </div>
          
          {/* Animated confetti */}
          {isAnimating && (
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              {[...Array(50)].map((_, i) => (
                <div
                  key={i}
                  className={cn(
                    'absolute w-2 h-2 rounded-sm',
                    'animate-confetti',
                    i % 5 === 0 ? 'bg-yellow-300' :
                    i % 3 === 0 ? 'bg-pink-300' :
                    i % 2 === 0 ? 'bg-blue-300' : 'bg-white',
                  )}
                  style={{
                    left: `${Math.random() * 100}%`,
                    top: '-10px',
                    animationDelay: `${Math.random() * 2}s`,
                    animationDuration: `${3 + Math.random() * 5}s`,
                    transform: `rotate(${Math.random() * 360}deg)`,
                    opacity: 0.8,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
