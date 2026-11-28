/**
 * The generic resource processor: a `.tres` or `.gdshader` file's text, or a binary resource's
 * bytes, through the FileEventBus into a `ParsedResource` (header type, ext/sub resources, raw
 * `[resource]` body) on the 'resource' bus slot. It is the one parse of a file: every slice that
 * decodes Godot text reads this slot's cache. A slice that claims an extension
 * with `parseBytes` reads its own bytes.
 */

import type { FileData, FileEventBus } from '../FileEventBus';
import type { ResourceEventBus } from '../ResourceEventBus';
import { createResourceProcessor, type ResourceProcessor } from '../createResourceProcessor';
import { GODOT_SHADER_EXTENSION } from '../../godot/project/resourceFormats';
import { parseShaderFile, parseTresFile, type ParsedResource } from '../../parser/parsedResource';
import { parseBinaryResource } from '../formats/binaryresource/parse';
import { resolveDeclarations } from '../SubResourceResolver';
import { fileExtension } from '../fileExtension';
import { resourceSliceRegistry } from '../sliceRegistration';

function parseResourceData(path: string, data: FileData): ParsedResource | Promise<ParsedResource> {
  if (typeof data === 'string') {
    return fileExtension(path) === GODOT_SHADER_EXTENSION ? parseShaderFile(data) : parseTresFile(data);
  }
  const parse = resourceSliceRegistry.byPath(path)?.parseBytes ?? parseBinaryResource;
  return parse(data);
}

export function createTresResourceProcessor(
  fileEventBus: FileEventBus | undefined,
  eventBus: ResourceEventBus
): ResourceProcessor<ParsedResource> {
  return createResourceProcessor({
    fileEventBus,
    eventBus,
    resourceType: 'resource',
    // Every arrival, not `.tres` alone: a request this declines stays in flight, and a
    // peer waiting on it waits out its timeout. The parse fails other text at once.
    process: async (path, data) => {
      const parsed = await parseResourceData(path, data);
      const provider = fileEventBus?.getProvider();
      return !provider?.resolveDeclaredPath
        ? parsed
        : { ...parsed, extResources: resolveDeclarations(parsed.extResources, path, provider) };
    },
  });
}
