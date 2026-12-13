import type { CacheSource } from '../../r3f/cacheSources.js';
import { PARSED_RESOURCES, type FileKind } from '../fileKinds.js';
import type { ResourceLoader } from '../ResourceLoader.js';
import type { LoadedFile } from '../scopedResource.js';
import type { ResourceSnapshot } from './read.js';
import { snapshotOver } from './snapshot.js';

/** Each file kind the getter uses has its own processor, even when two kinds read the same path. */
export type ReadCache = <T extends object>(kind: FileKind<T>) => CacheSource<T>;

/** A host getter has no React commit to request the files its snapshot still needs. */
export async function settledRead<T>(
  loader: ResourceLoader,
  read: (snapshot: ResourceSnapshot, loadedFile: LoadedFile, cache: ReadCache) => Promise<T>
): Promise<T> {
  const caches = new Map<FileKind<object>, CacheSource<object>>();
  const pending: (() => Promise<void>)[] = [];
  function cache<U extends object>(kind: FileKind<U>): CacheSource<U> {
    const held = caches.get(kind);
    if (held) return held as CacheSource<U>;
    const replies = new Map<string, U | null | undefined>();
    const processor = kind.cacheOf(loader);
    const source = {
      getCached(path: string) {
        if (replies.has(path)) return replies.get(path);
        const cached = processor.getCached(path);
        replies.set(path, cached);
        if (cached === undefined)
          pending.push(async () => {
            replies.set(path, await loader.settledFile(kind, path));
          });
        return cached;
      },
    };
    caches.set(kind, source);
    return source;
  }
  const files = cache(PARSED_RESOURCES);
  for (;;) {
    const result = await read(snapshotOver(files), files.getCached, cache);
    if (!pending.length) return result;
    await Promise.all(pending.map((request) => request()));
    pending.length = 0;
  }
}
