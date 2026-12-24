import { perObject } from '@textscene/utils/perObject';
import type { LiveTree } from '../../../../r3f/liveSceneTree.js';
import type { ResourceSnapshot } from '../../../../resources/reading';
import { sceneAttachments } from '../../../../r3f/liveNodePatches.js';
import type { NodePatch } from '../../../../r3f/nodePatch.js';
import type { IsCovered, PushedClip } from '../../../../r3f/animation/usePushedWrites.js';
import { sameTransform3D, type Transform3D } from '../../../../godot/math/transform3d.js';
import { replayTransformFlushes } from '../../../../godot/scene/transformFlushes.js';
import { sameData } from '../../../../utils/sameData.js';
import { sameElements } from '../../../../utils/sameElements.js';
import { sameEntries } from '../../../../utils/sameEntries.js';
import { ModifierPlayback, type BonePoses, type AnimatedPose } from '../../skeleton3d/skeletonPose.js';
import type {
  FlushListener,
  MixerLocal,
  RelayLocal,
} from '../../../shared/remotetransform/remoteTransforms.js';
import { relayLocalKey, type BoneTransport, type SampledSkeleton } from '../../skeleton3d/poseSample.js';
import type { AttachmentFrame } from './attachmentPoseWrites.js';
import { LateWrites } from './lateWrites.js';

interface MixerTargets {
  blendsBones?: boolean;
  read(path: string, base: Transform3D, spatial?: boolean): ReturnType<MixerLocal>;
  releaseOf?(path: string): RelayLocal['release'];
}

type Frames = ReadonlyMap<string, AttachmentFrame>;
type Playback = { frames: Frames };
const EMPTY: Playback = { frames: new Map() };
const withFrames = perObject((frames: Frames) => ({ frames }));

export function samePlayback(a: Playback, b: Playback) {
  return sameEntries(a.frames, b.frames);
}

export function playbackFrames(
  tree: LiveTree,
  snapshot: ResourceSnapshot,
  roots?: ReadonlySet<string>,
  tracks?: readonly string[],
  imported?: ReadonlyMap<string, unknown>
): Playback {
  const { updates, spatialFrame } = sceneAttachments(tree, snapshot);
  if (!roots) return updates ? withFrames(updates.frames) : EMPTY;
  const reached = new Set(roots);
  let frames = updates?.frames ?? EMPTY.frames;
  if (imported && updates) {
    const riders = updates.riderFrames(roots, imported);
    if (riders.size) {
      frames = new Map([...frames, ...riders]);
      for (const path of riders.keys()) reached.add(path);
    }
  }
  if (tracks?.length && spatialFrame) {
    const tracked = new Set(tracks);
    let selected: Map<string, AttachmentFrame> | undefined;
    for (const path of reached) {
      if (frames.has(path)) continue;
      const frame = spatialFrame(path, tracked);
      if (frame) (selected ??= new Map(frames)).set(path, frame);
    }
    frames = selected ?? frames;
  }
  // A rider notification can reach another rig. Preserve attachment tree order.
  for (const path of reached) {
    const frame = frames.get(path);
    if (!frame) continue;
    for (const target of frame.otherTargets) reached.add(target);
    for (const driver of frame.carried) reached.add(driver.target);
  }
  const selected = new Map<string, AttachmentFrame>();
  for (const [path, frame] of frames) if (reached.has(path)) selected.set(path, frame);
  return selected.size === frames.size ? withFrames(frames) : { frames: selected };
}

export function mixerPlacementInputs(playback?: Playback, tracks?: readonly string[]) {
  if (!playback?.frames.size || !tracks?.length) return null;
  const relays = new Set<string>();
  const bases = new Map<string, Transform3D>();
  for (const frame of playback.frames.values()) {
    for (const path of frame.relayTargets) relays.add(path);
    for (const [path, local] of frame.spatialLocals()) {
      if (!bases.has(path)) bases.set(path, local);
    }
  }
  const paths = new Set<string>();
  const spatial = new Map<string, Transform3D>();
  for (const path of tracks) {
    const base = bases.get(path);
    if (relays.has(path)) paths.add(path);
    else if (base) {
      paths.add(path);
      spatial.set(path, base);
    }
  }
  return paths.size ? { paths, spatial } : null;
}

type MixerPlacements = ReturnType<typeof mixerPlacementInputs>;

/** What a driver keeps when an edit changes its clip, so that the new clip goes on from the last one. */
export interface KeptPlayback {
  /** The history of the modifiers of each skeleton. */
  readonly played: Map<string, ModifierPlayback>;
  /** Written only by `attachmentClips`: the frames of the last clip. */
  frames?: Frames;
}

/** The clip keeps its history when a rebuilt tree supplies equivalent pose inputs. */
export function attachmentClips(
  clip: PushedClip<BoneTransport>,
  mixer?: MixerTargets,
  kept: KeptPlayback = { played: new Map() }
) {
  let playing: ReturnType<typeof playAttachments> | undefined;
  return (playback?: Playback, placement: MixerPlacements = null): PushedClip<BoneTransport> => {
    if (!playback?.frames.size) {
      playing = undefined;
      return clip;
    }
    const forTree = () => {
      if (!playing?.useFrames(playback, placement))
        playing = playAttachments(clip, playback, mixer, placement, kept);
      kept.frames = playback.frames;
      return playing.clip;
    };
    return {
      name: clip.name,
      resolve: forTree,
      sample: (time, out, returning, step) => forTree().sample(time, out, returning, step),
      advanceHeld: (publish, release, isCovered) => forTree().advanceHeld?.(publish, release, isCovered),
      land: (publish, release, isCovered) => forTree().land?.(publish, release, isCovered),
      isTurning: (isCovered) => forTree().isTurning?.(isCovered) ?? false,
      isBehind: (key) => playing?.clip.isBehind?.(key) ?? false,
    };
  };
}

/** Relays that push each other in a cycle never rest. A chain of relays needs one flush for three of them. */
const MOST_FLUSHES_TO_REST = 32;

function sameInputs(a: AttachmentFrame, b: AttachmentFrame): boolean {
  return (
    a.drawn.samePose(b.drawn) &&
    a.filePose().samePose(b.filePose()) &&
    sameData(a.playbackInputs(), b.playbackInputs())
  );
}

function playAttachments(
  clip: PushedClip<BoneTransport>,
  playback: Playback,
  mixer: MixerTargets | undefined,
  placement: MixerPlacements,
  { played, frames: lastFrames }: KeptPlayback
) {
  let { frames } = playback;
  /** The frames of the clip before this one, cleared by the first sample. */
  let replaced = lastFrames;
  let hasSample = false;
  /** Filled by `track`, cleared by a sample that writes tracks: the skeletons with a track or a reader. */
  const tracked: string[] = [];
  const late = new LateWrites();
  const heard: FlushListener = {
    queued: (listener, movedTarget) => late.queue(listener, relayLocalKey(movedTarget)),
    wrote: (relay, target) => late.write(relay, relayLocalKey(target)),
  };
  const mixedBones = mixer?.blendsBones ? new Map<string, AnimatedPose['bones']>() : undefined;
  const active = new Map<string, NodePatch>();
  const spatialWrites = new Map<string, { mixed: NodePatch; previous: NodePatch | undefined }>();
  const persistent = new Map<string, BonePoses>();
  const held = new Map<string, SampledSkeleton>();
  const pending = new Set<string>();
  const seen = new Map<string, Transform3D>();
  const writtenTargets = new Set<string>();
  let outputs = new Map<string, RelayLocal>();
  const planFor = ({ frames: next }: Playback) => {
    const all = [...next.values()];
    const drivers = new Map(all.flatMap((frame) => frame.carried.map((d) => [d.path, d] as const)));
    const targets = new Set(all.flatMap((frame) => frame.relayTargets));
    const observers = new Set(all.flatMap((frame) => frame.relayObservers));
    const relays =
      targets.size || observers.size
        ? all[0]?.relays?.playback(active, seen, writtenTargets, targets, observers, heard)
        : undefined;
    // Carried drivers already have queued updates. A retained signal and its readers follow mixer order.
    const treeOrder = [...next.keys()].filter((path) => !next.get(path)!.followsMixerOrder);
    const movedSkeletons = new Set<string>();
    if (placement)
      for (const [skeleton, frame] of next) {
        if (!frame.modifiers.skeletonGlobal) continue;
        for (const path of frame.spatialLocals().keys()) {
          if (placement.paths.has(path) && (path === skeleton || skeleton.startsWith(path + '/'))) {
            movedSkeletons.add(skeleton);
            break;
          }
        }
      }
    return { drivers, relays, treeOrder, movedSkeletons };
  };
  let plan = planFor(playback);
  /** The skeletons that a signal of another one moved. */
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
    tracked.push(path);
    mixedBones?.set(path, raw.bones);
    frames.get(path)!.applyTracks(raw, poseOf(path));
  };
  function releaseBoneChannels(out: ReadonlyMap<string, BoneTransport>) {
    if (!mixedBones) return;
    for (const [path, previous] of mixedBones) {
      const raw = out.get(path);
      const frame = frames.get(path)!;
      if (!raw || !('bones' in raw)) {
        persistent.delete(path);
        played.delete(path);
        const sample = held.get(path);
        held.delete(path);
        if (sample) {
          for (const [rider, local] of sample.locals) {
            if (active.get(rider)?.transform === local) active.delete(rider);
          }
          for (const rider of frame.retainedRiders) {
            if (held.get(rider) === sample) held.delete(rider);
          }
        }
        continue;
      }
      const pose = poseOf(path);
      for (const [name, before] of previous) {
        const next = raw.bones.get(name);
        const position = before.position && !next?.position;
        const rotation = before.rotation && !next?.rotation;
        const scale = before.scale && !next?.scale;
        if (!position && !rotation && !scale) continue;
        const index = pose.findBone(name);
        if (index < 0) continue;
        const bone = pose.rig.bones[index]!;
        if (position) pose.setPosePosition(index, bone.position);
        if (rotation) pose.setPoseRotation(index, bone.rotation);
        if (scale) pose.setPoseScale(index, bone.scale);
      }
    }
    mixedBones.clear();
  }
  type Publish = (path: string, value: BoneTransport) => void;
  const update = (path: string, publish?: Publish, step?: AnimatedPose['step']) => {
    let playback = played.get(path);
    if (!playback) {
      playback = new ModifierPlayback();
      played.set(path, playback);
    }
    const frame = frames.get(path)!;
    const sample = frame.sample(
      poseOf(path),
      active,
      playback,
      step,
      poseOf,
      (target, bone, transform) => {
        poseOf(target).setGlobalPose(bone, transform);
        signalled.add(target);
        late.queue(target, path);
      },
      plan.movedSkeletons.has(path)
    );
    if (sample.drawn.didWrite) {
      for (const rider of frame.retainedRiders) {
        late.pass(path, rider);
        held.set(rider, sample);
        publish?.(rider, sample);
      }
      for (const listener of frame.notifications) {
        pending.add(listener);
        late.queue(listener, path);
      }
    }
    return sample;
  };
  const forTarget = (path: string, local: RelayLocal) => {
    const release = local.correction ? undefined : mixer?.releaseOf?.(path);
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
  const flush = (publish?: Publish, release?: (path: string) => void) => {
    if (!pending.size && !signalled.size) return;
    const queue = [...pending];
    pending.clear();
    const due = [...signalled];
    for (const path of due) late.write(path, path);
    signalled.clear();
    const previousLocals = plan.relays && new Map(active);
    const previousVisuals = plan.relays && new Map(seen);
    const dirty = new Map(due.map((path) => [path, poseOf(path).copy()]));
    const write = (path: string) => {
      const driver = plan.drivers.get(path)!;
      const pose = poseOf(driver.target);
      if (!dirty.has(driver.target)) dirty.set(driver.target, pose.copy());
      late.write(path, driver.target);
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
  const untilAtRest = (flushOnce: () => void) => {
    for (let left = MOST_FLUSHES_TO_REST; left > 0 && (pending.size || signalled.size); left--) flushOnce();
  };
  const redraw = (isCovered: IsCovered) => {
    late.redraw(isCovered);
    if (!replaced) return;
    for (const [path, frame] of frames) {
      const last = replaced.get(path);
      if (last && !sameInputs(frame, last)) late.move(path);
    }
  };
  const readMixer = (mixer: MixerTargets, out: ReadonlyMap<string, BoneTransport>) => {
    // Release the last mix before reading unkeyed channels, keeping any later attachment write.
    for (const [path, { mixed, previous }] of spatialWrites) {
      if (active.get(path) !== mixed) continue;
      if (previous) active.set(path, previous);
      else active.delete(path);
    }
    spatialWrites.clear();
    releaseBoneChannels(out);
    if (placement)
      for (const [path, base] of placement.spatial) {
        const previous = active.get(path);
        const transform = mixer.read(path, (previous?.transform as Transform3D | undefined) ?? base, true);
        if (!transform) continue;
        const mixed = { transform };
        spatialWrites.set(path, { mixed, previous });
        active.set(path, mixed);
      }
    plan.relays?.sampleTargets((path, base) => mixer.read(path, base), pending);
  };
  const trackAll = (out: ReadonlyMap<string, BoneTransport>) => {
    for (const path of plan.treeOrder) track(path, out.get(path));
    if (plan.treeOrder.length === frames.size) return;
    for (const [path, raw] of out) if (frames.get(path)?.followsMixerOrder) track(path, raw);
  };
  const projected: PushedClip<BoneTransport> = {
    name: clip.name,
    advanceHeld(publish, release, isCovered) {
      late.begin(isCovered);
      flush(publish, release);
    },
    land(publish, release, isCovered) {
      untilAtRest(() => {
        late.begin(isCovered);
        flush(publish, release);
      });
    },
    isBehind: (key) => late.isBehind(key),
    isTurning: (isCovered) => tracked.some((path) => played.get(path)?.isTurning && !isCovered(path)),
    sample(time, out, movesBack, step) {
      // animation_player.cpp:357-358, 805-807
      const { isCovered, isRedrawn } = step;
      const writesTracks = !isCovered || isRedrawn;
      if (writesTracks) tracked.length = 0;
      clip.sample(time, out, movesBack, step);
      if (!out.size) {
        if (!hasSample) return;
        hasSample = false;
        active.clear();
        spatialWrites.clear();
        mixedBones?.clear();
        outputs.clear();
        writtenTargets.clear();
        seen.clear();
        persistent.clear();
        played.clear();
        signalled.clear();
        held.clear();
        pending.clear();
        plan = planFor(playback);
        return;
      }
      // A modifier without a track gets no time, so a turn from before would never end.
      if (!hasSample) for (const path of played.keys()) if (!out.has(path)) played.delete(path);
      hasSample = true;
      if (!isCovered) late.renew();
      else if (isRedrawn) redraw(isCovered);
      else late.begin(isCovered);
      replaced = undefined;
      if (mixer && writesTracks) readMixer(mixer, out);
      flush();
      // The mixer writes every tracked bone before Skeleton3D emits its deferred update.
      if (writesTracks) trackAll(out);
      for (const path of tracked)
        if (writesTracks || !isCovered(path)) held.set(path, update(path, undefined, step));
      if (isRedrawn) untilAtRest(flush);
      for (const [path, sample] of held) out.set(path, sample);
      if (plan.relays) {
        display();
        for (const [path, relayLocal] of outputs) out.set(relayLocalKey(path), forTarget(path, relayLocal));
      }
    },
  };
  return {
    clip: projected,
    useFrames(selection: Playback, nextPlacement: MixerPlacements) {
      if (selection === playback) return true;
      const next = selection.frames;
      if (!sameElements([...next.keys()], [...frames.keys()])) return false;
      for (const [path, frame] of next) {
        if (!sameInputs(frame, frames.get(path)!)) return false;
      }
      placement = nextPlacement;
      playback = selection;
      plan = planFor(playback);
      frames = next;
      return true;
    },
  };
}
