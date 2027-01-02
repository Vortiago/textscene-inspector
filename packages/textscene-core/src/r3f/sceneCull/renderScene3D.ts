import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  beginCameraCull,
  endCameraCull,
  withFrameStep,
  countWorldTransforms,
} from '../frameProfile/frameProfile.js';
import type { StepKey } from '../frameProfile/frameStats.js';
import { ProjectedObjects } from '../../shaders/pipeline/projectedObjects.js';
import { renderInGodotRows } from '../../shaders/pipeline/godotRows.js';
import { WorldTransforms } from './worldTransforms.js';

class Projection extends ProjectedObjects {
  private outerStep: StepKey | null = null;
  private before: THREE.Scene['onBeforeRender'] | null = null;

  // A render started by this hook gets the same list depth as the viewport (WebGLRenderer.js:1682).
  private readonly startView: THREE.Scene['onBeforeRender'] = (...args) => {
    const before = this.before!;
    this.scene.onBeforeRender = before;
    before.apply(this.scene, args);
    this.before = null;
  };

  constructor(
    readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene
  ) {
    super(scene);
  }

  /** @perFrame */
  open(camera: THREE.Camera, transforms: WorldTransforms | null): void {
    this.begin(camera, this.renderer.renderLists, transforms);
    this.before = this.scene.onBeforeRender;
    this.scene.onBeforeRender = this.startView;
  }

  /** @perFrame */
  override end(): void {
    if (this.scene.onBeforeRender === this.startView) this.scene.onBeforeRender = this.before!;
    this.before = null;
    super.end();
  }

  /** @perFrame */
  override startList(lists: THREE.WebGLRenderLists): boolean {
    if (this.before || !super.startList(lists)) return false;
    this.outerStep = beginCameraCull(this.renderer);
    return true;
  }

  /** @perFrame */
  override finishList(): void {
    super.finishList();
    endCameraCull(this.renderer, this.outerStep);
    this.outerStep = null;
  }
}

const transformsOf = perObject((scene: THREE.Scene) => new WorldTransforms(scene));

/** The latest pose of the scene, shared by all its cameras. @perFrame */
export function sceneTransformRevision(scene: THREE.Scene): number {
  return transformsOf(scene).revision;
}

const projections = perObject((renderer: THREE.WebGLRenderer) =>
  perObject((scene: THREE.Scene) => new Projection(renderer, scene))
);
const nested = perObject(({ renderer, scene }: Projection) => new Projection(renderer, scene));

/** @perFrame */
function updateScene({ renderer, scene }: Projection): void {
  countWorldTransforms(renderer, transformsOf(scene).update());
}

/**
 * @canonical Draw a 3D scene through a viewport
 * @perFrame
 */
export function renderScene3D(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
  renderView(renderer, scene, camera, renderInGodotRows);
}

/**
 * @canonical Draw a reflection probe face in three's cube orientation
 * @perFrame
 */
export function renderProbeFace3D(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  renderView(renderer, scene, camera, drawCubeFace);
}

/** @perFrame */
function drawCubeFace(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
  renderer.render(scene, camera);
}

/** @perFrame */
function renderView(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  draw: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void
): void {
  const updatesWorld = scene.matrixWorldAutoUpdate;
  let projection = projections(renderer)(scene);
  while (projection.isOpen) projection = nested(projection);
  if (updatesWorld) withFrameStep(renderer, 'World transforms', updateScene, projection);
  projection.open(camera, updatesWorld ? transformsOf(scene) : null);
  // WebGLRenderer.js:1667 would otherwise update every object again before the camera.
  scene.matrixWorldAutoUpdate = false;
  try {
    draw(renderer, scene, camera);
  } finally {
    scene.matrixWorldAutoUpdate = updatesWorld;
    projection.end();
  }
}
