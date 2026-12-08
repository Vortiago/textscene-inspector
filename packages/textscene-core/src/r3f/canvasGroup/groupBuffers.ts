/**
 * The buffers of the canvas groups: a plain group's starts cleared to transparent, a clipping
 * group's starts as a copy of the canvas drawn so far (`renderer_canvas_render_rd.cpp:812-866`).
 */

import * as THREE from 'three';
import { drawKeyedObjects } from '../canvasKeyWindow';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import { BLACK, renderToOffscreenTarget } from '../offscreen/draw';
import { copyTexels, WHOLE_TEXELS } from '../texelCopy';
import {
  collects,
  drawOrderOf,
  OwnKeyStep,
  type CanvasGroupWindow,
  type DrawStep,
  type InertOwner,
} from './groupWindow';
import type { TexelRegion } from './groupRegion';
import type { CanvasFrameTarget, CanvasGroupClip, ClippingEntry, CompositeEntry } from './groupEntries';
import { windowRootOf, type KeyedScene } from './keyedScene';

/**
 * Runs `draw` on `arg` with the scene's matrices as they are: only layers change between the buffer draws.
 * @perFrame
 */
export function withFrozenMatrices<A>(scene: THREE.Object3D, draw: (arg: A) => void, arg?: A): void {
  const previous = scene.matrixWorldAutoUpdate;
  // Only layers change between the buffer draws, and `fit` updates each rect it moves.
  scene.matrixWorldAutoUpdate = false;
  try {
    draw(arg as A);
  } finally {
    scene.matrixWorldAutoUpdate = previous;
  }
}

function sizeLike(buffer: THREE.WebGLRenderTarget, frame: CanvasFrameTarget): void {
  if (buffer.width !== frame.width || buffer.height !== frame.height)
    buffer.setSize(frame.width, frame.height);
}

/**
 * Fills the buffers of one scene's groups. `begin` writes what a frame draws through. The callbacks
 * the renderer helpers take are fields, built once, and read the fields the fill methods write.
 */
export class GroupBuffers {
  private gl!: THREE.WebGLRenderer;
  private keyed!: KeyedScene;
  private scene!: THREE.Object3D;
  private camera!: THREE.Camera;
  private frame!: CanvasFrameTarget;
  private inertOwners!: readonly InertOwner[];
  private window!: CanvasGroupWindow;
  private buffer!: THREE.WebGLRenderTarget;
  private clip!: CanvasGroupClip;
  private step!: DrawStep;
  private root!: THREE.Object3D;
  /** The index of the object whose subtree holds the window, or undefined for the whole scene. */
  private rootAt: number | undefined;
  private readonly range = { start: 0, end: 0 };

  /** @perFrame */
  begin(
    gl: THREE.WebGLRenderer,
    keyed: KeyedScene,
    scene: THREE.Object3D,
    camera: THREE.Camera,
    frame: CanvasFrameTarget,
    inertOwners: readonly InertOwner[]
  ): void {
    this.gl = gl;
    this.keyed = keyed;
    this.scene = scene;
    this.camera = camera;
    this.frame = frame;
    this.inertOwners = inertOwners;
  }

  /**
   * Draws the keys the group's window collects into its buffer, if it reads one. It clears the buffer
   * to transparent black itself: a frame drawn over a kept target turns the render's colour clear off.
   * @perFrame
   */
  fillBuffer({ window, buffer }: CompositeEntry): void {
    if (!buffer) return;
    sizeLike(buffer, this.frame);
    this.window = window;
    renderToOffscreenTarget(this.gl, {
      target: buffer,
      clearColor: BLACK,
      transparentBg: true,
      draw: this.drawBuffer,
    });
  }

  /**
   * Starts the clipping group's buffer as the canvas drawn so far, and draws the group's items over
   * it. The owner draws there too in CLIP_AND_DRAW (`renderer_canvas_render_rd.cpp:822-828`), unmasked.
   * @perFrame
   */
  fillClipBuffer({ window, buffer, clip }: ClippingEntry, region: TexelRegion): void {
    sizeLike(buffer, this.frame);
    // The mask reads the buffer only under the owner, so the copy and the draws stay in the region.
    buffer.scissor.set(region.x, region.y, region.width, region.height);
    buffer.scissorTest = true;
    this.buffer = buffer;
    this.window = window;
    this.clip = clip;
    drawOffscreen(this.gl, this.copyFrame);
    // The owner draws before every child, behind-parent children included
    // (`renderer_canvas_render_rd.cpp:822-828` queues it ahead of the group's items).
    this.rootAt = windowRootOf(this.keyed, window);
    renderToOffscreenTarget(this.gl, {
      target: buffer,
      clearColor: BLACK,
      transparentBg: true,
      keepsColor: true,
      draw: this.drawClipSteps,
    });
  }

  /** @perFrame */
  private readonly collectsKey = (key: number) => collects(this.window, key);

  /** @perFrame */
  private readonly drawBuffer = () => drawOffscreen(this.gl, this.drawWindowSteps);

  /** @perFrame */
  private readonly drawWindowSteps = () => {
    this.gl.clear(true, true, true);
    this.rootAt = windowRootOf(this.keyed, this.window);
    const steps = drawOrderOf(this.collectsKey, this.window.from, this.window.to, this.inertOwners);
    for (let i = 0; i < steps.length; i++) this.drawGroupKeys(steps[i]!);
  };

  /** @perFrame */
  private readonly copyFrame = () => copyTexels(this.gl, this.frame.texture, this.buffer, WHOLE_TEXELS);

  /** @perFrame */
  private readonly drawClipSteps = () => {
    if (this.clip.mode === 'clipAndDraw') this.drawStepOffscreen(new OwnKeyStep(this.window));
    const steps = drawOrderOf(this.collectsKey, this.window.from, this.window.to, this.inertOwners);
    for (let i = 0; i < steps.length; i++) this.drawStepOffscreen(steps[i]!);
  };

  /** @perFrame */
  private drawStepOffscreen(step: DrawStep): void {
    this.step = step;
    drawOffscreen(this.gl, this.drawStepKeys);
  }

  /** @perFrame */
  private readonly drawStepKeys = () => this.drawGroupKeys(this.step);

  /**
   * Draws the keys `step` admits under the object at `rootAt`, or across the whole scene for undefined.
   * @perFrame
   */
  private drawGroupKeys(step: DrawStep): void {
    const { keyed, scene, rootAt, range } = this;
    this.root = rootAt === undefined ? scene : keyed.objects[rootAt]!;
    this.step = step;
    if (rootAt !== undefined) {
      range.start = rootAt;
      range.end = keyed.ends[rootAt]!;
    }
    // three updates the matrices of the root it renders unless that root's own flag is off.
    withFrozenMatrices(this.root, this.drawKeyed);
  }

  /** @perFrame */
  private readonly drawKeyed = () =>
    drawKeyedObjects(
      this.keyed,
      this.step,
      this.renderRoot,
      undefined,
      this.rootAt === undefined ? undefined : this.range
    );

  /** @perFrame */
  private readonly renderRoot = () => this.gl.render(this.root, this.camera);
}
