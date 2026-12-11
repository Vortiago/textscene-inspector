import type { TscnExternalResource, TscnInternalResource } from '../../parser/types';
import { subResource } from '../../testing/subResource';
import type { ScopedReference } from '../../resources/reading';
import { referenceIn } from '../../resources/reading/scopedReference.testkit';

/** The material body for `properties`. */
export function standardMaterialResource(properties: Record<string, string>): TscnInternalResource {
  return subResource('StandardMaterial3D', 'Material_a', properties);
}

/** `resource` as a node's material property, in the scene tables that hold it and `internalResources`. */
export function inlineSource(
  resource: TscnInternalResource,
  internalResources: readonly TscnInternalResource[] = [],
  externalResources: readonly TscnExternalResource[] = []
): ScopedReference {
  const tables = internalResources.includes(resource) ? internalResources : [resource, ...internalResources];
  return referenceIn(`SubResource("${resource.id}")`, externalResources, tables);
}

/** A scene-held StandardMaterial3D with `properties`. */
export function inlineMaterial(
  properties: Record<string, string>,
  internalResources: readonly TscnInternalResource[] = [],
  externalResources: readonly TscnExternalResource[] = []
): ScopedReference {
  return inlineSource(standardMaterialResource(properties), internalResources, externalResources);
}
