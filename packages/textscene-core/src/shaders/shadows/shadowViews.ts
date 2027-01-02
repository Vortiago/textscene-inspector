import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import type { Drawable } from '../pipeline/drawable.js';
import { DirectionalSplitShadow } from './directional/splitShadow.js';
import { measuredCasterBox } from './casterVolume.js';
import { listedCasterOf } from './godotCasters.js';
import { isSplitSun } from './directional/splitSun.js';
import { isAtlasLight } from './positional/adoptAtlasShadow.js';
import { AtlasOmniShadow } from './positional/atlasOmniShadow.js';
import { updateShadowProjection } from './shadowProjection.js';
import type { ShadowRecords } from './shadowRecords.js';
import { ShadowList } from './shadowList.js';

/** The cube axes three passes to OmniCubeCamera.lookAt (r187 WebGLShadowMap.js:21-29). */
const FACES = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(-1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, -1, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1),
];
const target = new THREE.Vector3();
const projection = new THREE.Matrix4();

/** @perFrame */
function turnFace(light: THREE.PointLight, shadow: AtlasOmniShadow, face: number): void {
  const camera = shadow.camera;
  camera.far = light.distance || camera.far;
  updateShadowProjection(camera);
  camera.position.setFromMatrixPosition(light.matrixWorld);
  camera.up.copy(face === 2 ? FACES[4]! : face === 3 ? FACES[5]! : FACES[3]!);
  camera.lookAt(target.addVectors(camera.position, FACES[face]!));
  camera.updateMatrixWorld();
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  shadow.getFrustum().setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
}

/** The layers three applies before it tests a caster (r187 WebGLShadowMap.js:293). */
function shadowLayers(shadow: THREE.LightShadow, camera: THREE.Camera): THREE.Layers {
  const { layers } = shadow.camera;
  return (layers.mask & ~1) !== 0 ? layers : camera.layers;
}

/** render_forward_clustered.cpp:2756-2802 */
export class ShadowViews {
  private readonly viewsOf = perObject((_camera: THREE.Camera) => [] as ShadowList[]);
  readonly active: ShadowList[] = [];

  /** @perFrame */
  list(camera: THREE.Camera, face: number): ShadowList | undefined {
    return this.viewsOf(camera)[face];
  }

  /** @perFrame */
  clear(): void {
    for (let i = 0; i < this.active.length; i++) this.active[i]!.clear();
    truncate(this.active, 0);
  }

  /** A light outside Godot's atlases needs three's own pass.
   * @perFrame
   */
  prepare(
    lights: readonly THREE.Light[],
    scene: THREE.Scene,
    camera: THREE.Camera,
    casters: readonly Drawable[],
    width: number,
    reversed: boolean,
    records: ShadowRecords
  ): boolean {
    for (let i = 0; i < lights.length; i++) {
      const light = lights[i]!;
      if (isSplitSun(light)) {
        this.sun(scene, camera, light.shadow, casters, width, records);
        continue;
      }
      if (!isAtlasLight(light)) return false;
      const { shadow } = light;
      if (!shadow.slot) continue;
      if (shadow instanceof AtlasOmniShadow) {
        const halves = shadow.halfLights;
        if (halves) {
          for (let half = 0; half < halves.length; half++) {
            const standIn = halves[half]!;
            standIn.shadow.updateMatrices(standIn);
            this.fill(scene, camera, standIn.shadow, 0, casters, width, records);
          }
        } else {
          (shadow.camera as unknown as { _reversedDepth: boolean })._reversedDepth = reversed;
          for (let face = 0; face < FACES.length; face++) {
            turnFace(light as THREE.PointLight, shadow, face);
            this.fill(scene, camera, shadow, face, casters, width, records);
          }
        }
      } else {
        (shadow.camera as unknown as { _reversedDepth: boolean })._reversedDepth = reversed;
        shadow.updateMatrices(light as THREE.SpotLight);
        this.fill(scene, camera, shadow, 0, casters, width, records);
      }
    }
    return true;
  }

  /** The cull already has each instance's world box. Test it against the light once for all splits.
   * @perFrame
   */
  private sun(
    scene: THREE.Scene,
    main: THREE.Camera,
    shadow: DirectionalSplitShadow,
    casters: readonly Drawable[],
    width: number,
    records: ShadowRecords
  ): void {
    const { splitCount, casterCull } = shadow;
    const start = this.active.length;
    const layers = shadowLayers(shadow, main);
    casterCull.beginPass(splitCount);
    for (let slot = 0; slot < splitCount; slot++) {
      const camera = shadow.getCamera(slot);
      const list = (this.viewsOf(camera)[0] ??= new ShadowList());
      this.active.push(list);
      list.begin(scene, camera, width);
    }
    for (let i = 0; i < casters.length; i++) {
      const object = casters[i]!;
      if (!object.layers.test(layers)) continue;
      const caster = listedCasterOf(object)!;
      if (caster.testVolume === object.intersectsFrustum) {
        const box = measuredCasterBox(object);
        if (box === false) continue;
        if (box && object.frustumCulled) {
          const mask = casterCull.slotsFor(box);
          if (!mask || !caster.draws(object, shadow.getCamera(0))) continue;
          for (let slot = 0; slot < splitCount; slot++) {
            if (mask & (1 << slot)) this.active[start + slot]!.add(object, caster);
          }
          continue;
        }
      }
      for (let slot = 0; slot < splitCount; slot++) {
        if (object.frustumCulled && !object.intersectsFrustum(shadow.getFrustum(slot))) continue;
        if (caster.draws(object, shadow.getCamera(slot))) this.active[start + slot]!.add(object, caster);
      }
    }
    for (let slot = 0; slot < splitCount; slot++) {
      const list = this.active[start + slot]!;
      list.merge();
      records.append(list, shadow.getCamera(slot), false);
    }
  }

  /** @perFrame */
  private fill(
    scene: THREE.Scene,
    main: THREE.Camera,
    shadow: THREE.LightShadow,
    face: number,
    casters: readonly Drawable[],
    width: number,
    records: ShadowRecords
  ): void {
    const camera = shadow.getCamera();
    const list = (this.viewsOf(camera)[face] ??= new ShadowList());
    this.active.push(list);
    list.begin(scene, camera, width);
    list.cull(camera, shadowLayers(shadow, main), shadow.getFrustum(), casters);
    list.merge();
    records.append(list, camera, shadow instanceof AtlasOmniShadow);
  }
}
