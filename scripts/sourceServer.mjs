import { createServer } from 'vite';
import { REPO_ROOT } from './repoRoot.mjs';

/**
 * `ssrLoadModule` loads a source file by its path under `root`. The caller closes it.
 *
 * @canonical Load TypeScript sources into a Node script
 */
export async function sourceServer(root = REPO_ROOT) {
  const callerMode = process.env.NODE_ENV;
  const server = await createServer({
    root,
    appType: 'custom',
    logLevel: 'error',
    // This server reads one checkout for one script. Watching the whole checkout distorts CPU samples.
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    // The source condition reads a workspace package's TypeScript, so a job with no `dist/` loads it.
    ssr: { resolve: { conditions: ['@textscene/source', 'module', 'node', 'development|production'] } },
  });
  // Vite writes `development` for the whole process, and a build started after it bundles that React.
  if (callerMode === undefined) delete process.env.NODE_ENV;
  return server;
}
