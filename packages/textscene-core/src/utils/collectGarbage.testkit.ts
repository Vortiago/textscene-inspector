import { Session } from 'node:inspector/promises';
import { setImmediate } from 'node:timers/promises';

/** Collects weakly held objects after the creating JavaScript job ends. */
export async function collectGarbage() {
  const inspector = new Session();
  inspector.connect();
  try {
    await setImmediate();
    await inspector.post('HeapProfiler.collectGarbage');
  } finally {
    inspector.disconnect();
  }
}
