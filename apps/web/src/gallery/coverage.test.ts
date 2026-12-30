import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');

test('the gallery shows every component the ui package exports', () => {
  const entry = read('../../../../packages/ui/src/index.ts');
  // Components are the PascalCase values; types are marked `type`, icons come by `export *`.
  const components = [...entry.matchAll(/export \{([^}]*)\} from '\.\/components\//g)]
    .flatMap(([, names = '']) => names.split(','))
    .map((name) => name.trim())
    .filter((name) => /^[A-Z][a-z]/.test(name));
  expect(components.length).toBeGreaterThan(15);

  const gallery = readdirSync(import.meta.dirname)
    .filter((file) => file.endsWith('.tsx'))
    .map(read)
    .join('\n');
  // The toast provider wraps the whole app, so the gallery only uses it.
  const shown = (name: string) => gallery.includes(`<${name}`) || name === 'ToastProvider';
  expect(components.filter((name) => !shown(name))).toEqual([]);
});
