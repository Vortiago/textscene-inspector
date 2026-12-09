import * as THREE from 'three';
import type { DepthFormat } from '../../pipeline/frameDepthFormat.js';

/** The world buffer the scattering serves: its size, its colour type and its depth format. */
export interface ScatteringShape {
  readonly width: number;
  readonly height: number;
  readonly colorType: THREE.TextureDataType;
  readonly depth: DepthFormat;
}

/** Godot's `default_sampler`, linear and clamped (`ss_effects.cpp:1755`). */
const LINEAR = {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  generateMipmaps: false,
  depthBuffer: false,
} as const;

/** `RGBA16F`, as the base data format of an HDR world (`ss_effects.cpp:1758`). */
const HALF_FLOAT = { ...LINEAR, type: THREE.HalfFloatType } as const;

/** The buffers of one world buffer's subsurface scattering (`ss_effects.cpp:1749-1815`). */
export class ScatteringBuffers {
  readonly shape: ScatteringShape;
  /** The opaque frame and its depth, copied from the world buffer: three's rows. */
  readonly frame: THREE.WebGLRenderTarget;
  /** The scattering surfaces' specular light and strength, over the frame's depth: three's rows. */
  readonly specular: THREE.WebGLRenderTarget;
  /** Godot's diffuse buffer, which the vertical pass writes back: Godot's rows. */
  readonly diffuse: THREE.WebGLRenderTarget;
  /** The horizontal pass's result: Godot's rows. */
  readonly intermediate: THREE.WebGLRenderTarget;
  /** The frame's depth as Godot stores it, which the passes read: Godot's rows. */
  readonly godotDepth: THREE.WebGLRenderTarget;

  constructor(shape: ScatteringShape) {
    const { width, height, colorType, depth } = shape;
    this.shape = { ...shape };
    const depthTexture = new THREE.DepthTexture(width, height, depth.type);
    depthTexture.format = depth.format;
    this.frame = new THREE.WebGLRenderTarget(width, height, {
      ...LINEAR,
      type: colorType,
      depthBuffer: true,
      stencilBuffer: depth.format === THREE.DepthStencilFormat,
      depthTexture,
    });
    this.specular = new THREE.WebGLRenderTarget(width, height, {
      ...HALF_FLOAT,
      depthBuffer: true,
      stencilBuffer: depth.format === THREE.DepthStencilFormat,
      depthTexture,
    });
    this.diffuse = new THREE.WebGLRenderTarget(width, height, HALF_FLOAT);
    this.intermediate = new THREE.WebGLRenderTarget(width, height, HALF_FLOAT);
    this.godotDepth = new THREE.WebGLRenderTarget(width, height, {
      ...LINEAR,
      type: THREE.FloatType,
      format: THREE.RedFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
  }

  dispose(): void {
    this.frame.depthTexture!.dispose();
    for (const target of [this.frame, this.specular, this.diffuse, this.intermediate, this.godotDepth])
      target.dispose();
  }
}
