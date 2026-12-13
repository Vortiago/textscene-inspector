import type { ParsedResource } from '../../parser/parsedResource.js';
import type { ResourceLoader } from '../ResourceLoader.js';
import type { LoadedFile } from '../scopedResource.js';
import type { ResourceSnapshot } from './read.js';
import { snapshotOver } from './snapshot.js';

/** A host getter has no React commit to request the files its snapshot still needs. */
export async function settledRead<T>(
  loader: ResourceLoader,
  read: (snapshot: ResourceSnapshot, loadedFile: LoadedFile) => Promise<T>
): Promise<T> {
  const replies = new Map<string, ParsedResource | null>();
  const pending = new Set<string>();
  const files = {
    getCached(path: string) {
      const answer = replies.get(path);
      if (answer !== undefined) return answer;
      const cached = loader.getCached<ParsedResource>('resource', path);
      if (cached === undefined) pending.add(path);
      return cached;
    },
  };
  for (;;) {
    const result = await read(snapshotOver(files), files.getCached);
    if (pending.size === 0) return result;
    await Promise.all(
      [...pending].map(async (path) => {
        replies.set(path, await loader.parsedResource(path));
      })
    );
    pending.clear();
  }
}
