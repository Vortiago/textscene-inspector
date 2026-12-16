import * as THREE from 'three';
import { withMipLevels } from '../../shaders/pipeline/mipLevels.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { canvasShaderTime } from '../../r3f/shaderTime/canvasShaderTime.js';
import { handleOf } from '../../r3f/sharedTexture.js';
import { disposeCubemapSky, type CubemapSky } from '../../shaders/sky/cubemapSky.js';
import { writeCubemapSkyBindings, type CubemapToneMapping } from '../../shaders/sky/cubemapSkyBindings.js';
import type { SkyLight } from '../../shaders/sky/skyBindings.js';
import {
  cubemapFilterSamples,
  radianceCubeMipmaps,
} from '../../godot/rendering/environment/cubemapFilter.js';
import { VECTOR3_ZERO, type Vector3 } from '../../godot/math/vector.js';
import { cubemapFilterMaterial } from './cubemapFilterShader.js';
import type { SkyEnvironment } from './build.js';
import type { RadianceInPlace } from '../../shaders/sky/radiance/octmapRadiance.js';

const CUBE_FACES = 6;

/** HalfFloat for Godot's RGB10_A2, which three cannot allocate: the passes clamp what they write. */
const CUBE_OPTIONS: THREE.RenderTargetOptions = {
  type: THREE.HalfFloatType,
  depthBuffer: false,
  generateMipmaps: false,
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
};

/** The cube pass draws from the vertices alone, so any camera serves. */
const faceCamera = new THREE.Camera();

/** Godot's screen quad (copy_effects.cpp:81-94), which the filter's vertex stage reads as NDC. */
function screenQuad(): THREE.Mesh {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  return quad;
}

// cubemap_filter.cpp:137
function generateRawMipmaps(context: WebGL2RenderingContext): void {
  context.generateMipmap(context.TEXTURE_CUBE_MAP);
}

/** A sky's GLES3 radiance: a raw cube of its faces, filtered mip by mip (rasterizer_scene_gles3.cpp:913). */
export class CubeRadiance implements RadianceInPlace {
  private readonly raw: THREE.WebGLCubeRenderTarget;
  private readonly radiance: THREE.WebGLCubeRenderTarget;
  private readonly mipmaps: number;
  private readonly scene = new THREE.Scene();
  private readonly copy = cubemapFilterMaterial(true);
  private readonly filter = cubemapFilterMaterial(false);
  private readonly quad = screenQuad();

  /** Bakes the first radiance at `energy`, `POSITION` at the origin. */
  constructor(
    private readonly gl: THREE.WebGLRenderer,
    private readonly sky: CubemapSky,
    private readonly size: number,
    private readonly toneMapping: CubemapToneMapping,
    private lights: readonly SkyLight[],
    energy: number
  ) {
    this.mipmaps = radianceCubeMipmaps(size);
    // Only mip 0 receives draws. Attaching the generated levels creates six unused framebuffers per mip.
    this.raw = new THREE.WebGLCubeRenderTarget(size, CUBE_OPTIONS);
    this.radiance = withMipLevels(new THREE.WebGLCubeRenderTarget(size, CUBE_OPTIONS), this.mipmaps);
    this.scene.add(sky.mesh);
    try {
      // Submit both links early so the driver can compile while the raw cube is prepared.
      drawOffscreen(gl, () => {
        this.quad.material = [this.copy, this.filter];
        gl.compile(this.quad, faceCamera);
        gl.initRenderTarget(this.radiance);
        gl.initRenderTarget(this.raw);
        this.withRawCube((context) =>
          context.texParameteri(context.TEXTURE_CUBE_MAP, context.TEXTURE_MAX_LEVEL, this.mipmaps - 1)
        );
      });
      this.bakeAgain(VECTOR3_ZERO, energy);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /** The filtered cube a surface reads as `radiance_map`. */
  get cube(): THREE.CubeTexture {
    return this.radiance.texture;
  }

  bakeAgain(position: Readonly<Vector3>, energy: number): void {
    this.drawFaces(position, energy);
    for (let layer = 0; layer < this.mipmaps; layer++) this.filterLayer(layer);
  }

  bakeFirstLayerAgain(position: Readonly<Vector3>, energy: number): void {
    this.drawFaces(position, energy);
    this.filterLayer(0);
  }

  /** A copy of raw mip 0, or a GGX filter of the raw mips above it (cubemap_filter.cpp:128). */
  filterLayer(layer: number): void {
    if (layer >= this.mipmaps) return;
    const pass = layer === 0 ? this.copy : this.filter;
    if (layer === 0) this.withRawCube(generateRawMipmaps);
    else this.writeSamples(layer);
    pass.uniforms.source_cube!.value = this.raw.texture;
    // three's viewport is the target's, which a mip below the first overflows.
    const mipSize = this.size >> layer;
    this.radiance.viewport.set(0, 0, mipSize, mipSize);
    this.quad.material = pass;
    drawOffscreen(this.gl, () => {
      for (let face = 0; face < CUBE_FACES; face++) {
        pass.uniforms.face_id!.value = face;
        this.gl.setRenderTarget(this.radiance, face, layer);
        this.gl.render(this.quad, faceCamera);
      }
    });
  }

  /** The lights of the draws from now on. */
  setLights(lights: readonly SkyLight[]): void {
    this.lights = lights;
  }

  dispose(): void {
    disposeCubemapSky(this.sky);
    this.copy.dispose();
    this.filter.dispose();
    this.quad.geometry.dispose();
    this.raw.dispose();
    this.radiance.dispose();
  }

  /** The six faces of the sky into mip 0 of the raw cube (`rasterizer_scene_gles3.cpp:1010-1014`). */
  private drawFaces(position: Readonly<Vector3>, energy: number): void {
    const time = canvasShaderTime(this.gl).time;
    drawOffscreen(this.gl, () => {
      for (let face = 0; face < CUBE_FACES; face++) {
        const scene = { face, position, time, energy, toneMapping: this.toneMapping, lights: this.lights };
        writeCubemapSkyBindings(this.sky, scene);
        this.gl.setRenderTarget(this.raw, face, 0);
        this.gl.render(this.scene, faceCamera);
      }
    });
  }

  private withRawCube(apply: (context: WebGL2RenderingContext) => void): void {
    const context = this.gl.getContext() as WebGL2RenderingContext;
    this.gl.state.bindTexture(context.TEXTURE_CUBE_MAP, handleOf(this.gl, this.raw.texture).__webglTexture!);
    try {
      apply(context);
    } finally {
      this.gl.state.unbindTexture();
    }
  }

  private writeSamples(layer: number): void {
    const { directions, count, weight } = cubemapFilterSamples(layer, this.mipmaps, this.size);
    const uniforms = this.filter.uniforms;
    (uniforms.sample_directions_mip!.value as Float32Array).set(directions);
    uniforms.sample_count!.value = count;
    uniforms.weight!.value = weight;
  }
}

/** `environment` with `cube` beside its layers, baked, lit and freed with them. */
export function withRadianceCube(environment: SkyEnvironment, cube: CubeRadiance): SkyEnvironment {
  const { radianceInPlace: layers, setLights } = environment;
  return {
    ...environment,
    radianceCube: cube.cube,
    ...(layers && {
      radianceInPlace: {
        bakeAgain: (position, energy, key) => {
          layers.bakeAgain(position, energy, key);
          cube.bakeAgain(position, energy);
        },
        bakeFirstLayerAgain: (position, energy) => {
          layers.bakeFirstLayerAgain(position, energy);
          cube.bakeFirstLayerAgain(position, energy);
        },
        filterLayer: (layer) => {
          layers.filterLayer(layer);
          cube.filterLayer(layer);
        },
      },
    }),
    ...(setLights && {
      setLights: (lights) => {
        setLights(lights);
        cube.setLights(lights);
      },
    }),
    dispose: () => {
      environment.dispose();
      cube.dispose();
    },
  };
}
