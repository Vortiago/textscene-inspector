import type { LiveScenePass } from '../../../../r3f/liveScenePass.js';
import { liveScenePassResults } from '../../../../r3f/liveScenePass.js';
import { liveNodePatches } from '../../../../r3f/liveNodePatches.js';
import type { NodePatch } from '../../../../r3f/nodePatch.js';
import type { PushedClip } from '../../../../r3f/animation/usePushedWrites.js';
import type { BoneSample } from '../../skeleton3d/poseSample.js';
import { attachmentBindings } from './attachmentBindings.js';
import type { AttachmentFrame, CarriedDriver } from './attachmentPoseWrites.js';

const NO_DRIVERS: readonly CarriedDriver[] = [];
const NO_FRAMES = new Map<string, AttachmentFrame>();

export const playbackFrames: LiveScenePass<AttachmentFrame> = (tree, snapshot) =>
  attachmentBindings(tree, liveScenePassResults(liveNodePatches, tree, snapshot)).updates?.frames ??
  NO_FRAMES;

/** The rig paths a bone clip can affect, in source-before-target order. An edge back to
 * a rig already being visited reads the seats held from the preceding sample. */
export function attachmentsForClip(frames: ReadonlyMap<string, AttachmentFrame>, roots: ReadonlySet<string>) {
  const seen = new Set<string>();
  const postorder: [string, AttachmentFrame][] = [];
  const visit = (path: string) => {
    const frame = frames.get(path);
    if (!frame || seen.has(path)) return;
    seen.add(path);
    for (const driver of frame.carried) visit(driver.target);
    postorder.push([path, frame]);
  };
  for (const path of [...frames.keys()].reverse()) {
    if (roots.has(path)) visit(path);
  }
  return new Map(postorder.reverse());
}

/** The selected clip owns its sampled seats. The ordinary push store releases both
 * directly sampled rigs and rigs reached through an external driver when the clip stops. */
export function clipWithAttachments(
  clip: PushedClip<BoneSample>,
  frames?: ReadonlyMap<string, AttachmentFrame>
): PushedClip<BoneSample> {
  if (!frames?.size) return clip;
  const active = new Map<string, NodePatch>();
  const last = new Set<string>();
  const rank = new Map([...frames.keys()].map((path, index) => [path, index]));
  type Pending = Map<string, Set<CarriedDriver>>;
  let deferred: Pending | undefined;
  return {
    name: clip.name,
    sample(time, out, returning) {
      clip.sample(time, out, returning);
      if (!out.size) {
        active.clear();
        deferred = undefined;
        last.clear();
        return;
      }
      let incoming = deferred;
      deferred = undefined;
      for (const [path, frame] of frames) {
        const direct = out.get(path);
        if (direct && 'drawn' in direct) continue;
        const queued = incoming?.get(path);
        if (!direct && !queued) {
          if (last.delete(path)) frame.release(active);
          continue;
        }
        last.add(path);
        const result = frame.sample(direct, queued ? [...queued].reverse() : NO_DRIVERS, active);
        out.set(path, result);
        if (!result.drawn.didWrite) continue;
        for (const driver of frame.carried) {
          if (driver.target === path) continue;
          const next =
            rank.get(driver.target)! < rank.get(path)! ? (deferred ??= new Map()) : (incoming ??= new Map());
          const target = next.get(driver.target) ?? new Set();
          target.add(driver);
          next.set(driver.target, target);
        }
      }
    },
  };
}
