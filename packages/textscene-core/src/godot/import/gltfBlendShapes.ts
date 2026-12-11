import { jsonValueAsVariant } from '../variant/jsonVariant.js';
import { stringify } from '../variant/variantStringify.js';
import { STRING_LITERAL_SOURCE } from '../string/string.js';
import { gltfJsonText, gltfObjects, isGltfJsonObject, targetCount, type GltfJsonObject } from './gltf.js';

export type BlendShapeIndices = Readonly<Record<string, number>>;

// JSON::_parse_value starts at zero, and meshes[i].extras.targetNames[j] is five steps below it.
const TARGET_NAME_JSON_DEPTH = 5;

const ORDERED_KEY_PREFIX = '$';
const JSON_STRING_WITH_COLON = new RegExp(`${STRING_LITERAL_SOURCE}([\\t\\n\\r ]*:)?`, 'g');

/** Builds the name tables once per source mesh, in the order its primitives refer to. */
export function gltfBlendShapeTables(
  meshes: unknown,
  source: ArrayBuffer
): ReadonlyMap<number, BlendShapeIndices> {
  const tables = new Map<number, BlendShapeIndices>();
  let orderedMeshes: GltfJsonObject[] | undefined;
  const readOrderedNames = (index: number) => {
    orderedMeshes ??= readOrderedMeshes(source);
    return targetNamesOf(orderedMeshes[index], ORDERED_KEY_PREFIX);
  };
  gltfObjects(meshes).forEach((mesh, index) => {
    const table = gltfBlendShapeIndices(mesh, index, readOrderedNames);
    if (table) tables.set(index, table);
  });
  return tables;
}

function readOrderedMeshes(source: ArrayBuffer): GltfJsonObject[] {
  const text = gltfJsonText(source);
  if (text === null) return [];
  // Prefix every JSON key so JavaScript cannot sort integer keys or collide with an original key.
  const withOrderedKeys = text.replace(JSON_STRING_WITH_COLON, (token, colon: string | undefined) =>
    colon ? `"${ORDERED_KEY_PREFIX}${token.slice(1)}` : token
  );
  const doc: unknown = JSON.parse(withOrderedKeys);
  return isGltfJsonObject(doc) ? gltfObjects(doc[`${ORDERED_KEY_PREFIX}meshes`]) : [];
}

function readOrderedEntries(dictionary: object): [string, unknown][] {
  return Object.entries(dictionary).map(([key, value]) => [key.slice(ORDERED_KEY_PREFIX.length), value]);
}

function targetNamesOf(mesh: GltfJsonObject | undefined, prefix = ''): readonly unknown[] | undefined {
  const extras = mesh?.[`${prefix}extras`];
  const names = isGltfJsonObject(extras) ? extras[`${prefix}targetNames`] : undefined;
  return Array.isArray(names) ? names : undefined;
}

// gltf_document.cpp:1784-1799, importer_mesh.cpp:41-47 and mesh.cpp:1859-1872.
function gltfBlendShapeIndices(
  mesh: GltfJsonObject,
  meshIndex: number,
  readOrderedNames: (index: number) => readonly unknown[] | undefined
): BlendShapeIndices | undefined {
  const primitives = mesh['primitives'];
  const first = Array.isArray(primitives) ? primitives[0] : undefined;
  const count = isGltfJsonObject(first) ? targetCount(first) : 0;
  if (count === 0) return undefined;

  const targetNames = targetNamesOf(mesh);
  const indices: Record<string, number> = Object.create(null);
  for (let index = 0; index < count; index++) {
    const value = targetNames?.[index];
    const ordered =
      value !== null && typeof value === 'object' ? readOrderedNames(meshIndex)?.[index] : undefined;
    const name = targetName(value, ordered);
    const base = name ? name.replaceAll(':', '_') : `morph_${index}`;
    let candidate = base;
    for (let suffix = 2; Object.hasOwn(indices, candidate); suffix++) candidate = `${base} ${suffix}`;
    indices[candidate] = index;
  }
  return indices;
}

function targetName(value: unknown, ordered: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (ordered === undefined) return stringify(jsonValueAsVariant(value, TARGET_NAME_JSON_DEPTH));
  return stringify(jsonValueAsVariant(ordered, TARGET_NAME_JSON_DEPTH, readOrderedEntries));
}
