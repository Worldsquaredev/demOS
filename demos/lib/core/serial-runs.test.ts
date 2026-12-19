import { serialRunner } from './serial-runs';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('serialRunner', () => {
  it('runs one at a time and queues at most one more per key, however often it is asked', async () => {
    const run = serialRunner();
    let active = 0; let maxActive = 0; let started = 0;
    let release!: () => void;
    const slow = () => new Promise<void>((r) => {
      started++; active++; maxActive = Math.max(maxActive, active);
      release = () => { active--; r(); };
    });
    const first = run('a', slow);
    await tick();
    const calls = Array.from({ length: 10 }, () => run('a', slow));
    expect(new Set(calls).size).toBe(1);   // all ten share the one queued run
    release(); await first; await tick();
    expect(started).toBe(2);
    release(); await calls[0];
    expect(maxActive).toBe(1);
    expect(started).toBe(2);
  });

  it('idle() settles only after every running and queued run, and never rejects', async () => {
    const run = serialRunner();
    let release!: () => void;
    const done: string[] = [];
    void run('a', () => new Promise<void>((r) => { release = r; })).then(() => done.push('a'));
    await tick();
    void run('b', async () => { done.push('b'); throw new Error('x'); }).catch(() => {});
    let idle = false;
    void run.idle().then(() => { idle = true; });
    await tick();
    expect(idle).toBe(false);
    release();
    await run.idle();
    expect(idle).toBe(true);
    expect(done).toEqual(['a', 'b']);
  });

  it('keeps one queued run per key, in order, and survives a failing run', async () => {
    const run = serialRunner();
    const order: string[] = [];
    const p1 = run('a', async () => { order.push('a1'); throw new Error('x'); });
    const p2 = run('b', async () => { order.push('b1'); });
    // Asked again before 'a' started: shares the queued run.
    expect(run('a', async () => { order.push('never'); })).toBe(p1);
    await expect(p1).rejects.toThrow('x');
    const p3 = run('a', async () => { order.push('a2'); });
    await p2; await p3;
    expect(order).toEqual(['a1', 'b1', 'a2']);
  });
});
