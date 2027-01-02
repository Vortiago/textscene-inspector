import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { LIGHT_3D_DEFAULTS } from '../../../godot/scene/light.js';
import { MAX_UPDATE_SHADOWS, ShadowUpdates } from '../../../godot/rendering/lights/shadowUpdates.js';
import type { PositionalShadowSlot } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { KeptAtlasColour } from '../atlasColour.js';
import { CasterPlanes, ShadowView } from '../casterPlanes.js';
import { drawnCasterMask } from '../shadowPassHooks.js';
import { setShadowCameraMask, type PositionalCasterVolume } from '../casterVolume.js';
import { isPointLight, isSpotLight } from '../isLight.js';
import { DirectionalSplitShadow } from '../directional/splitShadow.js';
import { AtlasSpotShadow } from './atlasSpotShadow.js';
import { AtlasOmniShadow } from './atlasOmniShadow.js';
import { isAreaShadowLight } from './atlasAreaShadow.js';
import { isAtlasLight, type AtlasLight } from './adoptAtlasShadow.js';
import { shadowFitOf } from './fitScenePositionalShadows.js';
import { positionalShadowAtlasGeneration } from './shadowAtlasTarget.js';
import { readPositionalShadowDeclaration } from './declaration.js';
import { SceneCasters } from '../sceneCasters.js';
import { CasterChanges } from './casterChanges.js';

/** One light version across all its cameras (renderer_scene_cull.cpp:3477-3508). */
class LightState {
  readonly updates = new ShadowUpdates();
  readonly planes = new CasterPlanes();
  lastSlot: Slot | null = null;
  private readonly pose = new THREE.Matrix4();
  private scene = -1;
  private casters = -1;
  private visibility = -1;
  private cullMask = 0;
  casterMask = 0;
  private range = 0;
  private angle = 0;
  private width = 0;
  private height = 0;
  private bias = 0;
  private normalBias = 0;
  private near = 0;
  private passes = 0;

  /** light_storage.cpp:193-209, :294-301, :331-338 */
  check(light: AtlasLight, scene: THREE.Scene, changes: CasterChanges, passes: number): void {
    const fit = shadowFitOf(light);
    const declaration = readPositionalShadowDeclaration(light);
    const normalBias = declaration?.normalBias ?? 0;
    const cullMask = declaration?.cullMask ?? LIGHT_3D_DEFAULTS.cullMask;
    const casterMask = declaration?.casterMask ?? LIGHT_3D_DEFAULTS.shadowCasterMask;
    const { shadow } = light;
    const range = isAreaShadowLight(light) ? light.shadow.range : light.distance;
    const near = 'near' in shadow.camera ? shadow.camera.near : 0;
    const angle = isSpotLight(light) ? light.angle : 0;
    const width = isAreaShadowLight(light) ? light.shadow.size.x : 0;
    const height = isAreaShadowLight(light) ? light.shadow.size.y : 0;
    if (
      shadow.needsUpdate ||
      this.scene !== scene.id ||
      this.visibility !== fit.visibilityChanges ||
      this.cullMask !== cullMask ||
      this.casterMask !== casterMask ||
      this.range !== range ||
      this.angle !== angle ||
      this.width !== width ||
      this.height !== height ||
      this.bias !== shadow.bias ||
      this.normalBias !== normalBias ||
      this.near !== near ||
      this.passes !== passes ||
      !this.pose.equals(light.matrixWorld) ||
      changes.touches(fit.volume, cullMask, this.casters)
    ) {
      this.updates.invalidate();
      this.scene = scene.id;
      this.visibility = fit.visibilityChanges;
      this.cullMask = cullMask;
      this.casterMask = casterMask;
      this.range = range;
      this.angle = angle;
      this.width = width;
      this.height = height;
      this.bias = shadow.bias;
      this.normalBias = normalBias;
      this.near = near;
      this.passes = passes;
      this.pose.copy(light.matrixWorld);
    }
    this.casters = changes.revision;
  }
}

/** Slot identity changes on eviction or reallocation, even if its light stays put. */
class Slot {
  generation = -1;
  version = -1;
  layers = 0;
  casterMask = 0;
  state: LightState | null = null;
  type?: THREE.ShadowMapType;
  private writers = 0;
  private writing = -1;

  /** An overlapping write to this slot leaves neither camera with a complete map.
   * @perFrame
   */
  begin(state: LightState, type: THREE.ShadowMapType | undefined): void {
    this.state = state;
    this.type = type;
    this.version = -1;
    this.writing = ++this.writers === 1 ? state.updates.version : -1;
  }

  /** @perFrame */
  complete(drawn: boolean): void {
    this.writers--;
    const { updates } = this.state!;
    if (drawn && this.writing === updates.version) this.version = this.writing;
    else updates.invalidate();
  }
}

/** renderer_scene_cull.cpp:2370, :2438, :2527 */
function facesOf(light: AtlasLight): number {
  return light.shadow instanceof AtlasOmniShadow ? (light.shadow.halfLights ? 2 : 6) : 1;
}

/** A second viewport can have a different matrix for the same spot light and shadow object. */
function restoreLookup(light: AtlasLight): void {
  const { shadow } = light;
  if (shadow instanceof AtlasSpotShadow) shadow.updateMatrices(light as THREE.SpotLight);
}

function setPlanes(light: AtlasLight, planes: CasterPlanes | null, mask: number): void {
  const { shadow } = light;
  const halves = shadow instanceof AtlasOmniShadow && shadow.halfLights;
  for (let index = 0; index < (halves ? halves.length : 1); index++) {
    const drawn = halves ? halves[index]!.shadow : shadow;
    const volume = drawn.getFrustum() as PositionalCasterVolume;
    volume.tight = planes;
    volume.mask = mask;
    setShadowCameraMask(drawn.camera, mask);
  }
}

// Each renderer has one history, even when a caster renders a different view.
class History {
  readonly changesOf = perObject((_scene: THREE.Scene) => new CasterChanges());
  readonly stateOf = perObject((_shadow: THREE.LightShadow) => new LightState());
  readonly slotOf = perObject((_slot: PositionalShadowSlot) => new Slot());
  frame = 0;
}

/** The changes a renderer has seen and the versions stored in its viewport slots. */
export class PositionalUpdates {
  readonly casters = new SceneCasters();
  private readonly history: History;
  private type?: THREE.ShadowMapType;
  private readonly pending: Slot[] = [];
  private readonly volume = new THREE.Box3();
  private readonly selected: THREE.Light[] = [];
  private readonly view = new ShadowView();
  private readonly position = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private hasView = false;
  private remaining = 0;
  clearsWhole = false;
  private readonly colour: KeptAtlasColour;
  reused = 0;
  tight = 0;

  constructor(shared?: PositionalUpdates) {
    this.history = shared?.history ?? new History();
    this.colour = new KeptAtlasColour(shared?.colour);
  }

  /**
   * Cube copies draw without a clear. A partial redraw must preserve even hidden neighbours.
   * @perFrame
   */
  colourCopy(): THREE.Box2 | null {
    return this.clearsWhole ? null : this.colour.refill;
  }

  get redraws(): number {
    return this.pending.length;
  }

  /**
   * Three's own lights pass through. Directional splits consume the budget before positional lights.
   * @perFrame
   */
  select(
    lights: THREE.Light[],
    scene: THREE.Scene,
    camera: THREE.Camera,
    frame: number | undefined,
    writesColour: boolean,
    type?: THREE.ShadowMapType
  ): THREE.Light[] {
    frame ||= ++this.history.frame;
    this.type = type;
    const casters = this.casters.collect(scene);
    this.colour.begin(writesColour);
    this.hasView = false;
    this.remaining = MAX_UPDATE_SHADOWS;
    this.clearsWhole = false;
    this.reused = 0;
    this.tight = 0;
    this.volume.makeEmpty();
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      const shadow = (light as { shadow?: unknown }).shadow;
      if (shadow instanceof DirectionalSplitShadow) this.remaining -= shadow.splitCount;
      else if (isAtlasLight(light) && light.shadow.slot && shadowFitOf(light).fitted) {
        this.volume.union(shadowFitOf(light).volume);
      }
    }
    let changes: CasterChanges | null = null;
    let owners = 0;
    let keepsCube = false;
    let clearsSlot = false;
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      if (isAtlasLight(light) && light.shadow.slot) {
        const { shadow } = light;
        const cube = shadow instanceof AtlasOmniShadow && shadow.halfLights === null;
        // A host can turn updates off after fitting. Three skips this cube (r187 WebGLShadowMap.js:170).
        if (cube && !shadow.autoUpdate && !shadow.needsUpdate) {
          keepsCube = true;
          continue;
        }
        const fit = shadowFitOf(light);
        if (fit.fitted) {
          owners = fit.owners;
          if (!changes) {
            changes = this.history.changesOf(scene);
            changes.update(casters, this.volume, frame);
          }
          if (!this.needsDraw(light, light.shadow.slot, scene, camera, changes, frame)) continue;
        }
        if (!cube) clearsSlot = true;
      }
      this.selected.push(light);
    }
    // The clear, the refill and the missing rectangle must agree about which texels are replaced.
    this.clearsWhole = clearsSlot && !keepsCube && owners === this.pending.length;
    return this.selected;
  }

  /**
   * A failed pass never publishes a version, even if it cleared the target.
   * @perFrame
   */
  completePass(drawn: boolean): void {
    this.casters.clear();
    this.colour.complete(drawn, this.clearsWhole);
    for (let index = 0; index < this.pending.length; index++) {
      this.pending[index]!.complete(drawn);
    }
    truncate(this.pending, 0);
    truncate(this.selected, 0);
  }

  /** @perFrame */
  private needsDraw(
    light: AtlasLight,
    placement: PositionalShadowSlot,
    scene: THREE.Scene,
    camera: THREE.Camera,
    changes: CasterChanges,
    frame: number
  ): boolean {
    const fit = shadowFitOf(light);
    const { shadow } = light;
    const state = this.history.stateOf(shadow);
    const { updates } = state;
    const faces = facesOf(light);
    state.check(light, scene, changes, faces);
    if (!fit.inView) return false;
    updates.visit(frame);
    const slot = this.history.slotOf(placement);
    const generation = positionalShadowAtlasGeneration();
    const casterMask = drawnCasterMask(camera, state.casterMask);
    const current =
      !updates.pending &&
      slot.state === state &&
      slot.version === updates.version &&
      slot.generation === generation &&
      slot.type === this.type &&
      slot.layers === camera.layers.mask &&
      slot.casterMask === casterMask;
    if (current && !this.colour.touches(placement, faces === 6)) {
      this.reused++;
      if (state.lastSlot !== slot) restoreLookup(light);
      state.lastSlot = slot;
      return false;
    }
    // A colour rebuild counts as a redraw in the profile. Only a new map spends Godot's face budget.
    if (!current) {
      if (fit.tighter) {
        this.position.setFromMatrixPosition(light.matrixWorld);
        if (!this.hasView) {
          this.view.set(camera);
          this.hasView = true;
        }
        if (!this.inRange(light)) return false;
      }
      if (faces > this.remaining) {
        updates.invalidate();
        return false;
      }
      this.remaining -= faces;
    }
    const tight = updates.advance() && fit.tighter;
    if (tight) {
      this.tight++;
      state.planes.set(this.view, this.position, false);
    }
    setPlanes(light, tight ? state.planes : null, casterMask);
    slot.begin(state, this.type);
    slot.generation = generation;
    slot.layers = camera.layers.mask;
    slot.casterMask = casterMask;
    state.lastSlot = slot;
    this.colour.record(placement);
    this.pending.push(slot);
    return true;
  }

  private inRange(light: AtlasLight): boolean {
    if (isSpotLight(light)) {
      this.end
        .setFromMatrixColumn(light.matrixWorld, 2)
        .normalize()
        .multiplyScalar(-light.distance)
        .add(this.position);
      return this.view.seesLight(
        this.position,
        light.distance,
        this.end,
        Math.tan(light.angle) * light.distance
      );
    }
    const range = isPointLight(light) ? light.distance : light.shadow.coverageRadius();
    return this.view.seesLight(this.position, range, null, 0);
  }
}
