import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { clearColourToZero, clearToZero } from './clearToZero.js';
import { fillBestFitNormalsTable } from './bestFitNormalsTable.js';
import { drawsGodotRows } from './godotRows.js';
import { drawOffscreen } from './drawOffscreen.js';
import { PrepassBuffers } from './prepassBuffers.js';
import { prepassView, type PrepassTimer } from './prepassView.js';
import { StatePerRender } from './statePerRender.js';

type DrawSample = (camera: THREE.Camera) => void;

class SampleDraw {
  renderer: THREE.WebGLRenderer | null = null;
  camera: THREE.Camera | null = null;
  buffers: PrepassBuffers | null = null;
  draw: DrawSample | null = null;

  readonly run = () => drawOffscreen(this.renderer!, this.drawSamples);

  private readonly drawSamples = () => {
    drawSamples(this.renderer!, this.camera!, this.buffers!, this.draw!);
  };
}

const size = new THREE.Vector2();

export class NormalRoughnessPrepass {
  private readonly worlds = new Map<THREE.WebGLRenderTarget, PrepassBuffers>();
  private canvas: PrepassBuffers | null = null;
  private readonly draws = new StatePerRender(() => new SampleDraw());

  /** @perFrame */
  draw(
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    draw: DrawSample,
    timed: PrepassTimer,
    sharesDepth = true
  ): boolean {
    const world = renderer.getRenderTarget();
    const buffers = this.fit(renderer, world, sharesDepth);
    matchView(renderer, world, buffers);
    const sample = this.draws.now();
    sample.renderer = renderer;
    sample.camera = camera;
    sample.buffers = buffers;
    sample.draw = draw;
    this.draws.enter();
    try {
      timed(renderer, sample.run);
      prepassView().buffers = buffers;
      return !!buffers.sharedDepth;
    } finally {
      this.draws.leave();
      sample.renderer = sample.camera = sample.buffers = sample.draw = null;
    }
  }

  /** @perFrame */
  releaseUnused(renderer: THREE.WebGLRenderer): void {
    if (this.worlds.size || this.canvas) this.release(renderer.getRenderTarget());
  }

  dispose(): void {
    for (const world of this.worlds.keys()) this.release(world);
    this.release(null);
  }

  /** @perFrame */
  private fit(
    renderer: THREE.WebGLRenderer,
    world: THREE.WebGLRenderTarget | null,
    sharesDepth: boolean
  ): PrepassBuffers {
    if (!world) renderer.getDrawingBufferSize(size);
    const width = world?.width ?? size.x;
    const height = world?.height ?? size.y;
    const samples = world?.samples ?? 0;
    const shared = sharesDepth && !samples && world?.depthBuffer ? world.depthTexture : null;
    const held = world ? this.worlds.get(world) : this.canvas;
    if (
      held &&
      held.shape.width === width &&
      held.shape.height === height &&
      held.shape.samples === samples &&
      held.sharedDepth === shared
    )
      return held;
    this.release(world);
    const buffers = new PrepassBuffers({ width, height, samples }, shared);
    if (world) {
      this.worlds.set(world, buffers);
      world.addEventListener('dispose', this.disposed);
    } else this.canvas = buffers;
    return buffers;
  }

  private readonly disposed = (event: { target: THREE.WebGLRenderTarget }) => this.release(event.target);

  private release(world: THREE.WebGLRenderTarget | null): void {
    if (!world) {
      this.canvas?.dispose();
      this.canvas = null;
      return;
    }
    const buffers = this.worlds.get(world);
    if (!buffers) return;
    this.worlds.delete(world);
    world.removeEventListener('dispose', this.disposed);
    buffers.dispose();
  }
}

/**
 * A host can move its viewport or scissor between draws without resizing the shared depth.
 * @perFrame
 */
function matchView(
  renderer: THREE.WebGLRenderer,
  world: THREE.WebGLRenderTarget | null,
  buffers: PrepassBuffers
): void {
  const targets = buffers.samplePrepasses;
  const first = targets[0]!;
  renderer.getCurrentViewport(first.viewport);
  if (world) {
    first.scissor.copy(world.scissor);
    first.scissorTest = world.scissorTest;
  } else {
    renderer.getScissor(first.scissor).multiplyScalar(renderer.getPixelRatio()).floor();
    first.scissorTest = renderer.getScissorTest();
  }
  for (let index = 1; index < targets.length; index++) {
    const target = targets[index]!;
    target.viewport.copy(first.viewport);
    target.scissor.copy(first.scissor);
    target.scissorTest = first.scissorTest;
  }
}

/** @perFrame */
function drawSamples(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  buffers: PrepassBuffers,
  draw: DrawSample
): void {
  fillBestFitNormalsTable(renderer);
  const targets = buffers.samplePrepasses;
  for (let index = 0; index < targets.length; index++) {
    const target = targets[index]!;
    renderer.setRenderTarget(target);
    // A shared depth already holds the world's clear.
    if (buffers.sharedDepth) clearColourToZero(renderer);
    else clearToZero(renderer);
    if (targets.length === 1) draw(camera);
    else {
      const { x, y } = buffers.offsets[index]!;
      const { sampleOffset } = prepassView();
      const scaleX = target.width / Math.max(1, target.viewport.z);
      const scaleY = target.height / Math.max(1, target.viewport.w);
      sampleOffset.set(x * scaleX, (drawsGodotRows(camera) ? y : -y) * scaleY);
      try {
        draw(jitteredCamera(camera, sampleOffset, index));
      } finally {
        sampleOffset.set(0, 0);
      }
    }
  }
  buffers.resolve(renderer);
}

// WebGLRenderer.js:2540
const standInsOf = perObject((_camera: THREE.Camera) => new Map<number, THREE.Camera>());

function jitteredCamera(camera: THREE.Camera, offset: THREE.Vector2, sample: number): THREE.Camera {
  const standIns = standInsOf(camera);
  let standIn = standIns.get(sample);
  if (!standIn) {
    standIn = makeStandIn(camera);
    standIns.set(sample, standIn);
  }
  standIn.projectionMatrix.makeTranslation(offset.x, offset.y, 0).multiply(camera.projectionMatrix);
  standIn.projectionMatrixInverse.copy(standIn.projectionMatrix).invert();
  return standIn;
}

/** @notPerFrame once per camera and sample */
function makeStandIn(camera: THREE.Camera): THREE.Camera {
  const standIn = Object.create(camera) as THREE.Camera;
  standIn.projectionMatrix = new THREE.Matrix4();
  standIn.projectionMatrixInverse = new THREE.Matrix4();
  return standIn;
}
