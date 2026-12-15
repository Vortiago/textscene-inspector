import type { ResourceProvider } from '../../resources/ResourceProvider.js';
import type { PortChannel } from './portChannel.js';

/** Which optional reads the page's provider has: a worker's provider has the same ones. */
export interface ProviderReach {
  canStamp: boolean;
  canListFiles: boolean;
  canListDirectory: boolean;
  canWatch: boolean;
  /** The worker resolves a declared path itself, with the resolver it started with. */
  resolvesDeclaredPaths: boolean;
}

export function providerReach(provider: ResourceProvider): ProviderReach {
  return {
    canStamp: provider.stamp !== undefined,
    canListFiles: provider.listFiles !== undefined,
    canListDirectory: provider.listDirectory !== undefined,
    canWatch: provider.watch !== undefined,
    resolvesDeclaredPaths: provider.resolveDeclaredPath !== undefined,
  };
}

/** Answers the worker's reads, and hands `onChange` each file change first. Returns the end of both. */
export function serveProvider(
  channel: PortChannel,
  provider: ResourceProvider,
  onChange: () => void = () => {}
): () => void {
  channel.serve('loadResource', (path: string, type?: string, maxBytes?: number) =>
    provider.loadResource(path, type, maxBytes)
  );
  channel.serve('stamp', (path: string) => provider.stamp?.(path) ?? null);
  channel.serve('listFiles', (extension: string) => provider.listFiles?.(extension) ?? null);
  channel.serve('listDirectory', (folder: string) => provider.listDirectory?.(folder) ?? null);
  return (
    provider.watch?.((path) => {
      onChange();
      channel.send('fileChanged', path);
    }) ?? (() => {})
  );
}

/** The worker brings its own sync `resolveDeclaredPath`. `onChanged` hears a change after the watchers. */
export function remoteProvider(
  channel: PortChannel,
  reach: ProviderReach,
  resolveDeclaredPath?: ResourceProvider['resolveDeclaredPath'],
  onChanged: () => void = () => {}
): ResourceProvider {
  const watchers = new Set<(path: string) => void>();
  channel.on('fileChanged', (path: string) => {
    watchers.forEach((watcher) => watcher(path));
    onChanged();
  });
  if (reach.resolvesDeclaredPaths && !resolveDeclaredPath)
    throw new Error('expected the worker to resolve declared paths as the page does, got no resolver');
  return {
    ...(reach.resolvesDeclaredPaths && { resolveDeclaredPath }),
    loadResource: (path, type, maxBytes) => channel.request('loadResource', [path, type, maxBytes]),
    ...(reach.canStamp && { stamp: (path: string) => channel.request<string | null>('stamp', [path]) }),
    ...(reach.canListFiles && {
      listFiles: (extension: string) => channel.request<readonly string[] | null>('listFiles', [extension]),
    }),
    ...(reach.canListDirectory && {
      listDirectory: (folder: string) =>
        channel.request<Awaited<ReturnType<NonNullable<ResourceProvider['listDirectory']>>>>(
          'listDirectory',
          [folder]
        ),
    }),
    ...(reach.canWatch && {
      watch(listener: (path: string) => void) {
        watchers.add(listener);
        return () => watchers.delete(listener);
      },
    }),
  };
}
