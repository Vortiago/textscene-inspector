import { useEffect, useMemo } from 'react';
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
import { flushedAt } from '../../writeOrder';
import { correctorOf } from './corrector';
import { bakeAbove, drawnLocalOf, nodeLocalOf } from './glbNodeUnits';
import { bakedLocal } from './glbNodeTransform';

/** What a sample moves: a node by its declared pose, or a BoneAttachment3D by the group of its bone. */
interface Carried {
  /** The local the node holds while no clip carries its relay. */
  resting(): Transform3D;
  /** Undefined is a release with no local of its own. Zero `writtenAt` is any release. */
  place(local: Transform3D | undefined, writtenAt: number): void;
  /** Lays `correction` outside the local of the node. Undefined takes the last one off. */
  correct(correction: Transform3D | undefined): void;
}

/** A correction stands between an object and its parent, so its basis holds no bake. */
const drawnCorrectionOf = (row: GlbRow, correction: Transform3D) =>
  bakedLocal(correction, false, bakeAbove(row));

function carriedNode(row: GlbRow, target: THREE.Object3D): Carried {
  const pose = declaredPoses.get(target)!;
  const correct = correctorOf(target);
  return {
    resting() {
      const scratch = new THREE.Object3D();
      pose.file(scratch);
      return nodeLocalOf(row, matrixToTransform3D(scratch.matrix));
    },
    place(local, writtenAt) {
      applyRelayPose(target, pose, local && drawnLocalOf(row, local), writtenAt);
    },
    correct: (correction) => correct(correction && drawnCorrectionOf(row, correction)),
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

  /** `placeNow` tells the place of the sample in the order of all writes. */
  constructor(
    private readonly carriedNow: () => Carried | undefined,
    private readonly placeNow: () => number
  ) {}

  /** Null is a release. */
  readonly take = (sample: BoneTransport | null): void => {
    const { last } = this;
    const move = sample && 'correction' in sample ? sample : null;
    // Before the return: an attachment with no seat has to forget the sample too.
    this.last = move;
    const carried = move || last ? this.carriedNow() : undefined;
    if (!carried) return;
    if (last && last.correction !== move?.correction) letGo(carried, last);
    if (move) hold(carried, move, this.placeNow());
  };

  /** Moves the node a new seating put at rest to its last sample. */
  holdLast(): void {
    const carried = this.last && this.carriedNow();
    if (this.last && carried) hold(carried, this.last, this.placeNow());
  }
}

function letGo(carried: Carried, { correction, release }: RelayLocal): void {
  if (correction) carried.correct(undefined);
  else carried.place(release?.(carried.resting()), 0);
}

function hold(carried: Carried, { transform, correction }: RelayLocal, writtenAt: number): void {
  if (correction) carried.correct(transform);
  else carried.place(transform, writtenAt);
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

type BoneTransportStore = ReturnType<typeof useBoneTransport>;

/** The relays that ride the bones of a clip, for the nodes of one GLB. */
class GlbRelays {
  /** Written only by `start` and `release`. By the path below the GLB root. */
  private readonly running = new Map<string, { node: RelayedNode; unsubscribe: () => void }>();

  constructor(
    private readonly store: BoneTransportStore,
    private readonly entries: readonly GlbObjectEntry[],
    private readonly rootPath: string
  ) {}

  /** A relay that `moves` still names runs on: its release ends it in the mixer that also moves the node. */
  follow(moves: GlbNodeMoves): void {
    for (const path of this.running.keys()) if (!moves.get(path)?.isCarried) this.release(path);
    if (!moves.size) return;
    for (const row of glbRows(this.entries)) {
      if (moves.get(row.path)?.isCarried && !this.running.has(row.path)) this.start(row);
    }
  }

  private start(row: GlbRow): void {
    const key = relayLocalKey(pathUnder(this.rootPath, row.path));
    const placeNow = () => flushedAt(this.store.writtenAt(key));
    const node = new RelayedNode(carriedReader(this.entries, row), placeNow);
    // The store replays the held sample to a new subscriber.
    this.running.set(row.path, { node, unsubscribe: this.store.subscribe(key, node.take) });
  }

  private release(path: string): void {
    const { node, unsubscribe } = this.running.get(path)!;
    this.running.delete(path);
    unsubscribe();
    node.take(null);
  }

  holdLast(): void {
    for (const { node } of this.running.values()) node.holdLast();
  }

  stop(): void {
    for (const path of this.running.keys()) this.release(path);
  }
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
  const relays = useMemo(
    () => (rootPath === null ? null : new GlbRelays(store, entries, rootPath)),
    [store, entries, rootPath]
  );
  useEffect(() => () => relays?.stop(), [relays]);
  useEffect(() => relays?.follow(moves), [relays, moves]);
  useEffect(() => relays?.holdLast(), [relays, seating]);
}
