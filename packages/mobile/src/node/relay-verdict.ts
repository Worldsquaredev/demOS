/** Whether a relay/next-hop answer permanently refused the record —
 *  leaf module so queue code can use it without pulling in ./relay's
 *  network dependencies. */
/** 4xx that will never change for the same payload — drop the item.
 *  401/408/425/429 stay retryable (clock skew, rate limits drain). */
export const nonRetryableOnionStatus = (status?: number): boolean =>
  status !== undefined && status >= 400 && status < 500 &&
  ![401, 408, 425, 429].includes(status);
