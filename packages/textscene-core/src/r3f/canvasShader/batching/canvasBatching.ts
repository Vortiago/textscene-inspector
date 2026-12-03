import type * as THREE from 'three';
import { aroundCanvasDraws } from '../../world2D/canvasFrameSequence';
import { joinsBatch, type BatchMember } from './batchMember';
import { mergeRuns } from './batchRuns';
import { JoinedBatch } from './joinedBatch';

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
/** Written by `sortedRun` and a leave, and freed of unused batches by `restoreBatches`: each by its first member. */
const batches = new Map<THREE.Object3D, JoinedBatch>();
/** Written only by `sortedRun`: the batches a draw of this frame merged. */
const used = new Set<JoinedBatch>();
/** Written only by `prepareBatches`: each first member's own geometry while it draws its batch's. */
const ownGeometries = new Map<MemberMesh, THREE.BufferGeometry>();
/** Written only by `dropBatch`: batches a first member still draws until the frame restores it. */
const dropped = new Set<JoinedBatch>();
/** Counts the canvas frames drawing now: a SubViewport's frame draws inside its parent's. */
let framesDrawing = 0;
const installed = new WeakSet<THREE.WebGLRenderer>();

/** Lets `member` join the batch before it in each render of `gl`, and answers the step that takes it out. */
export function joinBatches(gl: THREE.WebGLRenderer, member: BatchMember): () => void {
  installBatching(gl);
  members.set(member.object, member);
  return () => {
    members.delete(member.object);
    for (const [first, batch] of batches) if (batch.members.includes(member.object)) dropBatch(first, batch);
  };
}

/**
 * Hands each batch's records to its first member before three walks the scene, which uploads a
 * geometry only for a mesh it lists (r187 `WebGLRenderer.js:1929`).
 */
export function prepareBatches(): void {
  framesDrawing++;
  for (const [first, batch] of batches) {
    batch.copyRecords();
    const member = first as MemberMesh;
    if (ownGeometries.has(member)) continue;
    ownGeometries.set(member, member.geometry);
    member.geometry = batch.geometry;
  }
}

/** Gives each first member its own geometry back once the outer frame has drawn, and drops unused batches. */
export function restoreBatches(): void {
  if (--framesDrawing > 0) return;
  for (const [member, geometry] of ownGeometries) member.geometry = geometry;
  ownGeometries.clear();
  for (const [first, batch] of batches) if (!used.has(batch)) dropBatch(first, batch);
  used.clear();
  for (const batch of dropped) batch.dispose();
  dropped.clear();
}

const AROUND_DRAWS = { before: prepareBatches, after: restoreBatches };

/** Merges the transparent list after three sorts it (r187 `WebGLRenderer.js:1731`), once per list. */
function installBatching(gl: THREE.WebGLRenderer): void {
  if (installed.has(gl)) return;
  installed.add(gl);
  aroundCanvasDraws(AROUND_DRAWS);
  const lists = gl.renderLists;
  const get = lists.get.bind(lists);
  const merging = new WeakSet<RenderList>();
  const joins = (before: RenderItem, item: RenderItem) => joinsAsItems(gl, before, item);
  lists.get = (scene, depth) => {
    const list = get(scene, depth) as unknown as RenderList;
    if (merging.has(list)) return list as never;
    merging.add(list);
    const sort = list.sort.bind(list);
    list.sort = (opaqueSort, transparentSort) => {
      sort(opaqueSort, transparentSort);
      for (const batch of batches.values()) batch.drawFirst();
      mergeRuns(list.transparent, joins, sortedRun);
    };
    return list as never;
  };
}

function joinsAsItems(gl: THREE.WebGLRenderer, before: RenderItem, item: RenderItem): boolean {
  if (before.group !== item.group || before.object.layers.mask !== item.object.layers.mask) return false;
  const member = members.get(item.object);
  const last = members.get(before.object);
  return member !== undefined && last !== undefined && joinsBatch(last, member, programOf(gl));
}

/** The program three built for a material's current version, or undefined while it must build one. */
function programOf(gl: THREE.WebGLRenderer): (material: THREE.Material) => unknown {
  return (material) => {
    const properties = gl.properties.get(material) as { currentProgram?: unknown; __version?: number };
    return properties.__version === material.version ? properties.currentProgram : undefined;
  };
}

/**
 * The first item of a run, drawing its batch, when three listed it with the batch's records. A run
 * met for the first time draws apart this render, and joins from the next frame's upload on.
 */
function sortedRun(run: readonly RenderItem[]): RenderItem | null {
  const first = run[0]!;
  const objects = run.map(({ object }) => object as MemberMesh);
  const batch = batches.get(first.object);
  if (batch?.holds(objects)) {
    used.add(batch);
    if (first.geometry !== batch.geometry) return null;
    batch.drawAll();
    return first;
  }
  if (batch) dropBatch(first.object, batch);
  const made = new JoinedBatch(objects);
  batches.set(first.object, made);
  used.add(made);
  return null;
}

/** A dropped batch's first member draws its own records from it until the frame restores its geometry. */
function dropBatch(first: THREE.Object3D, batch: JoinedBatch): void {
  batches.delete(first);
  batch.drawFirst();
  if (ownGeometries.has(first as MemberMesh)) dropped.add(batch);
  else batch.dispose();
}
