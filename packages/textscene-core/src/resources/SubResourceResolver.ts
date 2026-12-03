/**
 * Parses Godot resource references (`SubResource("id")`, `ExtResource("id")`) and
 * resolves them against the scene's resource tables. An R3F component resolves
 * geometry and material itself, through the parsers in `meshes/` and `materials/`.
 */

import type { TscnExternalResource, TscnInternalResource } from '../parser/types.js';
import { resourceRef } from '../godot/variant/resourceRef.js';
import { isAbsolutePath, simplifyResPath } from '../godot/string/string.js';
import type { ResourceProvider } from './ResourceProvider.js';
import { extResourcePathIn, RES_SCHEME } from './resPath.js';
import {
  GODOT_SHADER_EXTENSION,
  GODOT_TEXT_RESOURCE_FILE_EXTENSION,
} from '../godot/project/resourceFormats.js';
import { resourceSliceRegistry } from './sliceRegistration.js';
import { fileExtension } from './fileExtension.js';
import { firstWith, lastWith } from '../utils/keyedLookup.js';
import { CANVAS_TEXTURE_TYPE } from './textures/canvastexture/types.js';

/**
 * The last `[ext_resource]` keeps an id: Godot's loader assigns `ext_resources[id]` per entry
 * (`resource_format_text.cpp:517-519`), and every reference follows the whole table.
 */
const lastExternalWithId = lastWith((resource: TscnExternalResource) => resource.id);

/** The first entry in declaration order keeps an id, so a repeated id resolves to its first declaration. */
const firstInternalWithId = firstWith((resource: TscnInternalResource) => resource.id);

/** The `[ext_resource]` declaring `id`, the last one when a file repeats an id. */
export function findExtResource(
  externalResources: readonly TscnExternalResource[],
  id: string
): TscnExternalResource | undefined {
  // An empty table answers nothing, and a caller's `?? []` is a fresh array per call.
  if (externalResources.length === 0) return undefined;
  return lastExternalWithId(externalResources, id);
}

export function parseResourceReference(
  ref: string
): { type: 'SubResource' | 'ExtResource'; id: string } | null {
  const parsed = resourceRef(ref);
  return parsed ? { type: parsed.kind, id: parsed.id } : null;
}

/** A declaration with a provider key already names its target. */
export function pathOfDeclaration(entry: TscnExternalResource, file?: string): string {
  return entry.isProviderKey ? entry.path : extResourcePathIn(file, entry.path);
}

/** Resolve before moving declarations between files, retaining authorized host-relative spellings. */
export function resolveDeclarations(
  resources: readonly TscnExternalResource[],
  file: string,
  provider?: ResourceProvider
): TscnExternalResource[] {
  return resources.map((entry) => {
    if (entry.isProviderKey) return entry;
    const mapped = isAbsolutePath(entry.path) ? undefined : provider?.resolveDeclaredPath?.(file, entry.path);
    const path = mapped ?? extResourcePathIn(file, entry.path);
    if (!path.startsWith(RES_SCHEME) && (mapped !== undefined || !isAbsolutePath(path))) {
      return { ...entry, path, isProviderKey: true };
    }
    return path === entry.path ? entry : { ...entry, path };
  });
}

/**
 * Resolve an `ExtResource("id")` reference, or a raw `res://` path that passes
 * through, to a `res://` path. Null when the reference matches neither form or
 * the id is not registered.
 */
export function resolveExtResourcePath(
  ref: string | null | undefined,
  externalResources: readonly TscnExternalResource[],
  origin?: string
): string | null {
  if (!ref) return null;
  // Simplified on the way out, both arms: Godot runs every resource address
  // through `String::simplify_path`, and a real scene writes the redundant
  // slashes it collapses (`res:///addons/...`).
  if (ref.startsWith('res://')) return simplifyResPath(ref);
  const parsed = parseResourceReference(ref);
  if (!parsed || parsed.type !== 'ExtResource') return null;
  const entry = findExtResource(externalResources, parsed.id);
  return entry ? pathOfDeclaration(entry, origin) : null;
}

/**
 * The file an external reference loads as a ParsedResource: a resource file or a `.gdshader`.
 * Null for any other reference, such as an image: no slice routes it to the `resource` bus, so a
 * request for one would wait forever.
 */
export function parsedResourcePath(
  ref: string | null | undefined,
  externalResources: readonly TscnExternalResource[]
): string | null {
  const path = resolveExtResourcePath(ref, externalResources);
  return path && loadsAsParsedResource(path) ? path : null;
}

/** Whether the file at `path` loads as a ParsedResource: a resource file or a `.gdshader`. */
export function loadsAsParsedResource(path: string): boolean {
  return isResourceFilePath(path) || fileExtension(path) === GODOT_SHADER_EXTENSION;
}

/**
 * Whether `path` names a resource file, which records its own type: a `.tres`, or a binary file a
 * slice routes to the `resource` bus, such as a `.res`.
 */
export function isResourceFilePath(path: string): boolean {
  return (
    fileExtension(path) === GODOT_TEXT_RESOURCE_FILE_EXTENSION ||
    resourceSliceRegistry.byPath(path)?.busType === 'resource'
  );
}

/** Find a SubResource by id. The first resource in declaration order with that id wins. */
export function findSubResource(
  internalResources: readonly TscnInternalResource[],
  id: string
): TscnInternalResource | undefined {
  if (internalResources.length === 0) return undefined;
  return firstInternalWithId(internalResources, id);
}

/**
 * The first resource declared under `id`, when it is of `type`. Godot keeps the first holder of a
 * repeated id and skips the later sections (`resource_format_text.cpp:597-603`), so a later
 * resource of `type` under the id never loads.
 */
export function findSubResourceOfType(
  internalResources: readonly TscnInternalResource[],
  id: string,
  type: string
): TscnInternalResource | undefined {
  const firstHolder = findSubResource(internalResources, id);
  return firstHolder?.type === type ? firstHolder : undefined;
}

/**
 * Resolve a raw `SubResource("id")` property string to the internal resource it
 * names. Undefined for an absent value, a reference of another form, or an unknown id.
 */
export function resolveSubResourceRef(
  ref: string | undefined,
  internalResources: readonly TscnInternalResource[]
): TscnInternalResource | undefined {
  if (!ref) return undefined;
  const parsed = parseResourceReference(ref);
  if (!parsed || parsed.type !== 'SubResource') return undefined;
  return findSubResource(internalResources, parsed.id);
}

/**
 * Peel `CanvasTexture` wrappers off a Texture2D reference, to fixed point, down to
 * the inner `diffuse_texture` reference Godot draws. The reference, not a path, lets
 * it compose with an image or an inline `GradientTexture2D`. A wrapper with no
 * `diffuse_texture`, or a cycle, returns undefined: neither names anything to draw.
 */
export function unwrapCanvasTextureRef(
  ref: string | null | undefined,
  internalResources: readonly TscnInternalResource[]
): string | undefined {
  return peelCanvasTextures(ref, internalResources).ref;
}

/** A reference with its `CanvasTexture` wrappers peeled off, and the wrappers, outermost first. */
export interface PeeledCanvasTextures {
  ref: string | undefined;
  wrappers: readonly TscnInternalResource[];
}

const NO_WRAPPERS: readonly TscnInternalResource[] = [];

/** `unwrapCanvasTextureRef`, with the wrappers it peels, for a caller that reads both. */
export function peelCanvasTextures(
  ref: string | null | undefined,
  internalResources: readonly TscnInternalResource[]
): PeeledCanvasTextures {
  let current = ref;
  // Fixed point, not a fixed count: a painter and a layout solve that peel N levels
  // agree only up to the shallower chain. Applying it twice changes nothing. `wrappers`
  // is allocated only on the first wrapper, since most references are not one.
  let wrappers: TscnInternalResource[] | undefined;
  while (current) {
    const sub = resolveSubResourceRef(current, internalResources);
    if (sub?.type !== CANVAS_TEXTURE_TYPE) return { ref: current, wrappers: wrappers ?? NO_WRAPPERS };
    if (wrappers?.includes(sub)) return { ref: undefined, wrappers };
    (wrappers ??= []).push(sub);
    current = sub.data.diffuse_texture;
  }
  return { ref: undefined, wrappers: wrappers ?? NO_WRAPPERS };
}

/**
 * The resource file an `ExtResource` reference names, which the caller parses on the
 * `resource` bus to learn what it holds. Null for any other form, a raw `res://` path included,
 * which `parsedResourcePath` accepts.
 */
export function resolveExtResourceFilePath(
  ref: string | null | undefined,
  externalResources: readonly TscnExternalResource[]
): string | null {
  const parsed = parseResourceReference(ref ?? '');
  if (!parsed || parsed.type !== 'ExtResource') return null;
  const resource = findExtResource(externalResources, parsed.id);
  if (!resource) return null;
  // The `[ext_resource]` `type=` cannot gate this: Godot writes it from the property
  // slot, so an AtlasTexture in a `texture` slot is recorded `type="Texture2D"`.
  // It lives here, not in the atlastexture slice, which imports this module.
  return isResourceFilePath(resource.path) ? resource.path : null;
}

/**
 * Resolve a **Texture2D-valued** property (`res://path`, `ExtResource("id")`, or a
 * `SubResource("id")` CanvasTexture) to the path of a file to load. A node component
 * asks `useTexture2D` instead: this returns null for a texture with no file, such as
 * an inline `GradientTexture2D`.
 */
export function resolveTexture2DPath(
  ref: string | null | undefined,
  externalResources: readonly TscnExternalResource[],
  internalResources: readonly TscnInternalResource[]
): string | null {
  const unwrapped = unwrapCanvasTextureRef(ref, internalResources);
  // An AtlasTexture, inline or in a resource file, resolves to null, not its sheet: this answer
  // also sizes a Control's slot, and an atlas is the size of its region.
  // `inlineTexture2DSize` and `extResourceTexture2DSize` answer that size.
  if (resolveExtResourceFilePath(unwrapped, externalResources)) return null;
  return resolveExtResourcePath(unwrapped, externalResources);
}

/** Resolve a Node's `instance` PackedScene reference to a `res://` scene path. */
export function resolveInstancePath(
  instanceRef: string,
  externalResources: readonly TscnExternalResource[]
): string | null {
  return resolveExtResourcePath(instanceRef, externalResources);
}

/** @canonical Resolve a Resource literal path from the project root (resource_loader.cpp:510). */
export function literalPathOf(path: string): string {
  return path.includes('://') || isAbsolutePath(path)
    ? simplifyResPath(path)
    : simplifyResPath(`res://${path}`);
}
