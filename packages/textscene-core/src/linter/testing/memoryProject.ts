import type { ResourceProvider } from '../../resources/ResourceProvider.js';
import { filesOf } from '../../resources/testing/filesOf.js';

/** A `project.godot` that enables no editor plugin and declares no autoload. */
export const PLAIN_PROJECT_FILE = 'config_version=5\n';

/** {@link filesOf}, and a listing in any case, without which the plugin probe rules out no GDExtension. */
export function memoryProject(files: Record<string, string | ArrayBuffer>): ResourceProvider {
  return {
    ...filesOf(files),
    listFiles: async (extension) =>
      Object.keys(files).filter((path) => path.toLowerCase().endsWith(`.${extension.toLowerCase()}`)),
  };
}
