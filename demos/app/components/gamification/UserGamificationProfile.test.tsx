import React from 'react';
import { render } from '@testing-library/react';
import { UserGamificationProfile } from './UserGamificationProfile';

describe('UserGamificationProfile', () => {
  it('renders without crashing', () => {
    render(<UserGamificationProfile />);
  });
});
