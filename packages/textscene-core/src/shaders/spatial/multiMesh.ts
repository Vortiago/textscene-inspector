import { PackedSpecialisation1Bit } from '../../godot/rendering/sceneSpecialisation.js';
import type * as THREE from 'three';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import type { ProgramResources } from '../template/emitTemplate.js';

/** The second packed specialisation constant, which holds the MultiMesh bits. */
export const PACKED_1 = 'pso_sc_packed_1';

/** `sc_packed_1` of a draw of `format`, or none (`render_forward_clustered.cpp:420-423, 4334-4346`). */
export function multiMeshBits(format: MultiMeshFormat | undefined): number {
  if (!format) return 0;
  return (
    PackedSpecialisation1Bit.MULTIMESH |
    (format.is2D ? PackedSpecialisation1Bit.MULTIMESH_FORMAT_2D : 0) |
    (format.usesColors ? PackedSpecialisation1Bit.MULTIMESH_HAS_COLOR : 0) |
    (format.usesCustomData ? PackedSpecialisation1Bit.MULTIMESH_HAS_CUSTOM_DATA : 0)
  );
}

/**
 * Points each draw at its MultiMesh's own `transforms` rows (`mesh_storage.cpp:1543-1598`).
 * @notPerFrame a surface binds its draws once
 */
export function readEachDrawnRows(
  resources: ProgramResources,
  rowsOf: (object: THREE.Object3D) => THREE.DataTexture | null
): void {
  resources.buffers.byName.get('transforms')?.readEachDraw(/** @perFrame */ (frame) => rowsOf(frame.object!));
}
