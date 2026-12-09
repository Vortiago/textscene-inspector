import * as THREE from 'three';
import type { SssProjectSettings } from '../../godot/rendering/environment/subsurfaceScattering.js';
import type {
  ScatteringBuffers,
  ScatteringShape,
} from '../../shaders/effects/subsurfaceScattering/scatteringBuffers.js';
import { blit, frameSourceOf } from '../../shaders/pipeline/frameBlit.js';
import { frameDepthFormatOf } from '../../shaders/pipeline/frameDepthFormat.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { FittedBuffers } from '../screenSpaceEffects/fittedBuffers.js';
import type { ScatteringDraw } from './scatteringDraw.js';
import { drawSpecularPass, scatteringSurfaces } from './specularPass.js';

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
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const source = frameSourceOf(gl);
    const { width, height } = world;
    const shape = { width, height, colorType: world.texture.type, depth: frameDepthFormatOf(world) };
    const buffers = this.buffers.fit(renderer, shape);
    withFrameStep(renderer, 'Subsurface scattering', () =>
      drawOffscreen(renderer, () => {
        blit(renderer, source.framebuffer, buffers.frame, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        drawSpecularPass(renderer, scene, camera, surfaces, buffers.specular);
        draw.scatterSubsurface(renderer, buffers, world, camera.projectionMatrix, project);
      })
    );
  }

  release(renderer: THREE.WebGLRenderer): void {
    this.buffers?.release(renderer);
  }
}
