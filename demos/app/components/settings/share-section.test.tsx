import { act, render, screen } from '@testing-library/react';
import { ShareSection } from './share-section';

test('shows a nearby update discovered after opening Settings', async () => {
  jest.useFakeTimers();
  let updates: object[] = [];
  const originalFetch = global.fetch;
  const fetchMock = jest.fn(async (url) => ({
    ok: true,
    json: async () => url === '/api/kit/update-check' ? { current: '0.1.6', updates } : {},
  }) as Response);
  global.fetch = fetchMock;
  const view = render(<ShareSection />);
  try {
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Install version 0.1.7' })).toBeNull();

    updates = [{ platform: 'windows-x64', version: '0.1.7', origin: 'http://127.0.0.1:3194' }];
    await act(async () => { jest.advanceTimersByTime(30_000); });

    expect(screen.getByRole('button', { name: 'Install version 0.1.7' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/updates/check');
  } finally {
    view.unmount();
    global.fetch = originalFetch;
    jest.useRealTimers();
  }
});
