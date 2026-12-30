import { describe, it, expect, beforeEach } from 'vitest';
import { onceForSession } from '../lib/onceForSession';

describe('onceForSession', () => {
  beforeEach(() => sessionStorage.clear());
  it('is true the first time and false after, for the same key and user', () => {
    expect(onceForSession('stock-alert', 1)).toBe(true);
    expect(onceForSession('stock-alert', 1)).toBe(false);
  });
  it('is true again for another user signing in on the same tab', () => {
    expect(onceForSession('stock-alert', 1)).toBe(true);
    expect(onceForSession('stock-alert', 2)).toBe(true);
  });
});
