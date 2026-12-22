/**
 * A reference on its way to a read: the literal, the tables it resolves in, and how it has been
 * held so far. Godot keeps two origin facts past the load, the file whose tables a nested
 * reference resolves in and `resource_local_to_scene` along the chain of holders, and this value
 * carries both. No THREE and no React.
 */

import type { SceneResources } from '../../r3f/SceneResourcesContext';
import { findSubResource, parseResourceReference, resolveExtResourcePath } from '../SubResourceResolver';
import { subResourcePath, writtenSubResourcePath } from '../subResourcePath';

export interface ScopedReference {
  /** `SubResource("id")`, `ExtResource("id")` or a `res://` address. Undefined names nothing. */
  readonly ref: string | undefined;
  /** The tables `ref` resolves in. */
  readonly resources: SceneResources;
  /** The `res://` file the tables belong to. Undefined for the scene's own tables. */
  readonly origin?: string;
  /** False once a holder passed on the way is not local to scene. */
  readonly isHeldLocally: boolean;
}

/**
 * A node's own property, resolved in the tables of the file that wrote the node (ADR-0051).
 * `make_local_resource` sets the property's own resource up (`packed_scene.cpp:701-704`), so the
 * node holds it locally.
 */
export function nodeReference(ref: string | undefined, scope: SceneResources): ScopedReference {
  return referenceHeldBy(ref, scope, true);
}

export function referenceHeldBy(
  ref: string | undefined,
  resources: SceneResources & { readonly origin?: string },
  isHeldLocally: boolean,
  origin = resources.origin
): ScopedReference {
  return { ref, resources, isHeldLocally, origin };
}

/** A project path named by a setting or shader include belongs to no scene's resource tables. */
const NO_TABLES: SceneResources = { internalResources: [], externalResources: [] };

/** A file a project setting or a shader names directly, with no scene tables. */
export function projectFileReference(path: string): ScopedReference {
  return referenceHeldBy(path, NO_TABLES, false);
}

/** Whether two references name the same resource, held the same way. */
export function sameReference(a: ScopedReference | null, b: ScopedReference | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.ref === b.ref &&
    a.resources === b.resources &&
    a.origin === b.origin &&
    a.isHeldLocally === b.isHeldLocally
  );
}

/**
 * The visited-set and memo key of a reference: the address of a file, or the origin and the id
 * of a SubResource, so one id in two files gives two keys.
 */
export function referenceKey(reference: ScopedReference): string {
  const { ref, origin = '' } = reference;
  const parsed = ref === undefined ? null : parseResourceReference(ref);
  if (parsed?.type === 'SubResource') return subResourcePath(origin, parsed.id);
  return (
    resolveExtResourcePath(ref, reference.resources.externalResources, reference.origin) ??
    `${origin}?${ref ?? ''}`
  );
}

/** Godot sets a sub-resource's path before its code (resource_format_text.cpp:632, shader.cpp:94-103). */
export function referenceAddress(reference: ScopedReference): string {
  const parsed = parseResourceReference(reference.ref ?? '');
  if (reference.origin !== undefined || parsed?.type !== 'SubResource') return referenceKey(reference);
  const section = findSubResource(reference.resources.internalResources, parsed.id);
  return section?.sourceFile ? writtenSubResourcePath(section, section.sourceFile) : reference.ref!;
}
