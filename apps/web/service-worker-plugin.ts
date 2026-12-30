import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const PUBLIC_DIR = join(import.meta.dirname, 'public');
const TEMPLATE = join(import.meta.dirname, 'src', 'sw.template.js');

/** Writes sw.js with the list of this build's files, so the app and its fonts load offline. */
export function serviceWorker(): Plugin {
  return {
    name: 'clinickel-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).sort();
      const copied = readdirSync(PUBLIC_DIR).sort();
      const files = [
        '/',
        ...[...built, ...copied].filter((f) => f !== 'index.html').map((f) => `/${f}`),
      ];
      const template = readFileSync(TEMPLATE, 'utf8');

      // Asset names carry their own hash; the page and public files do not, so hash them here.
      const hash = createHash('sha256').update(template).update(files.join('\n'));
      const page = bundle['index.html'];
      if (page?.type === 'asset') hash.update(page.source);
      for (const file of copied) hash.update(readFileSync(join(PUBLIC_DIR, file)));

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__VERSION__', hash.digest('hex').slice(0, 16))
          .replace('__FILES__', JSON.stringify(files)),
      });
    },
  };
}
