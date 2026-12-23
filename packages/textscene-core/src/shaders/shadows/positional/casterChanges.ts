import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { isDrawable, type Drawable } from '../../pipeline/drawable.js';
import { ProjectedObjects } from '../../pipeline/projectedObjects.js';
import { casterVersionOf } from '../casterInputs.js';
import { shadowPassHooks } from '../shadowPassHooks.js';
import { casterWorldBox, measuredCasterBox, type MeasuredCasterBox } from '../casterVolume.js';

class Caster {
  seen = 0;
  version = 0;
  layers = 0;
  readonly bounds = new THREE.Box3();
}

/** Changes from all views of one frame, numbered consecutively across frames. */
class FrameChanges {
  private readonly layers: number[] = [];
  private readonly boxes: THREE.Box3[] = [];
  offset = 0;
  count = 0;

  mark(box: THREE.Box3, layers: number): void {
    if (box.isEmpty()) return;
    this.layers[this.count] = layers;
    (this.boxes[this.count++] ??= new THREE.Box3()).copy(box);
  }

  touches(volume: THREE.Box3, mask: number, since: number): boolean {
    for (let index = Math.max(0, since - this.offset); index < this.count; index++) {
      if (mask & this.layers[index]! && volume.intersectsBox(this.boxes[index]!)) return true;
    }
    return false;
  }
}

/** One scene walk for all positional lights (renderer_scene_cull.cpp:190,315,1705,4189). */
export class CasterChanges {
  // An out-of-range lookup must not allocate a record for every drawable in the scene.
  private readonly records = new WeakMap<Drawable, Caster>();
  private readonly present: Caster[] = [];
  private readonly world = new THREE.Box3();
  private current = new FrameChanges();
  private prior = new FrameChanges();
  private frame = -1;
  private pass = 0;
  private previous = 0;

  get revision(): number {
    return this.current.offset + this.current.count;
  }

  /** @perFrame */
  update(scene: THREE.Scene, volume: THREE.Box3 | null = null, frame = this.pass): void {
    this.pass++;
    this.previous = this.revision;
    // The first view still needs changes seen by later views of the preceding frame.
    if (this.frame !== frame) {
      this.frame = frame;
      const spare = this.prior;
      this.prior = this.current;
      this.current = spare;
      spare.offset = this.previous;
      spare.count = 0;
    }
    const sources = ProjectedObjects.casters(scene);
    const objects = sources?.drawables;
    if (sources && objects) {
      for (let i = 0; i < objects.length; i++) {
        const object = objects[i]!;
        if (!object.castShadow) continue;
        const box = measuredCasterBox(object);
        if (box && volume && !volume.intersectsBox(box)) {
          // Another viewport can still see this caster. Only an exit from this volume dirties its old map.
          const caster = this.records.get(object);
          if (caster?.seen && !volume.intersectsBox(caster.bounds)) caster.seen = this.pass;
          continue;
        }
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
        this.current.mark(caster.bounds, caster.layers);
        caster.seen = 0;
      }
    }
    truncate(this.present, kept);
  }

  /** A light that missed more changes than we retained must redraw when it returns. */
  touches(volume: THREE.Box3, mask: number, since = this.previous): boolean {
    if (since === this.revision) return false;
    if (since < this.prior.offset) return true;
    return (
      (since < this.current.offset && this.prior.touches(volume, mask, since)) ||
      this.current.touches(volume, mask, since)
    );
  }

  private readonly visit = (object: THREE.Object3D): void => {
    if (object.castShadow && isDrawable(object)) this.check(object, measuredCasterBox(object));
  };

  private check(object: Drawable, measured: MeasuredCasterBox): void {
    // An unindexed instance leaves the previous map once, even if its pose keeps moving.
    if (measured === false) return;
    const version = casterVersionOf(object);
    if (!version) return;
    let caster = this.records.get(object);
    if (!caster) {
      caster = new Caster();
      this.records.set(object, caster);
    }
    const added = caster.seen === 0;
    if (added) this.present.push(caster);
    caster.seen = this.pass;
    const world = measured ?? this.world;
    if (!measured) casterWorldBox(object, world);
    const layers = shadowPassHooks().layers?.(object) ?? object.layers.mask;
    const moved = caster.layers !== layers || !world.equals(caster.bounds);
    if (!added && caster.version === version && !moved) return;
    if (!added && moved) this.current.mark(caster.bounds, caster.layers);
    this.current.mark(world, layers);
    caster.layers = layers;
    caster.version = version;
    caster.bounds.copy(world);
  }
}
