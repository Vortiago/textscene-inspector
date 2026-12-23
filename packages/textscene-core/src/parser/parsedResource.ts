/**
 * Parses a whole resource file into its property bag. A `.tres` is a `.tscn` without `[node]`
 * sections, with a `[gd_resource]` header and one `[resource]` body. Rides TscnParserCore. Values
 * stay raw strings for consumers such as the TileSet resolver to decode.
 */

import { stringLiteral } from '../godot/string/string.js';
import { observeOverrideWrites } from './overridePropertyWrites.js';
import { TscnParserCore } from './TscnParserCore.js';
import type { HeadingStop } from './headingOrder.js';
import type { FileValue, TscnExternalResource, TscnInternalResource } from './types.js';
import { UnparsedTextError } from './unparsedTextError';

export interface ParsedResource {
  /** The [gd_resource type="…"] header type. */
  resourceType: string;
  /** The [resource] section's properties, raw value strings. */
  properties: Record<string, string>;
  readonly extResources: readonly TscnExternalResource[];
  readonly subResources: readonly TscnInternalResource[];
  /** Each value the text loader parses, in file order. Absent in a file that has no text sections. */
  readonly fileValues?: readonly FileValue[];
  readonly headingStop?: HeadingStop;
}

/** Throws when the content gives no [gd_resource] header type. */
export function parseTresFile(content: string): ParsedResource {
  const { scene } = new TscnParserCore().parse(
    content,
    () => null,
    observeOverrideWrites(() => false)
  );
  const { resourceType } = scene;

  if (!resourceType) {
    const cause = headerRefusal(scene.headingStop) ?? 'missing [gd_resource] header type';
    throw new UnparsedTextError(`Invalid .tres file: ${cause}`);
  }

  return {
    resourceType,
    properties: scene.mainResource?.data ?? {},
    extResources: scene.externalResources,
    subResources: scene.internalResources,
    ...(scene.fileValues ? { fileValues: scene.fileValues } : {}),
    ...(scene.headingStop ? { headingStop: scene.headingStop } : {}),
  };
}

function headerRefusal(stop: HeadingStop | undefined): string | null {
  const isRefusedHeader = stop !== undefined && 'readBy' in stop && stop.readBy === 'header';
  // Godot names no error for a file that ends before its header.
  return isRefusedHeader && stop.error !== '' ? `${stop.error} at line ${stop.line}` : null;
}

/** A shader file or include as the resource Godot loads from it, its text the code. */
export function parseShaderFile(
  content: string,
  resourceType: 'Shader' | 'ShaderInclude' = 'Shader'
): ParsedResource {
  return {
    resourceType,
    properties: { code: stringLiteral(content) },
    extResources: [],
    subResources: [],
  };
}
