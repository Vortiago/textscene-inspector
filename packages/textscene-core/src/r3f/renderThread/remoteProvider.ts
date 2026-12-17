import type { ResourceProvider } from '../../resources/ResourceProvider.js';
import type { DirectoryEntry } from '../../resources/projectListing.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

/** Which optional reads the page's provider has: a worker's provider has the same ones. */
export interface ProviderReach {
  canStamp: boolean;
  canListFiles: boolean;
  canListDirectory: boolean;
  canWatch: boolean;
  /** The worker resolves a declared path itself, with the resolver it started with. */
  resolvesDeclaredPaths: boolean;
}

export interface RemoteProviderProtocol {
  page: {
    events: { fileChanged: string };
    serves: {
      loadResource: ResourceProvider['loadResource'];
      stamp(path: string): Promise<string | null> | null;
      listFiles(extension: string): Promise<readonly string[] | null> | null;
      listDirectory(folder: string): Promise<readonly DirectoryEntry[] | null> | null;
    };
  };
  worker: { events: Record<never, never>; serves: Record<never, never> };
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

/** Answers the worker's reads, and sends it each file change. Returns the end of both. */
export function serveProvider(
  channel: PageChannel<RemoteProviderProtocol>,
  provider: ResourceProvider
): () => void {
  channel.serve('loadResource', (path: string, type?: string, maxBytes?: number) =>
    provider.loadResource(path, type, maxBytes)
  );
  channel.serve('stamp', (path: string) => provider.stamp?.(path) ?? null);
  channel.serve('listFiles', (extension: string) => provider.listFiles?.(extension) ?? null);
  channel.serve('listDirectory', (folder: string) => provider.listDirectory?.(folder) ?? null);
  return provider.watch?.((path) => channel.send('fileChanged', path)) ?? (() => {});
}

/** The page's provider as the worker reads it, and the stop of its file changes. */
export interface RemoteProvider {
  provider: ResourceProvider;
  /** The channel takes one listener for file changes, so the next scene's provider waits for this. */
  stop(): void;
}

/** The worker brings its own sync `resolveDeclaredPath`. */
export function remoteProvider(
  channel: WorkerChannel<RemoteProviderProtocol>,
  reach: ProviderReach,
  resolveDeclaredPath?: ResourceProvider['resolveDeclaredPath']
): RemoteProvider {
  if (reach.resolvesDeclaredPaths && !resolveDeclaredPath)
    throw new Error('expected the worker to resolve declared paths as the page does, got no resolver');
  const watchers = new Set<(path: string) => void>();
  const stop = channel.on('fileChanged', (path) => watchers.forEach((watcher) => watcher(path)));
  return { provider: providerOver(channel, reach, watchers, resolveDeclaredPath), stop };
}

function providerOver(
  channel: WorkerChannel<RemoteProviderProtocol>,
  reach: ProviderReach,
  watchers: Set<(path: string) => void>,
  resolveDeclaredPath: ResourceProvider['resolveDeclaredPath']
): ResourceProvider {
  return {
    ...(reach.resolvesDeclaredPaths && { resolveDeclaredPath }),
    loadResource: (path, type, maxBytes) => channel.request('loadResource', [path, type, maxBytes]),
    ...(reach.canStamp && { stamp: (path: string) => channel.request('stamp', [path]) }),
    ...(reach.canListFiles && {
      listFiles: (extension: string) => channel.request('listFiles', [extension]),
    }),
    ...(reach.canListDirectory && {
      listDirectory: (folder: string) => channel.request('listDirectory', [folder]),
    }),
    ...(reach.canWatch && {
      watch(listener: (path: string) => void) {
        watchers.add(listener);
        return () => watchers.delete(listener);
      },
    }),
  };
}
