import React from 'react';
import { cn } from '@/lib/utils';
import { Trophy, Award, Zap, Check, ChevronRight } from 'lucide-react';

interface Milestone {
  id: string;
  name: string;
  description: string;
  target: number;
  current: number;
  xpReward: number;
  icon?: React.ReactNode;
  completed: boolean;
  completedAt?: Date;
}

interface MilestoneTrackerProps {
  milestones: Milestone[];
  className?: string;
  variant?: 'default' | 'compact' | 'minimal';
  showProgress?: boolean;
  showRewards?: boolean;
  onMilestoneClick?: (milestone: Milestone) => void;
}

export function MilestoneTracker({
  milestones,
  className = '',
  variant = 'default',
  showProgress = true,
  showRewards = true,
  onMilestoneClick,
}: MilestoneTrackerProps) {
  // Sort milestones by target (ascending)
  const sortedMilestones = [...milestones].sort((a, b) => a.target - b.target);
  
  // Find the next upcoming milestone
  const nextMilestone = sortedMilestones.find(m => !m.completed);
  
  // Calculate overall progress
  const totalMilestones = sortedMilestones.length;
  const completedMilestones = sortedMilestones.filter(m => m.completed).length;
  const progressPercentage = (completedMilestones / totalMilestones) * 100;
  
  if (variant === 'minimal' && nextMilestone) {
    return (
      <div 
        className={cn("flex items-center gap-2 text-sm text-muted-foreground", className)}
        onClick={() => onMilestoneClick?.(nextMilestone)}
      >
        <div className="relative">
          <div className="h-8 w-8 rounded-full bg-gradient-to-br from-amber-100 to-amber-200 flex items-center justify-center text-amber-700">
            <Trophy className="h-4 w-4" />
          </div>
          {nextMilestone.completed && (
            <div className="absolute -top-1 -right-1 bg-green-500 text-white rounded-full p-0.5">
              <Check className="h-2.5 w-2.5" />
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-medium text-foreground line-clamp-1">
            {nextMilestone.completed ? 'Milestone Reached!' : 'Next Milestone'}
          </div>
          <div className="text-xs line-clamp-1">
            {nextMilestone.completed 
              ? nextMilestone.name 
              : `${nextMilestone.current}/${nextMilestone.target} - ${nextMilestone.name}`}
          </div>
        </div>
        {!nextMilestone.completed && (
          <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
        )}
      </div>
    );
  }
  
  if (variant === 'compact') {
    return (
      <div className={cn("space-y-2", className)}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Milestones</h3>
          <span className="text-xs text-muted-foreground">
            {completedMilestones} of {totalMilestones} completed
          </span>
        </div>
        
        <div className="w-full bg-muted rounded-full h-2">
          <div 
            className="bg-gradient-to-r from-amber-400 to-amber-600 h-full rounded-full transition-all duration-500"
            style={{ width: `${progressPercentage}%` }}
          />
        </div>
        
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>0</span>
          <span>{nextMilestone ? `${nextMilestone.current}/${nextMilestone.target}` : 'Completed!'}</span>
          <span>{sortedMilestones[sortedMilestones.length - 1]?.target}</span>
        </div>
      </div>
    );
  }
  
  // Default variant
  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-medium">Milestone Progress</h3>
        <span className="text-sm text-muted-foreground">
          {completedMilestones} of {totalMilestones} completed
        </span>
      </div>
      
      <div className="space-y-3">
        {sortedMilestones.map((milestone) => {
          const isComplete = milestone.completed;
          const progress = Math.min(100, (milestone.current / milestone.target) * 100);
          const isNext = nextMilestone?.id === milestone.id;
          
          return (
            <div 
              key={milestone.id}
              className={cn(
                "border rounded-lg p-3 transition-colors",
                isComplete 
                  ? 'bg-green-50 border-green-100' 
                  : isNext 
                    ? 'bg-amber-50 border-amber-100' 
                    : 'bg-muted/30 border-border',
                onMilestoneClick && 'cursor-pointer hover:bg-muted/50',
                isNext && 'ring-1 ring-amber-300'
              )}
              onClick={() => onMilestoneClick?.(milestone)}
            >
              <div className="flex items-start gap-3">
                <div className={cn(
                  "flex-shrink-0 h-10 w-10 rounded-full flex items-center justify-center",
                  isComplete 
                    ? 'bg-green-100 text-green-600' 
                    : isNext 
                      ? 'bg-amber-100 text-amber-600' 
                      : 'bg-muted text-muted-foreground',
                  'relative overflow-hidden'
                )}>
                  {milestone.icon || (
                    <Trophy className={cn(
                      "h-5 w-5",
                      isComplete && 'fill-green-500 text-green-500',
                      isNext && 'fill-amber-400 text-amber-600',
                    )} />
                  )}
                  
                  {isComplete && (
                    <div className="absolute inset-0 flex items-center justify-center bg-green-500/10">
                      <Check className="h-4 w-4 text-green-600" />
                    </div>
                  )}
                  
                  {isNext && !isComplete && (
                    <div className="absolute inset-0 bg-gradient-to-br from-transparent to-transparent via-white/30 opacity-0 group-hover:opacity-100 transition-opacity duration-300 -rotate-45 -translate-x-full group-hover:translate-x-full"></div>
                  )}
                </div>
                
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <h4 className={cn(
                      "font-medium",
                      isComplete ? 'text-green-800' : 'text-foreground'
                    )}>
                      {milestone.name}
                    </h4>
                    
                    {showRewards && (
                      <div className="flex items-center gap-1 text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                        <Zap className="h-3 w-3 fill-amber-500 text-amber-500" />
                        <span>+{milestone.xpReward} XP</span>
                      </div>
                    )}
                  </div>
                  
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {milestone.description}
                  </p>
                  
                  {showProgress && !isComplete && (
                    <div className="mt-2">
                      <div className="flex justify-between text-xs text-muted-foreground mb-0.5">
                        <span>{milestone.current.toLocaleString()} / {milestone.target.toLocaleString()}</span>
                        <span>{Math.round(progress)}%</span>
                      </div>
                      <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                        <div 
                          className={cn(
                            "h-full rounded-full transition-all duration-500",
                            isNext ? 'bg-gradient-to-r from-amber-400 to-amber-600' : 'bg-muted-foreground/30'
                          )}
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    </div>
                  )}
                  
                  {isComplete && milestone.completedAt && (
                    <div className="mt-1 text-xs text-green-600">
                      Completed on {milestone.completedAt.toLocaleDateString()}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Helper component to display a progress ring
export function ProgressRing({
  progress,
  size = 40,
  strokeWidth = 4,
  color = 'text-amber-500',
  bgColor = 'text-muted',
  className = '',
}: {
  progress: number; // 0-100
  size?: number;
  strokeWidth?: number;
  color?: string;
  bgColor?: string;
  className?: string;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (progress / 100) * circumference;
  
  return (
    <div 
      className={cn("relative flex items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <svg className="w-full h-full transform -rotate-90">
        {/* Background circle */}
        <circle
          className={bgColor}
          stroke="currentColor"
          fill="transparent"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={0}
          r={radius}
          cx={size / 2}
          cy={size / 2}
          style={{
            opacity: 0.2,
          }}
        />
        {/* Progress circle */}
        <circle
          className={color}
          stroke="currentColor"
          fill="transparent"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          r={radius}
          cx={size / 2}
          cy={size / 2}
          style={{
            transition: 'stroke-dashoffset 0.5s ease 0s',
          }}
        />
      </svg>
      
      <div className="absolute inset-0 flex items-center justify-center text-center">
        <span className={cn("text-xs font-medium", color)}>
          {Math.round(progress)}%
        </span>
      </div>
    </div>
  );
}
