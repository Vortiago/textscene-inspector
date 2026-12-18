import type { IndexedFamily } from '../../godot/classdb/indexedFamily.js';
import * as propertyListFamilies from '../../godot/classdb/propertyListFamilies.js';
import * as handRolledFamilies from '../../godot/classdb/handRolledFamilies.js';
import * as skeletonModifierFamilies from '../../godot/classdb/skeletonModifierFamilies.js';

/** Every indexed family `godot/classdb` declares, by its export name. */
export const DECLARED_FAMILIES: Readonly<Record<string, IndexedFamily>> = {
  ...propertyListFamilies,
  ...handRolledFamilies,
  ...skeletonModifierFamilies,
};
