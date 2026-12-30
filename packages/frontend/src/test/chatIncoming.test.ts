import { describe, it, expect } from 'vitest';
import { withIncoming } from '../lib/chatIncoming';

const msg = (id: number, channelId: number) => ({ id, channelId, content: 'x', createdAt: '2026-12-30T10:00:00Z', author: { id: 1 } });

describe('withIncoming', () => {
  it('adds a message for the open channel', () => {
    expect(withIncoming([msg(1, 5)], msg(2, 5), 5).map(m => m.id)).toEqual([2, 1]);
  });
  it('adds the first message of an empty open channel', () => {
    expect(withIncoming([], msg(2, 5), 5).map(m => m.id)).toEqual([2]);
  });
  it('ignores a message for another channel', () => {
    const prev = [msg(1, 5)];
    expect(withIncoming(prev, msg(2, 6), 5)).toBe(prev);
  });
  it('ignores a message already shown (own message pushed back after the reload)', () => {
    const prev = [msg(2, 5), msg(1, 5)];
    expect(withIncoming(prev, msg(2, 5), 5)).toBe(prev);
  });
  it('ignores everything when no channel is open', () => {
    const prev: ReturnType<typeof msg>[] = [];
    expect(withIncoming(prev, msg(2, 5), null)).toBe(prev);
  });
});
