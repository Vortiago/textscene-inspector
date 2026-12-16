// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { COMPUTE_WORKER_MODULE, TEXTURE_WORKER_MODULE } from './buildWorkerSource.mjs';
import { workerSources } from './vitePlugin.mjs';

const RESOLVED_PREFIX = '\0';

/** The hooks this plugin sets, as plain functions: Vite's types also allow an object form. */
interface WorkerSourcesHooks {
  readonly name: string;
  configResolved(config: { command: 'build' | 'serve' }): void;
  resolveId(id: string): string | undefined;
  load(this: { addWatchFile(file: string): void }, id: string): Promise<string | undefined>;
}

const pluginOf = () => workerSources() as unknown as WorkerSourcesHooks;

/** The plugin after Vite resolves its config for `command`. */
function configuredPlugin(command: 'build' | 'serve') {
  const plugin = pluginOf();
  plugin.configResolved({ command });
  return plugin;
}

/** Loads `id` as Vite does, with a `this` that records each watched file. */
async function loaded(plugin: WorkerSourcesHooks, id: string) {
  const watched: string[] = [];
  const result = await plugin.load.call({ addWatchFile: (file) => watched.push(file) }, id);
  return { result, watched };
}

/** The script text a worker module exports. */
const scriptOf = (moduleText: string | undefined): string =>
  JSON.parse(moduleText!.slice('export default '.length, -1));

describe('workerSources', () => {
  it('names itself for Vite', () => {
    expect(workerSources().name).toBe('worker-sources');
  });

  it.each([TEXTURE_WORKER_MODULE, COMPUTE_WORKER_MODULE])('resolves %s to a virtual module', (id) => {
    expect(pluginOf().resolveId(id)).toBe(`${RESOLVED_PREFIX}${id}`);
  });

  it.each(['./other.js', 'virtual:unknown-worker-source', 'toString'])('leaves %s to other plugins', (id) => {
    expect(pluginOf().resolveId(id)).toBeUndefined();
  });

  it('loads nothing for a module it did not resolve', async () => {
    const plugin = pluginOf();
    expect((await loaded(plugin, TEXTURE_WORKER_MODULE)).result).toBeUndefined();
    expect((await loaded(plugin, `${RESOLVED_PREFIX}virtual:unknown-worker-source`)).result).toBeUndefined();
  });

  it('loads a worker as a module that exports its script, and watches the files it bundles', async () => {
    const { result, watched } = await loaded(
      configuredPlugin('serve'),
      `${RESOLVED_PREFIX}${TEXTURE_WORKER_MODULE}`
    );
    expect(result).toMatch(/^export default ".*";$/s);
    expect(scriptOf(result)).not.toBe('');
    expect(watched.some((file) => file.endsWith('workerScript.ts'))).toBe(true);
  });

  it('minifies the script in a build and not in the dev server', async () => {
    const id = `${RESOLVED_PREFIX}${TEXTURE_WORKER_MODULE}`;
    const built = scriptOf((await loaded(configuredPlugin('build'), id)).result);
    const served = scriptOf((await loaded(configuredPlugin('serve'), id)).result);
    expect(built.length).toBeLessThan(served.length);
  });
});
