import { serveStatic } from '@hono/node-server/serve-static';

/**
 * The staff app's built files. Names under /assets/ carry a hash of their content, so they never
 * change; everything else is checked again each time, so an update is noticed.
 */
export function webFiles(root: string) {
  return serveStatic({
    root,
    onFound: (_path, c) => {
      c.header(
        'cache-control',
        c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });
}
