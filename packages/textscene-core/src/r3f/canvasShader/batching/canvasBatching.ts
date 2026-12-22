import type * as THREE from 'three';
import { StampedSet } from '@textscene/utils/stampedSet';
import { truncate } from '@textscene/utils/truncate';
import { aroundCanvasDraws } from '../../world2D/canvasFrameSequence';
import { joinsBatch, type BatchMember, type ProgramOf } from './batchMember';
import { mergeRuns } from './batchRuns';
import { JoinedBatch } from './joinedBatch';
import { perObject } from '@textscene/utils/perObject';

/** An entry of three's render list (r187 `WebGLRenderLists.js:20-40`). */
interface RenderItem {
  readonly object: THREE.Object3D;
  readonly geometry: THREE.BufferGeometry | null;
  readonly group: unknown;
}

interface RenderList {
  readonly transparent: RenderItem[];
  sort(opaqueSort?: unknown, transparentSort?: unknown): void;
}

type MemberMesh = BatchMember['object'];

/** Written only by `joinBatches` and the leave it answers: each member by its mesh. */
// eslint-disable-next-line no-restricted-syntax -- a registry that joins and leaves write, not a cache.
const members = new WeakMap<THREE.Object3D, BatchMember>();
/** Written by `sortedRun` and a leave: each batch by its first member. A member is in one batch at most. */
const batches = new Map<THREE.Object3D, JoinedBatch>();
/** Counts the outer canvas frames: a token marks what a frame used and handed, so a frame builds no entry. */
let outerFrame = 0;
/** Written only by `sortedRun`: the outer frame that last merged each batch. */
const usedOf = perObject((_batch: JoinedBatch) => ({ frame: 0 }));
/** Written only by `handToFirst`: the frame a first member last drew its batch in, and its own geometry. */
const handedOf = perObject((_member: MemberMesh) => ({
  frame: 0,
  ownGeometry: null as THREE.BufferGeometry | null,
}));
/** Written only by `dropBatch`: batches a first member still draws until the frame restores it. */
const dropped = new Set<JoinedBatch>();
/** Counts the canvas frames drawing now: a SubViewport's frame draws inside its parent's. */
let framesDrawing = 0;
const installed = new WeakSet<THREE.WebGLRenderer>();

/**
 * Lets `member` join the batch before it in each render of `gl`, and answers the step that takes it out.
 * @notPerFrame a member joins once for each draw built, when its layout changes
 */
export function joinBatches(gl: THREE.WebGLRenderer, member: BatchMember): () => void {
  installBatching(gl);
  members.set(member.object, member);
  return () => {
    members.delete(member.object);
    findHolding([member.object]);
    dropHolding();
  };
}

/** Hands each batch to its first member: three uploads only a listed geometry (WebGLRenderer.js:1929). */
function prepareBatches(): void {
  if (framesDrawing++ === 0) outerFrame += 1;
  batches.forEach(handToFirst);
}

function handToFirst(batch: JoinedBatch, first: THREE.Object3D): void {
  batch.uploadChanged();
  const member = first as MemberMesh;
  const handed = handedOf(member);
  if (handed.frame === outerFrame) return;
  handed.frame = outerFrame;
  handed.ownGeometry = member.geometry;
  // A CanvasGroup measures each item by its geometry's box, and the other members keep their own.
  batch.geometry.boundingBox = member.geometry.boundingBox;
  member.geometry = batch.geometry;
}

/**
 * Whether `member` draws its batch's geometry in the frame drawing now.
 * @perFrame
 */
function isHanded(member: MemberMesh): boolean {
  return framesDrawing > 0 && handedOf(member).frame === outerFrame;
}

/**
 * Gives each first member its own geometry back once the outer frame has drawn.
 * @perFrame
 */
function restoreBatches(): void {
  if (--framesDrawing > 0) return;
  batches.forEach(giveBackFirst);
  dropped.forEach(giveBackDropped);
  dropped.clear();
}

function giveBackFirst(_batch: JoinedBatch, first: THREE.Object3D): void {
  const member = first as MemberMesh;
  const handed = handedOf(member);
  if (handed.frame === outerFrame) member.geometry = handed.ownGeometry!;
}

function giveBackDropped(batch: JoinedBatch): void {
  giveBackFirst(batch, batch.members[0]!);
  batch.dispose();
}

/** @perFrame */
const drawFirst = (batch: JoinedBatch) => batch.drawFirst();

/** A member's own geometry, which three does not draw while the member draws its batch. */
const ownGeometryOf = (member: THREE.Object3D) => {
  const mesh = member as MemberMesh;
  return isHanded(mesh) ? handedOf(mesh).ownGeometry! : mesh.geometry;
};

const AROUND_DRAWS = { before: prepareBatches, after: restoreBatches };

/** @perFrame */
function installBatching(gl: THREE.WebGLRenderer): void {
  if (installed.has(gl)) return;
  installed.add(gl);
  patchRenderLists(gl);
}

/**
 * Merges the transparent list after three sorts it (r187 `WebGLRenderer.js:1731`), once per list.
 * @notPerFrame it patches a renderer once, behind the `installed` guard
 */
function patchRenderLists(gl: THREE.WebGLRenderer): void {
  aroundCanvasDraws(AROUND_DRAWS);
  const lists = gl.renderLists;
  const get = lists.get.bind(lists);
  const merging = new WeakSet<RenderList>();
  const programs = programOf(gl);
  const joins = (before: RenderItem, item: RenderItem) => joinsAsItems(programs, before, item);
  lists.get = (scene, depth) => {
    const list = get(scene, depth) as unknown as RenderList;
    if (merging.has(list)) return list as never;
    merging.add(list);
    const sort = list.sort.bind(list);
    list.sort = (opaqueSort, transparentSort) => {
      sort(opaqueSort, transparentSort);
      batches.forEach(drawFirst);
      mergeRuns(list.transparent, joins, sortedRun);
    };
    return list as never;
  };
}

/** @perFrame */
function joinsAsItems(programs: ProgramOf, before: RenderItem, item: RenderItem): boolean {
  if (before.group !== item.group || before.object.layers.mask !== item.object.layers.mask) return false;
  const member = members.get(item.object);
  const last = members.get(before.object);
  return member !== undefined && last !== undefined && joinsBatch(last, member, programs);
}

/** The program three built for a material's current version, or undefined while it must build one. */
function programOf(gl: THREE.WebGLRenderer): ProgramOf {
  return (material) => {
    const properties = gl.properties.get(material) as { currentProgram?: unknown; __version?: number };
    return properties.__version === material.version ? properties.currentProgram : undefined;
  };
}

/**
 * The run's first item drawing its batch, or null: a new run draws apart until the next frame's upload.
 * @perFrame
 */
function sortedRun(items: readonly RenderItem[], start: number, end: number): RenderItem | null {
  const first = items[start]!;
  const batch = batches.get(first.object);
  if (batch?.holds(items, start, end)) {
    usedOf(batch).frame = outerFrame;
    if (first.geometry !== batch.geometry) return null;
    batch.drawAll();
    return first;
  }
  truncate(runObjects, 0);
  for (let index = start; index < end; index++) runObjects.push(items[index]!.object);
  findHolding(runObjects);
  // A frame that draws its items in two renders lists two runs: the later one draws apart, not rebuilt.
  if (holdsBatchDrawnThisFrame()) return null;
  dropHolding();
  batches.set(first.object, buildBatch(items, start, end));
  return null;
}

/**
 * A batch of the run's members, marked as merged in this frame.
 * @notPerFrame a run builds a batch only when its members change
 */
function buildBatch(items: readonly RenderItem[], start: number, end: number): JoinedBatch {
  const objects = items.slice(start, end).map(({ object }) => object);
  const made = new JoinedBatch(objects, objects.map(ownGeometryOf));
  usedOf(made).frame = outerFrame;
  return made;
}

/** Written only by `sortedRun`: the objects of the run it merges. */
const runObjects: THREE.Object3D[] = [];
/** Written only by `findHolding`: the objects it searches. */
const searched = new StampedSet<THREE.Object3D>();
/** Written only by `findHolding`: the batches that hold a searched object, and the first member of each. */
const holdingBatches: JoinedBatch[] = [];
const holdingFirsts: THREE.Object3D[] = [];

/** @perFrame */
function findHolding(objects: readonly THREE.Object3D[]): void {
  searched.empty();
  for (let index = 0; index < objects.length; index++) searched.add(objects[index]!);
  truncate(holdingBatches, 0);
  truncate(holdingFirsts, 0);
  batches.forEach(collectIfHolding);
}

/** @perFrame */
function collectIfHolding(batch: JoinedBatch, first: THREE.Object3D): void {
  for (let index = 0; index < batch.members.length; index++) {
    if (!searched.has(batch.members[index]!)) continue;
    holdingBatches.push(batch);
    holdingFirsts.push(first);
    return;
  }
}

/** @perFrame */
function holdsBatchDrawnThisFrame(): boolean {
  for (let index = 0; index < holdingBatches.length; index++) {
    if (usedOf(holdingBatches[index]!).frame === outerFrame) return true;
  }
  return false;
}

/** @perFrame */
function dropHolding(): void {
  for (let index = 0; index < holdingBatches.length; index++)
    dropBatch(holdingFirsts[index]!, holdingBatches[index]!);
}

/** A dropped batch's first member draws its own records from it until the frame restores its geometry. */
function dropBatch(first: THREE.Object3D, batch: JoinedBatch): void {
  batches.delete(first);
  batch.drawFirst();
  if (isHanded(first as MemberMesh)) dropped.add(batch);
  else batch.dispose();
}
