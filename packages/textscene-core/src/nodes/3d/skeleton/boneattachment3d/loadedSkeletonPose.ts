import type { LiveLink } from '../../../../r3f/liveSceneTree.js';
import {
  decomposeTransform3D,
  sameTransform3D,
  sameVector3,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { sameEntries } from '../../../../utils/sameEntries.js';
import { sameElements } from '../../../../utils/sameElements.js';
import { BonePoses, applyModifiers, type PoseModifier, type Bone } from '../../skeleton3d/skeletonPose.js';
import type { Skeleton3DProperties, SkeletonLayer } from '../../skeleton3d/types.js';

export interface LoadedPose {
  bones: readonly Bone[];
  globals: ReadonlyMap<number, Transform3D>;
  /** Local values behind retained globals, for renderers that compose a joint hierarchy. */
  readonly drawnBones: readonly Bone[];
}

export class LoadedSkeletonPose {
  private readonly bones: Bone[];
  private hasPoseWrite = false;
  private readonly globals = new Map<number, Transform3D>();
  private readonly retainedBones = new Map<number, Bone>();
  private editor?: BonePoses;
  private showRestOnly: boolean;
  private applied = false;

  constructor(skeleton: LiveLink) {
    const properties = skeleton.step.node.properties as Skeleton3DProperties;
    const { bones, showRestOnly } = properties.poseOverrides?.base ?? properties;
    this.showRestOnly = showRestOnly;
    this.bones = [...bones];
  }

  get poses(): BonePoses {
    return (this.editor ??= new BonePoses(this.bones, this.showRestOnly, undefined, this.globals));
  }

  apply(layer: SkeletonLayer): void {
    for (const { index, change } of layer.changes) {
      if (change.name !== undefined || change.parent !== undefined) this.globals.clear();
      else if (this.globals.size && (change.rest !== undefined || change.enabled !== undefined)) {
        this.poses.forgetGlobalSubtree(index, this.globals);
      }
      this.bones[index] = { ...this.bones[index]!, ...change };
    }
    if (layer.showRestOnly !== undefined) {
      this.globals.clear();
      this.showRestOnly = layer.showRestOnly;
    }
    this.applied = true;
    this.editor = undefined;
  }

  findBone(name: string): number {
    return this.poses.findBone(name);
  }

  nameAt(index: number): string | undefined {
    return this.bones[index]?.name;
  }

  globalPose(index: number): Transform3D {
    const pose = this.poses.globalPose(index);
    // skeleton_3d.cpp:532-563
    for (let bone = index; bone >= 0 && !this.globals.has(bone); bone = this.poses.parentOf(bone)) {
      this.globals.set(bone, this.poses.globalPose(bone));
      this.retainedBones.set(bone, this.bones[bone]!);
    }
    return pose;
  }

  reset(index: number): void {
    const bone = this.bones[index];
    if (!bone) return;
    this.hasPoseWrite = true;
    // skeleton_3d.cpp:856-888,908-914
    this.bones[index] = { ...bone, position: bone.rest.origin, ...decomposeTransform3D(bone.rest) };
    this.editor = undefined;
  }

  afterModifiers(edits: readonly PoseModifier[]): BonePoses {
    const copy = new BonePoses(this.bones, this.showRestOnly, this.poses.rig, this.globals);
    return applyModifiers(copy, edits);
  }

  setGlobalPose(index: number, global: Transform3D): void {
    const bone = this.poses.setGlobalPose(index, global);
    if (!bone) return;
    this.hasPoseWrite = true;
    this.bones[index] = bone;
    this.poses.forgetGlobalSubtree(index, this.globals);
  }

  result(): LoadedPose | undefined {
    if (!this.hasPoseWrite && (!this.applied || !this.globals.size)) return undefined;
    const { bones, globals, retainedBones } = this;
    return {
      bones,
      globals,
      get drawnBones() {
        if (!globals.size) return bones;
        // A retained global always includes its ancestors. Reuse their original
        // locals to compose the same hierarchy even when a parent has zero scale.
        const drawn = [...bones];
        for (const index of globals.keys()) drawn[index] = retainedBones.get(index)!;
        return drawn;
      },
    };
  }
}

export function sameLoadedPose(a: LoadedPose | undefined, b: LoadedPose | undefined): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      sameElements(a.bones, b.bones, sameLocalPose) &&
      sameEntries(a.globals, b.globals, sameTransform3D))
  );
}

function sameLocalPose(a: Bone, b: Bone): boolean {
  return (
    a === b ||
    (sameVector3(a.position, b.position) &&
      sameVector3(a.rotation, b.rotation) &&
      a.rotation.w === b.rotation.w &&
      sameVector3(a.scale, b.scale))
  );
}
