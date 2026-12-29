/**
 * Shell polish guard (UI refresh, Task 5). Pins the rules a CSS edit could
 * silently undo: keyboard focus stays visible, buttons follow the hospital's
 * theme on hover, and controls stay tappable on a phone.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const CSS = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ''); // comments out

/** Declarations of the first top-level rule whose selector list is exactly `selector`. */
function rule(selector: string): string | null {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = CSS.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, 'm'));
  return m ? m[1] : null;
}

/** Bodies of every `@media (max-width: 768px)` block, concatenated. */
function mobileCss(): string {
  const out: string[] = [];
  const re = /@media\s*\(max-width:\s*768px\)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(CSS))) {
    let depth = 1; let i = re.lastIndex;
    while (depth && i < CSS.length) { if (CSS[i] === '{') depth++; else if (CSS[i] === '}') depth--; i++; }
    out.push(CSS.slice(re.lastIndex, i - 1));
  }
  return out.join('\n');
}

describe('shell css', () => {
  it('shows a 2px themed focus ring for keyboard users', () => {
    const r = rule(':focus-visible');
    expect(r, ':focus-visible rule').toBeTruthy();
    expect(r).toMatch(/outline:\s*2px solid var\(--cds-interactive\)/);
    expect(r).toMatch(/outline-offset:\s*\d/);
  });

  it.each(['.form-input:focus', '.form-select:focus', '.form-textarea:focus'])(
    '%s keeps a visible focus indicator', (sel) => {
      const r = rule(sel) ?? '';
      expect(r).not.toMatch(/outline:\s*none/);
    });

  it.each(['.btn-primary:hover:not(:disabled)'])('%s follows the hospital theme (no fixed hex)', (sel) => {
    const r = rule(sel);
    expect(r, sel).toBeTruthy();
    expect(r).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it.each(['.btn-primary', '.btn-secondary', '.btn-danger', '.btn-ghost', '.btn-icon', '.nav-link', '.menu-toggle', '.form-input', '.form-select'])(
    '%s is at least 40px tall on phones', (sel) => {
      const mobile = mobileCss();
      const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hit = [...mobile.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .some(([, sels, body]) => new RegExp(`${esc}(?![\\w-])`).test(sels) && /min-height:\s*40px/.test(body));
      expect(hit, `${sel} min-height: 40px under 768px`).toBe(true);
    });

  it('lets Kanban boards (queue, parcours) swipe column by column on phones', () => {
    const mobile = mobileCss();
    expect(mobile).toMatch(/\.kanban\s*\{[^}]*scroll-snap-type:\s*x mandatory/);
    expect(mobile).toMatch(/\.kanban-column\s*\{[^}]*flex:\s*0 0 85%[^}]*scroll-snap-align:\s*start/);
  });

  it('rounds and lifts tiles', () => {
    const r = rule('.tile') ?? '';
    expect(r).toContain('var(--radius-md)');
    expect(r).toContain('var(--elev-1)');
  });

  it.each(['.btn-primary', '.btn-secondary', '.btn-danger', '.form-input', '.form-select', '.modal-container'])(
    '%s uses the shared radius', (sel) => {
      expect(rule(sel) ?? '').toMatch(/border-radius:\s*var\(--radius-(sm|md)\)/);
    });

  it('styles the dashboard stat cards (used by Dashboard.tsx, previously unstyled)', () => {
    const r = rule('.stat-card') ?? '';
    expect(r).toContain('var(--radius-md)');
    expect(r).toContain('var(--elev-1)');
    expect(rule('.stat-card .stat-icon') ?? '').toMatch(/width:\s*40px/);
    // Wide currency amounts ("1 250 000 FCFA") must wrap, not overflow the card.
    expect(rule('.stat-card .stat-value') ?? '').toMatch(/overflow-wrap:\s*anywhere/);
  });

  it('gives the page title the type scale and weight 600', () => {
    const r = rule('.page-title') ?? '';
    expect(r).toContain('var(--text-2xl)');
    expect(r).toMatch(/font-weight:\s*600/);
  });

  it('sets table headers in weight 600 on the light surface', () => {
    const r = rule('.data-table thead th') ?? '';
    expect(r).toMatch(/font-weight:\s*600/);
    expect(r).toContain('var(--cds-ui-01)');
  });

  it('uses a white focus ring inside the dark header (accent ring is under 3:1 there)', () => {
    expect(rule('.header :focus-visible') ?? '').toMatch(/outline-color:\s*#fff\b/);
    expect(rule('.header-search input:focus') ?? '').not.toContain('var(--cds-interactive)');
  });

  it('draws focus rings inset where a scrolling or clipped container would cut them', () => {
    const r = [...CSS.matchAll(/([^{}]+)\{([^}]*)\}/g)]
      .find(([, sels]) => /\.user-menu :focus-visible/.test(sels));
    expect(r, 'inset focus rule').toBeTruthy();
    const sels = r![1];
    for (const s of ['.user-menu :focus-visible', '.sidebar :focus-visible', '.data-table :focus-visible']) expect(sels).toContain(s);
    expect(r![2]).toMatch(/outline-offset:\s*-2px/);
  });

  it('does not darken a disabled primary button on hover', () => {
    expect(rule('.btn-primary:hover')).toBeNull();
    expect(rule('.btn-primary:hover:not(:disabled)') ?? '').toMatch(/filter:\s*brightness/);
  });

  it('keeps the impersonation banner one line at the 36px the layout offsets by', () => {
    const r = rule('.impersonate-banner') ?? '';
    expect(r).toMatch(/height:\s*36px/);
    expect(r).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule('.impersonate-banner-text') ?? '').toMatch(/text-overflow:\s*ellipsis/);
  });

  it('keeps nested sidebar icons at their former 0.875rem', () => {
    expect(rule('.sidebar .nav-link.nav-link-nested i') ?? '').toMatch(/font-size:\s*var\(--text-md\)/);
  });

  it('tints the accent stat icon with the hospital colour', () => {
    expect(rule('.stat-icon-accent') ?? '').toContain('var(--cds-interactive)');
  });

  it('takes the language picker colours from a class, not inline hex', () => {
    expect(rule('.header-locale') ?? '').toMatch(/color:/);
  });
});


describe('page header on phones', () => {
  it('stacks the title over its actions, and the actions wrap', () => {
    const mobile = mobileCss();
    expect(mobile).toMatch(/\.page-header\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(rule('.page-header-actions') ?? '').toMatch(/flex-wrap:\s*wrap/);
  });
});
