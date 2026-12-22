import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { isDrawable, type Drawable } from './drawable.js';

/** All potential casters, including off-camera ones. Null after an edit until the next tree update. */
interface SceneDrawables {
  readonly drawables: readonly Drawable[] | null;
  visibleInTree(object: THREE.Object3D): boolean;
}

/** Advanced by begin across all renderers so a later camera never inherits an earlier cull. */
let nextView = 0;

/** The camera's objects in traversal order, before three sorts, splits or combines their draws. */
export class ProjectedObjects {
  /** Pushed by begin and restored by end, including nested views and failed draws. */
  private static active: ProjectedObjects | null = null;
  private outer: ProjectedObjects | null = null;
  private camera: THREE.Camera | null = null;
  private sources: SceneDrawables | null = null;
  private view = 0;
  private isCollecting = false;
  private isReady = false;
  private count = 0;
  readonly objects: Drawable[] = [];
  readonly orders: number[] = [];

  constructor(readonly scene: THREE.Scene) {}

  get isOpen(): boolean {
    return this.camera !== null;
  }

  /** @perFrame */
  begin(camera: THREE.Camera, lists: THREE.WebGLRenderLists, sources: SceneDrawables | null = null): void {
    observeLists(lists);
    this.outer = ProjectedObjects.active;
    ProjectedObjects.active = this;
    this.view = ++nextView;
    this.camera = camera;
    this.sources = sources;
    this.isReady = false;
    this.isCollecting = false;
  }

  /** @perFrame */
  startList(): void {
    this.count = 0;
    this.isReady = false;
    this.isCollecting = true;
  }

  /** @perFrame */
  push(object: THREE.Object3D, order: number): void {
    if (!this.isCollecting || !isDrawable(object) || this.objects[this.count - 1] === object) return;
    this.orders[this.count] = order;
    this.objects[this.count++] = object;
  }

  /** @perFrame */
  finishList(): void {
    this.isCollecting = false;
    truncate(this.objects, this.count);
    truncate(this.orders, this.count);
    this.isReady = true;
  }

  /** @perFrame */
  end(): void {
    if (this.isCollecting) this.finishList();
    ProjectedObjects.active = this.outer;
    this.outer = this.camera = this.sources = null;
    truncate(this.objects, 0);
    truncate(this.orders, 0);
  }

  /** @perFrame */
  static forView(scene: THREE.Scene, camera: THREE.Camera): ProjectedObjects | null {
    const active = ProjectedObjects.active;
    return active?.scene === scene && active.camera === camera && active.isReady ? active : null;
  }

  /** @perFrame */
  static forScene(scene: THREE.Scene): ProjectedObjects | null {
    const active = ProjectedObjects.active;
    return active?.scene === scene ? active : null;
  }

  /** @perFrame */
  static casters(scene: THREE.Scene): SceneDrawables | null {
    return ProjectedObjects.forScene(scene)?.sources ?? null;
  }

  static get isCollectingView(): boolean {
    return ProjectedObjects.active?.isCollecting ?? false;
  }

  static get viewId(): number {
    return ProjectedObjects.active?.view ?? 0;
  }
}

// WebGLRenderer.js:1705-1726 brackets projectObject with init and finish. A restore replaces the lists.
const observeLists = perObject((lists: THREE.WebGLRenderLists) => {
  const get = lists.get.bind(lists);
  const seen = new WeakSet<THREE.WebGLRenderList>();
  lists.get = (scene, depth) => {
    const list = get(scene, depth);
    if (ProjectedObjects.forScene(scene) && !seen.has(list)) {
      watchList(scene, list);
      seen.add(list);
    }
    return list;
  };
});

/** @notPerFrame once per list three creates */
function watchList(scene: THREE.Scene, list: THREE.WebGLRenderList): void {
  const init = list.init.bind(list);
  const finish = list.finish.bind(list);
  // r187 WebGLRenderLists.js:122 takes a camera absent from the types.
  type Push = (...args: [...Parameters<THREE.WebGLRenderList['push']>, THREE.Camera]) => void;
  const typed = list as unknown as { push: Push };
  const push = typed.push.bind(list);
  list.init = () => {
    init();
    ProjectedObjects.forScene(scene)?.startList();
  };
  typed.push = (object, geometry, material, order, z, group, camera) => {
    ProjectedObjects.forScene(scene)?.push(object, order);
    push(object, geometry, material, order, z, group, camera);
  };
  list.finish = () => {
    ProjectedObjects.forScene(scene)?.finishList();
    finish();
  };
}
