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

/** An overlay below a world root, where no ancestor hides it, that stands in the space of its node. */
export class NodeOverlayObject extends SpaceAnchoredObject {
  constructor(override readonly space: THREE.Object3D) {
    super(space);
  }

  override updateMatrixWorld(force?: boolean): void {
    // Three updates a world root before the nodes, so the space is still a frame old.
    this.space.updateWorldMatrix(true, false);
    super.updateMatrixWorld(force);
  }
}
