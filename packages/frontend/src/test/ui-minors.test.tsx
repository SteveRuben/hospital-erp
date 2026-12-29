/**
 * UI refresh follow-ups (deferred minors from the 2026-12 review).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import LocaleSelector from '../components/LocaleSelector';

const src = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

function mockPhone(matches: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches, media: q, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }));
}

describe('ui minors', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('dashboard stat icons use the shared tones, the hospital accent instead of Bootstrap blue', () => {
    const d = src('pages/Dashboard.tsx');
    expect(d).not.toMatch(/stat-icon bg-/);
    expect(d).toContain('stat-icon stat-icon-accent');
  });

  it('queue "Normal" priority gets its own neutral tone, not the cancelled grey', () => {
    expect(src('pages/FileAttente.tsx')).toMatch(/normal:\s*\{\s*label:\s*'Normal',\s*tone:\s*'neutral'\s*\}/);
  });

  it('impersonation banner text sits in an ellipsis span', () => {
    expect(src('components/Layout.tsx')).toContain('className="impersonate-banner-text"');
  });

  it('language picker shows short codes on a phone, so the label is not clipped', () => {
    mockPhone(true);
    render(<LocaleSelector />);
    const sel = screen.getByTitle('Langue') as HTMLSelectElement;
    expect(sel.selectedOptions[0].textContent).toMatch(/^[A-Z]{2}$/);
    expect(sel.getAttribute('style')).toBeNull();
  });

  it('language picker keeps full names on desktop', () => {
    mockPhone(false);
    render(<LocaleSelector />);
    const opts = [...(screen.getByTitle('Langue') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(opts).toContain('Français');
  });
});
