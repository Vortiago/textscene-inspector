import { isSkeleton3D } from '../../skeleton3d/isSkeleton3D';
import { nodePathLiteral } from '../../../../godot/variant/variantParser.js';
import { parentPathOf, pathBetween } from '../../../../utils/nodePath.js';
import { perObject } from '@textscene/utils/perObject';
import { NO_PATCHES, type NodePatches } from '../../../../r3f/nodePatch.js';
import { poseModifierOf } from '../../../../r3f/nodeComponentRegistrations.js';
import { writeAttachmentPoses } from './attachmentPoseWrites.js';
import type { Transform3D } from '../../../../godot/math/transform3d.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { resolveLiteralOnLiveTree } from '../../../../r3f/nodePathUniqueNames.js';
import { attachmentLoad, compareLoadOrder } from './attachmentLoadOrder.js';
import { LoadedSkeletonPose, type LoadedPose } from './loadedSkeletonPose.js';
import type { AttachmentSettings, AttachmentWrite, BoneAttachment3DProperties } from './types.js';
import type { Skeleton3DProperties } from '../../skeleton3d/types.js';

export interface AttachmentBinding {
  overridePose: boolean;
  skeleton: LiveLink | null;
  bone: number | string;
  external: boolean;
  heldLocal?: Transform3D;
  boundBeforeEntry: boolean;
  signalPath?: string;
  emitters?: ReadonlyMap<LiveLink, number>;
}

type Load = ReturnType<typeof attachmentLoad>;

class Attachment {
  private readonly state: AttachmentSettings;
  private heldLocal?: Transform3D;
  private bound = false;
  private emitters?: Map<LiveLink, number>;
  private cachedExternal: LiveLink | null = null;
  readonly layers;

  constructor(
    private readonly link: LiveLink,
    private readonly tree: LiveTree,
    private readonly poses: (skeleton: LiveLink) => LoadedSkeletonPose,
    private readonly attachments: ReadonlyMap<string, Attachment>,
    private readonly connect: () => number
  ) {
    const properties = link.step.node.properties as BoneAttachment3DProperties;
    this.state = { ...(properties.bindingOverrides?.base ?? properties) };
    this.layers = properties.bindingOverrides?.layers ?? [];
  }

  write(write: AttachmentWrite, load: Load): void {
    const skeleton = () => {
      const link = this.skeleton(load);
      return link && load.canReach(link) ? this.poses(link) : null;
    };
    switch (write.key) {
      case 'transform':
        this.heldLocal = undefined;
        break;
      case 'boneName': {
        this.state.boneName = write.value;
        const rig = skeleton();
        if (rig) this.setIndex(rig.findBone(write.value), rig);
        break;
      }
      case 'boneIdx':
        this.setIndex(write.value, skeleton());
        break;
      case 'overridePose':
        // bone_attachment_3d.cpp:220-233
        if (this.state.overridePose && !write.value && this.state.boneIdx >= 0)
          skeleton()?.reset(this.state.boneIdx);
        this.state.overridePose = write.value;
        break;
      case 'externalSkeleton':
        this.state.externalSkeleton = write.value;
        this.updateExternal(load);
        break;
      case 'useExternalSkeleton':
        this.state.useExternalSkeleton = write.value;
        if (write.value) {
          const addressed = this.skeleton(load);
          if (this.bound && addressed) this.emitters?.delete(addressed);
          const external = this.updateExternal(load);
          const rig = external && load.canReach(external) ? this.poses(external) : null;
          if (rig && this.state.boneIdx < 0) this.state.boneIdx = rig.findBone(this.state.boneName);
          this.bound = !!rig && this.state.boneIdx >= 0;
          if (this.bound && external) {
            this.emitters ??= new Map();
            if (!this.emitters.has(external)) this.emitters.set(external, this.connect());
          }
        }
        break;
    }
  }

  result(): AttachmentBinding {
    const skeleton = this.state.useExternalSkeleton ? this.updateExternal() : this.skeleton();
    const bone = !this.bound && this.state.boneIdx < 0 ? this.state.boneName : this.state.boneIdx;
    return {
      skeleton,
      bone,
      overridePose: this.state.overridePose,
      external: this.state.useExternalSkeleton,
      heldLocal: this.heldLocal,
      boundBeforeEntry: this.bound,
      emitters: this.emitters,
      signalPath:
        !this.state.overridePose &&
        this.emitters &&
        [...this.emitters.keys()].some((link) => link !== skeleton)
          ? this.link.path
          : undefined,
    };
  }

  private skeleton(load?: Load): LiveLink | null {
    if (this.state.useExternalSkeleton) return this.cachedExternal ?? this.updateExternal(load);
    const parent = this.parent(load);
    return parent && isSkeleton3D(parent.step) ? parent : null;
  }

  private parent(load?: Load): LiveLink | null {
    const path = parentPathOf(this.link.path);
    const link = path ? this.tree.at(path) : null;
    return link && (!load || load.canReach(link)) ? link : null;
  }

  private updateExternal(load?: Load): LiveLink | null {
    const literal = this.state.externalSkeleton;
    if (pathTextOf(literal) !== '') {
      const boundary = load
        ? { depth: load.depth, exists: (path: string) => load.exists(path) }
        : { depth: 1, exists: (path: string) => !!this.tree.at(path) };
      const path = resolveLiteralOnLiveTree(this.link.path, literal, this.tree, boundary);
      const target = path ? this.tree.at(path) : null;
      this.cachedExternal = target && isSkeleton3D(target.step) ? target : null;
    } else {
      const parent = this.parent(load);
      this.cachedExternal = parent ? (this.attachments.get(parent.path)?.updateExternal(load) ?? null) : null;
      // bone_attachment_3d.cpp:93-107
      if (this.cachedExternal)
        this.state.externalSkeleton = pathBetween(this.link.path, this.cachedExternal.path);
    }
    return this.cachedExternal;
  }

  private setIndex(index: number, rig: LoadedSkeletonPose | null): void {
    this.state.boneIdx = index;
    if (!rig) return;
    // bone_attachment_3d.cpp:190-211
    const name = rig.nameAt(index);
    if (name === undefined) {
      this.state.boneIdx = -1;
      return;
    }
    this.state.boneName = name;
    if (!this.state.useExternalSkeleton && !this.state.overridePose) this.heldLocal = rig.globalPose(index);
  }
}

export function loadAttachments(
  tree: LiveTree,
  patches: NodePatches,
  prepareRelays?: Parameters<typeof writeAttachmentPoses>[6],
  followers: NodePatches = NO_PATCHES
) {
  const attachments = new Map<string, Attachment>();
  let connection = 0;
  const connect = () => connection++;
  const loading = new Map<string, LoadedSkeletonPose>();
  const rigAt = (skeleton: LiveLink) => {
    const previous = loading.get(skeleton.path);
    if (previous) return previous;
    const rig = new LoadedSkeletonPose(skeleton);
    loading.set(skeleton.path, rig);
    return rig;
  };
  const entered = new Map<string, number>();
  const ready: LiveLink[] = [];
  const modified = new Set<string>();
  const pending: { order: readonly number[]; apply(): void }[] = [];
  tree.fold<void, void>(undefined, (link, _, descend) => {
    const type = link.step.node.type;
    if (isSkeleton3D(link.step) || type === 'BoneAttachment3D') entered.set(link.path, entered.size);
    if (type === 'BoneAttachment3D') {
      const target = new Attachment(link, tree, rigAt, attachments, connect);
      attachments.set(link.path, target);
      for (const layer of target.layers) {
        const load = attachmentLoad(link, tree, layer);
        pending.push({
          order: load.order,
          apply() {
            for (const write of layer.writes) target.write(write, load);
          },
        });
      }
    } else if (isSkeleton3D(link.step)) {
      const history = (link.step.node.properties as Skeleton3DProperties).poseOverrides;
      for (const layer of history?.layers ?? []) {
        const load = attachmentLoad(link, tree, layer);
        pending.push({
          order: load.order,
          apply() {
            rigAt(link).apply(layer);
          },
        });
      }
    } else if (poseModifierOf(type)) {
      const parent = parentPathOf(link.path);
      if (parent) modified.add(parent);
    }
    descend();
    if (isSkeleton3D(link.step)) ready.push(link);
  });
  pending.sort((a, b) => compareLoadOrder(a.order, b.order));
  for (const step of pending) step.apply();
  const bindings = new Map<string, AttachmentBinding>();
  const driven = new Set<string>();
  let crossesRigs = false;
  for (const [path, target] of attachments) {
    const binding = target.result();
    bindings.set(path, binding);
    crossesRigs ||= !!binding.signalPath || (binding.external && !!binding.skeleton);
    if (!binding.overridePose || !binding.skeleton) continue;
    const rig = rigAt(binding.skeleton);
    if (typeof binding.bone === 'string') binding.bone = rig.findBone(binding.bone);
    if (rig.nameAt(binding.bone) === undefined) continue;
    driven.add(binding.skeleton.path);
  }
  const readsScene = crossesRigs || modified.size > 0 || !!prepareRelays;
  const build = (placement: NodePatches) =>
    writeAttachmentPoses(
      tree,
      placement,
      bindings,
      rigAt,
      driven,
      {
        entered,
        ready,
        modified,
        readsScene,
      },
      prepareRelays
    );
  const updates =
    driven.size || (bindings.size && readsScene) ? build(driven.size ? patches : followers) : undefined;
  // Without an attachment, only a clip moving a modifier input needs a spatial frame.
  let playback: typeof updates;
  const spatialFrame =
    updates?.spatialFrame ??
    (modified.size
      ? (path: string, tracks: ReadonlySet<string>) =>
          modified.has(path) ? (playback ??= build(patches)).spatialFrame(path, tracks) : undefined
      : undefined);
  const poses = new Map<string, LoadedPose>();
  for (const [path, rig] of loading) {
    const pose = rig.result();
    if (pose) poses.set(path, pose);
  }
  return { bindings, poses, updates, spatialFrame, hasDriver: driven.size > 0 };
}

const bindingsOf = perObject((tree: LiveTree) =>
  perObject((followers: NodePatches) => {
    let independent: ReturnType<typeof loadAttachments> | undefined;
    const byPlacement = perObject((patches: NodePatches) => {
      const result = loadAttachments(tree, patches, undefined, followers);
      if (!result.hasDriver && (result.updates || !result.spatialFrame)) independent = result;
      return result;
    });
    return (patches: NodePatches) => independent ?? byPlacement(patches);
  })
);

export function attachmentBindings(tree: LiveTree, patches: NodePatches, followers = NO_PATCHES) {
  return bindingsOf(tree)(followers)(patches);
}

function pathTextOf(literal: string | undefined): string {
  if (literal === undefined) return '';
  return nodePathLiteral(literal) ?? literal.trim();
}
