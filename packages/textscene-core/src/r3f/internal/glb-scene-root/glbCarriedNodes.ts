import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { multiplyTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import { relayLocalKey, type BoneTransport } from '../../../nodes/3d/skeleton3d/poseSample';
import type { RelayLocal } from '../../../nodes/shared/remotetransform/remoteTransforms';
import { pathUnder } from '../../../utils/nodePath';
import { applyOuterLayer, applyRelayPose, declaredPoses } from '../../animation/declaredPose';
import { useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { matrixToTransform3D } from '../../nodeTreeTransforms';
import { prepareGlbJoints, type SeatedAttachment } from './glbBonePoses';
import { glbRows, type GlbObjectEntry, type GlbRow } from './glbHierarchy';
import type { GlbNodeMoves } from './glbNodeMoves';
import { correctionLayer } from './correctionLayer';
import { bakeAbove, drawnLocalOf, nodeLocalOf } from './glbNodeUnits';
import { bakedLocal } from './glbNodeTransform';

/** What a sample moves: a node by its declared pose, or a BoneAttachment3D by the group of its bone. */
interface Carried {
  /** The local the node holds while no clip carries its relay. */
  resting(): Transform3D;
  /** Undefined is a release with no local of its own. */
  place(local: Transform3D | undefined, isMoved: boolean): void;
  /** Lays `correction` outside the local of the node. Undefined takes the last one off. */
  correct(correction: Transform3D | undefined): void;
}

/** A correction stands between an object and its parent, so its basis holds no bake. */
const drawnCorrectionOf = (row: GlbRow, correction: Transform3D) =>
  bakedLocal(correction, false, bakeAbove(row));

function carriedNode(row: GlbRow, target: THREE.Object3D): Carried {
  const pose = declaredPoses.get(target)!;
  const drawn = correctionLayer(target);
  return {
    resting() {
      const scratch = new THREE.Object3D();
      pose.file(scratch);
      return nodeLocalOf(row, matrixToTransform3D(scratch.matrix));
    },
    place(local, isMoved) {
      applyRelayPose(target, pose, local && drawnLocalOf(row, local), isMoved);
    },
    correct(correction) {
      drawn.set(correction && drawnCorrectionOf(row, correction));
      applyOuterLayer(target, pose, correction && drawn.layer);
    },
  };
}

function carriedAttachment({ local: resting, write }: SeatedAttachment): Carried {
  return {
    resting: () => resting,
    place: (local) => write(local ?? resting),
    correct: (correction) => write(correction ? multiplyTransform3D(correction, resting) : resting),
  };
}

/** A node that a relay on a bone moves, by the last sample a clip published. */
class RelayedNode {
  /** Written only by `take`. */
  private last: RelayLocal | null = null;

  constructor(
    readonly path: string,
    private readonly carriedNow: () => Carried | undefined
  ) {}

  /** Null is a release. */
  readonly take = (sample: BoneTransport | null): void => {
    const { last } = this;
    const move = sample && 'correction' in sample ? sample : null;
    const carried = move || last ? this.carriedNow() : undefined;
    if (!carried) return;
    if (last && last.correction !== move?.correction) letGo(carried, last);
    if (move) hold(carried, move);
    this.last = move;
  };

  /** Moves the node a new seating put at rest to its last sample. */
  holdLast(): void {
    const carried = this.last && this.carriedNow();
    if (this.last && carried) hold(carried, this.last);
  }
}

function letGo(carried: Carried, { correction, release }: RelayLocal): void {
  if (correction) carried.correct(undefined);
  else carried.place(release?.(carried.resting()), false);
}

function hold(carried: Carried, { transform, correction }: RelayLocal): void {
  if (correction) carried.correct(transform);
  else carried.place(transform, true);
}

/** An edit seats an attachment anew, so each sample asks for the seat it has now. */
function carriedReader(entries: readonly GlbObjectEntry[], row: GlbRow): () => Carried | undefined {
  if (row.transform) {
    const node = carriedNode(row, row.transform);
    return () => node;
  }
  const { seated } = prepareGlbJoints(entries);
  return () => {
    const attachment = seated.get(row.path);
    return attachment && carriedAttachment(attachment);
  };
}

/**
 * Moves each node of a GLB whose relay rides a bone, on the frames a clip moves that bone.
 *
 * @param seating changes each time the attachments are seated, which puts them at rest
 */
export function useCarriedGlbNodes(
  entries: readonly GlbObjectEntry[],
  rootPath: string | null,
  moves: GlbNodeMoves,
  seating: object | undefined
): void {
  const store = useBoneTransport();
  const relayed = useMemo(() => {
    if (!moves.size) return [];
    const rows = glbRows(entries).filter(({ path }) => moves.get(path)?.isCarried);
    return rows.map((row) => new RelayedNode(row.path, carriedReader(entries, row)));
  }, [entries, moves]);
  useEffect(() => {
    if (rootPath === null) return;
    // The store replays the held sample to a new subscriber.
    const stops = relayed.map(({ path, take }) => {
      const unsubscribe = store.subscribe(relayLocalKey(pathUnder(rootPath, path)), take);
      return () => {
        unsubscribe();
        take(null);
      };
    });
    return () => stops.forEach((stop) => stop());
  }, [store, relayed, rootPath]);
  // Not a new subscription: its release ends the relay in the mixer that also moves the node.
  useEffect(() => relayed.forEach((node) => node.holdLast()), [relayed, seating]);
}
