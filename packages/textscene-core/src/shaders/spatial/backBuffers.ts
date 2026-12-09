import * as THREE from 'three';
import { LAST_OPAQUE_STEP } from '../../godot/rendering/forwardClustered.js';
import { COMPUTE_ATLAS_SIZE, computeOriginName, computeSizeName } from '../template/compute/scatterPasses.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import type { ComputeDraw } from '../template/compute/emitComputePass.js';
import { onlyPassFor } from '../template/compute/onlyPassFor.js';
import type { BackBufferTextures } from './spatialBindings.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { withMipLevels } from '../pipeline/mipLevels.js';
import {
  createFirstOpaqueSentinel,
  createLastOpaqueSentinel,
  type OpaqueSentinel,
} from '../pipeline/opaqueSentinel.js';
import { buffersRead, readScratch, type BuffersRead, type ReadScratch } from './buffersRead.js';
import { NormalRoughnessBuffer } from './normalRoughnessBuffer.js';
import {
  ANISOTROPIC_SAMPLER,
  clampedSamplerState,
  isSameSampler,
  needsClampedTwin,
  storedSamplerState,
  type BufferSamplers,
  type StoredSampler,
} from './storedSampler.js';
import { copyTexels } from '../pipeline/copyTexels.js';
import type { PrepassDrawOf } from '../pipeline/depthPrepass.js';
import { drawsTransmissionPass } from '../pipeline/transmissionPass.js';
import { bufferDepthFormat, frameDepthFormatOf, type DepthFormat } from '../pipeline/frameDepthFormat.js';
import { COPY_EFFECTS_GROUP_SIZE } from '../../godot/rendering/copyEffects.js';
import { blit, blitFlipped, frameSourceOf, type FrameSource } from '../pipeline/frameBlit.js';

/** The buffers a frame fills for its alpha pass, through a sentinel at each end of the opaque list. */
export interface BackBuffers {
  /** Draws the normal-roughness prepass, before three's opaque list. */
  readonly first: OpaqueSentinel;
  /** Copies the screen and depth, at the end of three's opaque list. */
  readonly last: OpaqueSentinel;
  /** What the spatial bindings read: the same textures at every render, filled by the latest copy. */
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

/** The size, colour type and depth format of the target three draws the frame into. */
interface FrameShape {
  readonly width: number;
  readonly height: number;
  readonly colorType: THREE.TextureDataType;
  readonly colorSpace: string;
  readonly depth: DepthFormat;
}

/** A frame's shape and its copies' samplers, which three sets as it makes each copy. */
interface CopyShape extends FrameShape {
  readonly screenSampler: StoredSampler;
  readonly depthSampler: StoredSampler;
  /** Whether the GPU filters a float texture, without which a linear filter leaves the depth copy unread. */
  readonly filtersFloats: boolean;
}

/** @perFrame */
function frameShapeOf(renderer: THREE.WebGLRenderer): FrameShape {
  const target = renderer.getRenderTarget();
  if (!target) {
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());
    const hasStencil = renderer.getContext().getContextAttributes()?.stencil ?? false;
    return {
      width: x,
      height: y,
      colorType: THREE.UnsignedByteType,
      colorSpace: '',
      depth: bufferDepthFormat(hasStencil),
    };
  }
  const { texture, width, height } = target;
  return {
    width,
    height,
    colorType: texture.type,
    colorSpace: texture.colorSpace,
    depth: frameDepthFormatOf(target),
  };
}

/** @perFrame */
function copyShapeOf(renderer: THREE.WebGLRenderer, samplers: BufferSamplers): CopyShape {
  const { width, height, colorType, colorSpace, depth } = frameShapeOf(renderer);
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

/** Godot's halvings down to 1 by 1, its blur texture's levels (`render_scene_buffers_rd.cpp:521`). */
const halvingsOf = (width: number, height: number) =>
  Math.max(Math.floor(Math.log2(Math.max(width, height))), 1);

/** A target as big as level `level` of a `width` by `height` texture. */
const levelSize = (size: number, level: number) => Math.max(size >> level, 1);

const STORED_NEAREST = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };

const DEPTH_VALUES = { ...STORED_NEAREST, type: THREE.FloatType, format: THREE.RedFormat };

/** A frame's copies: the screen with its levels, each level's scratch, and the depth, fitted in place. */
class FrameCopies {
  /** The same texture objects at every size, so a binding made before a render reads that render's copy. */
  readonly screen = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  /** A multisampled frame's resolve, which the screen copy flips from. Unused in a frame of one sample. */
  private readonly resolved = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  readonly depth = new THREE.WebGLRenderTarget(1, 1, { ...STORED_NEAREST, depthBuffer: true });
  /** Godot's R32F depth copy, which a read filters as Godot's sampler does. */
  readonly depthValues = withMipLevels(new THREE.WebGLRenderTarget(1, 1, DEPTH_VALUES), 1);
  /** The screen and depth for their clamped anisotropic reads, copies while the frame also repeats them. */
  readonly clampedScreen = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  readonly clampedDepth = withMipLevels(new THREE.WebGLRenderTarget(1, 1, DEPTH_VALUES), 1);
  /** Level `i` drawn apart from the screen, so the draw reads level `i - 1` with no feedback loop. */
  private levelScratch: THREE.WebGLRenderTarget[] = [];
  private shape: CopyShape | null = null;

  constructor() {
    Object.assign(this.screen.texture, ANISOTROPIC_SAMPLER);
    Object.assign(this.clampedScreen.texture, ANISOTROPIC_SAMPLER);
    this.depth.depthTexture = new THREE.DepthTexture(1, 1);
  }

  /** Whether the frame copies the screen's clamped twin. */
  get hasClampedScreen(): boolean {
    return this.shape !== null && needsClampedTwin(this.shape.screenSampler);
  }

  /** Whether the frame copies the depth's clamped twin. */
  get hasClampedDepth(): boolean {
    return this.shape !== null && needsClampedTwin(this.shape.depthSampler);
  }

  /** Refits the copies to `shape`, freeing their GPU storage when it changes. */
  fit(shape: CopyShape): void {
    if (this.shape && isSameShape(this.shape, shape)) return;
    this.shape = shape;
    const { width, height, colorType, colorSpace, screenSampler, depthSampler } = shape;
    const levels = halvingsOf(width, height);
    this.screen.dispose();
    Object.assign(this.screen.texture, { type: colorType, colorSpace, ...storedSamplerState(screenSampler) });
    withMipLevels(this.screen, levels).setSize(width, height);
    this.clampedScreen.dispose();
    Object.assign(this.clampedScreen.texture, {
      type: colorType,
      colorSpace,
      ...clampedSamplerState(screenSampler),
    });
    if (this.hasClampedScreen) withMipLevels(this.clampedScreen, levels).setSize(width, height);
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
    Object.assign(this.depthValues.texture, filters, storedSamplerState(depthSampler));
    this.depthValues.setSize(width, height);
    this.clampedDepth.dispose();
    Object.assign(this.clampedDepth.texture, filters, clampedSamplerState(depthSampler));
    if (this.hasClampedDepth) this.clampedDepth.setSize(width, height);
  }

  /** The screen in Godot's rows, then each level from the last (renderer_scene_render_rd.cpp:374-396). */
  copyScreen(renderer: THREE.WebGLRenderer, source: FrameSource): void {
    const colour = renderer.getContext().COLOR_BUFFER_BIT;
    // WebGL 2 resolves samples only into an equal rectangle, so a multisampled frame flips in a second blit.
    const resolved = source.isMultisampled ? blit(renderer, source.framebuffer, this.resolved, colour) : null;
    blitFlipped(renderer, resolved ?? source.framebuffer, this.screen, colour);
    const hasTwin = this.hasClampedScreen;
    if (hasTwin) copyTexels(renderer, this.screen.texture, this.clampedScreen);
    let previous = this.screen;
    this.levelScratch.forEach((scratch, index) => {
      drawMipmap(renderer, previous.texture, scratch);
      copyTexels(renderer, scratch.texture, this.screen, { level: index + 1 });
      if (hasTwin) copyTexels(renderer, scratch.texture, this.clampedScreen, { level: index + 1 });
      previous = scratch;
    });
  }

  /** three's depth, which a read takes as Godot's (`renderer_scene_render_rd.cpp:415-433`). */
  copyDepth(renderer: THREE.WebGLRenderer, source: FrameSource): void {
    blit(renderer, source.framebuffer, this.depth, renderer.getContext().DEPTH_BUFFER_BIT);
    drawDepthCopy(renderer, this.depth.depthTexture!, this.depthValues);
    if (this.hasClampedDepth) copyTexels(renderer, this.depthValues.texture, this.clampedDepth);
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

/** The mipmap pass of `effects/copy.glsl`. */
const mipmapPassOf = onlyPassFor('effects/copy.glsl', '#define MODE_MIPMAP\n');

/** The depth pass of `effects/copy.glsl`. */
const depthCopyPassOf = onlyPassFor('effects/copy.glsl', '#define MODE_SIMPLE_COPY_DEPTH\n');

/** Copies `depth` into `target` (`copy_effects.cpp:495-530`). */
function drawDepthCopy(
  renderer: THREE.WebGLRenderer,
  depth: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  dispatchCopy(renderer, depthCopyPassOf(renderer), depth, target);
}

const groupsOver = (size: number) => Math.ceil(size / COPY_EFFECTS_GROUP_SIZE);

/** Draws the level after `source` into `target` (`copy_effects.cpp:950-982`). */
function drawMipmap(
  renderer: THREE.WebGLRenderer,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  dispatchCopy(renderer, mipmapPassOf(renderer), source, target);
}

/** Scratch for one copy's size, section and groups, overwritten by the next. */
const copySize = new THREE.Vector2();
const copySection = new THREE.Vector4();
const copyGroups = new THREE.Vector3();
const COPY_ORIGIN = new THREE.Vector2(0, 0);

/** Runs `draw` over the whole of `target`, reading `source`: a fragment per texel, or a point. */
function dispatchCopy(
  renderer: THREE.WebGLRenderer,
  draw: ComputeDraw,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  copySize.set(target.width, target.height);
  copySection.set(0, 0, target.width, target.height);
  copyGroups.set(groupsOver(target.width), groupsOver(target.height), 1);
  const values = { source_color: source, 'params.section': copySection };
  if (!draw.dispatch) return drawCompute(renderer, draw, { ...values, gl_NumWorkGroups: copyGroups }, target);
  draw.dispatch([copyGroups.x * COPY_EFFECTS_GROUP_SIZE, copyGroups.y * COPY_EFFECTS_GROUP_SIZE, 1]);
  const atlas = {
    [computeOriginName(0)]: COPY_ORIGIN,
    [computeSizeName(0)]: copySize,
    [COMPUTE_ATLAS_SIZE]: copySize,
  };
  drawCompute(renderer, draw, { ...values, ...atlas }, target);
}

/** What one set of back buffers keeps between its two sentinels, and the pass in progress. */
interface BackBufferState {
  readonly copies: FrameCopies;
  readonly normalRoughness: NormalRoughnessBuffer;
  readonly timed: NonNullable<BackBufferOptions['timed']>;
  readonly read: ReadScratch;
  /** The draws `timed` runs: each reads the pass in progress below. */
  readonly drawNormalRoughness: () => void;
  readonly drawCopy: () => void;
  readonly copyBuffers: () => void;
  /** Written only by the first sentinel, once a main pass reaches it. */
  hasStarted: boolean;
  /** Written by the first sentinel, so the last one of the same render reuses its walk of the scene. */
  lastScene: THREE.Scene | null;
  lastCamera: THREE.Camera | null;
  lastRead: BuffersRead | null;
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  camera: THREE.Camera | null;
  readsScreen: boolean;
  readsDepth: boolean;
  source: FrameSource | null;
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
  const copies = new FrameCopies();
  const normalRoughness = new NormalRoughnessBuffer(unsetNormalRoughness);
  const textures: BackBufferTextures = {
    color: copies.screen.texture,
    depth: copies.depthValues.texture,
    normalRoughness: normalRoughness.target.texture,
    clamped: {
      color: {
        get texture() {
          return copies.hasClampedScreen ? copies.clampedScreen.texture : copies.screen.texture;
        },
      },
      depth: {
        get texture() {
          return copies.hasClampedDepth ? copies.clampedDepth.texture : copies.depthValues.texture;
        },
      },
      normalRoughness: {
        get texture() {
          return normalRoughness.clampedTexture;
        },
      },
    },
  };
  const state: BackBufferState = {
    copies,
    normalRoughness,
    timed,
    read: readScratch(),
    drawNormalRoughness: () => state.normalRoughness.draw(state.renderer!, state.scene!, state.camera!),
    drawCopy: () => drawOffscreen(state.renderer!, state.copyBuffers),
    copyBuffers: () => copyBuffersOf(state),
    hasStarted: false,
    lastScene: null,
    lastCamera: null,
    lastRead: null,
    renderer: null,
    scene: null,
    camera: null,
    readsScreen: false,
    readsDepth: false,
    source: null,
  };
  const first = createFirstOpaqueSentinel('BackBuffersNormalRoughness', (renderer, scene, camera) =>
    drawNormalRoughnessOf(state, renderer, scene, camera)
  );
  const last = createLastOpaqueSentinel(
    'BackBuffers',
    LAST_OPAQUE_STEP.backBufferCopy,
    (renderer, scene, camera) => copyFrameOf(state, renderer, scene, camera)
  );
  return {
    first,
    last,
    textures,
    get hasStarted() {
      return state.hasStarted;
    },
    dispose() {
      copies.dispose();
      normalRoughness.dispose();
      first.dispose();
      last.dispose();
    },
  };
}

/**
 * Godot's prepass writes the buffer when a surface reads it (render_forward_clustered.cpp:1893-1905).
 * @perFrame
 */
function drawNormalRoughnessOf(
  state: BackBufferState,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (drawsTransmissionPass(renderer)) return;
  state.hasStarted = true;
  const read = buffersRead(scene, camera, state.read);
  state.lastScene = scene;
  state.lastCamera = camera;
  state.lastRead = read;
  if (!read.hints.has('hint_normal_roughness_texture')) return;
  const { width, height } = frameShapeOf(renderer);
  state.normalRoughness.fit(width, height, read.samplers.hint_normal_roughness_texture);
  state.renderer = renderer;
  state.scene = scene;
  state.camera = camera;
  state.timed(renderer, 'normal-roughness', state.drawNormalRoughness);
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
  const { hints, samplers } = isHeld ? state.lastRead! : buffersRead(scene, camera, state.read);
  state.lastRead = null;
  state.readsScreen = hints.has('hint_screen_texture');
  state.readsDepth = hints.has('hint_depth_texture');
  if (!state.readsScreen && !state.readsDepth) return;
  state.source = frameSourceOf(renderer);
  state.copies.fit(copyShapeOf(renderer, samplers));
  state.renderer = renderer;
  state.timed(renderer, 'copy', state.drawCopy);
}

/** @perFrame */
function copyBuffersOf({ copies, renderer, source, readsScreen, readsDepth }: BackBufferState): void {
  if (readsScreen) copies.copyScreen(renderer!, source!);
  if (readsDepth) copies.copyDepth(renderer!, source!);
}
