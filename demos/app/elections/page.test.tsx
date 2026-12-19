import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ElectionsPage from './page';

let mockParams = new URLSearchParams();
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => mockParams,
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: { data: [], total: 0 }, isLoading: false }) }));
jest.mock('@/lib/api/elections', () => ({ getElections: jest.fn() }));
jest.mock('@/components/elections/election-card', () => ({ ElectionCard: () => null, ElectionCardSkeleton: () => null }));

beforeEach(() => { mockPush.mockClear(); mockParams = new URLSearchParams(); });

it('does not write history on mount, including a filtered deep link', () => {
  mockParams = new URLSearchParams('search=hello&status=active&page=2');
  render(<ElectionsPage />);
  expect(screen.getByLabelText('Search elections')).toHaveValue('hello');
  expect(mockPush).not.toHaveBeenCalled();
});

it('reads back/forward URLs including removed params without writing history', () => {
  mockParams = new URLSearchParams('search=hello');
  const { rerender } = render(<ElectionsPage />);
  mockParams = new URLSearchParams();
  rerender(<ElectionsPage />);
  expect(screen.getByLabelText('Search elections')).toHaveValue('');
  expect(mockPush).not.toHaveBeenCalled();
});

it('writes changed filters only on user action and preserves other params', () => {
  mockParams = new URLSearchParams('extra=keep');
  render(<ElectionsPage />);
  fireEvent.change(screen.getByLabelText('Search elections'), { target: { value: 'budget' } });
  expect(mockPush).toHaveBeenCalledWith('/elections?extra=keep&search=budget', { scroll: false });
});
