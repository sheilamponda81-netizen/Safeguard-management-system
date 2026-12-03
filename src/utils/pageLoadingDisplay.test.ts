import { describe, it, expect } from 'vitest';
import { shouldShowBlockingLoader } from './pageLoadingDisplay';

describe('shouldShowBlockingLoader', () => {
  it('blocks on the very first fetch, before any data has ever loaded', () => {
    expect(shouldShowBlockingLoader(true, false)).toBe(true);
  });

  it('does not block a background refetch once the page has loaded once before', () => {
    expect(shouldShowBlockingLoader(true, true)).toBe(false);
  });

  it('does not block when nothing is loading, regardless of history', () => {
    expect(shouldShowBlockingLoader(false, false)).toBe(false);
    expect(shouldShowBlockingLoader(false, true)).toBe(false);
  });
});
