/**
 * The reflection probes of one scene: it captures each into its layer of the scene's reflection
 * atlas once the scene settles, and shows the captured probes to each render of the scene but a
 * capture's, which Godot draws without probes (`render_forward_clustered.cpp:1631-1634`).
 */

import * as THREE from 'three';
import {
  captureFarPlanes,
  REFLECTION_ATLAS_COUNT,
  REFLECTION_ATLAS_SIZE,
  REFLECTION_PROBE_SHADOW_ATLAS,
  reflectionAtlasLayout,
  reflectionProbeOrder,
  ReflectionProbeUpdateMode,
} from '../../godot/rendering/environment/reflectionProbe.js';
import { createReflectionAtlas, type ReflectionAtlas } from '../../shaders/sky/radiance/octmapArrays.js';
import type { bakeAtlasLayers } from '../../shaders/sky/radiance/skyLayers.js';
import type { FastFilterQuality } from '../../godot/rendering/environment/skyReflection.js';
import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext.js';
import { compareTreeOrder } from '../contexts/TreeOrderContext.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { observeSceneCamera, observeSceneCull, observeSceneRenderEnd } from '../sceneRenderCamera.js';
import { holdSceneRows, type SceneRows } from '../sceneRows/sceneRows.js';
import { leaveSlot, showInSlot } from '../sharedTexture.js';
import { TrackedObjects } from '../trackedObjects.js';
import { visibleInTree } from '../visibleInTree.js';
import { captureCameras, probeFrame } from './captureCameras.js';
import { drawWorld, renderUnderWay } from '../viewportRender/worldRender.js';
import { probeCaptureDescription, type ViewportDescription } from '../viewportRender/viewportDescription.js';
import { stageCapture } from './captureStage.js';
import { ViewportShadowAtlas } from '../positionalShadow/viewportShadowAtlas.js';
import { ProbeRows, type DrawnProbe } from './probeRows.js';
import type { ReflectionProbe, ReflectionProbes } from '../../shaders/spatial/reflectionProbes.js';
import { sRGBToLinearRGB } from '../../utils/colorSpace.js';
import { atlasSlot, NO_RENDER_EXPOSURE, shownProbes } from './probeSlots.js';
import { isReflectionProbe, type ReflectionProbeObject } from './reflectionProbeObject.js';
import { noteRealTimeProbes, realTimeSkyState } from './realTimeCaptures.js';
import { sameElements } from '../../utils/sameElements.js';
import { followSceneExposure, worldExposureOfScene } from '../exposure/sceneExposure.js';
import { drawAsWorld, ownEnvironmentChanges } from '../environment/sceneEnvironment.js';

function isRealTimeProbe({ probe }: ReflectionProbeObject): boolean {
  return probe.updateMode === ReflectionProbeUpdateMode.ALWAYS;
}

/** The stale layers a frame captures: every ALWAYS probe, and one other (`renderer_scene_cull.cpp:3739`). */
function layersToCapture(
  probes: readonly ReflectionProbeObject[],
  isStale: (probe: ReflectionProbeObject, layer: number) => boolean
): number[] {
  // A new instance queues first, so Godot meets probes in reverse tree order (`renderer_scene_cull.cpp:531`).
  const stale = probes.flatMap((probe, layer) => (isStale(probe, layer) ? [layer] : [])).reverse();
  const firstOther = stale.find((layer) => !isRealTimeProbe(probes[layer]!));
  return stale.filter((layer) => layer === firstOther || isRealTimeProbe(probes[layer]!));
}

/** What the project and the viewport set for a frame's captures. */
export interface ProbeFrame {
  readonly clearColor: THREE.Color;
  readonly viewport: ViewportDescription;
  readonly fastFilterQuality: FastFilterQuality;
  /** The bake of a capture into the atlas, loaded on demand, null until it and the nodes handler load. */
  readonly bakeAtlasLayers: typeof bakeAtlasLayers | null;
}

/** What every capture of one frame shares. */
interface CaptureFrame extends ProbeFrame {
  /** `realTimeSkyState` as the frame's captures start. */
  readonly skyState: string;
  readonly bakeAtlasLayers: typeof bakeAtlasLayers;
}

/** What a probe's capture shows: changed, it captures again. */
interface Capture {
  layer: number;
  /** The `generation` it was captured in. An earlier one draws until the probe captures again. */
  generation: number;
  probe: ReflectionProbeObject['probe'];
  matrixWorld: THREE.Matrix4;
  /** The sky state the capture's faces started from, which an ALWAYS capture compares. */
  skyState: string;
  /** The fast filter's table, which only an ALWAYS capture reads. */
  fastFilterQuality: FastFilterQuality;
}

export class SceneProbes {
  private readonly probes: TrackedObjects<ReflectionProbeObject>;
  /** The capture a face draws into, a cube Godot's capture size wide, in half floats as Godot's. */
  private readonly cube = new THREE.WebGLCubeRenderTarget(REFLECTION_ATLAS_SIZE, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
  });
  /** Made by `update` for the probes it holds, null before the first. */
  private atlas: ReflectionAtlas | null = null;
  /** What the atlas was made for: changed, it is made again. */
  private atlasProbeCount = 0;
  private atlasHasRealTimeProbe = false;
  /** The capture each probe holds in the atlas, written by `capture` and cleared with the atlas. */
  private readonly captures = new Map<ReflectionProbeObject, Capture>();
  private readonly shadowAtlas = new ViewportShadowAtlas(REFLECTION_PROBE_SHADOW_ATLAS);
  /** Advanced only by `markCapturesStale`, so each probe captures again. */
  private generation = 0;
  /** The rows of the drawn probes, rewritten in place by `pack`. */
  private readonly rows = new ProbeRows();
  /** The scene's rows, which the decals of the scene write too. */
  private readonly sceneRows: SceneRows;
  private readonly releaseSceneRows: () => void;
  /** The probes the rows hold, written only by `pack`. */
  private packed: readonly ReflectionProbeObject[] = [];
  /** Frames since the scene last had a resource on its way. */
  private settledFrames = 0;
  /** Whether content arrived since the probes last captured, so each captures again once it settles. */
  private hasNewContent = true;
  /** The environment the captures saw, which a later sky bake changes. Written by `markCapturesStale`. */
  private seenOwnEnvironmentChanges = -1;
  private seenClearColor = -1;
  /**
   * The exposure each probe last captured at, written only by `capture`, and only while the world
   * holds attributes: a capture without exposure leaves it (`render_forward_clustered.cpp:1714-1716`). A
   * probe is shown at the exposure of each render over this one (`light_storage.cpp:1810-1814`).
   */
  private readonly bakedExposures = new WeakMap<ReflectionProbeObject, number>();
  private readonly stopObserving: (() => void)[];
  /** The probes a translated surface reads, written by `pack` and at each new exposure. */
  private translated: ReflectionProbes | undefined;
  /** The render exposure `translated` holds, null for none. */
  private translatedExposure: number | null = null;
  /** The lights whose shadows a capture without shadows hid, put back once the render ends. */
  private readonly hiddenShadows: { shadow: THREE.LightShadow; intensity: number }[] = [];

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene
  ) {
    this.probes = new TrackedObjects(scene, isReflectionProbe);
    const held = holdSceneRows(scene, renderer);
    this.sceneRows = held.rows;
    this.releaseSceneRows = held.release;
    this.stopObserving = [
      observeSceneCamera(scene, () => this.show()),
      followSceneExposure(scene, (exposure) => {
        shownProbes[3] = exposure ?? NO_RENDER_EXPOSURE;
        // The follower runs each render: an unchanged exposure keeps the translated probes and their rows.
        if (exposure === this.translatedExposure) return;
        this.translatedExposure = exposure;
        this.translate();
      }),
      // After the observers that write each light's shadow for the render.
      observeSceneCull(scene, () => this.hideShadows()),
      observeSceneRenderEnd(scene, () => this.endRender()),
    ];
  }

  /** Captures the probes that need it once the scene settles, for `viewport`. Answers whether it drew. */
  update(pendingResources: number, frame: ProbeFrame): boolean {
    this.settledFrames = pendingResources > 0 ? 0 : this.settledFrames + 1;
    if (pendingResources > 0) this.hasNewContent = true;
    const probes = this.probes
      .current()
      .filter(visibleInTree)
      .sort((a, b) => compareTreeOrder(a.treeOrder, b.treeOrder))
      .slice(0, REFLECTION_ATLAS_COUNT);
    // An interior capture draws with no environment, so no sky (`render_forward_clustered.cpp:1819`).
    noteRealTimeProbes(
      this.scene,
      probes.filter((object) => isRealTimeProbe(object) && !object.probe.interior).length
    );
    const atlas = this.atlasFor(probes);
    const bake = frame.bakeAtlasLayers;
    if (this.settledFrames < COMMIT_FRAMES_AFTER_SETTLE || !bake) return false;
    this.markCapturesStale(frame);
    const drawn = layersToCapture(probes, (probe, layer) => !this.isCaptured(probe, layer, frame));
    if (drawn.length > 0) {
      withFrameStep(this.renderer, 'Reflection probes', () => {
        // Each capture of the frame keeps the sky state its faces start from, before any face steps it.
        const skyState = realTimeSkyState(this.scene);
        const captureFrame = { ...frame, skyState, bakeAtlasLayers: bake };
        for (const layer of drawn) this.capture(probes[layer]!, layer, atlas, captureFrame);
      });
    }
    const captured = probes.filter((probe) => this.captures.has(probe));
    if (drawn.length > 0 || !sameElements(captured, this.packed)) this.pack(captured);
    return drawn.length > 0;
  }

  dispose(): void {
    for (const stop of this.stopObserving) stop();
    noteRealTimeProbes(this.scene, 0);
    this.probes.dispose();
    this.leaveSlots();
    this.atlas?.target.dispose();
    this.cube.dispose();
    this.shadowAtlas.dispose();
    this.releaseSceneRows();
  }

  /** The atlas for `probes`, made again with their count and layout, which drops every capture. */
  private atlasFor(probes: readonly ReflectionProbeObject[]): ReflectionAtlas {
    const hasRealTimeProbe = probes.some(isRealTimeProbe);
    if (
      this.atlas &&
      this.atlasProbeCount === probes.length &&
      this.atlasHasRealTimeProbe === hasRealTimeProbe
    )
      return this.atlas;
    this.leaveSlots();
    this.atlas?.target.dispose();
    this.captures.clear();
    this.packed = [];
    this.translated = undefined;
    this.atlas = createReflectionAtlas(reflectionAtlasLayout(hasRealTimeProbe), probes.length);
    this.atlasProbeCount = probes.length;
    this.atlasHasRealTimeProbe = hasRealTimeProbe;
    return this.atlas;
  }

  /** Marks every capture stale once new content settles or the Environment or clear colour it saw changes. */
  private markCapturesStale({ clearColor }: ProbeFrame): void {
    const changes = ownEnvironmentChanges(this.scene);
    const clearHex = clearColor.getHex();
    const hasNewEnvironment = changes !== this.seenOwnEnvironmentChanges || clearHex !== this.seenClearColor;
    if (!this.hasNewContent && !hasNewEnvironment) return;
    this.seenOwnEnvironmentChanges = changes;
    this.seenClearColor = clearHex;
    this.hasNewContent = false;
    this.generation += 1;
  }

  /** Whether `object`'s capture shows its content now. ALWAYS adds the sky, not every frame as in Godot. */
  private isCaptured(
    object: ReflectionProbeObject,
    layer: number,
    { fastFilterQuality }: ProbeFrame
  ): boolean {
    const capture = this.captures.get(object);
    return (
      !!capture &&
      capture.layer === layer &&
      capture.generation === this.generation &&
      capture.probe === object.probe &&
      capture.matrixWorld.equals(object.matrixWorld) &&
      (!isRealTimeProbe(object) ||
        (capture.skyState === realTimeSkyState(this.scene) &&
          capture.fastFilterQuality === fastFilterQuality))
    );
  }

  /** Draws `object`'s six faces into the cube, then bakes them into its layer of the atlas. */
  private capture(
    object: ReflectionProbeObject,
    layer: number,
    atlas: ReflectionAtlas,
    { clearColor, viewport, fastFilterQuality, skyState, bakeAtlasLayers }: CaptureFrame
  ): void {
    const { probe } = object;
    const capture = {
      isInterior: probe.interior,
      hasShadows: probe.enableShadows,
      isRealTime: isRealTimeProbe(object),
    };
    const farPlanes = captureFarPlanes(probe.size, probe.originOffset, probe.maxDistance);
    const cameras = captureCameras(object.matrixWorld, probe.originOffset, farPlanes);
    const render = {
      viewport: probeCaptureDescription(viewport),
      shadowAtlas: this.shadowAtlas,
      canvasView: null,
      probeCapture: capture,
    };
    drawAsWorld(this.scene, () => {
      const restore = stageCapture(this.scene, probe, clearColor);
      try {
        drawOffscreen(this.renderer, () => {
          this.renderer.autoClear = true;
          drawWorld(render, () =>
            cameras.forEach((camera, face) => {
              this.renderer.setRenderTarget(this.cube, face);
              this.renderer.render(this.scene, camera);
            })
          );
        });
      } finally {
        restore();
      }
    });
    const radianceFilter = isRealTimeProbe(object) ? 'fast' : 'importance-sample';
    bakeAtlasLayers(this.renderer, this.cube.texture, atlas, layer, radianceFilter, fastFilterQuality);
    const { generation } = this;
    this.captures.set(object, {
      layer,
      generation,
      probe,
      matrixWorld: object.matrixWorld.clone(),
      skyState,
      fastFilterQuality,
    });
    const worldExposure = worldExposureOfScene(this.scene);
    if (worldExposure !== null) this.bakedExposures.set(object, worldExposure);
  }

  /** Writes the rows of `probes` in Godot's order, and uploads them. */
  private pack(probes: readonly ReflectionProbeObject[]): void {
    this.packed = probes;
    const drawn = reflectionProbeOrder(probes.map((object) => this.drawnProbe(object)));
    if (this.rows.pack(drawn)) this.sceneRows.setProbes(this.rows);
    this.translate();
  }

  /** The probes a translated surface reads in this render: none in a capture's, as for a lit material. */
  shownToTranslated(): ReflectionProbes | undefined {
    return renderUnderWay()?.probeCapture ? undefined : this.translated;
  }

  private translate(): void {
    const { atlas } = this;
    if (!atlas || this.packed.length === 0) {
      this.translated = undefined;
      return;
    }
    const drawn = reflectionProbeOrder(this.packed.map((object) => ({ object, size: object.probe.size })));
    const exposure = this.translatedExposure;
    this.translated = {
      probes: drawn.map(({ object }) => this.translatedProbe(object)),
      atlas: atlas.target.texture,
      borderSize: atlas.layout.borderSize,
      renderExposure: exposure,
    };
  }

  private translatedProbe(object: ReflectionProbeObject): ReflectionProbe {
    const { probe } = object;
    const [r, g, b] = sRGBToLinearRGB(probe.ambientColor.r, probe.ambientColor.g, probe.ambientColor.b);
    const energy = probe.ambientColorEnergy;
    return {
      transform: probeFrame(object.matrixWorld),
      size: new THREE.Vector3(probe.size.x, probe.size.y, probe.size.z),
      originOffset: new THREE.Vector3(probe.originOffset.x, probe.originOffset.y, probe.originOffset.z),
      intensity: probe.intensity,
      blendDistance: probe.blendDistance,
      ambientMode: probe.ambientMode,
      ambient: new THREE.Color(r * energy, g * energy, b * energy),
      cullMask: probe.reflectionMask,
      isInterior: probe.interior,
      boxProjection: probe.boxProjection,
      atlasLayer: this.captures.get(object)!.layer,
      capturedExposure: this.bakedExposures.get(object) ?? 1,
    };
  }

  private drawnProbe(object: ReflectionProbeObject): DrawnProbe {
    return {
      ...object.probe,
      worldToLocal: probeFrame(object.matrixWorld).invert(),
      atlasLayer: this.captures.get(object)!.layer,
      capturedExposure: this.bakedExposures.get(object) ?? 1,
    };
  }

  /** Points every lit material at this scene's probes for a render, or at none for a capture's. */
  private show(): void {
    const { atlas } = this;
    if (!atlas || this.packed.length === 0 || renderUnderWay()?.probeCapture) {
      shownProbes[0] = 0;
      return;
    }
    shownProbes[0] = this.packed.length;
    shownProbes[1] = atlas.layout.borderSize;
    shownProbes[2] = atlas.layout.layerSizes.length - 1;
    showInSlot(this.renderer, atlasSlot, atlas.target.texture);
    this.sceneRows.show();
  }

  /** Hides each light's shadow from a capture without shadows. */
  private hideShadows(): void {
    if (renderUnderWay()?.probeCapture?.hasShadows !== false) return;
    this.scene.traverse((object) => {
      const { shadow } = object as THREE.Object3D & { shadow?: THREE.LightShadow };
      if (!shadow) return;
      this.hiddenShadows.push({ shadow, intensity: shadow.intensity });
      shadow.intensity = 0;
    });
  }

  /** Leaves later renders, of this scene or another, without probes or hidden shadows. */
  private endRender(): void {
    shownProbes[0] = 0;
    for (const { shadow, intensity } of this.hiddenShadows) shadow.intensity = intensity;
    this.hiddenShadows.length = 0;
  }

  /** Leaves no slot on this scene's textures before they are freed. */
  private leaveSlots(): void {
    if (this.atlas) leaveSlot(this.renderer, atlasSlot, this.atlas.target.texture);
  }
}
