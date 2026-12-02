import * as THREE from 'three';
import type { BackBufferHint } from '../language/shaderTree.js';
import { computePasses } from '../template/compute/computePasses.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import { emitComputePass, type ComputeDraw } from '../template/compute/emitComputePass.js';
import { COMPUTE_ATLAS_SIZE, computeOriginName, computeSizeName } from '../template/compute/scatterPasses.js';
import { ownTemplateStage } from '../template/link.js';
import type { BackBufferTextures } from './spatialBindings.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { withMipLevels } from '../pipeline/mipLevels.js';
import {
  createFirstOpaqueSentinel,
  createLastOpaqueSentinel,
  type OpaqueSentinel,
} from '../pipeline/opaqueSentinel.js';
import { NormalRoughnessBuffer } from './normalRoughnessBuffer.js';
import type { PrepassDrawOf } from '../pipeline/depthPrepass.js';
import { perObject } from '../pipeline/perObject.js';
import { visibleSurfaces } from '../pipeline/opaqueSurfaces.js';

/** The buffers a frame copies for its alpha pass, added to a scene as a sentinel three reaches last. */
export interface BackBuffers {
  /** Draws the normal-roughness prepass, before three's opaque list. */
  readonly first: OpaqueSentinel;
  /** Copies the screen and depth, at the end of three's opaque list. */
  readonly last: OpaqueSentinel;
  /** What the spatial bindings read: the same textures at every render, filled by the latest copy. */
  readonly textures: BackBufferTextures;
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

/** Written only by `setBuffersRead`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setBuffersRead` writes it, so no read builds a value and perObject does not fit.
const buffersReadBy = new WeakMap<THREE.Material, ReadonlySet<BackBufferHint>>();

/** Written only by `setBuffersRead`, and lowered as each reader is disposed. */
let readerCount = 0;

/** Records the back buffers `material`'s shader reads: Godot's `uses_screen_texture` and its kin. */
export function setBuffersRead(material: THREE.Material, buffers: ReadonlySet<BackBufferHint>): void {
  if (buffers.size === 0) return;
  buffersReadBy.set(material, buffers);
  readerCount++;
  material.addEventListener('dispose', () => readerCount--);
}

const NONE_READ: ReadonlySet<BackBufferHint> = new Set();

/** The buffers the surfaces `camera` sees read (`render_forward_clustered.cpp:1157-1165`). */
function buffersRead(scene: THREE.Scene, camera: THREE.Camera): ReadonlySet<BackBufferHint> {
  // No reader alive skips the walk of the scene, so a frame with no reader pays nothing.
  if (readerCount === 0) return NONE_READ;
  const read = new Set<BackBufferHint>();
  for (const { material } of visibleSurfaces(scene, camera, (drawn) => buffersReadBy.has(drawn)))
    for (const hint of buffersReadBy.get(material)!) read.add(hint);
  return read;
}

/** The size, colour type and depth format of the target three draws the frame into. */
interface FrameShape {
  readonly width: number;
  readonly height: number;
  readonly colorType: THREE.TextureDataType;
  readonly colorSpace: string;
  readonly hasStencil: boolean;
}

function frameShapeOf(renderer: THREE.WebGLRenderer): FrameShape {
  const target = renderer.getRenderTarget();
  if (!target) {
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());
    const hasStencil = renderer.getContext().getContextAttributes()?.stencil ?? false;
    return { width: x, height: y, colorType: THREE.UnsignedByteType, colorSpace: '', hasStencil };
  }
  const { texture, stencilBuffer } = target;
  return { width: target.width, height: target.height, ...textureShape(texture), hasStencil: stencilBuffer };
}

const textureShape = ({ type, colorSpace }: THREE.Texture) => ({ colorType: type, colorSpace });

const isSameShape = (a: FrameShape, b: FrameShape) =>
  a.width === b.width &&
  a.height === b.height &&
  a.colorType === b.colorType &&
  a.colorSpace === b.colorSpace &&
  a.hasStencil === b.hasStencil;

/** Godot's halvings down to 1 by 1, its blur texture's levels (`render_scene_buffers_rd.cpp:521`). */
const halvingsOf = (width: number, height: number) =>
  Math.max(Math.floor(Math.log2(Math.max(width, height))), 1);

/** A target as big as level `level` of a `width` by `height` texture. */
const levelSize = (size: number, level: number) => Math.max(size >> level, 1);

const STORED_NEAREST = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };

/** A frame's copies: the screen with its levels, each level's scratch, and the depth, fitted in place. */
class FrameCopies {
  /** The same texture objects at every size, so a binding made before a render reads that render's copy. */
  readonly screen = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  readonly depth = new THREE.WebGLRenderTarget(1, 1, { ...STORED_NEAREST, depthBuffer: true });
  /** Level `i` drawn apart from the screen, so the draw reads level `i - 1` with no feedback loop. */
  private levelScratch: THREE.WebGLRenderTarget[] = [];
  private shape: FrameShape | null = null;

  constructor() {
    this.screen.texture.minFilter = THREE.NearestMipmapNearestFilter;
    this.depth.depthTexture = new THREE.DepthTexture(1, 1);
  }

  /** Refits the copies to `shape`, freeing their GPU storage when it changes. */
  fit(shape: FrameShape): void {
    if (this.shape && isSameShape(this.shape, shape)) return;
    this.shape = shape;
    const { width, height, colorType, colorSpace } = shape;
    const levels = halvingsOf(width, height);
    this.screen.dispose();
    Object.assign(this.screen.texture, { type: colorType, colorSpace });
    withMipLevels(this.screen, levels).setSize(width, height);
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
    Object.assign(this.depth.depthTexture!, depthFormatOf(shape));
    this.depth.setSize(width, height);
  }

  /** The screen, then each level from the one before (renderer_scene_render_rd.cpp:374-396). */
  copyScreen(renderer: THREE.WebGLRenderer, source: WebGLFramebuffer | null): void {
    blit(renderer, source, this.screen, renderer.getContext().COLOR_BUFFER_BIT);
    let previous = this.screen;
    this.levelScratch.forEach((scratch, index) => {
      drawMipmap(renderer, previous.texture, scratch);
      renderer.copyTextureToTexture(scratch.texture, this.screen.texture, null, null, 0, index + 1);
      previous = scratch;
    });
  }

  /** three's depth, which a read takes as Godot's (`renderer_scene_render_rd.cpp:415-433`). */
  copyDepth(renderer: THREE.WebGLRenderer, source: WebGLFramebuffer | null): void {
    blit(renderer, source, this.depth, renderer.getContext().DEPTH_BUFFER_BIT);
  }

  dispose(): void {
    this.screen.dispose();
    for (const scratch of this.levelScratch) scratch.dispose();
    this.depth.depthTexture!.dispose();
    this.depth.dispose();
  }
}

/** The frame's own depth format, as a blit copies only between equal formats. */
const depthFormatOf = ({ hasStencil }: FrameShape) =>
  hasStencil
    ? { type: THREE.UnsignedInt248Type, format: THREE.DepthStencilFormat }
    : { type: THREE.UnsignedIntType, format: THREE.DepthFormat };

/** Copies `mask` of the framebuffer `source` into `target`. A multisampled source resolves in the copy. */
function blit(
  renderer: THREE.WebGLRenderer,
  source: WebGLFramebuffer | null,
  target: THREE.WebGLRenderTarget,
  mask: number
): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { width, height } = target;
  renderer.setRenderTarget(target);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
  gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, mask, gl.NEAREST);
  // three tracks only the draw binding, so the read binding goes back to the target it bound.
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer);
}

/** The mipmap pass of `effects/copy.glsl`, one per renderer. */
const mipmapPassOf = perObject<THREE.WebGLRenderer, ComputeDraw>(() => {
  const passes = computePasses(ownTemplateStage('effects/copy.glsl', 'compute', '#define MODE_MIPMAP\n'));
  if (passes.length !== 1) throw new Error(`expected one mipmap pass of copy.glsl, found ${passes.length}`);
  return emitComputePass(passes[0]!);
});

/** Godot's `compute_list_dispatch_threads` rounds each side up to whole groups of the pass. */
const MIPMAP_GROUP_SIZE = 8;

const wholeGroups = (size: number) => Math.ceil(size / MIPMAP_GROUP_SIZE) * MIPMAP_GROUP_SIZE;

/** Draws the level after `source` into `target` (`copy_effects.cpp:950-982`). */
function drawMipmap(
  renderer: THREE.WebGLRenderer,
  source: THREE.Texture,
  target: THREE.WebGLRenderTarget
): void {
  const draw = mipmapPassOf(renderer);
  const size = new THREE.Vector2(target.width, target.height);
  const values = {
    source_color: source,
    'params.section': new THREE.Vector4(0, 0, target.width, target.height),
    [computeOriginName(0)]: new THREE.Vector2(0, 0),
    [computeSizeName(0)]: size,
    [COMPUTE_ATLAS_SIZE]: size,
  };
  draw.dispatch!([wholeGroups(target.width), wholeGroups(target.height), 1]);
  drawCompute(renderer, draw, values, target);
}

/**
 * The buffers each render copies at the end of three's opaque list (render_forward_clustered.cpp:2330-2350).
 *
 * @canonical The screen and depth copies a spatial frame's alpha pass reads
 */
export function createBackBuffers({
  unsetNormalRoughness,
  timed = (_renderer, _pass, draw) => draw(),
}: BackBufferOptions = {}): BackBuffers {
  const copies = new FrameCopies();
  const normalRoughness = new NormalRoughnessBuffer(unsetNormalRoughness);
  const textures: BackBufferTextures = {
    color: copies.screen.texture,
    depth: copies.depth.depthTexture,
    normalRoughness: normalRoughness.target.texture,
  };
  // Godot's prepass writes the buffer when a surface reads it (render_forward_clustered.cpp:1893-1905).
  const first = createFirstOpaqueSentinel('BackBuffersNormalRoughness', (renderer, scene, camera) => {
    if (!buffersRead(scene, camera).has('hint_normal_roughness_texture')) return;
    const { width, height } = frameShapeOf(renderer);
    timed(renderer, 'normal-roughness', () => normalRoughness.draw(renderer, scene, camera, width, height));
  });
  const last = createLastOpaqueSentinel('BackBuffers', (renderer, scene, camera) => {
    const read = buffersRead(scene, camera);
    const readsScreen = read.has('hint_screen_texture');
    const readsDepth = read.has('hint_depth_texture');
    if (!readsScreen && !readsDepth) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const source = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    copies.fit(frameShapeOf(renderer));
    timed(renderer, 'copy', () =>
      drawOffscreen(renderer, () => {
        if (readsScreen) copies.copyScreen(renderer, source);
        if (readsDepth) copies.copyDepth(renderer, source);
      })
    );
  });
  return {
    first,
    last,
    textures,
    dispose() {
      copies.dispose();
      normalRoughness.dispose();
      first.dispose();
      last.dispose();
    },
  };
}
