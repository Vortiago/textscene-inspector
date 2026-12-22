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
import type { CanvasFrameTarget, CanvasGroupEntry, ClippingEntry, CompositeEntry } from './groupEntries';
import { drawnBoxes, keyScene, newKeyedScene, windowSpanOf, type WindowSpan } from './keyedScene';
import {
  clipGroupsDrawingNothing,
  fitGroups,
  nestingOf,
  newSceneGroups,
  type GroupNesting,
} from './groupNesting';
import { StampedSet } from '@textscene/utils/stampedSet';
import { truncate } from '@textscene/utils/truncate';
import { canvasScreenOf, type CanvasScreen } from '../canvasBackBuffer/canvasScreen';
import { newScreenPlan, planScreen } from '../canvasBackBuffer/screenPlan';
import type { CopyStep } from '../canvasBackBuffer/copyPlan';
import { copyTexels, WHOLE_TEXELS } from '../texelCopy';

/** What draws the canvas itself, over the groups' buffers. */
export type CanvasSceneDraw = (gl: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera) => void;

/** What the frame does between two of its draws, before the item at `key`. */
type FrameEvent =
  | {
      readonly kind: 'clip' | 'clipForBackBuffer';
      readonly key: number;
      readonly group: ClippingEntry;
      readonly region: TexelRegion;
    }
  | { readonly kind: 'composite'; readonly key: number; readonly group: CompositeEntry }
  | { readonly kind: 'screen'; readonly key: number; readonly step: CopyStep };

/** The outermost groups by window, sorted once for each nesting, which `windowIndexAt` needs. */
const sortedWindows = perObject((outermost: readonly CanvasGroupEntry[]) =>
  [...outermost].sort(byWindowStart)
);

/** The windows of the outermost groups do not overlap, so a search finds the group of a key. */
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

/** A frame writes the fields below `begin`, and a draw callback of a renderer helper reads them. */
class GroupPass {
  readonly groups = newSceneGroups();
  readonly buffers = new GroupBuffers();
  readonly keyed = newKeyedScene();
  readonly span: WindowSpan = { first: Infinity, last: -Infinity };
  readonly drawing = new Set<CanvasGroupEntry>();
  readonly inertOwners: InertOwner[] = [];
  readonly clipping: ClippingEntry[] = [];
  /** Written only by `collectClipping`: the members of `clipping`, for a lookup. */
  readonly clippingMembers = new StampedSet<ClippingEntry>();
  /** Clip owners whose shader leaves their buffer unread, but whose buffer a later reader reads. */
  readonly clipsForBackBuffer: ClippingEntry[] = [];
  /** `clipping`, then `clipsForBackBuffer`: the groups whose regions the frame finds. */
  private readonly filledClips: ClippingEntry[] = [];
  readonly queue: FrameEvent[] = [];
  readonly done = new Set<FrameEvent>();
  /** Each clipping group's region this frame, which its buffer holds when Godot's back buffer takes it. */
  readonly regionOfClip = new Map<ClippingEntry, TexelRegion>();
  readonly screenPlan = newScreenPlan();
  screen!: CanvasScreen;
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
  filledClipsOfFrame(): readonly ClippingEntry[] {
    const { filledClips, clipping, clipsForBackBuffer } = this;
    truncate(filledClips, 0);
    for (let i = 0; i < clipping.length; i++) filledClips.push(clipping[i]!);
    for (let i = 0; i < clipsForBackBuffer.length; i++) filledClips.push(clipsForBackBuffer[i]!);
    return filledClips;
  }

  /** @perFrame */
  readonly drawOverCanvas = () => drawOffscreen(this.gl, this.drawPlain);

  /** @perFrame */
  readonly copyBehind = () => copyTexels(this.gl, this.frame.texture, this.screen.behindGroup, WHOLE_TEXELS);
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
  const screen = canvasScreenOf(scene);
  if (pass.groups.entries.size === 0 && screen.readers.size === 0 && screen.copies.size === 0) {
    draw(gl, scene, camera);
    return;
  }
  pass.screen = screen;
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
  const { groups, keyed, drawing, gl, scene, camera, frame } = pass;
  windowSpanOf(groups.entries, pass.span);
  keyScene(keyed, scene, camera, pass.span);
  const { holdingChildItems } = clipGroupsDrawingNothing(groups, keyed);
  const nesting = nestingOf(groups, groups.inertClips.inert);
  pass.nesting = nesting;
  drawnBoxes(nesting.bounds, keyed);
  fitGroups(drawing, nesting, frameClipOf(camera, frame));
  writeInertOwners(pass.inertOwners, nesting.inert, holdingChildItems);
  pass.buffers.begin(gl, keyed, scene, camera, frame, pass.inertOwners);
  groups.entries.forEach(stopMaskingClip);
  collectClipping(pass);
  planScreen(pass.screen, camera, sortedWindows(nesting.outermost), drawing, pass.screenPlan);
  collectClipsForBackBuffer(pass);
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
function collectClipping({ clipping, clippingMembers, nesting, drawing }: GroupPass): void {
  let count = 0;
  const { outermost } = nesting;
  clippingMembers.empty();
  for (let i = 0; i < outermost.length; i++) {
    const group = outermost[i]!;
    if (group.kind !== 'clip' || !group.readsBuffer || !drawing.has(group)) continue;
    clipping[count++] = group;
    clippingMembers.add(group);
  }
  truncate(clipping, count);
  clipping.sort(byWindowStart);
}

/**
 * Godot fills a clip owner's buffer whatever its material (`renderer_canvas_render_rd.cpp:853`).
 * @perFrame
 */
function collectClipsForBackBuffer({ clipsForBackBuffer, clippingMembers, screenPlan }: GroupPass): void {
  let count = 0;
  const { steps } = screenPlan;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (step.kind !== 'group' || step.group.kind !== 'clip' || clippingMembers.has(step.group)) continue;
    clipsForBackBuffer[count++] = step.group;
  }
  truncate(clipsForBackBuffer, count);
}

/** @perFrame */
function fillCompositeBuffers(pass: GroupPass): void {
  const { outermost } = pass.nesting;
  for (let i = 0; i < outermost.length; i++) {
    const group = outermost[i]!;
    if (!pass.drawing.has(group) || group.kind !== 'composite') continue;
    // A reader in the group reads the canvas behind it, so the buffer fills where the window starts.
    if (pass.screenPlan.readGroups.has(group)) continue;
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
 * `queue` is sorted by key.
 * @perFrame
 */
function firstEventIn(queue: readonly FrameEvent[], span: KeySpan): number {
  let low = 0;
  let high = queue.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (queue[mid]!.key < span.from) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Draws the frame into the target it starts on, which it holds again when a fill throws.
 * @perFrame
 */
function drawFrame(pass: GroupPass): void {
  const { gl } = pass;
  pass.frameTarget = gl.getRenderTarget();
  try {
    drawSteps(pass);
  } finally {
    gl.setRenderTarget(pass.frameTarget);
  }
}

/** @perFrame */
function byEventKey(a: FrameEvent, b: FrameEvent): number {
  return a.key - b.key;
}

/**
 * The frame's events: a clipping group fills where its window starts, a plan copy runs before its item.
 * @perFrame
 */
function queueEvents(pass: GroupPass): void {
  const { keyed, camera, frame, clipping, queue, screenPlan } = pass;
  const { drawn } = pass.nesting.bounds;
  const filled = pass.filledClipsOfFrame();
  const regions = filled.length > 0 ? clipRegions(keyed, drawn, camera, frame, filled) : [];
  truncate(queue, 0);
  pass.regionOfClip.clear();
  for (let i = 0; i < filled.length; i++) {
    const group = filled[i]!;
    const kind = i < clipping.length ? 'clip' : 'clipForBackBuffer';
    queue.push({ kind, key: group.window.from, group, region: regions[i]! });
    pass.regionOfClip.set(group, regions[i]!);
  }
  screenPlan.readGroups.forEach(queueComposite, pass);
  for (let i = 0; i < screenPlan.steps.length; i++) {
    const step = screenPlan.steps[i]!;
    queue.push({ kind: 'screen', key: step.key, step });
  }
  queue.sort(byEventKey);
}

/** @perFrame */
function queueComposite(this: GroupPass, group: CanvasGroupEntry): void {
  if (group.kind !== 'composite' || !this.drawing.has(group)) return;
  this.queue.push({ kind: 'composite', key: Math.min(group.window.from, group.window.own), group });
}

/** @perFrame */
function drawSteps(pass: GroupPass): void {
  const { queue, done } = pass;
  queueEvents(pass);
  done.clear();
  pass.isFirstDraw = true;
  // The steps cover every key, so each event's key falls in one of them.
  const steps = drawOrderOf(pass.frameKeys.admits, -Infinity, Infinity, pass.inertOwners);
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at]!;
    let from = step.from;
    for (let i = firstEventIn(queue, step); i < queue.length; i++) {
      const event = queue[i]!;
      if (!isIn(step, event.key)) break;
      if (done.has(event)) continue;
      const to = event.key;
      if (from < to || pass.isFirstDraw) drawPiece(pass, step, from, to);
      from = to;
      runEvent(pass, event);
      done.add(event);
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
function runEvent(pass: GroupPass, event: FrameEvent): void {
  switch (event.kind) {
    case 'clip':
      fillGroup(pass, event.group, event.region);
      return event.group.clip.startMasking();
    case 'clipForBackBuffer':
      return fillGroup(pass, event.group, event.region);
    case 'composite':
      copyBehindGroup(pass);
      pass.composite = event.group;
      return withFrozenMatrices(pass.scene, fillComposite, pass);
    case 'screen':
      return runScreenStep(pass, event.step);
  }
}

/** @perFrame */
function runScreenStep(pass: GroupPass, step: CopyStep): void {
  const { gl, frame, screen } = pass;
  if (step.kind === 'copy') screen.backBuffer.copy(gl, frame, step.rect, step.withLevels);
  else if (step.kind === 'levels') screen.backBuffer.buildLevels(gl, frame, step.rect);
  else if (step.group.kind === 'composite') {
    if (step.group.buffer) screen.backBuffer.takeGroup(gl, frame, step.group.buffer, null);
  } else screen.backBuffer.takeGroup(gl, frame, step.group.buffer, pass.regionOfClip.get(step.group) ?? null);
}

/**
 * A draw into a group's buffer reads the canvas as drawn before the group (`:430-432`).
 * @perFrame
 */
function copyBehindGroup(pass: GroupPass): void {
  pass.screen.fitBehindGroup(pass.frame);
  drawOffscreen(pass.gl, pass.copyBehind);
}

/** @perFrame */
function fillGroup(pass: GroupPass, group: ClippingEntry, region: TexelRegion): void {
  if (pass.screenPlan.readGroups.has(group)) copyBehindGroup(pass);
  pass.buffers.fillClipBuffer(group, region);
}

/** The clip an ortho camera shows over a frame of `width` x `height` pixels. */
function frameClipOf(
  camera: THREE.Camera,
  { width, height }: { width: number; height: number }
): CanvasClip | null {
  const ortho = camera as THREE.OrthographicCamera;
  return ortho.isOrthographicCamera ? clipOfCamera(ortho, { x: width, y: height }) : null;
}
