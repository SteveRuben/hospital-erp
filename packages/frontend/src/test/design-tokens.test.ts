/**
 * Design-token guard (UI refresh, Task 2).
 *
 * Reads src/index.css and checks the WCAG AA rules from the design doc:
 * - every hospital theme's accent carries white button text at >= 4.5:1
 * - body text tokens pass on both page surfaces
 * - every status colour pair (badge text on badge background) passes
 * - the six theme keys hospitals already picked keep existing
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const CSS = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');

/** Custom properties declared directly in the first `:root { ... }` block. */
function rootVars(): Record<string, string> {
  const m = CSS.match(/:root\s*\{([\s\S]*?)\}/);
  if (!m) throw new Error(':root block not found');
  return varsIn(m[1]);
}

function varsIn(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  return out;
}

/** data-theme key -> its overrides. */
function themes(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const m of CSS.matchAll(/:root\[data-theme="([\w-]+)"\]\s*\{([^}]*)\}/g)) out[m[1]] = varsIn(m[2]);
  return out;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
function distance(a: string, b: string): number {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const THEME_KEYS = ['cds-blue', 'medical-green', 'royal-purple', 'coral', 'teal', 'slate'];
const STATUSES = ['urgent', 'waiting', 'progress', 'done', 'cancelled', 'neutral'];

describe('design tokens', () => {
  it('contrast() matches known WCAG values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the six theme keys', () => {
    expect(Object.keys(themes()).sort()).toEqual([...THEME_KEYS].sort());
  });

  it.each(THEME_KEYS)('theme %s accent carries white button text at >= 4.5:1', (key) => {
    const accent = themes()[key]['--cds-interactive'];
    expect(accent, `${key} defines --cds-interactive`).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(contrast(accent, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEME_KEYS)('theme %s accent cannot be mistaken for the error/danger red', (key) => {
    // A primary action ("Enregistrer") must not look like a destructive one ("Supprimer").
    const accent = themes()[key]['--cds-interactive'];
    const error = rootVars()['--cds-support-error'];
    expect(distance(accent, error), `${key} ${accent} vs error ${error}`).toBeGreaterThan(60);
  });

  it.each(THEME_KEYS.filter((k) => k !== 'cds-blue'))('theme %s keeps its own identity (not the default blue)', (key) => {
    expect(distance(themes()[key]['--cds-interactive'], themes()['cds-blue']['--cds-interactive'])).toBeGreaterThan(60);
  });

  it('teal accent is actually teal (green channel leads)', () => {
    const [r, g, b] = rgb(themes().teal['--cds-interactive']);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThanOrEqual(b * 0.9);
  });

  it('text tokens pass AA on both surfaces', () => {
    const v = rootVars();
    for (const text of ['--cds-text-primary', '--cds-text-secondary']) {
      for (const surface of ['--cds-ui-01', '--cds-ui-background']) {
        expect(contrast(v[text], v[surface]), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(STATUSES)('status %s badge text passes AA on its background', (s) => {
    const v = rootVars();
    const fg = v[`--status-${s}-fg`];
    const bg = v[`--status-${s}-bg`];
    expect(fg, `--status-${s}-fg defined`).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(bg, `--status-${s}-bg defined`).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('loads no font from Google', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
    for (const src of [CSS, html]) {
      expect(src).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    }
  });

  it('loads no stylesheet or icon font from a CDN', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
    // Any attribute order: <link rel=stylesheet href=https://…> or <link href=https://… rel=stylesheet>
    const links = html.match(/<link\b[^>]*>/g) ?? [];
    const remoteStylesheets = links.filter((l) => /rel=["']stylesheet["']/.test(l) && /href=["']https?:\/\//.test(l));
    expect(remoteStylesheets).toEqual([]);
    expect(CSS).not.toMatch(/@import\s+url\(['"]?https?:\/\//);
  });

  it.each(['xs', 'sm', 'md', 'lg', 'xl'])('utility .text-%s uses the type-scale token', (size) => {
    expect(CSS).toMatch(new RegExp(`\\.text-${size}\\s*\\{[^}]*font-size:\\s*var\\(--text-${size}\\)`));
  });

  it.each(STATUSES)('class .status-%s uses its status token pair', (s) => {
    const rule = CSS.match(new RegExp(`\\.status-${s}\\s*\\{([^}]*)\\}`));
    expect(rule, `.status-${s} defined`).toBeTruthy();
    expect(rule![1]).toContain(`var(--status-${s}-bg)`);
    expect(rule![1]).toContain(`var(--status-${s}-fg)`);
  });

  it('defines the shared scale tokens', () => {
    const v = rootVars();
    for (const t of ['--radius-sm', '--radius-md', '--radius-lg', '--elev-1', '--elev-2',
      '--space-1', '--space-6', '--text-xs', '--text-md', '--text-2xl']) {
      expect(v[t], `${t} defined`).toBeTruthy();
    }
  });

  it.each(['cds-blue', 'medical-green', 'royal-purple', 'coral', 'teal', 'slate'])(
    'white header focus ring reaches 3:1 on the %s header', (key) => {
      expect(contrast('#ffffff', themes()[key]['--cds-header-bg'])).toBeGreaterThanOrEqual(3);
    });

  it('neutral badge is outlined, so it does not read as cancelled', () => {
    expect(CSS).toMatch(/\.status-neutral\s*\{[^}]*border:\s*1px solid/);
  });
});

