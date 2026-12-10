import * as THREE from 'three';
import { uprightProjection } from '../../shaders/pipeline/godotRows.js';
import type { SssProjectSettings } from '../../godot/rendering/environment/subsurfaceScattering.js';
import type {
  ScatteringBuffers,
  ScatteringShape,
} from '../../shaders/effects/subsurfaceScattering/scatteringBuffers.js';
import { blit, frameSourceOf } from '../../shaders/pipeline/frameBlit.js';
import { bufferDepthPixelFormat, bufferDepthType } from '../../shaders/pipeline/frameDepthFormat.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { FittedBuffers } from '../screenSpaceEffects/fittedBuffers.js';
import type { ScatteringDraw } from './scatteringDraw.js';
import { drawSpecularPass, scatteringSurfaces } from './specularPass.js';
import { backendOf, drawsFeature } from '../../shaders/pipeline/rendererFeatures.js';

/** Written only by the draw, which hands it on at once. */
const projection = new THREE.Matrix4();

/** Run after the world buffer's opaque list (`render_forward_clustered.cpp:2299-2311`). */
export class WorldScattering {
  /** Made at the first scattering, as only a draw's module can build the buffers. */
  private buffers: FittedBuffers<ScatteringShape, ScatteringBuffers> | null = null;

  /** `world` is still bound, its opaque list just drawn. Draws nothing where no surface scatters. */
  scatter(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    world: THREE.WebGLRenderTarget,
    project: SssProjectSettings,
    draw: ScatteringDraw
  ): void {
    const surfaces = scatteringSurfaces(scene, camera);
    if (surfaces.length === 0) return;
    this.buffers ??= new FittedBuffers(
      (_renderer, shape: ScatteringShape) => new draw.ScatteringBuffers(shape)
    );
    const source = frameSourceOf(renderer);
    if (source.isMultisampled && !drawsFeature(backendOf(renderer), 'depthEffectsUnderMsaa')) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const buffers = this.buffers.fit(renderer, this.shapeOf(world));
    withFrameStep(renderer, 'Subsurface scattering', () =>
      drawOffscreen(renderer, () => {
        blit(renderer, source.framebuffer, buffers.frame, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        drawSpecularPass(renderer, scene, camera, surfaces, buffers.specular);
        draw.scatterSubsurface(renderer, buffers, world, uprightProjection(camera, projection), project);
      })
    );
  }

  /** Written only by `shapeOf`, in place, so a frame makes no shape: the buffers keep a copy. */
  private readonly shape: ScatteringShape = {
    width: 0,
    height: 0,
    colorType: THREE.HalfFloatType,
    depthType: THREE.UnsignedIntType,
    depthFormat: THREE.DepthFormat,
  };

  /** @perFrame */
  private shapeOf(world: THREE.WebGLRenderTarget): ScatteringShape {
    const { shape } = this;
    const depthTexture = world.depthTexture;
    shape.width = world.width;
    shape.height = world.height;
    shape.colorType = world.texture.type;
    shape.depthType = depthTexture?.type ?? bufferDepthType(world.stencilBuffer);
    shape.depthFormat =
      (depthTexture?.format as THREE.DepthTexturePixelFormat | undefined) ??
      bufferDepthPixelFormat(world.stencilBuffer);
    return shape;
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers?.release(renderer);
  }
}
