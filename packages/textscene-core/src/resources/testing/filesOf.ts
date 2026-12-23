import type { ResourceProvider } from '../ResourceProvider';

/** @canonical In tests, a host that answers only the files it holds, and lists none */
export function filesOf(files: Record<string, string | ArrayBuffer>): ResourceProvider {
  return { loadResource: async (path) => files[path] ?? null };
}
