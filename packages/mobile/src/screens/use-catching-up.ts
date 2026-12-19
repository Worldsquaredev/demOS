import { useEffect, useRef, useState } from 'react';
import { getStatus, onStatusChange } from '../node/node';
import { watchCatchingUp } from './catching-up';

/** Live deferred-gpoll count for the catching-up line (R12). Subscribes
 *  to node status notifications only while `enabled`; onProgress fires
 *  whenever the count shrinks — the drain just stored answers, so the
 *  caller should refresh its results list. The onProgress ref stays
 *  current so a new callback identity never resubscribes. */
export function useGpollCatchingUp(
  enabled: boolean, onProgress: () => void,
): number {
  const [count, setCount] = useState(0);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  useEffect(() => {
    if (!enabled) { setCount(0); return; }
    return watchCatchingUp({
      read: async () => (await getStatus()).gpollCatchingUp,
      subscribe: onStatusChange,
      onCount: setCount,
      onProgress: () => progressRef.current(),
    });
  }, [enabled]);
  return count;
}
