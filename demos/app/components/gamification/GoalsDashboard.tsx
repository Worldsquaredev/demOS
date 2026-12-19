import React from 'react';
import { useGoals } from '@/hooks/useGoals';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { CheckCircle, Target, Zap, Award } from 'lucide-react';
import { cn } from '@/lib/utils';

const difficultyColors = {
  EASY: 'bg-green-100 text-green-800',
  MEDIUM: 'bg-blue-100 text-blue-800',
  HARD: 'bg-purple-100 text-purple-800',
  EPIC: 'bg-yellow-100 text-yellow-800',
};

const categoryIcons = {
  engagement: <Zap className="w-4 h-4" />,
  contribution: <Target className="w-4 h-4" />,
  achievement: <Award className="w-4 h-4" />,
};

export function GoalsDashboard() {
  const { 
    activeGoals, 
    completedGoals, 
    isLoading, 
    error,
    dailyProgress 
  } = useGoals();

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Your Goals</CardTitle>
          <CardDescription>Loading your goals...</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-3/4 mb-2"></div>
              <div className="h-2 bg-gray-100 rounded w-full"></div>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Your Goals</CardTitle>
          <CardDescription className="text-destructive">
            Failed to load goals: {error.message}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const allGoals = [...activeGoals, ...completedGoals];

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle>Your Goals</CardTitle>
            <CardDescription>
              {dailyProgress.total > 0 ? (
                `Daily progress: ${dailyProgress.completed} of ${dailyProgress.total} completed`
              ) : (
                'Complete goals to earn XP and rewards!'
              )}
            </CardDescription>
          </div>
          {dailyProgress.total > 0 && (
            <div className="w-24">
              <Progress 
                value={(dailyProgress.completed / dailyProgress.total) * 100} 
                className="h-2"
              />
            </div>
          )}
        </div>
      </CardHeader>
      
      <CardContent className="space-y-4">
        {allGoals.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <p>No goals available yet.</p>
            <p className="text-sm">Complete activities to unlock goals!</p>
          </div>
        ) : (
          <div className="space-y-6">
            {activeGoals.length > 0 && (
              <div className="space-y-4">
                <h3 className="text-sm font-medium">In Progress</h3>
                <div className="space-y-3">
                  {activeGoals.map((goal) => (
                    <GoalItem key={goal.id} goal={goal} />
                  ))}
                </div>
              </div>
            )}
            
            {completedGoals.length > 0 && (
              <div className="space-y-4">
                <h3 className="text-sm font-medium">Completed</h3>
                <div className="space-y-3">
                  {completedGoals.map((goal) => (
                    <GoalItem key={goal.id} goal={goal} isCompleted />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function GoalItem({ 
  goal, 
  isCompleted = false 
}: { 
  goal: any; 
  isCompleted?: boolean;
}) {
  const progress = Math.min(100, (goal.current / goal.target) * 100);
  const definition = goal.goalDefinition || {};
  
  return (
    <div className={cn(
      "p-4 rounded-lg border",
      isCompleted 
        ? "bg-green-50 border-green-100" 
        : "bg-background border-border"
    )}>
      <div className="flex justify-between items-start mb-2">
        <div className="flex items-center gap-2">
          {categoryIcons[definition.category as keyof typeof categoryIcons] || (
            <Target className="w-4 h-4 text-muted-foreground" />
          )}
          <h4 className="font-medium">{definition.title || goal.type}</h4>
        </div>
        
        <div className="flex items-center gap-2">
          <Badge 
            variant="outline" 
            className={cn(
              "text-xs",
              difficultyColors[definition.difficulty as keyof typeof difficultyColors] || 
              difficultyColors.MEDIUM
            )}
          >
            {definition.difficulty?.toLowerCase() || 'medium'}
          </Badge>
          
          {isCompleted && (
            <CheckCircle className="w-4 h-4 text-green-500" />
          )}
        </div>
      </div>
      
      <p className="text-sm text-muted-foreground mb-3">
        {definition.description || 'Complete this goal to earn rewards'}
      </p>
      
      <div className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Progress: {goal.current}/{goal.target}</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <Progress value={progress} className="h-2" />
      </div>
      
      <div className="mt-3 flex justify-between items-center text-xs">
        <span className="text-muted-foreground">
          {definition.timeFrame ? 
            `${definition.timeFrame.toLowerCase()} • ` : ''}
          {goal.xpReward} XP
        </span>
        
        {isCompleted && goal.completedAt && (
          <span className="text-muted-foreground">
            Completed on {new Date(goal.completedAt).toLocaleDateString()}
          </span>
        )}
      </div>
    </div>
  );
}
