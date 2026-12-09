import * as THREE from 'three';
import { DEFAULT_SAMPLER, R16G16B16A16_SFLOAT, STORED } from '../deinterleavedBuffers.js';

/** The world buffer the scattering serves: its size, its colour type and its depth format. */
export interface ScatteringShape {
  width: number;
  height: number;
  colorType: THREE.TextureDataType;
  depthType: THREE.TextureDataType;
  depthFormat: THREE.DepthTexturePixelFormat;
}

/** Godot's `default_sampler` (`ss_effects.cpp:1755`). */
const LINEAR = { ...STORED, ...DEFAULT_SAMPLER } as const;

/** `RGBA16F`, as the base data format of an HDR world (`ss_effects.cpp:1758`). */
const HALF_FLOAT = { ...LINEAR, ...R16G16B16A16_SFLOAT } as const;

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
    const { width, height, colorType } = shape;
    this.shape = { ...shape };
    const frameDepth = frameDepthOf(shape);
    this.frame = new THREE.WebGLRenderTarget(width, height, { ...LINEAR, type: colorType, ...frameDepth });
    this.specular = new THREE.WebGLRenderTarget(width, height, { ...HALF_FLOAT, ...frameDepth });
    this.diffuse = new THREE.WebGLRenderTarget(width, height, HALF_FLOAT);
    this.intermediate = new THREE.WebGLRenderTarget(width, height, HALF_FLOAT);
    this.godotDepth = new THREE.WebGLRenderTarget(width, height, {
      ...STORED,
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

/** A depth of the world buffer's format, which a blit copies into and the specular pass tests. */
function frameDepthOf({ width, height, depthType, depthFormat }: ScatteringShape) {
  const depthTexture = new THREE.DepthTexture(width, height, depthType);
  depthTexture.format = depthFormat;
  return { depthBuffer: true, stencilBuffer: depthFormat === THREE.DepthStencilFormat, depthTexture };
}
