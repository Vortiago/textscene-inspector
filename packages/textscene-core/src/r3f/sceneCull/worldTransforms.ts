import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { placedMeshFrame } from '../../resources/formats/glb/skinnedMeshSpace.js';
import { isDrawable, type Drawable } from '../../shaders/pipeline/drawable.js';
import { visibleInTree } from '../visibleInTree.js';
import { SpaceAnchoredObject } from '../SpaceAnchoredObject.js';
import { TrackedObjects } from '../trackedObjects.js';

const plain = THREE.Object3D.prototype;

class Pose {
  parent: Pose | null = null;
  branch: Pose | null = null;
  end = 0;
  isDirty = true;
  worldMethod = plain.updateMatrixWorld;
  private updatesLocalMatrix = true;
  private localMethod = plain.updateMatrix;
  private px = NaN;
  private py = NaN;
  private pz = NaN;
  private qx = NaN;
  private qy = NaN;
  private qz = NaN;
  private qw = NaN;
  private sx = NaN;
  private sy = NaN;
  private sz = NaN;
  private pivot: THREE.Vector3 | null = null;
  private matrix: THREE.Matrix4 | null = null;
  private world: THREE.Matrix4 | null = null;
  private skew: number | undefined;

  constructor(readonly object: THREE.Object3D & { skew?: number }) {}

  /** @perFrame */
  hasChanged(): boolean {
    const o = this.object;
    if (
      this.isDirty ||
      o.matrixWorldNeedsUpdate ||
      o.matrixAutoUpdate !== this.updatesLocalMatrix ||
      o.updateMatrix !== this.localMethod ||
      o.skew !== this.skew
    )
      return true;
    if (this.world ? o.matrixWorldAutoUpdate || !this.world.equals(o.matrixWorld) : !o.matrixWorldAutoUpdate)
      return true;
    if (this.matrix && !this.matrix.equals(o.matrix)) return true;
    const { position: p, quaternion: q, scale: s } = o;
    return (
      o.matrixAutoUpdate &&
      (this.px !== p.x ||
        this.py !== p.y ||
        this.pz !== p.z ||
        this.qx !== q.x ||
        this.qy !== q.y ||
        this.qz !== q.z ||
        this.qw !== q.w ||
        this.sx !== s.x ||
        this.sy !== s.y ||
        this.sz !== s.z ||
        (this.pivot ? !o.pivot || !this.pivot.equals(o.pivot) : !!o.pivot))
    );
  }

  /** @perFrame */
  remember(): void {
    const o = this.object;
    this.isDirty = false;
    this.updatesLocalMatrix = o.matrixAutoUpdate;
    this.localMethod = o.updateMatrix;
    const { position: p, quaternion: q, scale: s } = o;
    this.px = p.x;
    this.py = p.y;
    this.pz = p.z;
    this.qx = q.x;
    this.qy = q.y;
    this.qz = q.z;
    this.qw = q.w;
    this.sx = s.x;
    this.sy = s.y;
    this.sz = s.z;
    this.skew = o.skew;
    if (o.pivot) (this.pivot ??= new THREE.Vector3()).copy(o.pivot);
    else this.pivot = null;
    if (!o.matrixAutoUpdate || o.updateMatrix !== plain.updateMatrix)
      (this.matrix ??= new THREE.Matrix4()).copy(o.matrix);
    else this.matrix = null;
    if (!o.matrixWorldAutoUpdate) (this.world ??= new THREE.Matrix4()).copy(o.matrixWorld);
    else this.world = null;
  }
}

export class WorldTransforms {
  private readonly tree: TrackedObjects<THREE.Object3D>;
  private readonly poses: Pose[] = [];
  private readonly surfaces: Drawable[] = [];
  readonly visibleInTree = visibleInTree;
  private readonly poseOf = perObject((object: THREE.Object3D) => new Pose(object));
  private readonly skins: { frame: Pose; branch: Pose }[] = [];
  private version = -1;

  get drawables(): readonly Drawable[] | null {
    return this.version === this.tree.version ? this.surfaces : null;
  }

  constructor(private readonly scene: THREE.Scene) {
    this.tree = new TrackedObjects(scene, (object): object is THREE.Object3D => {
      this.poseOf(object).isDirty = true;
      return true;
    });
  }

  /** @notPerFrame a change to the hierarchy rebuilds the parent-first order */
  private place(object: THREE.Object3D, parent: Pose | null, branch: Pose | null, index: number): number {
    const pose = this.poseOf(object);
    this.poses[index++] = pose;
    if (isDrawable(object)) this.surfaces.push(object);
    const isAnchor = object instanceof SpaceAnchoredObject;
    pose.parent = isAnchor ? object.space && this.poseOf(object.space) : parent;
    if (pose.worldMethod !== object.updateMatrixWorld) pose.isDirty = true;
    pose.worldMethod = object.updateMatrixWorld;
    // A camera applies its offsets after its children have taken their transforms.
    pose.branch = branch ?? (!isAnchor && pose.worldMethod !== plain.updateMatrixWorld ? pose : null);
    const frame = placedMeshFrame(object);
    if (frame) this.skins.push({ frame: this.poseOf(frame), branch: pose.branch ?? pose });
    for (const child of object.children) index = this.place(child, pose, pose.branch, index);
    pose.end = index;
    return index;
  }

  /** @notPerFrame after a change to the hierarchy or an object's world transform method */
  private rebuild(): void {
    this.skins.length = 0;
    this.surfaces.length = 0;
    truncate(this.poses, this.place(this.scene, null, null, 0));
    this.version = this.tree.version;
  }

  /** @perFrame */
  update(): number {
    const { poses, tree } = this;
    tree.current();
    if (this.version !== tree.version) this.rebuild();
    let hasChanges = false;
    // three exposes mutable local components, including writes without a React commit.
    for (let i = 0; i < poses.length; i++) {
      const pose = poses[i]!;
      if (pose.worldMethod !== pose.object.updateMatrixWorld) this.rebuild();
      if (pose.hasChanged()) {
        (pose.branch ?? pose).isDirty = true;
        hasChanges = true;
      }
    }
    if (!hasChanges) return 0;
    if (this.skins.length) this.markSkins();
    let writes = 0;
    for (let i = 0; i < poses.length; i++) {
      const pose = poses[i]!;
      if (pose.parent?.isDirty) pose.isDirty = true;
      if (!pose.isDirty) continue;
      if (pose.branch === pose) {
        pose.object.updateMatrixWorld(true);
        writes += pose.end - i;
        for (; i + 1 < pose.end; i++) poses[i + 1]!.isDirty = true;
      } else {
        pose.object.updateWorldMatrix(false, false, true);
        pose.object.matrixWorldNeedsUpdate = false;
        writes++;
      }
    }
    for (let i = 0; i < poses.length; i++) if (poses[i]!.isDirty) poses[i]!.remember();
    return writes;
  }

  /** @perFrame */
  private markSkins(): void {
    for (let i = 0; i < this.skins.length; i++) {
      const { frame, branch } = this.skins[i]!;
      for (let at: Pose | null = frame; at; at = at.parent) {
        if (at.isDirty) {
          branch.isDirty = true;
          break;
        }
      }
    }
  }
}
