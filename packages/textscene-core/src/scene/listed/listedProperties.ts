import { descendsFromClass } from '../../godot/classdb/classBaseTypes.js';
import { INSTANCE_SHADER_PREFIX } from '../../godot/scene/instanceShaderParameters.js';
import { geometryInstanceProperty, LEGACY_3D_PREFIX } from '../../godot/scene/geometryInstanceProperty.js';
import type { ResourceReference, VariantValue } from '../../godot/variant/variantValue.js';
import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import type { StoredValue } from '../derived/derivedProperty.js';
import type { GetOutcome } from '../propertyAccess.js';
import { meshSurfaceOverrides } from './meshSurfaceOverrides.js';
import { skeletonBones } from './skeletonBones.js';
import { tileMapLayers } from './tileMapLayers.js';

/** The texts a node's file and its instances lay on it, in the order `_set` applies them. */
export type NodeTexts = Readonly<Record<string, string>>;

/** A resource's class and the texts its section holds. */
export interface LoadedResource {
  readonly type: string;
  readonly properties: NodeTexts;
  /** The resource an id in those texts names, in the tables of the resource's own file. */
  readonly resourceOf: (kind: 'ExtResource' | 'SubResource', id: string) => ResourceReference | null;
}

/** What a class's `_get` reads of its node. */
export interface ListedReads {
  readonly texts: NodeTexts;
  readonly stored: StoredValue;
  /** The value of one text of `texts`, whose resource ids the node's own file holds. */
  readonly valueOf: (text: string) => VariantValue;
  /** The path of each mesh a write of the host set, the last one last. */
  readonly writtenMeshes: readonly string[];
  /** How many surfaces the imported mesh of the node has, or null for a node with no imported mesh. */
  readonly importedSurfaceCount: number | null;
  readonly instanceShaderDefault?: (name: string) => Promise<VariantValue | undefined>;
  /** The resource a path names, a file or a sub-resource, loaded as `load` would. Null where none loads. */
  resource(path: string): Promise<LoadedResource | null>;
}

/** One class's `_get`. `unknown` for a name it does not route, `refused` where `_get` returns false. */
export type ListedGet = (property: string, reads: ListedReads) => GetOutcome | Promise<GetOutcome>;

/** Each ported `_get`, with the class whose descendants take it. */
const LISTED: readonly (readonly [baseClass: string, get: ListedGet])[] = [
  ['Skeleton3D', skeletonBones],
  ['TileMap', tileMapLayers],
  ['MeshInstance3D', meshSurfaceOverrides],
];

/**
 * A name can precede its material (canvas_item.cpp:604-633, visual_instance_3d.cpp:296-343).
 * @canonical Resolve a host's instance shader property for a node class
 */
export function instanceShaderProperty(className: string, property: string): string | undefined {
  const current = property.startsWith(INSTANCE_SHADER_PREFIX);
  if (!current && !property.startsWith(LEGACY_3D_PREFIX)) return undefined;
  if (current && descendsFromClass(className, 'CanvasItem')) return property;
  return descendsFromClass(className, 'GeometryInstance3D') ? geometryInstanceProperty(property) : undefined;
}

/** The `_get` of a property no ClassDB row names, such as a bone: `unknown` where none routes it. */
export async function listedGet(
  className: string,
  property: string,
  reads: ListedReads
): Promise<GetOutcome> {
  const instance = instanceShaderProperty(className, property);
  if (instance !== undefined) {
    const stored = reads.stored(instance);
    if (stored.type !== T.NIL) return { kind: 'value', value: stored };
    // Nil resets the parameter to its declared default (visual_instance_3d.cpp:397-400).
    const name = instance.slice(INSTANCE_SHADER_PREFIX.length);
    return { kind: 'value', value: (await reads.instanceShaderDefault?.(name)) ?? stored };
  }
  for (const [base, get] of LISTED) {
    if (!descendsFromClass(className, base)) continue;
    const outcome = await get(property, reads);
    if (outcome.kind !== 'unknown') return outcome;
  }
  return { kind: 'unknown' };
}
