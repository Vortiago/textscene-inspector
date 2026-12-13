import {
  CANVAS_ITEM_MATERIAL,
  NO_MATERIAL,
  type CanvasItemMaterialSlot,
} from '../../resources/materials/canvasitemmaterial/kind';
import { useNodeReference, useReferencedResource } from '../../resources/reading';
import type { SceneScope } from '../../parser/types';
import { canvasMaterialFor, type CanvasAncestorMaterial } from '../canvasItemPass/canvasItemPass';

/** What decides a CanvasItem's material: its own reference, or the ancestor chain's by `use_parent_material`. */
interface CanvasItemMaterialSource {
  /** The raw `material` reference, a SubResource or an ExtResource. */
  readonly ref: string | undefined;
  readonly useParentMaterial: boolean;
}

/** The parent's material by `use_parent_material`, else the item's own (`canvas_item.cpp:1204-1211`). */
export function useResolvedCanvasItemMaterial(
  { ref, useParentMaterial }: CanvasItemMaterialSource,
  scope: SceneScope,
  inherited: CanvasAncestorMaterial
): CanvasItemMaterialSlot {
  const source = canvasMaterialFor(ref, useParentMaterial, scope, inherited);
  const reference = useNodeReference(
    source.kind === 'own' ? source.ref : undefined,
    source.kind === 'own' ? source.resources : scope
  );
  const read = useReferencedResource(reference, CANVAS_ITEM_MATERIAL);
  return read.status === 'loaded' ? read.value : NO_MATERIAL;
}
