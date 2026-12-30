import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const template = readFileSync(join(import.meta.dirname, 'sw.template.js'), 'utf8');

test('a new version removes older copies of the app and no other cache', async () => {
  const listeners: Record<
    string,
    (event: { waitUntil: (work: Promise<unknown>) => void }) => void
  > = {};
  const names = ['clinickel-app-old', 'clinickel-app-new', 'clinickel-records'];
  const deleted: string[] = [];
  const self = {
    addEventListener: (type: string, listener: (typeof listeners)[string]) => {
      listeners[type] = listener;
    },
    clients: { claim: () => Promise.resolve() },
  };
  const caches = {
    keys: () => Promise.resolve(names),
    delete: (name: string) => Promise.resolve(deleted.push(name)),
  };
  const source = template.replace('__VERSION__', 'new').replace('__FILES__', '[]');
  new Function('self', 'caches', source)(self, caches);

  let work: Promise<unknown> | undefined;
  listeners['activate']?.({ waitUntil: (promise) => (work = promise) });
  await work;

  expect(deleted).toEqual(['clinickel-app-old']);
});
