import { Session } from 'node:inspector/promises';
import { setImmediate } from 'node:timers/promises';

/** One collection can miss an object no path retains, a snapshot showed. A real leak survives each round. */
const MAX_ROUNDS = 4;

/** Collects weakly held objects after the creating JavaScript job ends, until each of `refs` clears. */
export async function collectGarbage(refs: readonly WeakRef<object>[] = []) {
  const inspector = new Session();
  inspector.connect();
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      await setImmediate();
      await inspector.post('HeapProfiler.collectGarbage');
      if (refs.every((ref) => ref.deref() === undefined)) return;
    }
  } finally {
    inspector.disconnect();
  }
}
