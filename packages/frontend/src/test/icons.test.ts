/**
 * Every Bootstrap Icons class we reference must exist in the bundled font:
 * an unknown class renders nothing (the "Laboratoire" menu entry and the
 * "Examen" button were blank with bi-flask, which 1.11.2 does not ship).
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fontCss = fs.readFileSync(require.resolve('bootstrap-icons/font/bootstrap-icons.min.css'), 'utf8');
const known = new Set([...fontCss.matchAll(/\.bi-([a-z0-9-]+)::?before/g)].map((m) => m[1]));

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'test' ? [] : files(p);
    return /\.(tsx?|json)$/.test(e.name) ? [p] : [];
  });
}

const SOURCES = [
  ...files(path.resolve(__dirname, '..')),
  path.resolve(__dirname, '../../../backend/src/config/init.ts'), // seeded sidebar menu
];

describe('bootstrap icons', () => {
  it('the bundled font was parsed', () => { expect(known.size).toBeGreaterThan(1500); });

  it('every bi-* class used in the frontend and the menu seed exists', () => {
    const missing: string[] = [];
    for (const f of SOURCES) {
      // Comments and the init.ts statement that rewrites the old value are not uses.
      const text = fs.readFileSync(f, 'utf8').split('\n')
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !/WHERE icon\s*=/.test(l)).join('\n');
      for (const m of text.matchAll(/\bbi-([a-z0-9]+(?:-[a-z0-9]+)*)\b/g)) {
        if (!known.has(m[1])) missing.push(`${path.basename(f)}: bi-${m[1]}`);
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });
});
