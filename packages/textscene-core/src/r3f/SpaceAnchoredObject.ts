import * as THREE from 'three';

/** Parent visibility still reaches top_level nodes (node_3d.cpp:656-660,1132-1143). */
export class SpaceAnchoredObject extends THREE.Object3D {
  constructor(readonly space: THREE.Object3D | null) {
    super();
  }

  override updateMatrixWorld(_force?: boolean): void {
    this.composeFromSpace();
    this.matrixWorldNeedsUpdate = false;
    for (const child of this.children) child.updateMatrixWorld(true);
  }

  override updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void {
    if (updateParents) this.space?.updateWorldMatrix(true, false);
    this.composeFromSpace();
    if (updateChildren) for (const child of this.children) child.updateWorldMatrix(false, true);
  }

  private composeFromSpace(): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.space) this.matrixWorld.multiplyMatrices(this.space.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
  }
}

/** The place of an overlay among the objects of its node. The overlay hangs where no ancestor hides it. */
export class OverlaySeat extends THREE.Object3D {
  readonly overlay = new SpaceAnchoredObject(this);
}

/** @canonical The seat of the overlay `object`, or null for any other object */
export function overlaySeatOf(object: THREE.Object3D): OverlaySeat | null {
  return object instanceof SpaceAnchoredObject && object.space instanceof OverlaySeat ? object.space : null;
}
