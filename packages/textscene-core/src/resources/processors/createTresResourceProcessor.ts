import type { FileData, FileEventBus } from '../FileEventBus';
import type { ResourceEventBus } from '../ResourceEventBus';
import { createResourceProcessor, type ResourceProcessor } from '../createResourceProcessor';
import { shaderFileClass } from '../../godot/project/resourceFormats';
import { parseShaderFile, parseTresFile, type ParsedResource } from '../../parser/parsedResource';
import { parseBinaryResource } from '../formats/binaryresource/parse';
import { resolveDeclarations } from '../SubResourceResolver';
import { fileExtension } from '../fileExtension';
import { resourceSliceRegistry } from '../sliceRegistration';

function parseResourceData(path: string, data: FileData): ParsedResource | Promise<ParsedResource> {
  if (typeof data === 'string') {
    const shader = shaderFileClass(fileExtension(path));
    return shader ? parseShaderFile(data, shader) : parseTresFile(data);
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
