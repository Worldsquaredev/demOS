import { renderHook } from '@testing-library/react';
import { useToast } from './use-toast';

describe('useToast', () => {
  it('returns a toast function', () => {
    const { result } = renderHook(() => useToast());
    expect(typeof result.current.toast).toBe('function');
  });
});
