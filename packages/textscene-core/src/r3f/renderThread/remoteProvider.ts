/**
 * A render worker reads the scene's files through the page's provider: the page serves its
 * provider on the channel, and the worker's scene reads through `remoteProvider`.
 */

import type { ResourceProvider } from '../../resources/ResourceProvider.js';
import type { PortChannel } from './portChannel.js';

/** Which optional reads the page's provider has: a worker's provider has the same ones. */
export interface ProviderReach {
  canStamp: boolean;
  canListFiles: boolean;
  canListDirectory: boolean;
  canWatch: boolean;
}

export function providerReach(provider: ResourceProvider): ProviderReach {
  return {
    canStamp: provider.stamp !== undefined,
    canListFiles: provider.listFiles !== undefined,
    canListDirectory: provider.listDirectory !== undefined,
    canWatch: provider.watch !== undefined,
  };
}

/** Answers the worker's reads from `provider`. Returns the end, which stops watching the host's files. */
export function serveProvider(channel: PortChannel, provider: ResourceProvider): () => void {
  channel.serve('loadResource', (path: string, type?: string, maxBytes?: number) =>
    provider.loadResource(path, type, maxBytes)
  );
  channel.serve('stamp', (path: string) => provider.stamp?.(path) ?? null);
  channel.serve('listFiles', (extension: string) => provider.listFiles?.(extension) ?? null);
  channel.serve('listDirectory', (folder: string) => provider.listDirectory?.(folder) ?? null);
  return provider.watch?.((path) => channel.send('fileChanged', path)) ?? (() => {});
}

/** The page's provider as the worker reads it. `resolveDeclaredPath` is synchronous, so the worker brings its own. */
export function remoteProvider(
  channel: PortChannel,
  reach: ProviderReach,
  resolveDeclaredPath?: ResourceProvider['resolveDeclaredPath']
): ResourceProvider {
  const watchers = new Set<(path: string) => void>();
  channel.on('fileChanged', (path: string) => watchers.forEach((watcher) => watcher(path)));
  return {
    ...(resolveDeclaredPath && { resolveDeclaredPath }),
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
