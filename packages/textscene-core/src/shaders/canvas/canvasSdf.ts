import * as THREE from 'three';
import {
  canvasSdfPlan,
  canvasSdfRect,
  type CanvasSdfPlan,
  type PixelSize,
  type SdfSettings,
} from '../../godot/rendering/canvasSdf.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import {
  multiplyTransform2D,
  multiplyTransform2DInto,
  mutableTransform2D,
  transform2DAffineInverse,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import { drawComputeReading } from '../template/compute/drawCompute.js';
import { onlyPassFor } from '../template/compute/onlyPassFor.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { occlusionDraw, sdfLinesDraw, setMat2x4, uniformOf, type OcclusionDraw } from './canvasOcclusion.js';
import type { SdfOccluder } from './sdfShape.js';
import type { CanvasDraw } from './transpileCanvas.js';
import { placeholderOf } from '../template/placeholderTextures.js';

const MODE = (name: string) => `\n#define ${name}\n`;
const loadPassFor = onlyPassFor('canvas_sdf.glsl', MODE('MODE_LOAD'));
const loadShrinkPassFor = onlyPassFor('canvas_sdf.glsl', MODE('MODE_LOAD_SHRINK'));
const processPassFor = onlyPassFor('canvas_sdf.glsl', MODE('MODE_PROCESS'));
const storePassFor = onlyPassFor('canvas_sdf.glsl', MODE('MODE_STORE'));
const storeShrinkPassFor = onlyPassFor('canvas_sdf.glsl', MODE('MODE_STORE_SHRINK'));

/** `render_sdf` and `render_target_sdf_process` into a target, Godot's row 0 at GL row 0. */
export class CanvasSdf {
  private readonly triangles: OcclusionDraw = occlusionDraw('sdf');
  private readonly lines: OcclusionDraw = sdfLinesDraw();
  private readonly mesh = new THREE.Mesh();
  private readonly camera = new THREE.Camera();
  /** Written only by `drawOccluders`: each occluder's place in clip space. */
  private readonly modelview = mutableTransform2D();
  /** `sdf_buffer_write`, the occluders' coverage over the SDF rect. */
  private readonly written = sdfTarget(THREE.RedFormat, THREE.UnsignedByteType);
  /** `sdf_buffer_process`: each texel's nearest texel of the other kind, which the flood swaps between. */
  private readonly processes: readonly [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [
    processTarget(),
    processTarget(),
  ];
  /** `sdf_buffer_read`: R16F, as WebGL 2 renders into no `r16_snorm` target. */
  private readonly read = sdfTarget(THREE.RedFormat, THREE.HalfFloatType, THREE.LinearFilter);
  /** Written only by `process`: the push constants and textures of every pass, held so a draw builds none. */
  private readonly values = {
    'params.size': new THREE.Vector2(),
    'params.stride': 0,
    'params.shift': 0,
    'params.base_size': new THREE.Vector2(),
    src_pixels: null as THREE.Texture | null,
    src_process: null as THREE.Texture | null,
  };
  private readonly sources = [this.values];

  constructor() {
    this.mesh.frustumCulled = false;
    uniformOf<THREE.Matrix4>(this.triangles.uniforms, 'constants.projection').value.identity();
    uniformOf<THREE.Matrix4>(this.lines.uniforms, 'constants.projection').value.identity();
  }

  /** The SDF the canvas template's `sdf_texture` reads, clamped and linearly filtered. */
  get texture(): THREE.Texture {
    return this.read.texture;
  }

  /** Draws the SDF of `occluders` over the SDF rect of a viewport `size` pixels big. */
  draw(
    gl: THREE.WebGLRenderer,
    size: PixelSize,
    { oversize, scale }: SdfSettings,
    occluders: readonly SdfOccluder[]
  ): void {
    const rect = canvasSdfRect(size, oversize);
    const plan = canvasSdfPlan(rect, scale);
    this.resize(rect, plan);
    const pending = this.pending;
    pending.gl = gl;
    pending.rect = rect;
    pending.plan = plan;
    pending.occluders = occluders;
    drawOffscreen(gl, this.drawPending);
  }

  /** Written only by `draw` before `drawPending` runs: what the draw is of. */
  private readonly pending = {
    gl: null as unknown as THREE.WebGLRenderer,
    rect: null as unknown as Rect2,
    plan: null as unknown as CanvasSdfPlan,
    occluders: [] as readonly SdfOccluder[],
  };

  private readonly drawPending = (): void => {
    const { gl, rect, plan, occluders } = this.pending;
    this.drawOccluders(gl, rect, occluders);
    this.process(gl, rect, plan);
  };

  dispose(): void {
    for (const target of [this.written, ...this.processes, this.read]) target.dispose();
    this.triangles.material.dispose();
    this.lines.material.dispose();
  }

  private resize(rect: Rect2, { textureSize }: CanvasSdfPlan): void {
    this.written.setSize(Math.max(1, rect.w), Math.max(1, rect.h));
    for (const target of this.processes) target.setSize(textureSize.width, textureSize.height);
    this.read.setSize(textureSize.width, textureSize.height);
  }

  /** `render_sdf` (`renderer_canvas_render_rd.cpp:1212-1274`): each occluder at 1 over a clear of 0. */
  private drawOccluders(gl: THREE.WebGLRenderer, rect: Rect2, occluders: readonly SdfOccluder[]): void {
    gl.setRenderTarget(this.written);
    gl.state.buffers.color.setMask(true);
    const context = gl.getContext() as WebGL2RenderingContext;
    context.clearBufferfv(context.COLOR, 0, CLEARED);
    const toClip = rectToClip(rect);
    const { mesh } = this;
    for (const { shape, onScreen } of occluders) {
      const draw = shape.isLines ? this.lines : this.triangles;
      setMat2x4(
        draw.uniforms,
        'constants.modelview',
        multiplyTransform2DInto(this.modelview, toClip, onScreen)
      );
      mesh.material = draw.material;
      mesh.geometry = shape.geometry;
      gl.render(mesh, this.camera);
    }
  }

  /** `render_target_sdf_process` (`texture_storage.cpp:4272-4345`): load, flood at each stride, store. */
  private process(gl: THREE.WebGLRenderer, rect: Rect2, { size, shift, strides }: CanvasSdfPlan): void {
    const { values, sources } = this;
    values['params.size'].set(size.width, size.height);
    values['params.base_size'].set(rect.w, rect.h);
    values['params.shift'] = shift;
    values['params.stride'] = 0;
    values.src_pixels = this.written.texture;
    const isShrunk = shift > 0;
    let from = this.processes[0];
    let to = this.processes[1];
    drawComputeReading(gl, (isShrunk ? loadShrinkPassFor : loadPassFor)(gl), sources, from);
    for (const stride of strides) {
      values['params.stride'] = stride;
      values.src_process = from.texture;
      drawComputeReading(gl, processPassFor(gl), sources, to);
      const drawn = to;
      to = from;
      from = drawn;
    }
    values.src_process = from.texture;
    drawComputeReading(gl, (isShrunk ? storeShrinkPassFor : storePassFor)(gl), sources, this.read);
  }
}

const CLEARED = [0, 0, 0, 0];

/** `to_clip * to_sdf.affine_inverse()` (`renderer_canvas_render_rd.cpp:1218-1228`): the rect to -1..1. */
function rectToClip(rect: Rect2): Transform2DColumns {
  const toSdf = { a: rect.w, b: 0, c: 0, d: rect.h, tx: rect.x, ty: rect.y };
  return multiplyTransform2D({ a: 2, b: 0, c: 0, d: 2, tx: -1, ty: -1 }, transform2DAffineInverse(toSdf));
}

function sdfTarget(
  format: THREE.PixelFormat,
  type: THREE.TextureDataType,
  filter: THREE.MagnificationTextureFilter = THREE.NearestFilter
): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    format,
    type,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
    generateMipmaps: false,
  });
  target.texture.colorSpace = THREE.NoColorSpace;
  return target;
}

/** `RG32I`, not `rg16i`: three samples only `IntType` as `isampler2D`, and GL fills `RG16I` from shorts. */
function processTarget(): THREE.WebGLRenderTarget {
  const target = sdfTarget(THREE.RGIntegerFormat, THREE.IntType);
  target.texture.internalFormat = 'RG32I';
  return target;
}

/** Points `sdf_texture` at `texture`, or at Godot's zero dummy for null (`texture_storage.cpp:4127-4142`). */
export function bindSdfTexture(draw: CanvasDraw, texture: THREE.Texture | null): void {
  const node = draw.textures.get('sdf_texture');
  if (node) node.value = texture ?? placeholderOf('texture2D');
}
