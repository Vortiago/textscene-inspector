import type { TscnInternalResource } from '../parser/types';
import { perObject } from '@textscene/utils/perObject';

/** @canonical The property strings of a resource in setter order */
export const resourcePropertyKey = perObject((properties: Readonly<Record<string, string>>) =>
  JSON.stringify(properties)
);

/**
 * A stable key over a resource's content, for memoising what is built from it. The parser
 * allocates a fresh resource on every keystroke, so an identity key would rebuild each time. The
 * key is computed once per resource object: an inline ArrayMesh's JSON runs to megabytes.
 */
export const resourceContentKey = perObject(
  (resource: TscnInternalResource): string => `${resource.type}|${resourcePropertyKey(resource.data)}`
);
