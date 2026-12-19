/** ADR 037: user-facing polls and elections are always anonymous. A
 *  client-sent `isAnonymous` is honoured only behind this test hatch —
 *  never in production. */
export function anonymousAllowed(): boolean {
  return (
    process.env.DEMOS_ALLOW_ATTRIBUTED_VOTES === '1' &&
    process.env.NODE_ENV !== 'production'
  );
}
