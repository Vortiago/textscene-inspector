import { Euler, type Object3D, type Quaternion } from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Transform3D } from '../../../godot/math/transform3d.js';
import { applyPlacedParts, placedLocalParts, type NodeTransformParts } from '../../nodeTransform.js';
import { declaredPoses } from '../declaredPose.js';
import {
  restorePose,
  restoreSnapshot,
  showSnapshot,
  snapshotPose,
  type PoseSnapshot,
} from '../poseSnapshot.js';

interface Relay {
  place: NodeTransformParts;
  /** The place of its driver in the order of all writes. */
  writtenAt: number;
}

interface ObjectWriters {
  /** The object alone, as the set that `showAgain` takes. */
  itself: ReadonlySet<Object3D>;
  holders: readonly MovedTargets[];
  /** The relay that places an object with no declared pose, which replays its own relay. */
  relay: Relay | null;
  /** The pose from before the first of these writers. */
  authored: PoseSnapshot | null;
}

/** Written only in this file. */
const writersOf = perObject((object: Object3D): ObjectWriters => ({
  itself: new Set([object]),
  holders: [],
  relay: null,
  authored: null,
}));

function authoredPoseOf(object: Object3D): PoseSnapshot {
  const writers = writersOf(object);
  if (writers.holders.length === 0 && !writers.relay) writers.authored = null;
  return (writers.authored ??= snapshotPose([object])[0]!);
}

/**
 * Runs `write`, which gives `object` the pose that a stop restores. The pose shows only where it is new.
 *
 * @canonical Tell the mixers that move an object of its new authored pose
 */
export function authorPose(object: Object3D, write: () => void): void {
  const { authored, holders, relay } = writersOf(object);
  if (!authored || (holders.length === 0 && !relay)) return write();
  const shown = snapshotPose([object])[0]!;
  write();
  const next = snapshotPose([object])[0]!;
  const isNew = !isSamePose(authored, next);
  Object.assign(authored, next);
  if (!isNew) return showSnapshot(shown);
  for (const holder of holders) holder.isOverwritten = true;
}

/** The turn of an object to another Euler order rounds its quaternion. */
const SAME_TURN = 1e-6;

function isSamePose(a: PoseSnapshot, b: PoseSnapshot): boolean {
  return a.position.equals(b.position) && a.scale.equals(b.scale) && isSameTurn(a.quaternion, b.quaternion);
}

/** A file can round its quaternions, and `angleTo` takes unit ones. */
function isSameTurn(a: Quaternion, b: Quaternion): boolean {
  return a.clone().normalize().angleTo(b.clone().normalize()) < SAME_TURN;
}

/**
 * Places the object by the `local` of a relay, below each sample that came after `writtenAt`.
 *
 * @canonical Place an object that declares no pose by the local of a relay, until the relay ends
 */
export function placeRelayed(object: Object3D, local: Transform3D, writtenAt: number): void {
  authoredPoseOf(object);
  const writers = writersOf(object);
  writers.relay = { place: placedLocalParts(local), writtenAt };
  showWriters(object);
  for (const holder of writers.holders) if (!holder.isHeldBack(object)) holder.isCovered = true;
}

/** Ends the relay. The `local` shows where no mixer moves the object. */
export function releaseRelayed(object: Object3D, local: Transform3D | undefined): void {
  writersOf(object).relay = null;
  applyPlacedParts(object, placedLocalParts(local));
  showWriters(object);
}

function showWriters(object: Object3D): void {
  showRelay(object);
  const { holders, itself, relay } = writersOf(object);
  showInOrder(holders, itself, relay?.writtenAt);
}

/** @perFrame */
function showRelay(object: Object3D): void {
  const { relay } = writersOf(object);
  if (relay && !declaredPoses.has(object)) applyPlacedParts(object, relay.place);
}

/** @perFrame */
function showInOrder(holders: readonly MovedTargets[], objects: ReadonlySet<Object3D>, after = 0): void {
  let shown = after;
  for (let next = sampledAfter(holders, shown); next; next = sampledAfter(holders, shown)) {
    next.showAgain(objects);
    shown = next.sampledAt;
  }
}

/** @perFrame */
function sampledAfter(holders: readonly MovedTargets[], place: number): MovedTargets | null {
  let first: MovedTargets | null = null;
  for (let i = 0; i < holders.length; i++) {
    const holder = holders[i]!;
    if (holder.sampledAt > place && (!first || holder.sampledAt < first.sampledAt)) first = holder;
  }
  return first;
}

const declaresNoPose = (object: Object3D) => !declaredPoses.has(object);

function shownOver(object: Object3D) {
  return { relay: writersOf(object).relay, pose: snapshotPose([object])[0]! };
}

/** Asked again on each use, because a relay can end between two samples. */
export type HoldsBack = (object: Object3D) => boolean;

const holdsNothingBack: HoldsBack = () => false;

/** @canonical Share the objects that a mixer moves with the other mixers that move them */
export class MovedTargets {
  /** The others that move an object of this one. Each of them writes it as it joins or leaves. */
  private others: readonly MovedTargets[] = [];
  private readonly objects: ReadonlySet<Object3D>;
  private readonly authored: readonly PoseSnapshot[];
  /** Whether an object shows a new authored pose, until the next sample at a new place. */
  isOverwritten = false;
  /** Whether a relay came after the last sample. */
  isCovered = false;
  /** Written only by `noteSample`: a place in the order of all writes. Zero is before each sample. */
  sampledAt = 0;

  /** Whether a relay of the owner stands over the sample of the object. Written only by `noteSample`. */
  isHeldBack: HoldsBack = holdsNothingBack;

  /** `showAgain` writes the last sample of its owner once more, on those of `objects` that show it. */
  constructor(
    objects: readonly Object3D[],
    readonly showAgain: (objects: ReadonlySet<Object3D>) => void
  ) {
    this.objects = new Set(objects);
    const others = new Set<MovedTargets>();
    this.authored = Array.from(this.objects, (object) => this.claim(object, others));
    this.others = [...others];
    for (const other of others) other.others = [...other.others, this];
  }

  /**
   * Whether another writer can stand over the last sample, which THREE does not see.
   * @perFrame
   */
  get isWrittenOver(): boolean {
    return this.others.length > 0 || this.isOverwritten || this.isCovered;
  }

  /** @perFrame */
  shows(object: Object3D): boolean {
    const { relay } = writersOf(object);
    return !this.isHeldBack(object) && (!relay || relay.writtenAt < this.sampledAt);
  }

  /** @perFrame */
  restore(): void {
    restoreSnapshot(this.authored);
    for (let i = 0; i < this.authored.length; i++) showRelay(this.authored[i]!.object);
  }

  /** Restores the objects that `names` holds by uuid or by name, as the tracks of a clip do. */
  restoreNamed(names: ReadonlySet<string>): void {
    for (const pose of this.authored) {
      if (!names.has(pose.object.uuid) && !names.has(pose.object.name)) continue;
      restorePose(pose);
      showRelay(pose.object);
    }
  }

  /**
   * Call it on each sample of the owner, once it is written.
   * @perFrame
   */
  noteSample(writtenAt: number, isHeldBack: HoldsBack = holdsNothingBack): void {
    this.isHeldBack = isHeldBack;
    if (writtenAt === this.sampledAt) return;
    this.sampledAt = writtenAt;
    this.isOverwritten = false;
    if (this.isCovered) this.showLaterRelays();
  }

  /** Runs `draw`, which samples the owner once more at its old place. A new authored pose goes below it. */
  redraw(draw: () => void): void {
    draw();
    this.isOverwritten = false;
    this.showLater();
  }

  /** The `redraw` of a running game, where what a script wrote since the sample stays. */
  redrawBelowScripts(draw: () => void): void {
    const isCovering = this.sampledAt > 0 && this.isWrittenOver;
    const covering = isCovering ? [...this.objects].filter(declaresNoPose).map(shownOver) : [];
    draw();
    this.showLater();
    for (const { relay, pose } of covering) if (writersOf(pose.object).relay === relay) showSnapshot(pose);
  }

  private showLater(): void {
    this.showLaterRelays();
    showInOrder(this.others, this.objects, this.sampledAt);
  }

  private showLaterRelays(): void {
    this.isCovered = false;
    for (const object of this.objects) {
      const { relay } = writersOf(object);
      if (!relay || relay.writtenAt < this.sampledAt) continue;
      showRelay(object);
      if (!this.isHeldBack(object)) this.isCovered = true;
    }
  }

  /**
   * Shows the others after a restore, because THREE skips an unchanged value.
   * @perFrame
   */
  showOthers(): void {
    showInOrder(this.others, this.objects);
  }

  release(): void {
    for (const object of this.objects) {
      const writers = writersOf(object);
      writers.holders = writers.holders.filter((holder) => holder !== this);
      // React writes the angles of the text in this order, whichever order the object is in.
      if (writers.holders.length === 0 && object.rotation.order !== Euler.DEFAULT_ORDER)
        object.rotation.reorder(Euler.DEFAULT_ORDER);
    }
    for (const other of this.others) other.others = other.others.filter((targets) => targets !== this);
    this.others = [];
  }

  private claim(object: Object3D, others: Set<MovedTargets>): PoseSnapshot {
    const authored = authoredPoseOf(object);
    const writers = writersOf(object);
    for (const holder of writers.holders) others.add(holder);
    writers.holders = [...writers.holders, this];
    // The bind of a later player can turn the object to the order that its own tracks need.
    if (authored.rotation.order !== object.rotation.order) authored.rotation.reorder(object.rotation.order);
    return authored;
  }
}
