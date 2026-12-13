import * as THREE from 'three';

/**
 * An object whose world matrix composes from `space`, not from its parent, as a `top_level`
 * Node3D's does (`node_3d.cpp:656-660`). It stays in its parent's subtree, where visibility still
 * reaches it (`:1132-1143`). `space` is the world root, which three updates first,
 * or null for a detached clone in identity space.
 */
export class SpaceAnchoredObject extends THREE.Object3D {
  constructor(private readonly space: THREE.Object3D | null) {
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
