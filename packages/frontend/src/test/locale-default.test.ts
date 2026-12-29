/**
 * Only the reception workflow is translated so far: following the browser's
 * language would show English staff a half-French, half-English app. The
 * UI starts in French and changes only when the user picks a language.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.resetModules(); });

describe('initial language', () => {
  it('is French on an English browser when the user has not chosen', async () => {
    localStorage.clear();
    vi.stubGlobal('navigator', { ...navigator, language: 'en-US' });
    vi.resetModules();
    const { getLocale } = await import('../i18n');
    expect(getLocale()).toBe('fr');
  });
  it("is the user's saved choice when there is one", async () => {
    localStorage.setItem('locale', 'pt');
    vi.resetModules();
    const { getLocale } = await import('../i18n');
    expect(getLocale()).toBe('pt');
  });
});
