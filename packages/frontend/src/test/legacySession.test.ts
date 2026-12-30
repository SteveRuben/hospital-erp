import { describe, it, expect, beforeEach, vi } from 'vitest';
import { adoptLegacyToken } from '../lib/legacySession';

describe('adoptLegacyToken', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('hands an old stored token to the server once, then forgets it', async () => {
    localStorage.setItem('token', 'a.b.c');
    localStorage.setItem('user', '{"id":1}');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await adoptLegacyToken();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer a.b.c' } }));
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBe('{"id":1}');
  });

  it('signs out when the old token is no longer valid', async () => {
    localStorage.setItem('token', 'a.b.c');
    localStorage.setItem('user', '{"id":1}');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }));
    await adoptLegacyToken();
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });

  it('does nothing without an old token', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await adoptLegacyToken();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
