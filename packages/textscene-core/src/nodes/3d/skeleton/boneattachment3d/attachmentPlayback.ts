import type { LiveTree } from '../../../../r3f/liveSceneTree.js';
import type { ResourceSnapshot } from '../../../../resources/reading';
import { sceneAttachments } from '../../../../r3f/liveNodePatches.js';
import type { NodePatch } from '../../../../r3f/nodePatch.js';
import type { PushedClip } from '../../../../r3f/animation/usePushedWrites.js';
import { sameTransform3D, type Transform3D } from '../../../../godot/math/transform3d.js';
import { replayTransformFlushes } from '../../../../godot/scene/transformFlushes.js';
import { sameData } from '../../../../utils/sameData.js';
import { sameElements } from '../../../../utils/sameElements.js';
import { sameEntries } from '../../../../utils/sameEntries.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import type { MixerLocal, RelayLocal } from '../../../shared/remotetransform/remoteTransforms.js';
import { relayLocalKey, type BoneTransport, type SampledSkeleton } from '../../skeleton3d/poseSample.js';
import type { AttachmentFrame } from './attachmentPoseWrites.js';

interface MixerTargets {
  read(path: string, base: Transform3D, spatial?: boolean): ReturnType<MixerLocal>;
  present: (path: string) => RelayLocal['release'];
}

const NO_FRAMES = new Map<string, AttachmentFrame>();

export function playbackFrames(
  tree: LiveTree,
  snapshot: ResourceSnapshot,
  roots?: ReadonlySet<string>,
  tracks?: readonly string[]
): ReadonlyMap<string, AttachmentFrame> {
  const updates = sceneAttachments(tree, snapshot).updates;
  const frames = updates?.frames ?? NO_FRAMES;
  if (!updates || !roots || !tracks?.length) return frames;
  let selected: Map<string, AttachmentFrame> | undefined;
  for (const path of roots) {
    if (frames.has(path)) continue;
    const frame = updates.spatialFrame(path, tracks);
    if (frame) (selected ??= new Map(frames)).set(path, frame);
  }
  return selected ?? frames;
}

/** All tracked rigs and the rigs their rider notifications can reach, in attachment tree order. */
export function attachmentsForClip(frames: ReadonlyMap<string, AttachmentFrame>, roots: ReadonlySet<string>) {
  const reached = new Set(roots);
  for (const path of reached) {
    const frame = frames.get(path);
    if (!frame) continue;
    for (const target of frame.otherTargets) reached.add(target);
    for (const driver of frame.carried) reached.add(driver.target);
  }
  return new Map([...frames].filter(([path]) => reached.has(path)));
}

export function mixerPlacementInputs(
  frames?: ReadonlyMap<string, AttachmentFrame>,
  tracks?: readonly string[]
) {
  if (!frames?.size || !tracks?.length) return null;
  const all = [...frames.values()];
  const relays = new Set(all.flatMap((frame) => frame.relayTargets));
  const paths = new Set<string>();
  const spatial = new Map<string, Transform3D>();
  for (const path of tracks) {
    if (relays.has(path)) paths.add(path);
    else
      for (const frame of all) {
        const local = frame.spatialLocals().get(path);
        if (local) {
          paths.add(path);
          spatial.set(path, local);
          break;
        }
      }
  }
  return paths.size ? { paths, spatial } : null;
}

type MixerPlacements = ReturnType<typeof mixerPlacementInputs>;

/** The clip keeps its history when a rebuilt tree supplies equivalent pose inputs. */
export function attachmentClips(clip: PushedClip<BoneTransport>, mixer?: MixerTargets) {
  let playing: ReturnType<typeof playAttachments> | undefined;
  return (
    frames?: ReadonlyMap<string, AttachmentFrame>,
    placement: MixerPlacements = null
  ): PushedClip<BoneTransport> => {
    if (!frames?.size) {
      playing = undefined;
      return clip;
    }
    const forTree = () => {
      if (!playing?.useFrames(frames, placement)) playing = playAttachments(clip, frames, mixer, placement);
      return playing.clip;
    };
    return {
      name: clip.name,
      sample: (time, out, returning) => forTree().sample(time, out, returning),
      advanceHeld: (publish, release) => forTree().advanceHeld?.(publish, release),
    };
  };
}

function playAttachments(
  clip: PushedClip<BoneTransport>,
  frames: ReadonlyMap<string, AttachmentFrame>,
  mixer?: MixerTargets,
  placement: MixerPlacements = null
) {
  let sampledAt: number | undefined;
  let movedBack = false;
  const tracked: string[] = [];
  const active = new Map<string, NodePatch>();
  const persistent = new Map<string, BonePoses>();
  const held = new Map<string, SampledSkeleton>();
  const pending = new Set<string>();
  const seen = new Map<string, Transform3D>();
  const writtenTargets = new Set<string>();
  let outputs = new Map<string, RelayLocal>();
  const planFor = (next: ReadonlyMap<string, AttachmentFrame>) => {
    const all = [...next.values()];
    const drivers = new Map(all.flatMap((frame) => frame.carried.map((d) => [d.path, d] as const)));
    const targets = new Set(all.flatMap((frame) => frame.relayTargets));
    const observers = new Set(all.flatMap((frame) => frame.relayObservers));
    const relays =
      targets.size || observers.size
        ? all[0]?.relays?.playback(active, seen, writtenTargets, targets, observers)
        : undefined;
    // Carried drivers already have queued updates. A retained signal and its readers follow mixer order.
    const treeOrder = [...next.keys()].filter((path) => !next.get(path)!.followsMixerOrder);
    const movedSkeletons = new Set<string>();
    if (placement)
      for (const [skeleton, frame] of next) {
        if (!frame.modifiers.skeletonGlobal) continue;
        for (const path of placement.paths) {
          if ((path === skeleton || skeleton.startsWith(path + '/')) && frame.spatialLocals().has(path)) {
            movedSkeletons.add(skeleton);
            break;
          }
        }
      }
    return { drivers, relays, treeOrder, movedSkeletons };
  };
  let plan = planFor(frames);
  const signalled = new Set<string>();
  const poseOf = (path: string) => {
    let pose = persistent.get(path);
    if (!pose) {
      pose = frames.get(path)!.filePose();
      persistent.set(path, pose);
    }
    return pose;
  };
  const track = (path: string, raw?: BoneTransport) => {
    if (!raw || 'drawn' in raw || 'correction' in raw) return;
    frames.get(path)!.applyTracks(raw, poseOf(path));
    tracked.push(path);
  };
  type Publish = (path: string, value: BoneTransport) => void;
  const update = (path: string, publish?: Publish) => {
    const frame = frames.get(path)!;
    const sample = frame.sample(
      poseOf(path),
      active,
      poseOf,
      (target, bone, transform) => {
        poseOf(target).setGlobalPose(bone, transform);
        signalled.add(target);
      },
      plan.movedSkeletons.has(path)
    );
    if (sample.drawn.didWrite) {
      for (const rider of frame.retainedRiders) {
        held.set(rider, sample);
        publish?.(rider, sample);
      }
      for (const path of frame.notifications) pending.add(path);
    }
    return sample;
  };
  const forTarget = (path: string, local: RelayLocal) => {
    const release = !local.correction && mixer?.present(path);
    return release ? { ...local, release } : local;
  };
  const display = (publish?: Publish, release?: (path: string) => void) => {
    if (!plan.relays) return;
    const next = plan.relays.locals();
    if (publish) {
      for (const [path, local] of next) {
        const previous = outputs.get(path);
        if (
          previous?.correction !== local.correction ||
          !sameTransform3D(previous.transform, local.transform)
        )
          publish(relayLocalKey(path), forTarget(path, local));
      }
    }
    if (release) for (const path of outputs.keys()) if (!next.has(path)) release(relayLocalKey(path));
    outputs = next;
  };
  const advance = (publish?: Publish, release?: (path: string) => void) => {
    if (!pending.size && !signalled.size) return;
    const queue = [...pending];
    pending.clear();
    const due = [...signalled];
    signalled.clear();
    const previousLocals = plan.relays && new Map(active);
    const previousVisuals = plan.relays && new Map(seen);
    const dirty = new Map(due.map((path) => [path, poseOf(path).copy()]));
    const write = (path: string) => {
      const driver = plan.drivers.get(path)!;
      const pose = poseOf(driver.target);
      if (!dirty.has(driver.target)) dirty.set(driver.target, pose.copy());
      driver.write(pose, active);
    };
    const nextQueue = plan.relays
      ? plan.relays.flush(queue, 3, write)
      : replayTransformFlushes(queue, 1, write);
    for (const path of nextQueue) pending.add(path);
    let changed = false;
    for (const [path, before] of dirty) {
      const last = held.get(path);
      const next = update(path, publish);
      if (
        !last ||
        !next.drawn.samePose(last.drawn) ||
        !sameEntries(next.locals, last.locals, sameTransform3D)
      ) {
        held.set(path, next);
        publish?.(path, next);
        changed = true;
      }
      changed ||= !before.samePose(poseOf(path));
    }
    if (publish) display(publish, release);
    if (previousLocals && previousVisuals)
      changed ||=
        !sameEntries(previousLocals, active, sameData) ||
        !sameEntries(previousVisuals, seen, sameTransform3D);
    if (!changed && sameElements(queue, [...pending]) && sameElements(due, [...signalled])) {
      pending.clear();
      signalled.clear();
    }
  };
  const projected: PushedClip<BoneTransport> = {
    name: clip.name,
    advanceHeld: advance,
    sample(time, out, movesBack) {
      clip.sample(time, out, movesBack);
      if (!out.size) {
        if (sampledAt === undefined) return;
        sampledAt = undefined;
        active.clear();
        outputs.clear();
        writtenTargets.clear();
        seen.clear();
        persistent.clear();
        signalled.clear();
        held.clear();
        pending.clear();
        plan = planFor(frames);
        return;
      }
      if (time !== sampledAt || movesBack !== movedBack) {
        sampledAt = time;
        movedBack = movesBack;
        if (mixer) {
          if (placement)
            for (const [path, base] of placement.spatial) {
              const transform = mixer.read(
                path,
                (active.get(path)?.transform as Transform3D | undefined) ?? base,
                true
              );
              if (transform) active.set(path, { transform });
            }
          plan.relays?.sampleTargets(mixer.read, pending);
        }
        advance();
        // The mixer writes every tracked bone before Skeleton3D emits its deferred update.
        tracked.length = 0;
        for (const path of plan.treeOrder) track(path, out.get(path));
        if (plan.treeOrder.length !== frames.size) {
          for (const [path, raw] of out) if (frames.get(path)?.followsMixerOrder) track(path, raw);
        }
        for (const path of tracked) held.set(path, update(path));
      }
      for (const [path, sample] of held) out.set(path, sample);
      if (plan.relays) {
        display();
        for (const [path, relayLocal] of outputs) out.set(relayLocalKey(path), forTarget(path, relayLocal));
      }
    },
  };
  return {
    clip: projected,
    useFrames(next: ReadonlyMap<string, AttachmentFrame>, nextPlacement: MixerPlacements) {
      if (next === frames) return true;
      if (!sameElements([...next.keys()], [...frames.keys()])) return false;
      for (const [path, frame] of next) {
        const old = frames.get(path)!;
        if (
          !frame.drawn.samePose(old.drawn) ||
          !frame.filePose().samePose(old.filePose()) ||
          !sameData(frame.playbackInputs(), old.playbackInputs())
        )
          return false;
      }
      placement = nextPlacement;
      plan = planFor(next);
      frames = next;
      return true;
    },
  };
}
