import * as THREE from 'three';
import { FIRST_OPAQUE_STEP, LAST_OPAQUE_STEP } from '../../godot/rendering/forwardClustered.js';
import { drawDepthCopy, drawMipmap } from '../effects/imageCopy.js';
import { perObject } from '@textscene/utils/perObject';
import { DepthResolveProbe } from './depthResolveProbe.js';
import type { BackBufferTextures } from './spatialBindings.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { levelSize, withMipLevels } from '../pipeline/mipLevels.js';
import { effectStageReader } from '../effects/effectStageReader.js';
import {
  createFirstOpaqueSentinel,
  createLastOpaqueSentinel,
  type OpaqueSentinel,
} from '../pipeline/opaqueSentinel.js';
import { buffersRead, readScratch, type BuffersRead } from './buffersRead.js';
import { nestedRenderDepth } from '../pipeline/nodeFrameScope.js';
import { prepassView, type PrepassTimer } from '../pipeline/prepassView.js';
import { StandalonePrepass } from '../pipeline/standalonePrepass.js';
import { NormalRoughnessBuffer } from './normalRoughnessBuffer.js';
import {
  ANISOTROPIC_SAMPLER,
  isSameSampler,
  PLAIN_SAMPLER,
  applyStoredSampler,
  type BufferSamplers,
  type StoredSampler,
} from './storedSampler.js';
import { copyTexels } from '../pipeline/copyTexels.js';
import { ClampedTwin } from './clampedTwin.js';
import type { PrepassDrawOf } from '../pipeline/depthPrepass.js';
import { drawsTransmissionPass } from '../pipeline/transmissionPass.js';
import { bufferDepthFormat, frameDepthFormatOf, type DepthFormat } from '../pipeline/frameDepthFormat.js';
import { backBufferLevelCount } from '../../godot/rendering/textureStorage.js';
import { blit, blitFlipped, frameSourceOf, type FrameSource } from '../pipeline/frameBlit.js';
import { drawsGodotRows } from '../pipeline/godotRows.js';

/** The buffers a frame fills for its alpha pass, through a sentinel at each end of the opaque list. */
export interface BackBuffers {
  readonly first: OpaqueSentinel;
  /** Copies the screen and depth, at the end of three's opaque list. */
  readonly last: OpaqueSentinel;
  readonly textures: BackBufferTextures;
  /** Whether a render has reached the first sentinel, so a later reader in it finds filled copies. */
  readonly hasStarted: boolean;
  dispose(): void;
}

/** The two passes of the buffers, which a caller can time apart. */
export type BackBufferPass = 'normal-roughness' | 'copy';

/** How the normal-roughness prepass draws a surface whose maker set no draw, and how a caller times it. */
export interface BackBufferOptions {
  /** The draw of a material no maker set one for, which draws none when left out. */
  readonly unsetNormalRoughness?: PrepassDrawOf;
  /** Runs each pass's draws, so a caller can time them. */
  readonly timed?: (renderer: THREE.WebGLRenderer, pass: BackBufferPass, draw: () => void) => void;
}

/** A frame's shape and its copies' samplers, which three sets as it makes each copy. */
interface CopyShape {
  readonly width: number;
  readonly height: number;
  readonly colorType: THREE.TextureDataType;
  readonly colorSpace: string;
  readonly depth: DepthFormat;
  readonly screenSampler: StoredSampler;
  readonly depthSampler: StoredSampler;
  /** Whether the GPU filters a float texture, without which a linear filter leaves the depth copy unread. */
  readonly filtersFloats: boolean;
}

/** Each drawing buffer query overwrites both components. */
const canvasSize = new THREE.Vector2();

/** The stencil attribute is fixed for the context's life and unavailable during context loss. */
const canvasDepthOf = perObject(
  (context: WebGLRenderingContext | WebGL2RenderingContext) => {
    const attributes = context.getContextAttributes();
    return attributes && bufferDepthFormat(attributes.stencil === true);
  },
  { keeps: (depth) => depth !== null }
);

/** @perFrame */
function copyShapeOf(renderer: THREE.WebGLRenderer, samplers: BufferSamplers): CopyShape {
  const target = renderer.getRenderTarget();
  const { width, height } = target ?? renderer.getDrawingBufferSize(canvasSize);
  const colorType = target?.texture.type ?? THREE.UnsignedByteType;
  const colorSpace = target?.texture.colorSpace ?? '';
  const depth = target
    ? frameDepthFormatOf(target)
    : (canvasDepthOf(renderer.getContext()) ?? bufferDepthFormat(false));
  const filtersFloats = renderer.extensions.has('OES_texture_float_linear');
  const screenSampler = samplers.hint_screen_texture;
  const depthSampler = samplers.hint_depth_texture;
  return { width, height, colorType, colorSpace, depth, screenSampler, depthSampler, filtersFloats };
}

const isSameShape = (a: CopyShape, b: CopyShape) =>
  isSameSampler(a.screenSampler, b.screenSampler) &&
  isSameSampler(a.depthSampler, b.depthSampler) &&
  a.filtersFloats === b.filtersFloats &&
  a.width === b.width &&
  a.height === b.height &&
  a.colorType === b.colorType &&
  a.colorSpace === b.colorSpace &&
  a.depth.type === b.depth.type &&
  a.depth.format === b.depth.format;

const STORED_NEAREST = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };

const DEPTH_VALUES = { ...STORED_NEAREST, type: THREE.FloatType, format: THREE.RedFormat };

/** A frame's copies: the screen with its levels, each level's scratch, and the depth, fitted in place. */
class FrameCopies {
  /** The same texture objects at every size, so a binding made before a render reads that render's copy. */
  readonly screen = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  /** A multisampled upright frame's resolve, which the screen copy flips from. */
  private readonly resolved = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  readonly depth = new THREE.WebGLRenderTarget(1, 1, { ...STORED_NEAREST, depthBuffer: true });
  /** Godot's R32F depth copy, which a read filters as Godot's sampler does. */
  readonly depthValues = withMipLevels(new THREE.WebGLRenderTarget(1, 1, DEPTH_VALUES), 1);
  readonly clampedScreen = new ClampedTwin(this.screen);
  readonly clampedDepth = new ClampedTwin(this.depthValues);
  /** Level `i` drawn apart from the screen, so the draw reads level `i - 1` with no feedback loop. */
  private levelScratch: THREE.WebGLRenderTarget[] = [];
  private shape: CopyShape | null = null;

  constructor() {
    Object.assign(this.screen.texture, ANISOTROPIC_SAMPLER);
    this.depth.depthTexture = new THREE.DepthTexture(1, 1);
  }

  /** Refits the copies to `shape`, freeing their GPU storage when it changes. */
  fit(shape: CopyShape): void {
    if (!this.shape || !isSameShape(this.shape, shape)) this.fitStorage(shape);
    // A frame with no reader releases the twins but keeps the fitted copies.
    this.clampedScreen.fit(shape.screenSampler);
    this.clampedDepth.fit(shape.filtersFloats ? shape.depthSampler : PLAIN_SAMPLER);
  }

  private fitStorage(shape: CopyShape): void {
    this.shape = shape;
    const { width, height, colorType, colorSpace, screenSampler, depthSampler } = shape;
    const levels = backBufferLevelCount(width, height);
    this.screen.dispose();
    this.screen.texture.type = colorType;
    this.screen.texture.colorSpace = colorSpace;
    applyStoredSampler(this.screen.texture, screenSampler);
    withMipLevels(this.screen, levels).setSize(width, height);
    this.resolved.dispose();
    Object.assign(this.resolved.texture, { type: colorType, colorSpace });
    this.resolved.setSize(width, height);
    for (const scratch of this.levelScratch) scratch.dispose();
    this.levelScratch = Array.from({ length: levels - 1 }, (_, index) => {
      const level = index + 1;
      const scratch = new THREE.WebGLRenderTarget(levelSize(width, level), levelSize(height, level), {
        ...STORED_NEAREST,
        type: colorType,
      });
      scratch.texture.colorSpace = colorSpace;
      return scratch;
    });
    this.depth.dispose();
    this.depth.depthTexture!.dispose();
    Object.assign(this.depth.depthTexture!, shape.depth);
    this.depth.setSize(width, height);
    this.depthValues.dispose();
    const filters = shape.filtersFloats ? ANISOTROPIC_SAMPLER : STORED_NEAREST;
    Object.assign(this.depthValues.texture, filters);
    applyStoredSampler(this.depthValues.texture, depthSampler);
    this.depthValues.setSize(width, height);
  }

  /** The screen in Godot's rows, then each level from the last (renderer_scene_render_rd.cpp:374-396). */
  copyScreen(renderer: THREE.WebGLRenderer, source: FrameSource, camera: THREE.Camera): void {
    const colour = renderer.getContext().COLOR_BUFFER_BIT;
    if (drawsGodotRows(camera)) blit(renderer, source.framebuffer, this.screen, colour);
    else this.copyUpright(renderer, source, colour);
    this.clampedScreen.copy(renderer);
    let previous = this.screen;
    this.levelScratch.forEach((scratch, index) => {
      drawMipmap(renderer, previous.texture, scratch);
      copyTexels(renderer, scratch.texture, this.screen, { level: index + 1 });
      this.clampedScreen.copy(renderer, scratch.texture, { level: index + 1 });
      previous = scratch;
    });
    effectStageReader()?.(renderer, 'screen copy', this.screen);
  }

  /** three's depth, which a read takes as Godot's (`renderer_scene_render_rd.cpp:415-433`). */
  copyDepth(renderer: THREE.WebGLRenderer, source: FrameSource, regions: readonly THREE.Box2[] | null): void {
    blit(renderer, source.framebuffer, this.depth, renderer.getContext().DEPTH_BUFFER_BIT, regions);
    drawDepthCopy(renderer, this.depth.depthTexture!, this.depthValues, regions);
    this.clampedDepth.copy(renderer);
    effectStageReader()?.(renderer, 'depth copy', this.depthValues);
  }

  /** Frees both twins in a frame that copies neither buffer. */
  releaseTwins(): void {
    this.clampedScreen.release();
    this.clampedDepth.release();
  }

  /** WebGL 2 resolves samples only into an equal rectangle, so a multisampled frame flips in a 2nd blit. */
  private copyUpright(renderer: THREE.WebGLRenderer, source: FrameSource, colour: number): void {
    const resolved = source.isMultisampled ? blit(renderer, source.framebuffer, this.resolved, colour) : null;
    blitFlipped(renderer, resolved ?? source.framebuffer, this.screen, colour);
  }

  dispose(): void {
    this.screen.dispose();
    this.resolved.dispose();
    for (const scratch of this.levelScratch) scratch.dispose();
    this.depth.depthTexture!.dispose();
    this.depth.dispose();
    this.depthValues.dispose();
    this.clampedScreen.dispose();
    this.clampedDepth.dispose();
  }
}

/** What one set of back buffers keeps between its two sentinels, and the pass in progress. */
class BackBufferState {
  readonly copies = new FrameCopies();
  readonly normalRoughness = new NormalRoughnessBuffer();
  readonly clamped = {
    color: this.copies.clampedScreen,
    depth: this.copies.clampedDepth,
    normalRoughness: this.normalRoughness.clamped,
  };
  readonly read = readScratch();
  standalone?: StandalonePrepass;
  readonly timeNormals: PrepassTimer = (renderer, draw) => this.timed(renderer, 'normal-roughness', draw);
  readonly drawCopy = () => drawOffscreen(this.renderer!, this.copyBuffers);
  private readonly copyBuffers = () => copyBuffersOf(this);
  hasStarted = false;
  lastScene: THREE.Scene | null = null;
  lastCamera: THREE.Camera | null = null;
  lastRead: BuffersRead | null = null;
  renderer: THREE.WebGLRenderer | null = null;
  camera: THREE.Camera | null = null;
  normalSource: THREE.Texture | null = null;
  readsScreen = false;
  readsDepth = false;
  depthRegions: BuffersRead['depthRegions'] = null;

  constructor(
    readonly unset: PrepassDrawOf | undefined,
    readonly timed: NonNullable<BackBufferOptions['timed']>
  ) {}

  dispose(): void {
    this.copies.dispose();
    this.normalRoughness.release();
    this.standalone?.dispose();
  }
}

/** @perFrame */
function runUntimed(_renderer: THREE.WebGLRenderer, _pass: BackBufferPass, draw: () => void): void {
  draw();
}

/**
 * The buffers each render copies at the end of three's opaque list (render_forward_clustered.cpp:2330-2350).
 *
 * @canonical The screen and depth copies a spatial frame's alpha pass reads
 * @notPerFrame a scene creates its back buffers once
 */
export function createBackBuffers({
  unsetNormalRoughness,
  timed = runUntimed,
}: BackBufferOptions = {}): BackBuffers {
  const levels: BackBufferState[] = [];
  /** @notPerFrame the first render at this depth */
  const makeLevel = () => new BackBufferState(unsetNormalRoughness, timed);
  /** @perFrame */
  const state = () => (levels[nestedRenderDepth()] ??= makeLevel());
  // Hosts can keep the same bindings while a probe or another viewport renders this scene inside a draw.
  const textures: BackBufferTextures = {
    get color() {
      return state().copies.screen.texture;
    },
    get depth() {
      return state().copies.depthValues.texture;
    },
    get normalRoughness() {
      return state().normalRoughness.texture;
    },
    get liveNormalRoughness() {
      return state().normalRoughness;
    },
    get clamped() {
      return state().clamped;
    },
  };
  const first = createFirstOpaqueSentinel(
    'BackBuffersNormalRoughness',
    FIRST_OPAQUE_STEP.backBufferReads,
    (renderer, scene, camera) => collectReads(state(), renderer, scene, camera)
  );
  const last = createLastOpaqueSentinel(
    'BackBuffers',
    LAST_OPAQUE_STEP.backBufferCopy,
    (renderer, scene, camera) => copyFrameOf(state(), renderer, scene, camera)
  );
  return {
    first,
    last,
    textures,
    get hasStarted() {
      return state().hasStarted;
    },
    dispose() {
      for (const level of levels) level?.dispose();
      first.dispose();
      last.dispose();
    },
  };
}

/**
 * Godot's prepass writes the buffer when a surface reads it (render_forward_clustered.cpp:1893-1905).
 * @perFrame
 */
function collectReads(
  state: BackBufferState,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (drawsTransmissionPass(renderer)) return;
  state.hasStarted = true;
  const read = buffersRead(scene, camera, state.read, renderer.getRenderTarget());
  state.lastScene = scene;
  state.lastCamera = camera;
  state.lastRead = read;
  const view = prepassView();
  view.reader = read.hints.has('hint_normal_roughness_texture') ? state : null;
}

/** @perFrame */
function copyFrameOf(
  state: BackBufferState,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (drawsTransmissionPass(renderer)) return;
  const isHeld = state.lastScene === scene && state.lastCamera === camera && state.lastRead !== null;
  const { hints, samplers, depthRegions } = isHeld
    ? state.lastRead!
    : buffersRead(scene, camera, state.read, renderer.getRenderTarget());
  state.lastRead = null;
  const view = prepassView();
  if (view.reader === state && !view.hasDepthPass) {
    state.standalone ??= new StandalonePrepass(state.unset);
    state.standalone.draw(renderer, scene, camera, state.timeNormals);
  } else state.standalone?.releaseUnused(renderer);
  const normal = view.reader === state ? view.buffers?.frameNormalRoughness : null;
  const sampler = samplers.hint_normal_roughness_texture;
  let normalSource: THREE.Texture | null = null;
  if (view.reader === state && view.hasNormalStorage && !normal) {
    // render_forward_clustered.cpp:1911-1916, 2081, 3520
    const { width, height } = renderer.getRenderTarget() ?? renderer.getDrawingBufferSize(canvasSize);
    state.normalRoughness.reserve(renderer, width, height, sampler);
  } else normalSource = state.normalRoughness.prepare(normal ?? null, sampler);
  state.readsScreen = hints.has('hint_screen_texture');
  state.readsDepth = hints.has('hint_depth_texture');
  if (state.readsScreen || state.readsDepth) {
    // Even a clipped draw can bind the texture. Only copy what a fragment or stage reads.
    state.copies.fit(copyShapeOf(renderer, samplers));
    state.depthRegions = depthRegions && !effectStageReader() ? depthRegions : null;
    if (state.depthRegions?.length === 0) state.readsDepth = false;
  } else state.copies.releaseTwins();
  if (!state.readsScreen && !state.readsDepth && !normalSource) return;
  state.normalSource = normalSource;
  state.renderer = renderer;
  state.camera = camera;
  try {
    state.timed(renderer, 'copy', state.drawCopy);
  } finally {
    state.renderer = state.camera = state.normalSource = null;
  }
}

// three replaces its state when the GL context returns.
const depthProbeOf = perObject((_state: THREE.WebGLState) => new DepthResolveProbe());

/** @perFrame */
function copyBuffersOf({
  copies,
  renderer,
  camera,
  depthRegions,
  readsScreen,
  readsDepth,
  normalRoughness,
  normalSource,
}: BackBufferState): void {
  if (readsScreen || readsDepth) {
    const regions =
      readsDepth && depthRegions && depthProbeOf(renderer!.state).allows(renderer!) ? depthRegions : null;
    const source = frameSourceOf(renderer!);
    if (readsScreen) copies.copyScreen(renderer!, source, camera!);
    if (readsDepth) copies.copyDepth(renderer!, source, regions);
  }
  // initRenderTarget can change the framebuffer. Keep this copy inside drawOffscreen too.
  if (normalSource) normalRoughness.copy(renderer!, normalSource);
}
