import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { DEV_SITE_EDITION, PUBLIC_SITE_EDITION, isPublicSiteBuild } from './scripts/siteEdition.mjs';
import { chunkGraph } from './scripts/chunkGraph.mjs';
import { fixtureMirror } from './scripts/fixtureMirror.mjs';
import { textureWorkerSource } from '../../packages/textscene-core/src/workers/bundler/vitePlugin.mjs';
import { WORKSPACE_RENDERER_ALIAS } from '../../scripts/workspaceRenderer.mjs';
import { renderWorkerEntry } from './scripts/renderWorkerEntry.mjs';

const isPublicSite = isPublicSiteBuild();
const renderWorker = renderWorkerEntry(fileURLToPath(new URL('./src/renderWorkerEntry.ts', import.meta.url)));

export default defineConfig({
  // The job worker as a blob URL script (ADR-0042), and the chunk graph `check:bundle-size:web` reads.
  plugins: [
    react(),
    fixtureMirror(),
    textureWorkerSource(),
    renderWorker.plugin,
    chunkGraph(isPublicSite ? PUBLIC_SITE_EDITION : DEV_SITE_EDITION),
  ],
  resolve: { alias: WORKSPACE_RENDERER_ALIAS },
  // The render worker reads the job worker's source too.
  worker: { format: 'es', plugins: () => [textureWorkerSource()] },
  // Relative asset URLs: GitHub Pages serves the public edition under /<repo>/, not at
  // the root. The dev edition keeps `/`, as its `/fixtures/` fetches are root-absolute too.
  base: isPublicSite ? './' : '/',
  // public/ holds only dev content (the fixtures mirror and the parity gallery), so the
  // public edition copies none of it, whatever an earlier dev build left there.
  publicDir: isPublicSite ? false : 'public',
  server: {
    // All interfaces, so other hosts on the LAN or tailnet reach the dev server.
    host: '0.0.0.0',
    port: 3000,
    open: true,
    // Tailscale MagicDNS hosts: Vite 6 blocks unknown Host headers by default.
    allowedHosts: ['.ts.net'],
    // As `public/_headers` sends it, so Record run on the dev server samples functions too.
    headers: { 'Document-Policy': 'js-profiling' },
  },
  build: {
    outDir: 'dist',
    modulePreload: { resolveDependencies: renderWorker.resolveDependencies },
    // One linked stylesheet: a lazy chunk's own loads through the preload helper, which needs `document`.
    cssCodeSplit: false,
    // The public edition ships no source maps: only a debugger reads them, and they
    // more than double the size of dist/.
    sourcemap: !isPublicSite,
    rollupOptions: {
      output: {
        // The function form classifies only modules in the graph. The object form treats ids as
        // entry points, which fails under pnpm's strict layout and can pull in unused modules.
        manualChunks(id: string): string | undefined {
          // Group just the three.js build. Addons would load on first paint and splitting React breaks boot.
          if (id.includes('/node_modules/') && id.includes('/three/build/')) {
            return 'three';
          }
          // Keep the small data modules read on every opening together.
          if (id.endsWith('/packages/textscene-core/dist/resources/reading/snapshot.js')) {
            return 'resource-snapshot';
          }
          return undefined;
        },
      },
    },
  },
});
