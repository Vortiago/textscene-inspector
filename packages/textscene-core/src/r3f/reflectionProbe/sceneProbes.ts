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
  REFLECTION_PROBE_NO_RENDER_EXPOSURE,
} from '../../godot/rendering/environment/reflectionProbe.js';
import { createReflectionAtlas, type ReflectionAtlas } from '../../shaders/sky/radiance/octmapArrays.js';
import type { bakeAtlasLayers } from '../../shaders/sky/radiance/skyLayers.js';
import type { FastFilterQuality } from '../../godot/rendering/environment/skyReflection.js';
import { SettledFrames } from '../../resources/settledFrames.js';
import { compareTreeOrder } from '../contexts/TreeOrderContext.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { observeSceneCamera, observeSceneCull, observeSceneRenderEnd } from '../sceneRenderCamera.js';
import { holdSceneRows, type SceneRows } from '../sceneRows/sceneRows.js';
import { leaveSlot, showInSlot } from '../sharedTexture.js';
import { TrackedObjects } from '../trackedObjects.js';
import { visibleInTree } from '../visibleInTree.js';
import { cameraCullMask, isInMask, setCameraCullMask } from '../visualLayers.js';
import { captureCameras, probeFrame } from './captureCameras.js';
import { drawWorld, renderUnderWay } from '../viewportRender/worldRender.js';
import { probeCaptureDescription, type ViewportDescription } from '../viewportRender/viewportDescription.js';
import { renderProbeFace3D } from '../sceneCull/renderScene3D.js';
import { stageCapture } from './captureStage.js';
import { ViewportShadowAtlas } from '../../shaders/shadows/positional/viewportShadowAtlas.js';
import { ProbeRows, type DrawnProbe } from './probeRows.js';
import type { ReflectionProbe, ReflectionProbes } from '../../shaders/spatial/reflectionProbes.js';
import { sRGBToLinearRGB } from '../../utils/colorSpace.js';
import { atlasSlot, shownProbes } from './probeSlots.js';
import { isReflectionProbe, type ReflectionProbeObject } from './reflectionProbeObject.js';
import { noteRealTimeProbes, realTimeSkyState, stepSkippedCaptures } from './realTimeCaptures.js';
import { sameElements } from '../../utils/sameElements.js';
import { followSceneExposure, worldExposureOfScene } from '../exposure/sceneExposure.js';
import { drawAsWorld, ownEnvironmentChanges } from '../environment/sceneEnvironment.js';
import { truncate } from '@textscene/utils/truncate';

function isRealTimeProbe({ probe }: ReflectionProbeObject): boolean {
  return probe.updateMode === ReflectionProbeUpdateMode.ALWAYS;
}

/** @perFrame */
function compareProbeOrder(a: ReflectionProbeObject, b: ReflectionProbeObject): number {
  return compareTreeOrder(a.treeOrder, b.treeOrder);
}

/** Writes the first `REFLECTION_ATLAS_COUNT` visible probes of `tracked` in tree order into `into`. */
function collectVisibleProbes(
  tracked: readonly ReflectionProbeObject[],
  into: ReflectionProbeObject[]
): void {
  let count = 0;
  for (let index = 0; index < tracked.length; index++) {
    if (visibleInTree(tracked[index]!)) into[count++] = tracked[index]!;
  }
  truncate(into, count);
  into.sort(compareProbeOrder);
  truncate(into, REFLECTION_ATLAS_COUNT);
}

/** An interior capture draws with no environment (`render_forward_clustered.cpp:1819`). */
function collectRealTimeSkyMasks(probes: readonly ReflectionProbeObject[], into: number[]): void {
  let count = 0;
  for (let index = probes.length - 1; index >= 0; index--) {
    const { probe } = probes[index]!;
    if (isRealTimeProbe(probes[index]!) && !probe.interior) into[count++] = probe.cullMask;
  }
  truncate(into, count);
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
  /** The cull masks of the frame's ALWAYS probes that draw the sky, written only by `update`. */
  private readonly realTimeSkyMasks: number[] = [];
  private readonly settle = new SettledFrames();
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
  /** The frame of the last `update`, null before the first. */
  private frame: ProbeFrame | null = null;
  /** The visible probes of the frame, in tree order. Written only by `update`. */
  private readonly visibleProbes: ReflectionProbeObject[] = [];
  /** The layers the frame captures. Written only by `update`. */
  private readonly layersToCapture: number[] = [];
  /** Whether a probe captured since the rows were packed. Set by `update`, cleared by `packDrawn`. */
  private hasNewCapture = false;
  /** The captured probes the render under way draws. Written only by `packDrawn`; `pack` keeps a copy. */
  private readonly drawnProbes: ReflectionProbeObject[] = [];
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
      observeSceneCamera(scene, (camera) => this.show(camera)),
      followSceneExposure(scene, (exposure) => this.followExposure(exposure)),
      // After the observers that write each light's shadow for the render.
      observeSceneCull(scene, () => this.hideShadows()),
      observeSceneRenderEnd(scene, () => this.endRender()),
    ];
  }

  /**
   * The follower runs each render: an unchanged exposure keeps the translated probes and their rows.
   * @perFrame
   */
  private followExposure(exposure: number | null): void {
    shownProbes[3] = exposure ?? REFLECTION_PROBE_NO_RENDER_EXPOSURE;
    if (exposure === this.translatedExposure) return;
    this.translatedExposure = exposure;
    this.translate();
  }

  /**
   * Captures the probes that need it once the scene settles, for `viewport`.
   * @perFrame
   */
  update(isWorking: boolean, frame: ProbeFrame): void {
    this.frame = frame;
    this.settle.advance(isWorking);
    if (isWorking) this.hasNewContent = true;
    const probes = this.visibleProbes;
    collectVisibleProbes(this.probes.current(), probes);
    collectRealTimeSkyMasks(probes, this.realTimeSkyMasks);
    noteRealTimeProbes(this.scene, this.realTimeSkyMasks);
    this.captureProbes(probes, frame);
    stepSkippedCaptures(this.scene);
  }

  /** @perFrame */
  private captureProbes(probes: readonly ReflectionProbeObject[], frame: ProbeFrame): void {
    const atlas = this.atlasFor(probes);
    const bake = frame.bakeAtlasLayers;
    if (!this.settle.hasSettled || !bake) return;
    this.markCapturesStale(frame);
    const isStale = this.staleLayers(probes, frame).length > 0;
    try {
      if (isStale) this.captureStale(probes, atlas, frame, bake);
    } finally {
      // After a bake that throws too: a probe without its capture has no layer to show.
      this.hasNewCapture ||= isStale;
    }
  }

  /**
   * The frames a still scene draws after a render until its last capture shows, none without a bake.
   * @perFrame
   */
  framesToCapture(): number {
    const { frame, visibleProbes } = this;
    if (!frame?.bakeAtlasLayers) return 0;
    const isEachStale = this.hasNewContent || this.hasNewEnvironment(frame);
    let onceProbes = 0;
    let hasRealTimeProbe = false;
    for (let layer = 0; layer < visibleProbes.length; layer++) {
      const probe = visibleProbes[layer]!;
      if (!isEachStale && this.isCaptured(probe, layer, frame)) continue;
      if (isRealTimeProbe(probe)) hasRealTimeProbe = true;
      else onceProbes++;
    }
    const captureFrames = Math.max(onceProbes, Number(hasRealTimeProbe));
    if (captureFrames === 0) return 0;
    // The frame that settles is the first that captures.
    return Math.max(0, this.settle.framesToSettle - 1) + captureFrames;
  }

  /**
   * Packs the captured probes on `cullMask`, when they changed or one captured again.
   * @perFrame
   */
  private packDrawn(cullMask: number): void {
    const { visibleProbes, drawnProbes } = this;
    let count = 0;
    for (let index = 0; index < visibleProbes.length; index++) {
      const probe = visibleProbes[index]!;
      if (this.captures.has(probe) && isInMask(probe, cullMask)) drawnProbes[count++] = probe;
    }
    truncate(drawnProbes, count);
    if (this.hasNewCapture || !sameElements(drawnProbes, this.packed)) this.pack(drawnProbes);
    this.hasNewCapture = false;
  }

  /**
   * Whether the last `update` saw a visible probe, captured and shown in this render or not.
   * @perFrame
   */
  holdsProbes(): boolean {
    // `renderer_scene_cull.cpp:1052`
    return this.visibleProbes.length > 0;
  }

  /** The bound for every view, including hidden probes and probes waiting for capture. */
  heldCount(): number {
    return this.probes.current().length;
  }

  /**
   * Whether a probe the last `update` saw visible holds no capture.
   * @perFrame
   */
  hasUncapturedProbe(): boolean {
    for (let index = 0; index < this.visibleProbes.length; index++) {
      if (!this.captures.has(this.visibleProbes[index]!)) return true;
    }
    return false;
  }

  /**
   * Every ALWAYS probe and one other, in reverse tree order (`renderer_scene_cull.cpp:3739`, `:531`).
   * @perFrame
   */
  private staleLayers(probes: readonly ReflectionProbeObject[], frame: ProbeFrame): readonly number[] {
    const stale = this.layersToCapture;
    let count = 0;
    let hasOther = false;
    for (let layer = probes.length - 1; layer >= 0; layer--) {
      const probe = probes[layer]!;
      if (this.isCaptured(probe, layer, frame)) continue;
      if (isRealTimeProbe(probe)) stale[count++] = layer;
      else if (!hasOther) {
        hasOther = true;
        stale[count++] = layer;
      }
    }
    truncate(stale, count);
    return stale;
  }

  /** @notPerFrame a capture runs only for a probe whose capture is stale */
  private captureStale(
    probes: readonly ReflectionProbeObject[],
    atlas: ReflectionAtlas,
    frame: ProbeFrame,
    bake: typeof bakeAtlasLayers
  ): void {
    withFrameStep(
      this.renderer,
      'Reflection probes',
      this.captureLayers.bind(this, probes, atlas, frame, bake)
    );
  }

  private captureLayers(
    probes: readonly ReflectionProbeObject[],
    atlas: ReflectionAtlas,
    frame: ProbeFrame,
    bake: typeof bakeAtlasLayers
  ): void {
    // Each capture of the frame keeps the sky state its faces start from, before any face steps it.
    const skyState = realTimeSkyState(this.scene);
    const captureFrame: CaptureFrame = {
      clearColor: frame.clearColor,
      viewport: frame.viewport,
      fastFilterQuality: frame.fastFilterQuality,
      skyState,
      bakeAtlasLayers: bake,
    };
    const layers = this.layersToCapture;
    for (let index = 0; index < layers.length; index++) {
      this.capture(probes[layers[index]!]!, layers[index]!, atlas, captureFrame);
    }
  }

  dispose(): void {
    for (const stop of this.stopObserving) stop();
    noteRealTimeProbes(this.scene, []);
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

  /** Whether the Environment or the clear colour changed since the captures saw it. */
  private hasNewEnvironment({ clearColor }: ProbeFrame): boolean {
    return (
      ownEnvironmentChanges(this.scene) !== this.seenOwnEnvironmentChanges ||
      clearColor.getHex() !== this.seenClearColor
    );
  }

  /** Marks every capture stale once new content settles or the Environment or clear colour it saw changes. */
  private markCapturesStale(frame: ProbeFrame): void {
    if (!this.hasNewContent && !this.hasNewEnvironment(frame)) return;
    this.seenOwnEnvironmentChanges = ownEnvironmentChanges(this.scene);
    this.seenClearColor = frame.clearColor.getHex();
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

  /**
   * Draws `object`'s six faces into the cube, then bakes them into its layer of the atlas.
   * @notPerFrame a capture runs only for a probe whose capture is stale
   */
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
      meshLodThreshold: probe.meshLodThreshold,
    };
    const farPlanes = captureFarPlanes(probe.size, probe.originOffset, probe.maxDistance);
    const cameras = captureCameras(object.matrixWorld, probe.originOffset, farPlanes);
    // renderer_scene_cull.cpp:3712
    for (const camera of cameras) setCameraCullMask(camera, probe.cullMask);
    const render = {
      viewport: probeCaptureDescription(viewport),
      shadowAtlas: this.shadowAtlas,
      canvasView: null,
      probeCapture: capture,
    };
    drawAsWorld(this.scene, this.drawFaces.bind(this, probe, clearColor, render, cameras));
    const radianceFilter = isRealTimeProbe(object) ? 'fast' : 'importance-sample';
    // A bake that throws leaves part of a capture in the layer, so none stays kept.
    this.captures.delete(object);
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

  /** Draws the six faces of the capture of `probe` into the cube. */
  private drawFaces(
    probe: ReflectionProbeObject['probe'],
    clearColor: THREE.Color,
    render: Parameters<typeof drawWorld>[0],
    cameras: readonly THREE.Camera[]
  ): void {
    const restore = stageCapture(this.scene, probe, clearColor);
    try {
      drawOffscreen(this.renderer, () => {
        this.renderer.autoClear = true;
        drawWorld(render, () =>
          cameras.forEach((camera, face) => {
            this.renderer.setRenderTarget(this.cube, face);
            renderProbeFace3D(this.renderer, this.scene, camera);
          })
        );
      });
    } finally {
      restore();
    }
  }

  /** Writes the rows of `probes` in Godot's order, and uploads them. */
  private pack(probes: readonly ReflectionProbeObject[]): void {
    this.packed = probes.slice();
    const drawn = reflectionProbeOrder(probes.map((object) => this.drawnProbe(object)));
    if (this.rows.pack(drawn)) this.sceneRows.setProbes(this.rows);
    this.translate();
  }

  /** The probes a translated surface reads in this render: none in a capture's, as for a lit material. */
  shownToTranslated(): ReflectionProbes | undefined {
    return renderUnderWay()?.probeCapture ? undefined : this.translated;
  }

  /** @perFrame */
  private translate(): void {
    const { atlas } = this;
    if (!atlas || this.packed.length === 0) {
      this.translated = undefined;
      return;
    }
    const entries = [];
    for (let index = 0; index < this.packed.length; index++) {
      const object = this.packed[index]!;
      entries.push({ object, size: object.probe.size });
    }
    const drawn = reflectionProbeOrder(entries);
    const probes = [];
    for (let index = 0; index < drawn.length; index++)
      probes.push(this.translatedProbe(drawn[index]!.object));
    const exposure = this.translatedExposure;
    this.translated = {
      probes,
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

  /** Points every lit material at the probes `camera` draws for its render, or at none for a capture's. */
  private show(camera: THREE.Camera): void {
    shownProbes[0] = 0;
    if (renderUnderWay()?.probeCapture) return;
    this.packDrawn(cameraCullMask(camera));
    const { atlas } = this;
    if (!atlas || this.packed.length === 0) return;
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
