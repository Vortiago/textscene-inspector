import * as THREE from 'three';
import { FIRST_OPAQUE_STEP, LAST_OPAQUE_STEP } from '../../godot/rendering/forwardClustered.js';
import { debugModeForcesAlphaPass } from '../../shaders/pipeline/debugSurfaces.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import {
  createFirstOpaqueSentinel,
  createLastOpaqueSentinel,
  type OpaqueSentinel,
} from '../../shaders/pipeline/opaqueSentinel';
import { renderUnderWay } from '../viewportRender/worldRender.js';
import { noteFramesToConverge } from '../viewStatus/awaitedWork.js';
import { WorldReflection, type ReflectionSettings } from '../screenSpaceReflection/worldReflection.js';
import { hideReflection, showReflection } from '../screenSpaceReflection/ssrUniforms.js';
import { WorldOcclusion, type OcclusionSettings } from '../screenSpaceAmbientOcclusion/worldOcclusion.js';
import { hideOcclusion, showOcclusion } from '../screenSpaceAmbientOcclusion/ssaoUniforms.js';
import {
  WorldIndirectLight,
  type IndirectLightSettings,
} from '../screenSpaceIndirectLighting/worldIndirectLight.js';
import { hideIndirectLight, showIndirectLight } from '../screenSpaceIndirectLighting/ssilUniforms.js';
import { prepassView } from '../../shaders/pipeline/prepassView.js';
import { WorldDepth, type DepthSettings } from './worldDepth.js';
import { WorldLastFrame, type LastFrameSettings } from './worldLastFrame.js';
import type { SssProjectSettings } from '../../godot/rendering/environment/subsurfaceScattering.js';
import { WorldScattering } from '../subsurfaceScattering/worldScattering.js';
import { drawsSeparateSpecular } from '../../shaders/pipeline/separateSpecularDraws.js';
import { loadScatteringDraw } from '../subsurfaceScattering/scatteringDraw.js';
import { hasNodesHandler } from '../../shaders/pipeline/nodeObject.js';
import { installNodesHandlerOnLoad } from '../canvasRenderer/canvasNodesHandler.js';

/** What the effects read at each render. Each effect is null while its Environment turns it off. */
export interface ScreenSpaceSettings {
  reflection: ReflectionSettings | null;
  occlusion: OcclusionSettings | null;
  indirectLight: IndirectLightSettings | null;
  /** The linear depth SSAO and SSIL read, null until its module loads. */
  depth: DepthSettings | null;
  /** The last frame SSR and SSIL read, null until its module loads. */
  lastFrame: LastFrameSettings | null;
  drawsDepthPrepass: boolean;
  /** The project's scattering, null at a quality of Disabled or before the passes can draw. */
  scattering: SssProjectSettings | null;
}

/** One world buffer's effects, which live as long as the buffer. */
class WorldEffects {
  readonly depth = new WorldDepth();
  readonly lastFrame = new WorldLastFrame();
  readonly reflection = new WorldReflection();
  readonly occlusion = new WorldOcclusion();
  readonly indirectLight = new WorldIndirectLight();
  readonly scattering = new WorldScattering();

  release(renderer: THREE.WebGLRenderer): void {
    this.scattering.release(renderer);
    this.reflection.release(renderer);
    this.occlusion.release(renderer);
    this.indirectLight.release(renderer);
    this.depth.release(renderer);
    this.lastFrame.release(renderer);
  }

  /**
   * Frees the buffers of each effect `render` draws none of. The layer stays on while either
   * effect is on, so an effect its Environment turns off would otherwise keep its buffers.
   */
  releaseUnused(
    renderer: THREE.WebGLRenderer,
    { reflection, drawsOcclusion, indirectLight, scattering }: SceneRender
  ): void {
    if (!scattering) this.scattering.release(renderer);
    if (!reflection) this.reflection.release(renderer);
    if (!drawsOcclusion) this.occlusion.release(renderer);
    if (!indirectLight) this.indirectLight.release(renderer);
    if (!drawsOcclusion && !indirectLight) this.depth.release(renderer);
    if (!reflection && !indirectLight) this.lastFrame.release(renderer);
  }
}

/** One render of the scene. `world` is null for a render Godot runs no screen-space effect in. */
interface SceneRender {
  readonly target: THREE.WebGLRenderTarget | null;
  readonly world: WorldEffects | null;
  /**
   * The reflection the render traces, or null for none. Godot traces none with a transparent
   * background, and draws none with no depth prepass, as the trace reads the prepass's normal and
   * roughness before the opaque pass (`render_forward_clustered.cpp:1609-1610`, `:2150`).
   */
  reflection: ReflectionSettings | null;
  /** The occlusion the render folds in, or null for none. */
  readonly occlusion: OcclusionSettings | null;
  /** Null for none, and with no depth prepass, whose cleared buffers fade Godot's gather to black. */
  indirectLight: IndirectLightSettings | null;
  /** The linear depth the render's occlusion and indirect light read, null when it draws neither. */
  depth: DepthSettings | null;
  /** The last frame the render's reflection and indirect light read, null when it draws neither. */
  lastFrame: LastFrameSettings | null;
  /** Whether the render draws its occlusion, or folds Godot's black default in (`render_forward_clustered.cpp:2086`). */
  drawsOcclusion: boolean;
  /** Null for none (`render_forward_clustered.cpp:1928-1933`). */
  readonly scattering: SssProjectSettings | null;
  hasRun: boolean;
  /** Whether three is past the render's latest opaque list, after which its surfaces show no effect. */
  isPastOpaque: boolean;
}

export class SceneScreenSpaceEffects {
  readonly firstSentinel: OpaqueSentinel;
  readonly lastSentinel: OpaqueSentinel;
  private readonly worlds = new Map<THREE.WebGLRenderTarget, WorldEffects>();
  /** Written by `begin` and `end`, as renders of the scene nest. */
  private readonly renders: SceneRender[] = [];

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly settings: () => ScreenSpaceSettings,
    private readonly askFrame: () => void
  ) {
    this.firstSentinel = createFirstOpaqueSentinel(
      'ScreenSpaceEffects',
      FIRST_OPAQUE_STEP.screenSpaceEffects,
      (_renderer, _scene, camera) => this.beginOpaque(camera)
    );
    this.lastSentinel = createLastOpaqueSentinel(
      'ScreenSpaceEffectsEnd',
      LAST_OPAQUE_STEP.subsurfaceScattering,
      (_renderer, scene, camera) => this.endOpaque(scene, camera)
    );
  }

  /** Starts a render of the scene into `target`, null for the canvas. */
  readonly begin = (target: THREE.WebGLRenderTarget | null): void => {
    const world = this.worldOf(target);
    const { reflection, occlusion, indirectLight, depth, lastFrame, drawsDepthPrepass, scattering } =
      this.settings();
    const isBackgroundTransparent = !!renderUnderWay()?.viewport.transparentBackground;
    // Godot's black default folds in only with no prepass: a depth module still loading shows none.
    const foldedOcclusion = world && (depth || !drawsDepthPrepass) ? occlusion : null;
    const drawsOcclusion = !!foldedOcclusion && !!depth;
    const drawnLight = world && depth && lastFrame ? indirectLight : null;
    const tracedReflection = world && lastFrame && !isBackgroundTransparent ? reflection : null;
    const scattered = world && !isBackgroundTransparent ? scattering : null;
    prepassView().hasEffects = !!(drawsOcclusion || tracedReflection || drawnLight);
    this.renders.push({
      target,
      world,
      reflection: tracedReflection,
      occlusion: foldedOcclusion,
      indirectLight: drawnLight,
      depth: drawsOcclusion || drawnLight ? depth : null,
      lastFrame: tracedReflection || drawnLight ? lastFrame : null,
      drawsOcclusion,
      scattering: scattered,
      hasRun: false,
      isPastOpaque: false,
    });
    hideEffects();
  };

  /**
   * Ends the innermost render: keeps its frame for the next trace, and shows the outer render's
   * effects again while the outer render draws its opaque list.
   */
  readonly end = (): void => {
    const render = this.renders.pop();
    if (render?.hasRun && render.lastFrame) this.finish(render);
    const outer = this.renders.at(-1);
    if (outer?.hasRun && !outer.isPastOpaque) this.show(outer);
    else hideEffects();
  };

  dispose(): void {
    for (const [target, world] of this.worlds) this.release(target, world);
    this.firstSentinel.dispose();
    this.lastSentinel.dispose();
  }

  /** `render_forward_clustered.cpp:750`, `:1123`, `:2086` */
  private worldOf(target: THREE.WebGLRenderTarget | null): WorldEffects | null {
    if (!target || renderUnderWay()?.probeCapture || debugModeForcesAlphaPass()) return null;
    let world = this.worlds.get(target);
    if (!world) {
      world = new WorldEffects();
      this.worlds.set(target, world);
      target.addEventListener('dispose', this.onTargetDispose);
    }
    return world;
  }

  private readonly onTargetDispose = (event: { target: THREE.WebGLRenderTarget }): void => {
    const world = this.worlds.get(event.target);
    if (world) this.release(event.target, world);
  };

  private release(target: THREE.WebGLRenderTarget, world: WorldEffects): void {
    target.removeEventListener('dispose', this.onTargetDispose);
    world.release(this.renderer);
    this.worlds.delete(target);
  }

  /** Godot refraction reads the finished opaque list. Three draws transmission first. */
  private beginOpaque(camera: THREE.Camera): void {
    const render = this.renders.at(-1);
    if (!render?.world || this.renderer.getRenderTarget() !== render.target) return;
    if (!render.hasRun) this.run(render, render.world, camera);
    if (!render.reflection && !render.occlusion && !render.indirectLight) return;
    render.isPastOpaque = false;
    this.show(render);
  }

  /** Frees what `render` draws none of, then draws in Godot's order (`render_forward_clustered.cpp:1589`). */
  private run(render: SceneRender, world: WorldEffects, camera: THREE.Camera): void {
    render.hasRun = true;
    const { buffers: prepass } = prepassView();
    // The visible stencil surfaces decide whether a disabled prepass still ran.
    if (!prepass) {
      render.drawsOcclusion = false;
      render.depth = null;
      render.lastFrame = null;
      render.reflection = null;
      render.indirectLight = null;
    }
    world.releaseUnused(this.renderer, render);
    const { reflection, occlusion, indirectLight, depth, lastFrame, drawsOcclusion } = render;
    if (!prepass || (!drawsOcclusion && !reflection && !indirectLight)) return;
    const { renderer } = this;
    drawOffscreen(renderer, () => {
      const lastFrameBuffers =
        lastFrame &&
        world.lastFrame.fit(renderer, prepass.shape, camera, !!indirectLight, reflection, lastFrame);
      const linearDepth = depth && world.depth.downsample(renderer, prepass, camera, depth);
      if (drawsOcclusion) world.occlusion.generate(renderer, prepass, linearDepth!, camera, occlusion!);
      if (indirectLight) {
        const frame = { prepass, depth: linearDepth!, lastFrame: lastFrameBuffers! };
        world.indirectLight.generate(renderer, frame, camera, indirectLight);
      }
      if (reflection) world.reflection.trace(renderer, prepass, lastFrameBuffers!, camera, reflection);
    });
  }

  /** The transmissive and transparent lists show no effect. The transmission pass's list scatters nothing. */
  private endOpaque(scene: THREE.Scene, camera: THREE.Camera): void {
    const render = this.renders.at(-1);
    if (!render) return;
    render.isPastOpaque = true;
    // Shown still, so the specular pass takes the colour pass's reflection, which the blur then leaves.
    this.scatter(render, scene, camera);
    hideEffects();
  }

  /** A material compiles in its first opaque list, so the draw loads from there, not from `begin`. */
  private scatter(render: SceneRender, scene: THREE.Scene, camera: THREE.Camera): void {
    const { world, scattering, target } = render;
    if (!world || !scattering || !drawsSeparateSpecular()) return;
    if (!hasNodesHandler(this.renderer)) return installNodesHandlerOnLoad(this.renderer, this.askFrame);
    const draw = loadScatteringDraw.state();
    if (draw === 'loading') return this.requestScatteringDraw();
    if (draw === 'failed' || this.renderer.getRenderTarget() !== target) return;
    world.scattering.scatter(this.renderer, scene, camera, target!, scattering, draw.module);
  }

  /** @notPerFrame it runs only until the draw has loaded */
  private requestScatteringDraw(): void {
    // `scatter` reads a failure from the import's state, so the promise drops it.
    loadScatteringDraw().then(this.askFrame, () => undefined);
  }

  private show(render: SceneRender): void {
    const { world, reflection, occlusion, indirectLight, drawsOcclusion } = render;
    if (reflection) showReflection(this.renderer, world!.reflection.reflection!);
    if (indirectLight) showIndirectLight(this.renderer, world!.indirectLight.light!);
    if (occlusion)
      showOcclusion(this.renderer, drawsOcclusion ? world!.occlusion.occlusion : null, occlusion.ssao);
  }

  /** Copies the finished frame and tells the view how long its history still needs. */
  private finish(render: SceneRender): void {
    const frames = drawOffscreen(this.renderer, () =>
      render.world!.lastFrame.finish(this.renderer, render.target!.texture)
    );
    if (!frames) return;
    noteFramesToConverge(this.renderer, frames);
    this.askFrame();
  }
}

function hideEffects(): void {
  hideReflection();
  hideOcclusion();
  hideIndirectLight();
}
