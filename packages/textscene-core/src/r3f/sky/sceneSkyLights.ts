import * as THREE from 'three';
import { MAX_SKY_LIGHTS } from '../../godot/rendering/environment/skyShader';
import type { SkyLight } from '../../resources/sky/build';
import { visibleInTree } from '../visibleInTree';
import { visualLayersOf } from '../visualLayers';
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
  collectSkyLights(scene, lights);
  return previous?.isSameAs(lights) ? previous : new SceneSkyLights(lights);
}

/** Scratch for the light being read, written only by `appendSkyLight`. */
const lightFrom = new THREE.Vector3();
const lightTo = new THREE.Vector3();

/** @perFrame */
function collectSkyLights(object: THREE.Object3D, lights: LayeredSkyLight[]): void {
  appendSkyLight(object, lights);
  for (let index = 0; index < object.children.length; index++) {
    collectSkyLights(object.children[index]!, lights);
  }
}

/** @perFrame */
function appendSkyLight(object: THREE.Object3D, lights: LayeredSkyLight[]): void {
  if (!(object as THREE.DirectionalLight).isDirectionalLight) return;
  // The walk enters hidden subtrees, which three skips when lighting, so a hidden light draws no disc.
  if (!visibleInTree(object)) return;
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
