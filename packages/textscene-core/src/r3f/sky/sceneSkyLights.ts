import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { MAX_SKY_LIGHTS } from '../../godot/rendering/environment/skyShader';
import type { SkyLight } from '../../resources/sky/build';
import { sceneLights } from '../../shaders/shadows/directional/lightLists';
import type { Writable } from '../../utils/writable';
import { renderedDebugDraw } from '../debugDraw/renderedDebugDraw';
import { cameraCullMask, visualLayersOf } from '../visualLayers';
import type { SkyLightsRead } from './skyBake';
import { skyLightEnergy, skyLightSize } from './skyLight';

interface LayeredSkyLight {
  readonly light: SkyLight;
  readonly layers: number;
  readonly key: string;
}

class SceneSkyLights {
  /** Written only by `seenBy`, one entry for each camera mask. */
  private readonly reads = new Map<number, SkyLightsRead>();

  constructor(private readonly lights: readonly LayeredSkyLight[]) {}

  /** The lights in the slots of a render whose camera draws the layers of `cullMask`. */
  seenBy(cullMask: number): SkyLightsRead {
    const held = this.reads.get(cullMask);
    if (held) return held;
    const seen = this.lights.filter(({ layers }) => (layers & cullMask) !== 0).slice(0, MAX_SKY_LIGHTS);
    const read = { lights: seen.map(({ light }) => light), key: seen.map(({ key }) => key).join(';') };
    this.reads.set(cullMask, read);
    return read;
  }

  /** @perFrame */
  isSameAs(lights: readonly LayeredSkyLight[]): boolean {
    if (lights.length !== this.lights.length) return false;
    for (let index = 0; index < lights.length; index++) {
      const { key, layers } = lights[index]!;
      if (key !== this.lights[index]!.key || layers !== this.lights[index]!.layers) return false;
    }
    return true;
  }
}

export type { SceneSkyLights };

/**
 * The sky lights of `scene` now: `previous` itself while they hold still.
 * @perFrame
 */
export function readSkyLights(scene: THREE.Scene, previous: SceneSkyLights | null): SceneSkyLights {
  const lights: LayeredSkyLight[] = [];
  const inScene = sceneLights(scene);
  for (let index = 0; index < inScene.length; index++) {
    const { light, isVisibleInTree } = inScene[index]!;
    if (isVisibleInTree) appendSkyLight(light, lights);
  }
  return previous?.isSameAs(lights) ? previous : new SceneSkyLights(lights);
}

/** Scratch for the light being read, written only by `appendSkyLight`. */
const lightFrom = new THREE.Vector3();
const lightTo = new THREE.Vector3();

/** @perFrame */
function appendSkyLight(object: THREE.Object3D, lights: LayeredSkyLight[]): void {
  if (!(object as THREE.DirectionalLight).isDirectionalLight) return;
  const source = object as THREE.DirectionalLight;
  // `sky.cpp` reads LIGHT_PARAM_ENERGY with no PI, unlike the scene shader.
  const energy = skyLightEnergy(source);
  if (energy === null) return;

  source.getWorldPosition(lightFrom);
  source.target.getWorldPosition(lightTo);
  const direction = lightFrom.clone().sub(lightTo);
  if (direction.lengthSq() === 0) direction.set(0, 1, 0);

  const light = {
    direction: direction.normalize(),
    color: source.color.clone(),
    energy,
    size: skyLightSize(source),
  };
  lights.push({ light, layers: visualLayersOf(source), key: skyLightKey(light) });
}

/** @perFrame */
function skyLightKey({ direction: d, color: c, energy, size }: SkyLight): string {
  return `${d.x},${d.y},${d.z},${c.r},${c.g},${c.b},${energy},${size}`;
}

/** The lights of one sky at the exposure of each render, in storage that every render reuses. */
export class ExposedSkyLights {
  /** One for each sky slot, written only by `at`. */
  private readonly slots: Writable<SkyLight>[] = [];
  /** The first of `slots`, one for each light of the last render. Written only by `at`. */
  private readonly shown: SkyLight[] = [];

  /**
   * sky.cpp:1086
   * @perFrame
   */
  at(lights: readonly SkyLight[], exposure: number): readonly SkyLight[] {
    truncate(this.shown, lights.length);
    for (let index = 0; index < lights.length; index++) {
      const { direction, color, energy, size } = lights[index]!;
      const slot = (this.slots[index] ??= { direction, color, energy, size });
      slot.direction = direction;
      slot.color = color;
      slot.energy = energy * exposure;
      slot.size = size;
      this.shown[index] = slot;
    }
    return this.shown;
  }
}

/**
 * `renderer_scene_render_rd.cpp:1451`
 * @perFrame
 */
export function skyLightsMask(camera: THREE.Camera): number {
  return renderedDebugDraw().sceneLists === 'unlit' ? 0 : cameraCullMask(camera);
}
