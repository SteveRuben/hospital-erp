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
    expect(src('pages/FileAttente.tsx')).toMatch(/normal:\s*\{\s*labelKey:\s*'priority.normal',\s*tone:\s*'neutral'\s*\}/);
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

describe('stat numbers stay readable', () => {
  const css = src('index.css');
  it.each(['pages/FileAttente.tsx', 'pages/Parcours.tsx', 'pages/Dashboard.tsx', 'pages/Assurances.tsx', 'pages/Finances.tsx'])(
    '%s colours its counts with the status text tones, not yellow/Bootstrap utilities', (f) => {
      const t = src(f);
      expect(t).not.toMatch(/stat-value[^"]*\btext-(warning|success|primary|info|danger)\b/);
      expect(t).not.toMatch(/\bcolor:\s*'var\(--cds-support-warning/);
    });
  it.each(['waiting', 'progress', 'done'])('.stat-value-%s uses the status foreground', (tone) => {
    expect(css).toMatch(new RegExp(`\\.stat-value-${tone}\\s*\\{[^}]*color:\\s*var\\(--status-${tone}-fg\\)`));
  });
});

describe('dashboard header', () => {
  it('groups its actions in .page-header-actions', () => {
    expect(src('pages/Dashboard.tsx')).toContain('className="page-header-actions"');
  });
});

describe('language switch', () => {
  it('remounts the page so every date, number and label redraws in the new language', () => {
    expect(src('components/Layout.tsx')).toMatch(/<Fragment key=\{locale\}>\{children\}<\/Fragment>/);
  });
});
