/**
 * The canvas group pass of one canvas: each group draws the items in its key window into its own
 * buffer, and the frame draws every other item and the composite rect (`renderer_canvas_render_rd.cpp:812-866`).
 * A clipping group starts its buffer as a copy of the canvas drawn so far, and its owner is the mask.
 */

import * as THREE from 'three';
import { drawKeyedObjects } from '../canvasKeyWindow';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import { withScenePose } from '../sceneRenderCamera';
import { perObject } from '@textscene/utils/perObject';
import { withFrameStep } from '../frameProfile/frameProfile';
import { clipOfCamera } from '../viewportRender/viewportLightPassHost';
import type { CanvasClip } from '../lighting2d/lightPassHost';
import {
  byWindowStart,
  drawOrderOf,
  isIn,
  isOwnKey,
  collects,
  StepSlice,
  windowIndexAt,
  type DrawStep,
  type InertOwner,
  type KeySpan,
} from './groupWindow';
import { GroupBuffers, withFrozenMatrices } from './groupBuffers';
import { clipRegions, type TexelRegion } from './groupRegion';
import type { CanvasFrameTarget, CanvasGroupEntry, ClippingEntry } from './groupEntries';
import { drawnBoxes, keyScene, newKeyedScene, windowSpanOf, type WindowSpan } from './keyedScene';
import {
  clipGroupsDrawingNothing,
  fitGroups,
  nestingOf,
  newSceneGroups,
  type GroupNesting,
} from './groupNesting';
import { truncate } from '@textscene/utils/truncate';

/** What draws the canvas itself, over the groups' buffers. */
export type CanvasSceneDraw = (gl: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera) => void;

/** A clipping group with the region its buffer covers. */
interface QueuedGroup {
  readonly group: ClippingEntry;
  readonly region: TexelRegion;
}

/** The outermost groups by window, sorted once for each nesting, which `windowIndexAt` needs. */
const sortedWindows = perObject((outermost: readonly CanvasGroupEntry[]) =>
  [...outermost].sort(byWindowStart)
);

/**
 * Whether the frame draws a key: not one a group collects, nor the slot of a CLIP_ONLY owner that
 * is skipped. The windows of the outermost groups do not overlap, so a search finds the group of a key.
 */
class FrameKeys {
  windows: readonly CanvasGroupEntry[] = [];
  readonly skippedOwners = new Set<CanvasGroupEntry>();

  /** @perFrame */
  readonly admits = (key: number): boolean => {
    const at = windowIndexAt(this.windows, key);
    if (at < 0) return true;
    const group = this.windows[at]!;
    return !collects(group.window, key) && !(this.skippedOwners.has(group) && isOwnKey(group.window, key));
  };
}

/**
 * What the pass of one scene keeps between frames, so a frame builds no collection of its own. A
 * frame writes the fields below `begin`, and a draw callback of a renderer helper reads them.
 */
class GroupPass {
  readonly groups = newSceneGroups();
  readonly buffers = new GroupBuffers();
  readonly keyed = newKeyedScene();
  readonly span: WindowSpan = { first: Infinity, last: -Infinity };
  readonly drawn = new Map<CanvasGroupEntry, THREE.Box3[]>();
  readonly drawing = new Set<CanvasGroupEntry>();
  readonly inertOwners: InertOwner[] = [];
  readonly clipping: ClippingEntry[] = [];
  readonly queue: QueuedGroup[] = [];
  readonly filled = new Set<ClippingEntry>();
  readonly frameKeys = new FrameKeys();
  readonly piece = new StepSlice();
  gl!: THREE.WebGLRenderer;
  scene!: THREE.Object3D;
  camera!: THREE.Camera;
  frame!: CanvasFrameTarget;
  draw!: CanvasSceneDraw;
  nesting!: GroupNesting;
  /** The composite group whose buffer `fillComposite` fills. */
  composite!: CanvasGroupEntry;
  frameTarget: THREE.WebGLRenderTarget | null = null;
  isFirstDraw = true;

  /** The frame's own draw, over the canvas drawn so far. */
  readonly drawPlain = () => this.draw(this.gl, this.scene, this.camera);

  /** @perFrame */
  readonly drawOverCanvas = () => drawOffscreen(this.gl, this.drawPlain);
}

const passOf = perObject((_scene: THREE.Object3D) => new GroupPass());

/** Adds `entry` to the pass of the canvas `scene` draws, and answers the call that withdraws it. */
export function registerCanvasGroup(scene: THREE.Object3D, entry: CanvasGroupEntry): () => void {
  const groups = passOf(scene).groups;
  groups.entries.add(entry);
  groups.nesting = null;
  return () => {
    groups.entries.delete(entry);
    groups.nesting = null;
  };
}

/**
 * Draws the buffers of the groups in `scene`, then `draw` with each outermost group's items left
 * out. A group inside another's window draws plain (`:812-813`). A clipping group splits `draw`
 * into one run for each span of keys, over what the frame holds.
 * @perFrame
 */
export function drawCanvasGroups(
  gl: THREE.WebGLRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
  frame: CanvasFrameTarget,
  draw: CanvasSceneDraw
): void {
  const pass = passOf(scene);
  if (pass.groups.entries.size === 0) {
    draw(gl, scene, camera);
    return;
  }
  scene.updateMatrixWorld();
  // The camera sits outside the scene, and the regions read its view before the first render updates it.
  camera.updateMatrixWorld();
  pass.gl = gl;
  pass.scene = scene;
  pass.camera = camera;
  pass.frame = frame;
  pass.draw = draw;
  // A buffer renders the subtree of its group, which fires no hook of the scene, so the pose is held.
  withScenePose(scene, drawFittedGroups, pass);
}

/**
 * Fits the groups to the scene as its matrices hold it, then draws their buffers and the frame.
 * @perFrame
 */
function drawFittedGroups(pass: GroupPass): void {
  const { groups, keyed, drawn, drawing, gl, scene, camera, frame } = pass;
  windowSpanOf(groups.entries, pass.span);
  keyScene(keyed, scene, camera, pass.span);
  const { holdingChildItems } = clipGroupsDrawingNothing(groups, keyed);
  const nesting = nestingOf(groups, groups.inertClips.inert);
  pass.nesting = nesting;
  drawnBoxes(drawn, keyed, nesting.innermostFirst);
  fitGroups(drawing, nesting, drawn, frameClipOf(camera, frame));
  writeInertOwners(pass.inertOwners, nesting.inert, holdingChildItems);
  pass.buffers.begin(gl, keyed, scene, camera, frame, pass.inertOwners);
  groups.entries.forEach(stopMaskingClip);
  collectClipping(pass);
  withFrameStep(gl, 'Canvas groups', fillCompositeBuffers, pass);
  collectSkippedOwners(pass);
  try {
    // The matrices are current from the walk above, so no span of the frame walks them again.
    withFrozenMatrices(scene, drawFrame, pass);
  } finally {
    // A later draw of the scene, or a draw that threw, must not find an owner still masked.
    for (let i = 0; i < pass.clipping.length; i++) pass.clipping[i]!.clip.stopMasking();
  }
}

/** @perFrame */
function stopMaskingClip(group: CanvasGroupEntry): void {
  if (group.kind === 'clip') group.clip.stopMasking();
}

/** @perFrame */
function writeInertOwners(
  into: InertOwner[],
  inert: readonly ClippingEntry[],
  holdingChildItems: ReadonlySet<ClippingEntry>
): void {
  for (let i = 0; i < inert.length; i++) {
    const group = inert[i]!;
    into[i] = {
      window: group.window,
      behind: group.clip.behind,
      holdsChildItems: holdingChildItems.has(group),
    };
  }
  truncate(into, inert.length);
}

/** The outermost clipping groups that read their buffer and draw, by window start. */
function collectClipping({ clipping, nesting, drawing }: GroupPass): void {
  let count = 0;
  const { outermost } = nesting;
  for (let i = 0; i < outermost.length; i++) {
    const group = outermost[i]!;
    if (group.kind === 'clip' && group.readsBuffer && drawing.has(group)) clipping[count++] = group;
  }
  truncate(clipping, count);
  clipping.sort(byWindowStart);
}

/** @perFrame */
function fillCompositeBuffers(pass: GroupPass): void {
  const { outermost } = pass.nesting;
  for (let i = 0; i < outermost.length; i++) {
    const group = outermost[i]!;
    if (!pass.drawing.has(group) || group.kind !== 'composite') continue;
    pass.composite = group;
    withFrozenMatrices(pass.scene, fillComposite, pass);
  }
}

/** @perFrame */
function fillComposite(pass: GroupPass): void {
  if (pass.composite.kind === 'composite') pass.buffers.fillBuffer(pass.composite);
}

/** A CLIP_ONLY owner with no listed child is skipped (`renderer_canvas_render_rd.cpp:841-843`). */
function collectSkippedOwners({ nesting, drawing, frameKeys }: GroupPass): void {
  const { outermost } = nesting;
  frameKeys.windows = sortedWindows(outermost);
  frameKeys.skippedOwners.clear();
  for (let i = 0; i < outermost.length; i++) {
    const group = outermost[i]!;
    if (group.kind === 'clip' && group.clip.mode === 'clipOnly' && !drawing.has(group))
      frameKeys.skippedOwners.add(group);
  }
}

/**
 * The index of the first group of `queue`, which is sorted by window start, whose window starts inside `span`.
 * @perFrame
 */
function firstGroupStartingIn(queue: readonly QueuedGroup[], span: KeySpan): number {
  let low = 0;
  let high = queue.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (queue[mid]!.group.window.from < span.from) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Draws the frame's keys `frameKeys` admits, in the order Godot draws them. A clipping group fills
 * its buffer where its window starts in that order, so its copy holds what Godot has drawn by
 * then, and its owner draws once it masks. `clipping` is sorted by window start.
 * @perFrame
 */
function drawFrame(pass: GroupPass): void {
  const { gl, keyed, drawn, camera, frame, clipping, queue, filled } = pass;
  pass.frameTarget = gl.getRenderTarget();
  const regions = clipping.length > 0 ? clipRegions(keyed, drawn, camera, frame, clipping) : [];
  for (let i = 0; i < clipping.length; i++) queue[i] = { group: clipping[i]!, region: regions[i]! };
  truncate(queue, clipping.length);
  filled.clear();
  pass.isFirstDraw = true;
  // The steps cover every key, so each group's window start falls in one of them.
  const steps = drawOrderOf(pass.frameKeys.admits, -Infinity, Infinity, pass.inertOwners);
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at]!;
    let from = step.from;
    for (let i = firstGroupStartingIn(queue, step); i < queue.length; i++) {
      const entry = queue[i]!;
      if (!isIn(step, entry.group.window.from)) break;
      if (filled.has(entry.group)) continue;
      const to = entry.group.window.from;
      if (from < to || pass.isFirstDraw) drawPiece(pass, step, from, to);
      from = to;
      fillGroup(pass, entry);
    }
    drawPiece(pass, step, from, step.to);
  }
}

/** @perFrame */
function drawPiece(pass: GroupPass, step: DrawStep, from: number, to: number): void {
  // Over the colour already drawn: the first draw is the frame's own, which may clear it.
  const drawOver = pass.isFirstDraw ? pass.drawPlain : pass.drawOverCanvas;
  pass.gl.setRenderTarget(pass.frameTarget);
  drawKeyedObjects(pass.keyed, pass.piece.narrow(step, from, to), drawOver);
  pass.isFirstDraw = false;
}

/** @perFrame */
function fillGroup(pass: GroupPass, { group, region }: QueuedGroup): void {
  pass.buffers.fillClipBuffer(group, region);
  group.clip.startMasking();
  pass.filled.add(group);
}

/** The clip an ortho camera shows over a frame of `width` x `height` pixels. */
function frameClipOf(
  camera: THREE.Camera,
  { width, height }: { width: number; height: number }
): CanvasClip | null {
  const ortho = camera as THREE.OrthographicCamera;
  return ortho.isOrthographicCamera ? clipOfCamera(ortho, { x: width, y: height }) : null;
}
