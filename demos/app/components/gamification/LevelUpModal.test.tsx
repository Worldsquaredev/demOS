import React from 'react';
import { render } from '@testing-library/react';
import { LevelUpModal } from './LevelUpModal';

describe('LevelUpModal', () => {
  it('renders without crashing', () => {
    render(<LevelUpModal isOpen={false} onClose={() => {}} newLevel={2} levelTitle="Citizen" />);
  });
});
