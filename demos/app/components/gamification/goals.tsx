'use client';

import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Plus, Target, Trophy, Check, Edit, Trash2, X, Info } from 'lucide-react';
import { useGoals } from '@/hooks/useGamification';
import { format } from 'date-fns';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

export function Goals() {
  const { 
    goals, 
    loading, 
    createGoal,
    updateGoal,
    updateGoalProgress,
    deleteGoal
  } = useGoals();
  
  const [isCreating, setIsCreating] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [newGoal, setNewGoal] = useState({
    title: '',
    description: '',
    target: '5',
    updatedAt: '',
  });
  
  const [editingGoal, setEditingGoal] = useState({
    title: '',
    description: '',
    target: '5',
    updatedAt: '',
  });

  const activeGoals = goals?.filter(goal => !goal.completed) || [];
  const completedGoals = goals?.filter(goal => goal.completed) || [];

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createGoal(newGoal.title, parseInt(newGoal.target, 10), 'custom');
      setNewGoal({
        title: '',
        description: '',
        target: '5',
        updatedAt: '',
      });
      setIsCreating(false);
    } catch (error) {
      console.error('Error creating goal:', error);
    }
  };

  const handleUpdateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoalId) return;
    
    try {
      await updateGoal(editingGoalId, {
        title: editingGoal.title,
        description: editingGoal.description,
        target: parseInt(editingGoal.target, 10),
        updatedAt: editingGoal.updatedAt ? new Date(editingGoal.updatedAt).toISOString() : undefined,
      });
      setEditingGoalId(null);
    } catch (error) {
      console.error('Error updating goal:', error);
    }
  };

  const handleEditClick = (goal: any) => {
    setEditingGoalId(goal.id);
    setEditingGoal({
      title: goal.title,
      description: goal.description || '',
      target: goal.target.toString(),
      updatedAt: goal.updatedAt ? format(new Date(goal.updatedAt), "yyyy-MM-dd") : '',
    });
  };

  const handleIncrementProgress = async (goalId: string, progress: number, target: number) => {
    if (progress >= target) return;
    await updateGoalProgress(goalId, progress + 1);
  };

  const handleCompleteGoal = async (goalId: string, progress: number, target: number) => {
    if (progress < target) {
      await updateGoal(goalId, {
        progress: target,
        completed: true,
        completedAt: new Date().toISOString(),
      });
    }
  };

  return (
    <Card className="w-full">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Target className="h-5 w-5 text-amber-500" />
            <span>Goals</span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button className="text-muted-foreground hover:text-foreground">
                    <Info className="h-4 w-4" />
                    <span className="sr-only">Learn about goals</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  <p>
                    Set and track your personal goals. Completing goals earns you XP and helps you level up!
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </CardTitle>
          <Dialog open={isCreating} onOpenChange={setIsCreating}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-1">
                <Plus className="h-4 w-4" />
                <span>New Goal</span>
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create New Goal</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreateGoal} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="title">Title *</Label>
                  <Input
                    id="title"
                    value={newGoal.title}
                    onChange={(e) => setNewGoal({ ...newGoal, title: e.target.value })}
                    placeholder="E.g., Sign 5 proposals this week"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="description">Description (optional)</Label>
                  <Textarea
                    id="description"
                    value={newGoal.description}
                    onChange={(e) => setNewGoal({ ...newGoal, description: e.target.value })}
                    placeholder="Add more details about your goal"
                    rows={3}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="target">Target Count</Label>
                    <Input
                      id="target"
                      type="number"
                      min="1"
                      value={newGoal.target}
                      onChange={(e) => setNewGoal({ ...newGoal, target: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dueDate">Due Date (optional)</Label>
                    <Input
                      id="dueDate"
                      type="date"
                      value={newGoal.updatedAt}
                      onChange={(e) => setNewGoal({ ...newGoal, updatedAt: e.target.value })}
                      min={format(new Date(), 'yyyy-MM-dd')}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsCreating(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit">Create Goal</Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          // Loading skeleton
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-10" />
                </div>
                <Skeleton className="h-2 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-6">
            {activeGoals.length > 0 ? (
              <div className="space-y-4">
                {activeGoals.map((goal) => (
                  <div key={goal.id} className="space-y-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="font-medium">
                          {editingGoalId === goal.id ? (
                            <Input
                              value={editingGoal.title}
                              onChange={(e) => setEditingGoal({ ...editingGoal, title: e.target.value })}
                              className="mb-2 w-full"
                              required
                            />
                          ) : (
                            goal.title
                          )}
                        </h3>
                        {editingGoalId === goal.id ? (
                          <Textarea
                            value={editingGoal.description || ''}
                            onChange={(e) => setEditingGoal({ ...editingGoal, description: e.target.value })}
                            placeholder="Add a description (optional)"
                            className="mb-2 w-full text-sm"
                            rows={2}
                          />
                        ) : (
                          goal.description && (
                            <p className="text-sm text-muted-foreground">{goal.description}</p>
                          )
                        )}
                        {goal.updatedAt && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Due: {format(new Date(goal.updatedAt), 'MMM d, yyyy')}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {editingGoalId === goal.id ? (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={handleUpdateGoal}
                              className="h-8 w-8"
                            >
                              <Check className="h-4 w-4" />
                              <span className="sr-only">Save</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setEditingGoalId(null)}
                              className="h-8 w-8"
                            >
                              <X className="h-4 w-4" />
                              <span className="sr-only">Cancel</span>
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => handleEditClick(goal)}
                            >
                              <Edit className="h-4 w-4" />
                              <span className="sr-only">Edit</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => deleteGoal(goal.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                              <span className="sr-only">Delete</span>
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">
                          {goal.progress} / {goal.target}
                        </span>
                        <span className="text-muted-foreground">
                          {Math.round((goal.progress / goal.target) * 100)}%
                        </span>
                      </div>
                      <Progress
                        value={(goal.progress / goal.target) * 100}
                        className="h-2"
                      />
                      <div className="flex justify-between gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 flex-1"
                          onClick={() => handleIncrementProgress(goal.id, goal.progress, goal.target)}
                          disabled={goal.progress >= goal.target}
                        >
                          +1
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          className="h-8 flex-1 gap-1"
                          onClick={() => handleCompleteGoal(goal.id, goal.progress, goal.target)}
                          disabled={goal.progress < goal.target}
                        >
                          {goal.progress >= goal.target ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <Trophy className="h-4 w-4" />
                          )}
                          {goal.progress >= goal.target ? 'Completed!' : 'Complete Goal'}
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-6 text-center">
                <Target className="mx-auto h-10 w-10 text-muted-foreground" />
                <h3 className="mt-2 text-sm font-medium">No active goals</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Create your first goal to track your progress
                </p>
                <Button
                  size="sm"
                  className="mt-4 gap-1"
                  onClick={() => setIsCreating(true)}
                >
                  <Plus className="h-4 w-4" />
                  New Goal
                </Button>
              </div>
            )}

            {completedGoals.length > 0 && (
              <div className="mt-8">
                <h3 className="mb-3 text-sm font-medium uppercase tracking-wider text-muted-foreground">
                  Completed Goals
                </h3>
                <div className="space-y-4">
                  {completedGoals.map((goal) => (
                    <div
                      key={goal.id}
                      className="rounded-lg border border-green-100 bg-green-50 p-4 dark:border-green-900/30 dark:bg-green-900/10"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
                            <h4 className="font-medium line-through">{goal.title}</h4>
                          </div>
                          {goal.completedAt && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Completed on {format(new Date(goal.completedAt), 'MMM d, yyyy')}
                            </p>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => deleteGoal(goal.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                          <span className="sr-only">Delete</span>
                        </Button>
                      </div>
                    </div>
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
