import { nativeResourceClass } from '../godot/project/nativeResourceClass.js';
import { fileExtension } from '../resources/fileExtension.js';
import { GODOT_TEXT_RESOURCE_FILE_EXTENSION, importSidecarPath } from '../godot/project/resourceFormats.js';
import { parseImportFile } from '../parser/importParser.js';
import { parseTresFile } from '../parser/parsedResource.js';
import type { ResourceProvider } from '../resources/ResourceProvider.js';

async function textOf(provider: ResourceProvider, path: string): Promise<string | null> {
  const content = await provider.loadResource(path);
  return typeof content === 'string' ? content : null;
}

/** The `[gd_resource type=]` of a `.tres` file (`resource_format_text.cpp:1511-1530`). */
async function textResourceType(provider: ResourceProvider, path: string): Promise<string | null> {
  const text = await textOf(provider, path);
  if (text === null) return null;
  try {
    return parseTresFile(text).resourceType;
  } catch {
    // A text with no header loads as no resource, so its class is unknown.
    return null;
  }
}

/** The `[remap] type=` of an imported file's sidecar (`resource_importer.cpp:384-393`). */
async function importedResourceType(provider: ResourceProvider, path: string): Promise<string | null> {
  const sidecar = await textOf(provider, importSidecarPath(path));
  return (sidecar !== null && parseImportFile(sidecar)?.resourceType) || null;
}

/** The class `load` gives, or null for a missing file and for a binary `.res` or `.scn`, unread here. */
export async function loadedResourceType(provider: ResourceProvider, path: string): Promise<string | null> {
  const extension = fileExtension(path);
  if (extension === '.tscn') return 'PackedScene';
  if (extension === GODOT_TEXT_RESOURCE_FILE_EXTENSION) return textResourceType(provider, path);
  return (await importedResourceType(provider, path)) ?? nativeResourceClass(extension) ?? null;
}
