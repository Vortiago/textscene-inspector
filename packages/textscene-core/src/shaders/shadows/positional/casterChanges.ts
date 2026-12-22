import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { isDrawable, type Drawable } from '../../pipeline/drawable.js';
import { ProjectedObjects } from '../../pipeline/projectedObjects.js';
import { casterVersionOf } from '../casterInputs.js';
import { shadowPassHooks } from '../shadowPassHooks.js';
import { casterWorldBox, measuredCasterBox } from '../casterVolume.js';

class Caster {
  seen = 0;
  version = 0;
  layers = 0;
  readonly bounds = new THREE.Box3();
}

/** One scene walk for all positional lights (renderer_scene_cull.cpp:190,315,1705,4189). */
export class CasterChanges {
  private readonly casterOf = perObject<Drawable, Caster>(() => new Caster());
  private readonly present: Caster[] = [];
  private readonly layers: number[] = [];
  private readonly boxes: THREE.Box3[] = [];
  private readonly world = new THREE.Box3();
  private pass = 0;
  private count = 0;
  revision = 0;
  previous = 0;

  /** @perFrame */
  update(scene: THREE.Scene, volume: THREE.Box3 | null = null): void {
    this.pass++;
    this.count = 0;
    this.previous = this.revision;
    const sources = ProjectedObjects.casters(scene);
    const objects = sources?.drawables;
    if (sources && objects) {
      for (let i = 0; i < objects.length; i++) {
        const object = objects[i]!;
        if (!object.castShadow) continue;
        // A caster leaving all volumes is removed by the same sweep as a detached caster.
        const box = measuredCasterBox(object);
        if (box && volume && !volume.intersectsBox(box)) continue;
        if (sources.visibleInTree(object)) this.check(object, box);
      }
    } else {
      // eslint-disable-next-line frame/no-scene-traversal -- Standalone draws or a changed tree need a fresh walk.
      scene.traverseVisible(this.visit);
    }
    let kept = 0;
    for (let index = 0; index < this.present.length; index++) {
      const caster = this.present[index]!;
      if (caster.seen === this.pass) this.present[kept++] = caster;
      else {
        this.mark(caster.bounds, caster.layers);
        caster.seen = 0;
      }
    }
    truncate(this.present, kept);
    if (this.count) this.revision++;
  }

  /** Only changed casters take a pairing test. A teleport invalidates both ends, not the space between. */
  touches(volume: THREE.Box3, mask: number): boolean {
    for (let index = 0; index < this.count; index++) {
      if (mask & this.layers[index]! && volume.intersectsBox(this.boxes[index]!)) return true;
    }
    return false;
  }

  private mark(box: THREE.Box3, layers: number): void {
    if (box.isEmpty()) return;
    this.layers[this.count] = layers;
    (this.boxes[this.count++] ??= new THREE.Box3()).copy(box);
  }

  private readonly visit = (object: THREE.Object3D): void => {
    if (object.castShadow && isDrawable(object)) this.check(object, null);
  };

  private check(object: Drawable, measured: THREE.Box3 | null): void {
    const version = casterVersionOf(object);
    if (!version) return;
    const caster = this.casterOf(object);
    const added = caster.seen === 0;
    if (added) this.present.push(caster);
    caster.seen = this.pass;
    const world = measured ?? this.world;
    if (!measured) casterWorldBox(object, world);
    const layers = shadowPassHooks().layers?.(object) ?? object.layers.mask;
    const moved = caster.layers !== layers || !world.equals(caster.bounds);
    if (!added && caster.version === version && !moved) return;
    if (!added && moved) this.mark(caster.bounds, caster.layers);
    this.mark(world, layers);
    caster.layers = layers;
    caster.version = version;
    caster.bounds.copy(world);
  }
}
