import type * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { isDrawable, type Drawable } from '../pipeline/drawable.js';
import { ProjectedObjects } from '../pipeline/projectedObjects.js';

/** The off-camera casters too. The colour list can omit a caster hidden by an occluder. */
export class SceneCasters {
  readonly objects: Drawable[] = [];

  /** @perFrame */
  collect(scene: THREE.Scene): readonly Drawable[] {
    this.clear();
    const sources = ProjectedObjects.casters(scene);
    const objects = sources?.drawables;
    if (sources && objects) {
      for (let i = 0; i < objects.length; i++) {
        const object = objects[i]!;
        if (object.castShadow && sources.visibleInTree(object)) this.objects.push(object);
      }
    } else {
      // eslint-disable-next-line frame/no-scene-traversal -- Standalone draws or a changed tree need a fresh walk.
      scene.traverseVisible(this.visit);
    }
    return this.objects;
  }

  /** @perFrame */
  clear(): void {
    truncate(this.objects, 0);
  }

  /** @perFrame */
  private readonly visit = (object: THREE.Object3D): void => {
    if (object.castShadow && isDrawable(object)) this.objects.push(object);
  };
}
