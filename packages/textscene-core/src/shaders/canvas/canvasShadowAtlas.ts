import * as THREE from 'three';
import { MAX_LIGHTS_PER_RENDER } from '../../godot/rendering/rendering.js';
import * as logger from '../../logger.js';
import {
  multiplyTransform2D,
  transform2DAffineInverse,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import { storedReal as f } from '../../godot/math/real.js';
import { normalizedVector2 } from '../../godot/math/vector.js';
import { occlusionDraw, type OcclusionDraw } from './canvasOcclusion.js';
import { writeMat2x4 } from './canvasLights.js';

/** Where a shadowed light's rows of the atlas are, and what its row of `light_array` reads of them. */
export interface LightShadow {
  /** `shadow_matrix`: viewport pixels to the light's shadow space. */
  readonly matrix: Transform2DColumns;
  readonly zFar: number;
  /** `shadow_y_ofs`, the middle of the light's two rows (`renderer_canvas_render_rd.cpp:1034`). */
  readonly yOffset: number;
}

/** A LightOccluder2D in one render: its quads, its cull mode, and `xform_cache` in viewport pixels. */
export interface ShadowOccluder {
  readonly geometry: THREE.BufferGeometry;
  /** `OccluderPolygon2D::CullMode`. */
  readonly cullMode: number;
  readonly onScreen: Transform2DColumns;
}

/** A PointLight2D's shadow inputs (`renderer_viewport.cpp:556`). */
export interface PositionalShadowLight {
  /** `xform_cache`: the light's transform in viewport pixels. */
  readonly onScreen: Transform2DColumns;
  /** `radius_cache`: the length of the light texture's rect diagonal. */
  readonly radius: number;
}

/** A DirectionalLight2D's shadow inputs (`renderer_viewport.cpp:642`). */
export interface DirectionalShadowLight {
  /** `xform_cache` with no origin. */
  readonly onScreen: Transform2DColumns;
  /** `max_distance`. */
  readonly cullDistance: number;
  /** The viewport's rect in its own pixels. */
  readonly clip: Rect2;
}

/** Each quadrant of a point light's row, as `light_update_shadow` draws it (`:1095-1096`). */
const QUADRANT_DIRECTIONS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const QUADRANT_ROTATIONS = [
  [0, -1, 1, 0],
  [-1, 0, 0, -1],
  [0, 1, -1, 0],
  [1, 0, 0, 1],
] as const;

/** Rows per light: the atlas holds `MAX_LIGHTS_PER_RENDER * 2` (`:976`). */
const ROWS_PER_LIGHT = 2;
const ATLAS_ROWS = MAX_LIGHTS_PER_RENDER * ROWS_PER_LIGHT;

/** `mat2x4` scratch for `setMat2x4`, held as the zero-padded `mat4` of `withSquareMatrices`. */
const mat2x4Words = new Float32Array(16);

/** Written only by `warnWithoutFloatColour`; a renderer leaves it when it is collected. */
const warnedRenderers = new WeakSet<THREE.WebGLRenderer>();

/** Godot packs the depth into RGBA8 on such a GPU (`rasterizer_canvas_gles3.cpp:1669`), not yet ported. */
function warnWithoutFloatColour(gl: THREE.WebGLRenderer): void {
  if (gl.extensions.has('EXT_color_buffer_float') || warnedRenderers.has(gl)) return;
  warnedRenderers.add(gl);
  logger.warn('[Shadow] this GPU draws no float colour (EXT_color_buffer_float), so 2D shadows do not draw');
}

/** `_update_shadow_atlas`, with Godot's row 0 at GL row 0 so a lit draw reads it as stored. */
export class CanvasShadowAtlas {
  readonly target: THREE.WebGLRenderTarget;
  private readonly positional: OcclusionDraw;
  private readonly directional: OcclusionDraw;
  private readonly mesh = new THREE.Mesh();
  private readonly camera = new THREE.Camera();
  /** Written only by `setOccluders`; it grows to the most occluders a render has held. */
  private transformWords = new Float32Array(8);

  constructor(readonly size: number) {
    this.target = new THREE.WebGLRenderTarget(size, ATLAS_ROWS, {
      type: THREE.FloatType,
      format: THREE.RedFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      depthTexture: new THREE.DepthTexture(size, ATLAS_ROWS, THREE.FloatType),
      generateMipmaps: false,
    });
    this.target.texture.colorSpace = THREE.NoColorSpace;
    // The atlas sampler repeats (`renderer_canvas_render_rd.cpp:1930-1934`): a tap past u = 1 reads u = 0.
    this.target.texture.wrapS = THREE.RepeatWrapping;
    this.positional = occlusionDraw('positional');
    this.directional = occlusionDraw('directional');
    this.mesh.frustumCulled = false;
  }

  get texture(): THREE.Texture {
    return this.target.texture;
  }

  /** Runs `work`, the draws of one render's shadows, then gives back the renderer's target and settings. */
  drawing(gl: THREE.WebGLRenderer, work: () => void): void {
    warnWithoutFloatColour(gl);
    const { autoClear, toneMapping, outputColorSpace } = gl;
    const target = gl.getRenderTarget();
    const [face, mip] = [gl.getActiveCubeFace(), gl.getActiveMipmapLevel()];
    Object.assign(gl, {
      autoClear: false,
      toneMapping: THREE.NoToneMapping,
      outputColorSpace: THREE.LinearSRGBColorSpace,
    });
    try {
      work();
    } finally {
      Object.assign(gl, { autoClear, toneMapping, outputColorSpace });
      gl.setRenderTarget(target, face, mip);
    }
  }

  /** Writes `occluder_transforms`: each occluder's `xform_cache`, read at its index (`:1067-1083`). */
  setOccluders(occluders: readonly ShadowOccluder[]): void {
    if (this.transformWords.length < occluders.length * 8)
      this.transformWords = new Float32Array(occluders.length * 8);
    const words = this.transformWords;
    occluders.forEach(({ onScreen }, index) => writeMat2x4(words, index * 8, onScreen));
    this.positional.transforms?.write(new Uint32Array(words.buffer));
  }

  /** `light_update_shadow` of the occluders at `drawn` of the last set (`:1027-1130`). */
  drawPositional(
    gl: THREE.WebGLRenderer,
    index: number,
    { onScreen, radius }: PositionalShadowLight,
    occluders: readonly ShadowOccluder[],
    drawn: readonly number[]
  ): LightShadow {
    const near = f(radius / 1000);
    const far = f(radius * 1.1);
    const lightXform = transform2DAffineInverse(onScreen);
    this.beginLight(gl, index, far);
    const constants = this.positional.uniforms;
    setMat2x4(constants, 'constants.modelview', lightXform);
    setNumber(constants, 'constants.z_far', far);
    setNumber(constants, 'constants.z_near', near);
    const quadrant = Math.floor(this.size / 4);
    QUADRANT_DIRECTIONS.forEach(([x, y], side) => {
      this.setViewport(gl, quadrant * side, index, quadrant);
      setVector(constants, 'constants.direction', [x, y]);
      setVector(constants, 'constants.rotation', QUADRANT_ROTATIONS[side]!);
      for (const at of drawn) {
        setNumber(constants, 'constants.pad', at);
        this.drawOccluder(gl, this.positional, occluders[at]!);
      }
    });
    return { matrix: lightXform, zFar: far, yOffset: yOffsetOf(index) };
  }

  /** `light_update_directional_shadow` (`:1132-1200`) into rows `index * 2`. */
  drawDirectional(
    gl: THREE.WebGLRenderer,
    index: number,
    light: DirectionalShadowLight,
    occluders: readonly ShadowOccluder[]
  ): LightShadow {
    const { toLight, distance, halfSize } = directionalShadowFrame(light);
    this.beginLight(gl, index, 1);
    this.setViewport(gl, 0, index, this.size);
    const constants = this.directional.uniforms;
    (constants.get('constants.projection') as unknown as { value: THREE.Matrix4 }).value.fromArray(
      directionalProjection(halfSize, distance)
    );
    setVector(constants, 'constants.direction', [0, 1]);
    setNumber(constants, 'constants.z_far', distance);
    for (const occluder of occluders) {
      setMat2x4(constants, 'constants.modelview', multiplyTransform2D(toLight, occluder.onScreen));
      this.drawOccluder(gl, this.directional, occluder);
    }
    const toShadow = { a: f(1 / -f(halfSize * 2)), b: 0, c: 0, d: 1, tx: 0.5, ty: 0 };
    return { matrix: multiplyTransform2D(toShadow, toLight), zFar: distance, yOffset: yOffsetOf(index) };
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    for (const draw of [this.positional, this.directional]) {
      draw.material.dispose();
      draw.transforms?.texture.dispose();
    }
  }

  /** Clears the light's two rows to `clear`, and its depth to 1 (`:1086`, `:1162`). */
  private beginLight(gl: THREE.WebGLRenderer, index: number, clear: number): void {
    this.setViewport(gl, 0, index, this.size);
    const context = gl.getContext() as WebGL2RenderingContext;
    gl.state.buffers.color.setMask(true);
    gl.state.buffers.depth.setMask(true);
    context.clearBufferfv(context.COLOR, 0, [clear, clear, clear, 1]);
    context.clearBufferfv(context.DEPTH, 0, [1]);
  }

  private setViewport(gl: THREE.WebGLRenderer, x: number, index: number, width: number): void {
    const { target } = this;
    target.viewport.set(x, index * ROWS_PER_LIGHT, width, ROWS_PER_LIGHT);
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    gl.setRenderTarget(target);
  }

  private drawOccluder(gl: THREE.WebGLRenderer, draw: OcclusionDraw, occluder: ShadowOccluder): void {
    setNumber(draw.uniforms, 'constants.cull_mode', occluder.cullMode);
    this.mesh.geometry = occluder.geometry;
    this.mesh.material = draw.material;
    gl.render(this.mesh, this.camera);
  }
}

/** The middle of light `index`'s two rows in 0 to 1. */
const yOffsetOf = (index: number) => (index * ROWS_PER_LIGHT + 1) / ATLAS_ROWS;

/** The light space of a directional shadow and its depth range (`:1138-1158`). */
function directionalShadowFrame({ onScreen, cullDistance, clip }: DirectionalShadowLight): {
  readonly toLight: Transform2DColumns;
  readonly distance: number;
  readonly halfSize: number;
} {
  const direction = normalizedVector2({ x: f(onScreen.c), y: f(onScreen.d) });
  const center = { x: f(clip.x + f(clip.w * 0.5)), y: f(clip.y + f(clip.h * 0.5)) };
  const support = {
    x: -direction.x > 0 ? f(clip.x + clip.w) : clip.x,
    y: -direction.y > 0 ? f(clip.y + clip.h) : clip.y,
  };
  const along = (point: { x: number; y: number }) => f(f(direction.x * point.x) + f(direction.y * point.y));
  const toEdge = Math.abs(f(along(support) - along(center)));
  const back = f(toEdge + cullDistance);
  // Its x axis is `-light_dir.orthogonal()`, its y axis the light's direction.
  const fromLight = {
    a: -direction.y,
    b: direction.x,
    c: direction.x,
    d: direction.y,
    tx: f(center.x - f(direction.x * back)),
    ty: f(center.y - f(direction.y * back)),
  };
  return {
    toLight: transform2DAffineInverse(fromLight),
    distance: f(f(toEdge * 2) + cullDistance),
    halfSize: f(f(Math.sqrt(f(f(clip.w * clip.w) + f(clip.h * clip.h)))) * 0.5),
  };
}

/** x' = -x / half, y' = -2z, z' = 2y / distance - 1 (`renderer_canvas_render_rd.cpp:1167-1168`). */
function directionalProjection(halfSize: number, distance: number): number[] {
  return [-1 / halfSize, 0, 0, 0, 0, 0, 2 / distance, 0, 0, -2, 0, 0, 0, 0, -1, 1];
}

type Uniforms = OcclusionDraw['uniforms'];

function uniformOf<T>(uniforms: Uniforms, name: string): { value: T } {
  const uniform = uniforms.get(name);
  if (!uniform || !('value' in uniform))
    throw new Error(`expected the push constant ${name} in canvas_occlusion.glsl, found none`);
  return uniform as unknown as { value: T };
}

function setNumber(uniforms: Uniforms, name: string, value: number): void {
  uniformOf<number>(uniforms, name).value = value;
}

function setVector(uniforms: Uniforms, name: string, lanes: readonly number[]): void {
  uniformOf<THREE.Vector2 | THREE.Vector4>(uniforms, name).value.fromArray(lanes);
}

function setMat2x4(uniforms: Uniforms, name: string, transform: Transform2DColumns): void {
  writeMat2x4(mat2x4Words, 0, transform);
  uniformOf<THREE.Matrix4>(uniforms, name).value.fromArray(mat2x4Words);
}
