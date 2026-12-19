import React from 'react';
import { render } from '@testing-library/react';
import { AchievementProgress } from './AchievementProgress';
import { TooltipProvider } from '@/components/ui/tooltip';

const achievement = {
  id: 'a1', name: 'Test Achievement', title: 'Test Achievement',
  description: 'desc', progress: 3, current: 3, target: 10,
  icon: 'trophy', xpReward: 100,
};

describe('AchievementProgress', () => {
  it('renders without crashing', () => {
    render(
      <TooltipProvider>
        <AchievementProgress achievement={achievement as any} />
      </TooltipProvider>
    );
  });
});
