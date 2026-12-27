import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../src/engine');
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));

describe('engine isolation', () => {
  it.each(files)('%s stays pure', (file) => {
    const source = readFileSync(join(root, file), 'utf8');
    // Only relative imports that stay inside src/engine are allowed.
    const depth = file.split(/[\\/]/).length - 1;
    for (const [, spec] of source.matchAll(/from\s+'([^']+)'/g)) {
      expect(spec).toMatch(/^\./);
      expect(spec!.split('/').filter((s) => s === '..').length).toBeLessThanOrEqual(depth);
    }
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/Math\.random|Date\.now|new Date\(\)|\b(window|document|localStorage|indexedDB|HTMLCanvasElement)\b/);
  });
});
