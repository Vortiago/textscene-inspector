import * as THREE from 'three';
import { StatePerRender } from '../pipeline/statePerRender.js';
import { ShadowSubmission } from './shadowSubmission.js';
import { PositionalUpdates } from './positional/positionalUpdates.js';
import { hasNodesHandler } from '../pipeline/nodeObject.js';
import { ParaboloidHalfLight } from './positional/dualParaboloidShadow.js';
import { isAtlasLight, type AtlasLight } from './positional/adoptAtlasShadow.js';
import { isSplitSun, type SplitSunLight } from './directional/splitSun.js';
import { AtlasOmniShadow } from './positional/atlasOmniShadow.js';
import { AtlasSpotShadow } from './positional/atlasSpotShadow.js';
import { isAreaShadowLight, type AreaShadowLight } from './positional/atlasAreaShadow.js';
import {
  drawAreaShadows,
  drawDualParaboloidShadows,
  drawProjectedShadows,
  type DualParaboloidLight,
  type ProjectedShadowLight,
  type ThreeShadowPass,
} from './positional/atlasDepthPass.js';
import { DirectionalSplitShadow } from './directional/splitShadow.js';
import { OneAtlasClear } from './oneAtlasClear.js';
import { scopeToDraw } from '../pipeline/drawScope.js';
import { directionalMaps } from './directional/shadowAtlas.js';
import { OmniShadowCopy } from './positional/omniShadowCopy.js';
import {
  positionalColourRead,
  positionalShadowAtlas,
  positionalShadowAtlasBuild,
  setPositionalColourReader,
} from './positional/shadowAtlasTarget.js';
import { perObject } from '@textscene/utils/perObject';
import { shadowPassHooks, type ShadowPassStep } from './shadowPassHooks.js';
import { effectStageReader } from '../effects/effectStageReader.js';
import { AtlasColour } from './atlasColour.js';
import { refillAtlasColour } from './positional/refillAtlasColour.js';

/** A reader may render, and its renders run the pass again for their own objects. */
type ShadowMapReader = (camera: THREE.Camera) => void;

/** Global: a module a dev server evaluates again adds its readers to the pass already wrapped. */
const READERS = Symbol.for('textscene.shadowPass');

/** A WeakMap: a reader never disposed keeps no scene alive. */
type Readers = WeakMap<THREE.Object3D, Set<ShadowMapReader>> & { external?: true };

/** The render step a frame profile times the readers as: the fog volumes are the only reader. */
const READ_STEP: ShadowPassStep = 'Fog';

type WrappedShadowMap = THREE.WebGLShadowMap & { [READERS]?: Readers };

interface OmniLight extends THREE.PointLight {
  shadow: AtlasOmniShadow;
}

/** Shared only while empty: each copy is a render, which runs this pass again inside it. */
const NO_LIGHTS: readonly never[] = [];

/** 'listed' requires all light rows and raw depth reads to be known. 'external' wins across installs. */
export function installShadowPass(
  renderer: THREE.WebGLRenderer,
  reads: 'listed' | 'external' = 'external'
): void {
  const readers = readersOf(renderer);
  if (reads === 'external') readers.external = true;
}

/** Calls `read` after each shadow pass of `scene` until the disposer runs, but after no unlit override. */
export function readShadowMaps(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Object3D,
  read: ShadowMapReader
): () => void {
  const readers = readersOf(renderer);
  const reads = readers.get(scene) ?? new Set();
  readers.set(scene, reads.add(read));
  return () => {
    reads.delete(read);
    // A disposer that runs again after a new reader of `scene` must not drop that reader's set.
    if (reads.size === 0 && readers.get(scene) === reads) readers.delete(scene);
  };
}

/**
 * The readers the wrapped pass of `renderer` calls, the pass wrapped on the first call.
 * @perFrame
 */
function readersOf(renderer: THREE.WebGLRenderer): Readers {
  const shadowMap = renderer.shadowMap as WrappedShadowMap;
  return shadowMap[READERS] ?? wrapShadowPass(renderer, shadowMap);
}

/** @notPerFrame it wraps the pass once for each renderer */
function wrapShadowPass(renderer: THREE.WebGLRenderer, shadowMap: WrappedShadowMap): Readers {
  scopeToDraw(renderer, directionalMaps);
  const readers: Readers = new WeakMap();
  const bind = (map: WrappedShadowMap) => {
    if (map[READERS]) return;
    map[READERS] = readers;
    const lists = recordedLists(renderer);
    const draw = preserveTargets(map);
    let shared: PositionalUpdates | undefined;
    const passes = new StatePerRender(() => {
      const updates = new PositionalUpdates(shared);
      shared ??= updates;
      return new WrappedShadowPass(renderer, map, readers, lists, draw, updates);
    });
    map.render = (lights, scene, camera) => passes.now().render(lights, scene, camera, passes);
  };
  bind(shadowMap);
  // A restore replaces the pass and its maps. Readers survive (r187 WebGLRenderer.js:1127-1145).
  renderer.domElement?.addEventListener('webglcontextrestored', () => bind(renderer.shadowMap));
  return readers;
}

/**
 * Let three change filters before it could replace our raw cubes and atlases (WebGLShadowMap.js:203-265).
 * @notPerFrame installed once on each shadow map
 */
function preserveTargets(map: THREE.WebGLShadowMap): THREE.WebGLShadowMap['render'] {
  const draw = map.render.bind(map);
  let filter: THREE.ShadowMapType | undefined;

  /** @notPerFrame once on installation or recovery and when the filter changes */
  function changeFilter(lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) {
    const light = lights.find(hasManagedShadow);
    if (light) {
      // Three returns before checking the type on an empty list. One idle light still checks it.
      const { shadow } = light;
      const { autoUpdate, needsUpdate } = shadow;
      shadow.autoUpdate = shadow.needsUpdate = false;
      try {
        draw([light], scene, camera);
      } finally {
        shadow.autoUpdate = autoUpdate;
        shadow.needsUpdate = needsUpdate;
      }
      map.needsUpdate = true;
    }
  }

  function needsRepair(light: THREE.Light) {
    return incompatibleNativeShadow(light, map.type) !== null;
  }

  /** @notPerFrame only after a filter change left a native target with a different sampler */
  function repairInOrder(lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) {
    // A caster can throw. Leave every later light's last good map intact until its own draw.
    const one: THREE.Light[] = [];
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      const shadow = incompatibleNativeShadow(light, map.type);
      if (shadow?.map) {
        shadow.map.dispose();
        shadow.map = null;
      }
      one[0] = light;
      map.needsUpdate = true;
      draw(one, scene, camera);
    }
  }

  return (lights, scene, camera) => {
    if (!lights.length || !passDraws(map)) return draw(lights, scene, camera);
    try {
      if (filter !== map.type) changeFilter(lights, scene, camera);
      // A different view can change the filter back before the affected light returns.
      if (lights.some(needsRepair)) repairInOrder(lights, scene, camera);
      else draw(lights, scene, camera);
      // Three records the final type, even if a nested render changed it (WebGLShadowMap.js:376).
      filter = map.type;
    } catch (error) {
      // The first pass may already have changed three's filter before the caster threw.
      filter = undefined;
      throw error;
    }
  };
}

/** The atlas draws include the two stand-ins for an omni in Dual Paraboloid mode. */
function hasManagedShadow(light: THREE.Light): light is AtlasLight | SplitSunLight | ParaboloidHalfLight {
  return isAtlasLight(light) || isSplitSun(light) || light instanceof ParaboloidHalfLight;
}

/** Three owns native targets. Its next draw allocates a missing one (WebGLShadowMap.js:170-265). */
function incompatibleNativeShadow(light: THREE.Light, type: THREE.ShadowMapType): THREE.LightShadow | null {
  if (hasManagedShadow(light)) return null;
  const { shadow } = light as { shadow?: THREE.LightShadow };
  if (!shadow?.map || (!shadow.autoUpdate && !shadow.needsUpdate)) return null;
  const depth = shadow.map.depthTexture;
  const depthType = type === THREE.VSMShadowMap ? THREE.FloatType : THREE.UnsignedIntType;
  const comparesDepth = type === THREE.PCFShadowMap || type === THREE.PCFSoftShadowMap;
  return depth?.type === depthType && (depth.compareFunction !== null) === comparesDepth ? null : shadow;
}

/** Each scene's latest render list, which three fills before its pass (r187 `WebGLRenderer.js:1736-1781`). */
type RenderLists = WeakMap<THREE.Object3D, THREE.WebGLRenderList>;

/** @notPerFrame it wraps the renderer's lists once, with its pass */
function recordedLists(renderer: THREE.WebGLRenderer): RenderLists {
  const lists: RenderLists = new WeakMap();
  const { renderLists } = renderer;
  const take = renderLists.get.bind(renderLists);
  renderLists.get = (scene, renderCallDepth) => {
    const list = take(scene, renderCallDepth);
    lists.set(scene, list);
    return list;
  };
  return lists;
}

/** What one `render` of the wrapped pass draws. */
interface MapsDraw {
  lights: THREE.Light[];
  scene: THREE.Scene;
  camera: THREE.Camera;
  draws: boolean;
}

/** What a timed read of the maps reads. */
interface MapsRead {
  scene: THREE.Object3D;
  camera: THREE.Camera;
}

type ShadowRenderArgs = Parameters<THREE.WebGLShadowMap['render']>;

/**
 * Empties an argument a pass keeps for its next step, so that it holds no closed scene.
 * @perFrame
 */
function emptyArguments(kept: { lights?: unknown; scene: unknown; camera: unknown }): void {
  if ('lights' in kept) kept.lights = undefined;
  kept.scene = undefined;
  kept.camera = undefined;
}

/** The wrap of one renderer's shadow pass: three's pass, then the slot draws, the copies and the readers. */
class WrappedShadowPass {
  /** True while the readers run: a reader's own render runs this pass again, as part of its step. */
  private isReading = false;
  private readonly threePass: ThreeShadowPass;
  private readonly copy = new OmniShadowCopy();
  private readonly submission = new ShadowSubmission();
  private readonly colour = new AtlasColour();
  /** Written only by `render`, which keeps one per pass: a render under a copy writes it again. */
  private readonly mapsDraw = {} as MapsDraw;
  /** Written only by `readMapsTimed`, and read at the start of the timed read. */
  private readonly mapsRead = {} as MapsRead;
  private readonly sunAtlasClear: OneAtlasClear;
  private readonly positionalAtlasClear: OneAtlasClear;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly shadowMap: THREE.WebGLShadowMap,
    private readonly readers: Readers,
    private readonly lists: RenderLists,
    private readonly drawCasters: THREE.WebGLShadowMap['render'],
    private readonly updates: PositionalUpdates
  ) {
    this.threePass = { shadowMap, draw: this.drawThreePass, casters: this.updates.casters.objects };
    this.sunAtlasClear = new OneAtlasClear(renderer);
    this.positionalAtlasClear = new OneAtlasClear(renderer);
  }

  /** The casters `drawKeptCasters` draws. Written only by `drawThreePass`, before each draw. */
  private readonly casters = {} as {
    lights: ShadowRenderArgs[0];
    scene: ShadowRenderArgs[1];
    camera: ShadowRenderArgs[2];
  };

  private readonly drawKeptCasters = (): void => {
    const { lights, scene, camera } = this.casters;
    this.drawCasters(lights, scene, camera);
  };

  /**
   * Each caster draw is an object of Godot's monitor (rasterizer_scene_gles3.cpp:3109). A copy is not.
   * @perFrame
   */
  private readonly drawThreePass: THREE.WebGLShadowMap['render'] = (lights, scene, camera) => {
    if (this.isReading) {
      this.drawCasters(lights, scene, camera);
      return;
    }
    const casters = this.casters;
    casters.lights = lights;
    casters.scene = scene;
    casters.camera = camera;
    try {
      shadowPassHooks().countDraws(this.renderer, this.drawKeptCasters);
    } finally {
      emptyArguments(casters);
    }
  };

  /**
   * A departure: Godot draws every map, read or not. A render with no reader draws none, within 0/255.
   * @perFrame
   */
  render(
    lights: ShadowRenderArgs[0],
    scene: ShadowRenderArgs[1],
    camera: ShadowRenderArgs[2],
    passes: StatePerRender<WrappedShadowPass>
  ): void {
    // A package app can supply different light sizes in its rows and read raw depth in a fog pass.
    const lit = this.colour.select(lights, scene, this.lists.get(scene), this.readers.external);
    // renderer_scene_render_rd.cpp:1479
    if (!lit && !this.isReading && (scene.overrideMaterial || !this.readers.has(scene))) return;
    const draws = passDraws(this.shadowMap);
    // Three's pass draws no map with none to draw (r187 `WebGLShadowMap.js:94-97`).
    const drawing = draws && lights.length > 0;
    const isTimed = drawing && !this.isReading;
    const mapsDraw = this.mapsDraw;
    mapsDraw.lights = lights;
    mapsDraw.scene = scene;
    mapsDraw.camera = camera;
    mapsDraw.draws = draws;
    // A native caster can render another lit scene in its hook. Keep both uploads and hooks live.
    if (drawing) passes.enter();
    try {
      shadowPassHooks().runStep(this.renderer, isTimed ? 'Shadows' : null, this.drawMaps, mapsDraw);
    } finally {
      if (drawing) passes.leave();
      emptyArguments(mapsDraw);
    }
    if (this.isReading) {
      readMaps(this.readers, scene, camera);
    } else {
      this.isReading = true;
      try {
        this.readMapsTimed(scene, camera);
      } finally {
        this.isReading = false;
      }
    }
  }

  /**
   * Reads its argument first: a copy or a reader renders, which runs `render` again and writes `mapsDraw`.
   * @perFrame
   */
  private readonly drawMaps = ({ lights, scene, camera, draws }: MapsDraw): void => {
    allocatePositionalShadowAtlas(this.renderer);
    const canvasFrame = this.colour.hasPositional ? shadowPassHooks().frame?.(this.renderer) : undefined;
    if (this.colour.hasPositional) {
      // A reader's own render can need raw depth, but it does not own the viewport's render list.
      if (!this.isReading)
        setPositionalColourReader(this.colour.writesPositionalColour, canvasFrame, this.renderer);
      this.colour.writesPositionalColour ||= positionalColourRead();
    }
    if (!draws || !lights.length) {
      this.threePass.draw(lights, scene, camera);
      return;
    }
    const { hasDirectional, writesDirectionalColour, writesPositionalColour } = this.colour;
    let complete = false;
    try {
      const selected = this.updates.select(
        lights,
        scene,
        camera,
        canvasFrame,
        writesPositionalColour,
        this.shadowMap.type
      );
      const { redraws, reused, tight } = this.updates;
      const casters = this.updates.casters.objects;
      const passScene =
        selected.length && hasNodesHandler(this.renderer)
          ? this.submission.prepare(this.renderer, selected, scene, camera, casters)
          : scene;
      this.threePass.casters = passScene === scene ? casters : this.submission.casters;
      const copied = this.drawSelected(selected, passScene, camera);
      if (!hasNodesHandler(this.renderer)) return;
      complete = true;
      if (passScene !== scene && !this.isReading) this.submission.count(this.renderer);
      effectStageReader()?.shadowMaps?.(this.renderer, hasDirectional, !!(redraws || reused || copied));
      if (hasDirectional) shadowPassHooks().countAtlas?.(this.renderer, writesDirectionalColour);
      if (redraws || copied) shadowPassHooks().countAtlas?.(this.renderer, writesPositionalColour);
      if (redraws || reused) shadowPassHooks().countMaps?.(this.renderer, redraws, reused, tight);
    } finally {
      this.submission.clear();
      this.updates.completePass(complete);
    }
  };

  /** @perFrame */
  private drawSelected(lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera): boolean {
    const { hasDirectional, writesDirectionalColour, hasPositional, writesPositionalColour } = this.colour;
    const { clearsWhole } = this.updates;
    // Let visible casters write last. Their rounding can differ from D16 at a half step.
    const restore = this.updates.colourCopy();
    if (restore && hasNodesHandler(this.renderer)) refillAtlasColour(this.renderer, restore);
    if (!lights.length) return !!restore;
    const sun = hasDirectional ? directionalMaps.forView() : null;
    const copied = collected(lights, needsCopy);
    const projected = collected(lights, isProjectedShadowLight);
    const areas = collected(lights, isSlottedAreaLight);
    const paraboloids = collected(lights, isDualParaboloidLight);
    this.threePass.draw(lights, scene, camera);
    this.sunAtlasClear.start(sun, true, !hasDirectional || writesDirectionalColour);
    this.positionalAtlasClear.start(
      positionalShadowAtlas(),
      clearsWhole,
      !hasPositional || writesPositionalColour
    );
    try {
      drawProjectedShadows(this.threePass, projected, scene, camera);
      drawAreaShadows(this.threePass, areas, scene, camera);
      drawDualParaboloidShadows(this.threePass, paraboloids, scene, camera);
      // Copy after the slot draws so that their clear keeps the copies.
      copyOmniShadows(this.renderer, this.copy, copied);
    } finally {
      // Off in the reverse order, so each hook finds its own clear on top.
      this.positionalAtlasClear.end();
      this.sunAtlasClear.end();
    }
    return !!restore;
  }

  /**
   * {@link readMaps}, timed as {@link READ_STEP} when a reader reads `scene`.
   * @perFrame
   */
  private readMapsTimed(scene: THREE.Object3D, camera: THREE.Camera): void {
    if (!this.readers.has(scene)) return;
    const mapsRead = this.mapsRead;
    mapsRead.scene = scene;
    mapsRead.camera = camera;
    try {
      shadowPassHooks().runStep(this.renderer, READ_STEP, this.readTimedMaps, mapsRead);
    } finally {
      emptyArguments(mapsRead);
    }
  }

  /** @perFrame */
  private readonly readTimedMaps = ({ scene, camera }: MapsRead): void => {
    readMaps(this.readers, scene, camera);
  };
}

/** The atlas build each shadow pass last allocated. */
const allocatedBuild = perObject((_pass: THREE.WebGLShadowMap) =>
  perObject((_target: THREE.WebGLRenderTarget) => ({ build: -1 }))
);

/**
 * Lit programs sample the atlas with no slot drawn. Allocating binds the canvas (WebGLTextures.js:2042).
 * @perFrame
 */
function allocatePositionalShadowAtlas(renderer: THREE.WebGLRenderer): void {
  const allocated = allocatedBuild(renderer.shadowMap)(positionalShadowAtlas());
  const build = positionalShadowAtlasBuild();
  if (allocated.build === build) return;
  const target = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const level = renderer.getActiveMipmapLevel();
  try {
    renderer.initRenderTarget(positionalShadowAtlas());
    allocated.build = build;
  } finally {
    renderer.setRenderTarget(target, face, level);
  }
}

/** @perFrame */
function readMaps(readers: Readers, scene: THREE.Object3D, camera: THREE.Camera): void {
  const reads = readers.get(scene);
  if (reads) reads.forEach(readWith, camera);
}

/** @perFrame */
function readWith(this: THREE.Camera, read: ShadowMapReader): void {
  read(this);
}

/**
 * Copies each light's cube into the atlas. Each copy leaves the render target as it found it.
 * @perFrame
 */
function copyOmniShadows(
  renderer: THREE.WebGLRenderer,
  copy: OmniShadowCopy,
  lights: readonly OmniLight[]
): void {
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    copy.copy(renderer, light, light.shadow.slot!);
  }
}

/** Read before the pass, which clears `needsUpdate` (r187 `WebGLShadowMap.js:95`, `:170`, `:372`). */
function passDraws(shadowMap: THREE.WebGLShadowMap): boolean {
  return shadowMap.enabled && (shadowMap.autoUpdate || shadowMap.needsUpdate);
}

/**
 * The lights of one kind, without an array while there is none.
 * @perFrame
 */
function collected<Kind extends THREE.Light>(
  lights: readonly THREE.Light[],
  isKind: (light: THREE.Light) => light is Kind
): readonly Kind[] {
  let kind: Kind[] | null = null;
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    if (isKind(light)) (kind ??= []).push(light);
  }
  return kind ?? NO_LIGHTS;
}

/** PositionalUpdates has already left out every cube that keeps its slot. */
function needsCopy(light: THREE.Light): light is OmniLight {
  return slottedOmniShadow(light)?.halfLights === null;
}

/** An omni light with a slot that draws its paraboloids itself, which each pass that draws redraws. */
function isDualParaboloidLight(light: THREE.Light): light is DualParaboloidLight {
  const shadow = slottedOmniShadow(light);
  return shadow !== null && shadow.halfLights !== null;
}

/** The light's omni shadow when it holds a slot, else null. */
function slottedOmniShadow(light: THREE.Light): AtlasOmniShadow | null {
  const { shadow } = light as THREE.Light & { shadow?: unknown };
  return shadow instanceof AtlasOmniShadow && shadow.slot !== null ? shadow : null;
}

/** three's pass never draws one of these by itself (`splitShadow.ts`, `atlasSpotShadow.ts`). */
function isProjectedShadowLight(light: THREE.Light): light is ProjectedShadowLight {
  const { shadow } = light as { shadow?: unknown };
  return (
    shadow instanceof DirectionalSplitShadow || (shadow instanceof AtlasSpotShadow && shadow.slot !== null)
  );
}

/**
 * An area light that holds a slot. three's pass never draws one by itself (`atlasAreaShadow.ts`).
 * @perFrame
 */
function isSlottedAreaLight(light: THREE.Light): light is AreaShadowLight {
  return isAreaShadowLight(light) && light.shadow.slot !== null;
}
