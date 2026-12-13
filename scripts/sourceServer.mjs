import { createServer } from 'vite';
import { REPO_ROOT } from './repoRoot.mjs';

/**
 * `ssrLoadModule` loads a source file by its path under `root`. The caller closes it.
 *
 * @canonical Load TypeScript sources into a Node script
 */
export function sourceServer(root = REPO_ROOT) {
  return createServer({
    root,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    // The source condition reads a workspace package's TypeScript, so a job with no `dist/` loads it.
    ssr: { resolve: { conditions: ['@textscene/source', 'module', 'node', 'development|production'] } },
  });
}
