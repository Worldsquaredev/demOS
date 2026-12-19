/** @jest-environment node */
/**
 * ADR 046: the per-(pollId, tag) lock that makes a gpoll-answer's
 * check-then-store atomic. Same key serializes; different keys do not
 * wait on each other; the map entry goes away when the last waiter
 * releases so the lock does not grow unboundedly.
 */
import { createKeyedLock } from './keyed-lock';

const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

describe('createKeyedLock', () => {
  it('serializes runs on the same key in call order', async () => {
    const lock = createKeyedLock();
    const order: string[] = [];
    const work = (tag: string, ms: number) => lock.run('k', async () => {
      order.push(`${tag}:in`);
      await tick(ms);
      order.push(`${tag}:out`);
      return tag;
    });
    const results = await Promise.all([work('a', 20), work('b', 5), work('c', 0)]);
    expect(results).toEqual(['a', 'b', 'c']);
    expect(order).toEqual(['a:in', 'a:out', 'b:in', 'b:out', 'c:in', 'c:out']);
  });

  it('does not serialize different keys', async () => {
    const lock = createKeyedLock();
    const seen: string[] = [];
    await Promise.all([
      lock.run('x', async () => { seen.push('x:in'); await tick(30); seen.push('x:out'); }),
      lock.run('y', async () => { seen.push('y:in'); seen.push('y:out'); }),
    ]);
    // y finished while x was still inside its section.
    expect(seen.indexOf('y:out')).toBeLessThan(seen.indexOf('x:out'));
  });

  it('drops the map entry when the last waiter releases', async () => {
    const lock = createKeyedLock();
    await lock.run('k', async () => tick());
    await lock.run('k', async () => tick());
    expect(lock.size).toBe(0);
  });

  it('still releases after a throwing body', async () => {
    const lock = createKeyedLock();
    await expect(lock.run('k', async () => { throw new Error('boom'); }))
      .rejects.toThrow('boom');
    expect(lock.size).toBe(0);
    // The key is usable again — a stuck entry would hang this forever.
    await expect(lock.run('k', async () => 7)).resolves.toBe(7);
    expect(lock.size).toBe(0);
  });
});
