import type { LiveScenePass } from '../../../../r3f/liveScenePass.js';
import { liveScenePassResults } from '../../../../r3f/liveScenePass.js';
import { liveNodePatches } from '../../../../r3f/liveNodePatches.js';
import type { NodePatch } from '../../../../r3f/nodePatch.js';
import type { PushedClip } from '../../../../r3f/animation/usePushedWrites.js';
import { sameTransform3D } from '../../../../godot/math/transform3d.js';
import { replayTransformFlushes } from '../../../../godot/scene/transformFlushes.js';
import { sameData } from '../../../../utils/sameData.js';
import { sameElements } from '../../../../utils/sameElements.js';
import { sameEntries } from '../../../../utils/sameEntries.js';
import type { AnimatedPose, BonePoses } from '../../skeleton3d/skeletonPose.js';
import type { BoneSample, SampledSkeleton } from '../../skeleton3d/poseSample.js';
import { attachmentBindings } from './attachmentBindings.js';
import type { AttachmentFrame, CarriedDriver } from './attachmentPoseWrites.js';

const NO_FRAMES = new Map<string, AttachmentFrame>();

export const playbackFrames: LiveScenePass<AttachmentFrame> = (tree, snapshot) =>
  attachmentBindings(tree, liveScenePassResults(liveNodePatches, tree, snapshot)).updates?.frames ??
  NO_FRAMES;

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

/** The transport owns its history until stop. A rebuilt tree can replace equivalent inputs on the next draw. */
export function attachmentClips(clip: PushedClip<BoneSample>) {
  let playing: ReturnType<typeof playAttachments> | undefined;
  return (frames?: ReadonlyMap<string, AttachmentFrame>): PushedClip<BoneSample> => {
    if (!frames?.size) {
      playing = undefined;
      return clip;
    }
    const forTree = () => {
      if (!playing?.useFrames(frames)) playing = playAttachments(clip, frames);
      return playing.clip;
    };
    return {
      name: clip.name,
      sample: (time, out, returning) => forTree().sample(time, out, returning),
      advanceHeld: (publish) => forTree().advanceHeld?.(publish),
    };
  };
}

function playAttachments(clip: PushedClip<BoneSample>, frames: ReadonlyMap<string, AttachmentFrame>) {
  let sampledAt: number | undefined;
  let returnPass = false;
  const active = new Map<string, NodePatch>();
  const persistent = new Map<string, BonePoses>();
  const held = new Map<string, SampledSkeleton>();
  const pending = new Set<CarriedDriver>();
  const signalled = new Set<string>();
  const poseOf = (path: string) => {
    let pose = persistent.get(path);
    if (!pose) {
      pose = frames.get(path)!.filePose();
      persistent.set(path, pose);
    }
    return pose;
  };
  const update = (path: string, raw?: AnimatedPose) => {
    const frame = frames.get(path)!;
    const sample = frame.sample(poseOf(path), active, raw, (target, bone, transform) => {
      poseOf(target).setGlobalPose(bone, transform);
      signalled.add(target);
    });
    if (sample.drawn.didWrite) {
      for (const driver of frame.carried) pending.add(driver);
    }
    return sample;
  };
  const advance = (publish?: (path: string, sample: SampledSkeleton) => void) => {
    if (!pending.size && !signalled.size) return;
    const queue = [...pending];
    pending.clear();
    const due = [...signalled];
    signalled.clear();
    const dirty = new Map(due.map((path) => [path, poseOf(path).copy()]));
    replayTransformFlushes(queue, 1, (driver) => {
      const pose = poseOf(driver.target);
      if (!dirty.has(driver.target)) dirty.set(driver.target, pose.copy());
      driver.write(pose, active);
    });
    let changed = false;
    for (const [path, before] of dirty) {
      const last = held.get(path);
      const next = update(path);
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
    if (!changed && sameElements(queue, [...pending]) && sameElements(due, [...signalled])) {
      pending.clear();
      signalled.clear();
    }
  };
  const projected: PushedClip<BoneSample> = {
    name: clip.name,
    advanceHeld: advance,
    sample(time, out, returning) {
      clip.sample(time, out, returning);
      if (!out.size) {
        sampledAt = undefined;
        active.clear();
        persistent.clear();
        signalled.clear();
        held.clear();
        pending.clear();
        return;
      }
      if (time !== sampledAt || returning !== returnPass) {
        sampledAt = time;
        returnPass = returning;
        advance();
        for (const path of frames.keys()) {
          const raw = out.get(path);
          if (raw && !('drawn' in raw)) held.set(path, update(path, raw));
        }
      }
      for (const [path, sample] of held) out.set(path, sample);
    },
  };
  return {
    clip: projected,
    useFrames(next: ReadonlyMap<string, AttachmentFrame>) {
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
      if (pending.size) {
        const byPath = new Map(
          [...next.values()].flatMap((frame) => frame.carried.map((d) => [d.path, d] as const))
        );
        const previous = [...pending];
        pending.clear();
        for (const driver of previous) pending.add(byPath.get(driver.path)!);
      }
      frames = next;
      return true;
    },
  };
}
