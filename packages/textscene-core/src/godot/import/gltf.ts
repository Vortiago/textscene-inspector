/**
 * What Godot 4.6.3's glTF importer reads (`modules/gltf`). It skips an optional extension
 * outside this set and refuses a whole file that requires one (`gltf_document.cpp:7197-7202`).
 */

/**
 * `get_supported_gltf_extensions_hashset` (`gltf_document.cpp:6787-6806`): the eight that
 * `GLTFDocument` reads itself, then those of the extension classes `register_types.cpp:133-136`
 * registers. No other module registers one, and `ConvertImporterMesh` (`:139`) supports none.
 */
export const GODOT_GLTF_EXTENSIONS: ReadonlySet<string> = new Set([
  'GODOT_single_root',
  'KHR_animation_pointer',
  'KHR_lights_punctual',
  'KHR_materials_emissive_strength',
  'KHR_materials_pbrSpecularGlossiness',
  'KHR_materials_unlit',
  'KHR_node_visibility',
  'KHR_texture_transform',
  // `gltf_document_extension_physics.cpp:80-82`.
  'OMI_collider',
  'OMI_physics_body',
  'OMI_physics_shape',
  // `gltf_document_extension_texture_ktx.cpp:43`.
  'KHR_texture_basisu',
  // `gltf_document_extension_texture_webp.cpp:43`.
  'EXT_texture_webp',
]);

/** A JSON object of a parsed glTF document, as against an array, a primitive or null. */
export type GltfJsonObject = Record<string, unknown>;

export function isGltfJsonObject(value: unknown): value is GltfJsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `LINES`, the mode Godot also reads a `LINE_LOOP` as (`gltf_document.cpp:1458`). */
export const GLTF_MODE_LINES = 1;

/** `LINE_LOOP`, whose vertices Godot reads as a line list. */
export const GLTF_MODE_LINE_LOOP = 2;

/** `FLOAT`, the component type of a glTF accessor of 32-bit floats. */
export const GLTF_COMPONENT_FLOAT = 5126;

/** `TRIANGLES`, the mode a glTF primitive without one has. */
export const GLTF_MODE_TRIANGLES = 4;

/**
 * `TRIANGLE_FAN`, whose indices Godot reads as a triangle list (`gltf_document.cpp:1462`): it
 * swaps each group of three (`:1486-1494`), or numbers the vertices so without indices (`:1700-1714`).
 */
export const GLTF_MODE_TRIANGLE_FAN = 6;

/** A glTF triangle's corners in Godot's clockwise front face (`gltf_document.cpp:1488-1493`, `:1700`). */
export const GODOT_TRIANGLE_CORNER_ORDER = [0, 2, 1] as const;

/**
 * The primitives of a glTF mesh, by index, that Godot's importer keeps as surfaces. The first
 * primitive's targets alone add blend shapes (`gltf_document.cpp:1784-1799`), and
 * `ImporterMesh::add_surface` refuses a surface with another target count (`importer_mesh.cpp:68`).
 */
export function godotSurfacePrimitives(primitives: readonly GltfJsonObject[]): number[] {
  const blendShapes = targetCount(primitives[0]);
  return primitives.flatMap((primitive, index) => (targetCount(primitive) === blendShapes ? [index] : []));
}

/** The morph targets of `primitive`: none for a missing or non-array `targets`. */
export function targetCount(primitive: GltfJsonObject | undefined): number {
  const targets = primitive?.['targets'];
  return Array.isArray(targets) ? targets.length : 0;
}

/** A primitive Godot reads as a triangle list as stored: a fan becomes one only after its indices swap. */
export function isTriangleList(primitive: GltfJsonObject | undefined): boolean {
  return (primitive?.['mode'] ?? GLTF_MODE_TRIANGLES) === GLTF_MODE_TRIANGLES;
}

/** The entries of a glTF array property: an entry that is not an object reads as empty, and a non-array as none. */
export function gltfObjects(value: unknown): GltfJsonObject[] {
  return Array.isArray(value) ? value.map((entry) => (isGltfJsonObject(entry) ? entry : {})) : [];
}

/** @canonical One entry of a glTF array property, read as `gltfObjects` reads it, or undefined past its end */
export function gltfObjectAt(value: unknown, index: number): GltfJsonObject | undefined {
  if (!Array.isArray(value) || !(index in value)) return undefined;
  const entry: unknown = value[index];
  return isGltfJsonObject(entry) ? entry : {};
}

/**
 * Whether a parsed glTF document uses `GODOT_single_root`. Its glTF node 0 is then the scene root,
 * and the importer generates no other root (`gltf_document.cpp:6873-6883`).
 */
export function usesGodotSingleRoot(json: unknown): boolean {
  if (!isGltfJsonObject(json)) return false;
  const used = json['extensionsUsed'];
  return Array.isArray(used) && used.includes('GODOT_single_root');
}

/** The `extensionsRequired` entries Godot cannot import. Any entry refuses the whole file. */
export function unsupportedRequiredGltfExtensions(required: readonly string[]): string[] {
  return required.filter((name) => !GODOT_GLTF_EXTENSIONS.has(name));
}

/**
 * The `extensionsRequired` entries of a parsed glTF document. `_parse_gltf_extensions` converts the
 * array to `Vector<String>` (`gltf_document.cpp:7192-7195`), which stringifies each entry
 * (`variant.cpp:2082-2091`). So a non-string entry becomes a name no importer supports, and is kept.
 * Empty for a document that is not an object, or whose `extensionsRequired` is not an array.
 */
export function requiredGltfExtensions(json: unknown): string[] {
  if (!isGltfJsonObject(json)) return [];
  const required = json['extensionsRequired'];
  if (!Array.isArray(required)) return [];
  return required.map((name) => (typeof name === 'string' ? name : JSON.stringify(name)));
}

/** `glTF` read as a little-endian `uint32`, which `_parse` tests the first four bytes against (`gltf_document.cpp:6514-6515`). */
export const GLB_MAGIC = 0x46546c67;
/** `JSON` as a chunk type, which the first chunk of a GLB must carry (`gltf_document.cpp:283`). */
export const GLB_JSON_CHUNK = 0x4e4f534a;
/** `BIN\0` as a chunk type, which the second chunk of a GLB must carry (`gltf_document.cpp:306`). */
export const GLB_BIN_CHUNK = 0x004e4942;

/**
 * Byte offsets in a GLB: the 12-byte file header (magic, version, total length), then the first chunk's length, its
 * type and its data (`gltf_document.cpp:276-281`). Each field is a little-endian `uint32`.
 */
const GLB_MAGIC_OFFSET = 0;
const GLB_FIRST_CHUNK_LENGTH_OFFSET = 12;
const GLB_FIRST_CHUNK_TYPE_OFFSET = 16;
const GLB_FIRST_CHUNK_DATA_OFFSET = 20;
const UINT32_BYTES = 4;

/**
 * The JSON text of a GLB's first chunk, or null where `_parse_glb` refuses the file: a first chunk
 * that is not JSON (`gltf_document.cpp:283`), or one shorter than its declared length (`:287`).
 */
function glbJsonText(bytes: Uint8Array): string | null {
  if (bytes.length < GLB_FIRST_CHUNK_DATA_OFFSET) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunkLength = view.getUint32(GLB_FIRST_CHUNK_LENGTH_OFFSET, true);
  if (view.getUint32(GLB_FIRST_CHUNK_TYPE_OFFSET, true) !== GLB_JSON_CHUNK) return null;
  if (bytes.length - GLB_FIRST_CHUNK_DATA_OFFSET < chunkLength) return null;
  return new TextDecoder().decode(
    bytes.subarray(GLB_FIRST_CHUNK_DATA_OFFSET, GLB_FIRST_CHUNK_DATA_OFFSET + chunkLength)
  );
}

/** `text` up to its first NUL, where `String::append_utf8` stops decoding (`ustring.cpp:1781`). */
function untilNul(text: string): string {
  const nul = text.indexOf('\0');
  return nul === -1 ? text : text.slice(0, nul);
}

/**
 * The JSON text Godot parses from a glTF file. `_parse` chooses by the magic alone, never by the
 * file's extension (`gltf_document.cpp:6514-6530`): a GLB container, or else the whole file as UTF-8.
 * Either text ends at its first NUL, so a JSON chunk padded with NULs still parses.
 */
export function gltfJsonText(data: ArrayBuffer | string): string | null {
  if (typeof data === 'string') return untilNul(data);
  const bytes = new Uint8Array(data);
  const isGlb =
    bytes.length >= GLB_MAGIC_OFFSET + UINT32_BYTES &&
    new DataView(data).getUint32(GLB_MAGIC_OFFSET, true) === GLB_MAGIC;
  const text = isGlb ? glbJsonText(bytes) : new TextDecoder().decode(bytes);
  return text === null ? null : untilNul(text);
}

/**
 * The `extensionsRequired` list of a `.glb` or `.gltf` file's bytes, and empty where Godot cannot read
 * its JSON: a refused GLB container, text that is not JSON, or JSON that is not an object. Such a file
 * never imports, but for a reason other than its extensions. A string is a text glTF a host has
 * already decoded.
 */
export function readGltfRequiredExtensions(data: ArrayBuffer | string): string[] {
  const text = gltfJsonText(data);
  if (text === null) return [];
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // `JSON::parse` refuses the text (`gltf_document.cpp:6527-6528`), so the file never imports.
    return [];
  }
  return requiredGltfExtensions(json);
}

/** Why Godot refuses a file that requires `unsupported`, naming every extension, as `gltf_document.cpp:7200` does. */
export function gltfRefusalMessage(unsupported: readonly string[]): string {
  const names = unsupported.map((name) => `'${name}'`).join(', ');
  return unsupported.length === 1
    ? `required extension ${names} is not supported by Godot's glTF importer`
    : `required extensions ${names} are not supported by Godot's glTF importer`;
}

/**
 * The extensions the glTF importer claims (`editor_scene_importer_gltf.cpp:36-38`), dotted for a
 * suffix test. The scene importer lowercases a source's extension before matching it
 * (`resource_importer_scene.cpp:2972`).
 */
const GLTF_EXTENSIONS = ['.glb', '.gltf'] as const;

/** gltf_document.cpp:6885 */
export const GLTF_ROOT_CLASS = 'Node3D';

/** Whether `path` names a file Godot's glTF importer reads, case-insensitive like the importer. */
export function isGltfPath(path: string): boolean {
  const lower = path.toLowerCase();
  return GLTF_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

const DATA_URI_SCHEME = 'data:';

/** Whether a glTF URI carries its bytes inline, as Godot tests it (`gltf_document.cpp:2342`). */
export function isDataUri(uri: string): boolean {
  return uri.startsWith(DATA_URI_SCHEME);
}

/**
 * A data URI's MIME type, from between `data:` and `;base64` (`gltf_document.cpp:2342-2347`).
 * Undefined with no `;base64`, where Godot's `substr` takes a negative length and gives nothing.
 */
export function dataUriMimeType(uri: string | undefined): string | undefined {
  if (uri === undefined || !isDataUri(uri)) return undefined;
  const end = uri.indexOf(';base64');
  return end < 0 ? undefined : uri.slice(DATA_URI_SCHEME.length, end);
}
