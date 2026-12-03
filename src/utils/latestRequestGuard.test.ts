import { describe, it, expect } from 'vitest';
import { createRequestGuard } from './latestRequestGuard';

describe('createRequestGuard', () => {
  it('the first started request is latest until a second one starts', () => {
    const guard = createRequestGuard();
    const tokenA = guard.start();
    expect(guard.isLatest(tokenA)).toBe(true);
  });

  it('starting a newer request makes the older token stale', () => {
    const guard = createRequestGuard();
    const tokenA = guard.start();
    const tokenB = guard.start();
    expect(guard.isLatest(tokenA)).toBe(false);
    expect(guard.isLatest(tokenB)).toBe(true);
  });

  it('an older request resolving AFTER a newer one is still correctly reported stale -- resolution order never changes which token is latest', () => {
    const guard = createRequestGuard();
    const tokenA = guard.start();
    const tokenB = guard.start();
    // Simulate B's network response arriving first, then A's arriving late.
    expect(guard.isLatest(tokenB)).toBe(true);
    expect(guard.isLatest(tokenA)).toBe(false);
  });

  it('three overlapping requests: only the third is ever latest', () => {
    const guard = createRequestGuard();
    const tokenA = guard.start();
    const tokenB = guard.start();
    const tokenC = guard.start();
    expect(guard.isLatest(tokenA)).toBe(false);
    expect(guard.isLatest(tokenB)).toBe(false);
    expect(guard.isLatest(tokenC)).toBe(true);
  });

  it('separate guard instances track independently', () => {
    const guardOne = createRequestGuard();
    const guardTwo = createRequestGuard();
    const tokenOne = guardOne.start();
    guardTwo.start();
    guardTwo.start();
    // guardOne only ever started one request, so its own token is still latest
    // regardless of how many requests guardTwo has started.
    expect(guardOne.isLatest(tokenOne)).toBe(true);
  });
});
