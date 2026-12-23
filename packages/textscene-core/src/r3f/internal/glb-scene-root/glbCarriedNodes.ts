import { useEffect } from 'react';
import * as THREE from 'three';
import { multiplyTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import { relayLocalKey, type BoneTransport } from '../../../nodes/3d/skeleton3d/poseSample';
import type { RelayLocal } from '../../../nodes/shared/remotetransform/remoteTransforms';
import { pathUnder } from '../../../utils/nodePath';
import { applyRelayPose, declaredPoses } from '../../animation/declaredPose';
import { useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { matrixToTransform3D } from '../../nodeTreeTransforms';
import { prepareGlbJoints, type SeatedAttachment } from './glbBonePoses';
import { glbRows, type GlbObjectEntry, type GlbRow } from './glbHierarchy';
import type { GlbNodeMoves } from './glbNodeMoves';
import { drawnLocalOf, nodeLocalOf } from './glbNodeUnits';

/** What a sample moves: a node by its declared pose, or a BoneAttachment3D by the group of its bone. */
interface Carried {
  /** The local the node holds while no clip carries its relay. */
  resting(): Transform3D;
  /** Undefined is a release with no local of its own. */
  place(local: Transform3D | undefined, isMoved: boolean): void;
}

function carriedNode(row: GlbRow, target: THREE.Object3D): Carried {
  return {
    resting() {
      const scratch = new THREE.Object3D();
      declaredPoses.get(target)!.file(scratch);
      return nodeLocalOf(row, matrixToTransform3D(scratch.matrix));
    },
    place(local, isMoved) {
      applyRelayPose(target, declaredPoses.get(target)!, local && drawnLocalOf(row, local), isMoved);
    },
  };
}

function carriedAttachment({ local: resting, write }: SeatedAttachment): Carried {
  return { resting: () => resting, place: (local) => write(local ?? resting) };
}

/** Takes the samples a clip publishes for a relay, and null for a release. */
function takeSamples(carriedNow: () => Carried | undefined): (sample: BoneTransport | null) => void {
  let last: RelayLocal | null = null;
  return (sample) => {
    const move = sample && 'correction' in sample ? sample : null;
    const carried = move || last ? carriedNow() : undefined;
    if (!carried) return;
    const local = move
      ? move.correction
        ? multiplyTransform3D(move.transform, carried.resting())
        : move.transform
      : last!.release?.(carried.resting());
    carried.place(local, move !== null);
    last = move;
  };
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

/** Moves each node of a GLB whose relay rides a bone, on the frames a clip moves that bone. */
export function useCarriedGlbNodes(
  entries: readonly GlbObjectEntry[],
  rootPath: string | null,
  moves: GlbNodeMoves
): void {
  const store = useBoneTransport();
  useEffect(() => {
    if (rootPath === null || !moves.size) return;
    const stops = glbRows(entries).flatMap((row) => {
      if (!moves.get(row.path)?.isCarried) return [];
      const take = takeSamples(carriedReader(entries, row));
      const unsubscribe = store.subscribe(relayLocalKey(pathUnder(rootPath, row.path)), take);
      return () => {
        unsubscribe();
        take(null);
      };
    });
    return () => stops.forEach((stop) => stop());
  }, [store, entries, rootPath, moves]);
}
